import { AdminRoleSchema } from "@dana/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { ROLE_PERMISSIONS } from "../lib/admin-permissions.js";
import { clientIp, writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { decodeCursor, encodeCursor } from "../lib/pagination.js";
import { conflict, forbidden, notFound, problem } from "../lib/problem.js";
import type { OrderRow, PaymentRow, PlanRow, UserRow } from "../lib/serialize.js";
import { maskEmail, maskPhone, toBigInt, toIso, toOrder, toPayment, toPlan, toUser } from "../lib/serialize.js";
import { fulfillOrder } from "../lib/payments/fulfill.js";
import { reconcilePendingPayments } from "../lib/payments/reconcile.js";
import { backfillMaterialEmbeddings, rechunkMaterial } from "../lib/materialProcessing.js";
import { processDueWeeklyDigests } from "../lib/weeklyDigest.js";
import {
  isRuntimeSettingKey,
  isValidSettingValue,
  listSettings,
  readSettingValue,
  RUNTIME_SETTINGS,
} from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه معتبر نیست") });
const KeyParamsSchema = z.object({ key: z.string().min(1).max(100) });

const BackfillEmbeddingsSchema = z
  .object({ materialId: z.string().uuid("شناسه ماده معتبر نیست").optional() })
  .strict();

const ListQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const UsersQuerySchema = ListQuerySchema.extend({
  q: z.string().trim().max(200).optional(),
  status: z.enum(["active", "suspended", "deleted"]).optional(),
});

const PaymentsQuerySchema = ListQuerySchema.extend({
  status: z
    .enum(["created", "redirected", "callback_received", "verified", "failed", "expired", "refunded"])
    .optional(),
  olderThanMinutes: z.coerce.number().int().min(0).optional(),
});

const AuditQuerySchema = ListQuerySchema.extend({
  actorId: z.string().uuid().optional(),
  action: z.string().trim().max(100).optional(),
  entity: z.string().trim().max(60).optional(),
  q: z.string().trim().max(200).optional(),
});

const SuspendSchema = z.object({
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
  kind: z.enum(["temporary", "permanent"]),
});

const UnsuspendSchema = z.object({
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
});

/** تغییر مستقیم نقش محصولی کاربر (فاز ۷)؛ نقش admin تیمی از admin_members می‌آید، نه این مسیر. */
const RoleChangeSchema = z.object({
  role: z.enum(["student", "parent", "teacher"]),
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
});

const RoleReviewSchema = z.object({
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
});

const RoleRequestsQuerySchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).default("pending"),
});

const FamilyLinksQuerySchema = ListQuerySchema.extend({
  status: z.enum(["active", "revoked"]).optional(),
});

/** مبالغ ریالی ایران کمتر از ۲^۵۳ هستند؛ در DB به bigint تبدیل می‌شوند. */
const RialAmountSchema = z
  .number({ message: "مبلغ باید عدد صحیح باشد" })
  .int("مبلغ باید عدد صحیح باشد")
  .min(1, "مبلغ باید مثبت باشد")
  .max(Number.MAX_SAFE_INTEGER, "مبلغ بیش از حد بزرگ است");

const RefundCreateSchema = z.object({
  paymentId: z.string().uuid("شناسه پرداخت معتبر نیست"),
  amountRial: RialAmountSchema,
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
});

const RefundsQuerySchema = ListQuerySchema.extend({
  status: z.enum(["requested", "approved", "sent", "done", "failed", "rejected"]).optional(),
});

const PlanPatchSchema = z
  .object({
    priceRial: z
      .number({ message: "قیمت باید عدد صحیح باشد" })
      .int("قیمت باید عدد صحیح باشد")
      .min(0, "قیمت نمی‌تواند منفی باشد")
      .max(Number.MAX_SAFE_INTEGER, "قیمت بیش از حد بزرگ است")
      .optional(),
    active: z.boolean().optional(),
    titleFa: z.string().trim().min(1, "عنوان نباید خالی باشد").max(80).optional(),
    features: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
    chatPerDay: z.number().int().min(0).max(1_000_000).optional(),
    quizzesPerDay: z.number().int().min(0).max(1_000_000).optional(),
    mockExamsPerMonth: z.number().int().min(0).max(1_000_000).optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "حداقل یکی از فیلدهای پلن لازم است",
  });

const OrdersQuerySchema = ListQuerySchema.extend({
  status: z.enum(["created", "pending", "paid", "fulfilled", "failed", "refunded", "expired"]).optional(),
});

const CouponCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, "کد تخفیف حداقل ۳ نویسه است")
    .max(50, "کد تخفیف حداکثر ۵۰ نویسه است")
    .transform((value) => value.toUpperCase()),
  percent: z.number().int("درصد باید عدد صحیح باشد").min(1, "درصد بین ۱ تا ۱۰۰ است").max(100, "درصد بین ۱ تا ۱۰۰ است"),
  maxUses: z.number().int().min(1).max(1_000_000).optional(),
  expiresAt: z.string().datetime({ message: "تاریخ انقضا معتبر نیست" }).optional(),
});

const CouponPatchSchema = z
  .object({
    percent: z.number().int().min(1).max(100).optional(),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    expiresAt: z.string().datetime({ message: "تاریخ انقضا معتبر نیست" }).nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "حداقل یکی از فیلدهای کد تخفیف لازم است",
  });

const TeamUpsertSchema = z.object({
  userId: z.string().uuid("شناسه کاربر معتبر نیست"),
  role: AdminRoleSchema,
});

const TeamMemberParamsSchema = z.object({ userId: z.string().uuid("شناسه کاربر معتبر نیست") });

const SettingPatchSchema = z.object({
  value: z.union([z.boolean(), z.number(), z.string().max(8000)], { message: "مقدار تنظیم معتبر نیست" }),
});

const FlagPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    rollout: z.record(z.unknown()).optional(),
  })
  .refine((value) => value.enabled !== undefined || value.rollout !== undefined, {
    message: "حداقل یکی از enabled یا rollout لازم است",
  });

interface FlagRow {
  key: string;
  description: string;
  enabled: boolean;
  rollout: unknown;
  updated_by: string | null;
  updated_at: string | Date;
}

interface AuditRow {
  id: string | number;
  actor_id: string | null;
  actor_name: string | null;
  actor_avatar: "female" | "male" | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  diff: unknown;
  ip: string | null;
  created_at: string | Date;
}

function toFlag(row: FlagRow): {
  key: string;
  description: string;
  enabled: boolean;
  rollout: unknown;
  updatedBy: string | null;
  updatedAt: string | null;
} {
  return {
    key: row.key,
    description: row.description,
    enabled: row.enabled,
    rollout: row.rollout,
    updatedBy: row.updated_by,
    updatedAt: toIso(row.updated_at),
  };
}

interface RefundRow {
  id: string;
  payment_id: string;
  amount_rial: string | number;
  reason: string;
  status: string;
  gateway_ref?: string | null;
  requested_by: string;
  approved_by?: string | null;
  created_at: string | Date;
  updated_at?: string | Date;
}

function toRefund(row: RefundRow) {
  return {
    id: row.id,
    paymentId: row.payment_id,
    amountRial: Number(toBigInt(row.amount_rial)),
    reason: row.reason,
    status: row.status,
    gatewayRef: row.gateway_ref ?? null,
    requestedBy: row.requested_by,
    approvedBy: row.approved_by ?? null,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: toIso(row.updated_at),
  };
}

interface CouponRow {
  id: string;
  code: string;
  percent: number | null;
  max_uses: number | null;
  used: number;
  expires_at: string | Date | null;
  active: boolean;
}

function toCoupon(row: CouponRow) {
  return {
    id: row.id,
    code: row.code,
    percent: row.percent,
    maxUses: row.max_uses,
    used: row.used,
    expiresAt: toIso(row.expires_at),
    active: row.active,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

/** شکل پلن در پنل ادمین؛ شامل limits و وضعیت فعال که در پاسخ عمومی نیست. */
function toAdminPlan(row: PlanRow) {
  const plan = toPlan(row);
  return {
    id: plan.id,
    code: plan.code,
    title: plan.title,
    titleFa: typeof asRecord(row.limits).titleFa === "string" ? (asRecord(row.limits).titleFa as string) : null,
    interval: plan.interval,
    priceRial: plan.priceRial,
    active: row.active ?? true,
    features: plan.features,
    limits: asRecord(row.limits),
  };
}

interface TeamRow {
  user_id: string;
  role: string;
  totp_enabled?: boolean | null;
  created_at: string | Date;
  revoked_at?: string | Date | null;
  name?: string | null;
  phone?: string | null;
}

function toTeamMember(row: TeamRow) {
  return {
    userId: row.user_id,
    name: row.name ?? null,
    phone: maskPhone(row.phone),
    role: row.role,
    totpEnabled: row.totp_enabled ?? false,
    active: !row.revoked_at,
    createdAt: toIso(row.created_at),
  };
}

export async function registerAdminRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.get("/v1/admin/me", { preHandler: [app.authenticate, app.requireAdmin()] }, async (request, reply) => {
    const user = currentUser(request);
    const role = request.adminRole;
    if (!role) throw notFound("عضویت ادمین پیدا نشد.");
    return reply.send({
      userId: user.id,
      role,
      // TOTP در MVP ادمین پیاده نشده؛ در فاز بعد اجباری می‌شود (سند ۲۰).
      totpEnabled: false,
      permissions: ROLE_PERMISSIONS[role],
    });
  });

  app.get("/v1/admin/users", { preHandler: [app.authenticate, app.requireAdmin("users.read")] }, async (request, reply) => {
    const query = parseInput(UsersQuerySchema, request.query);
    const cursor = decodeCursor(query.cursor);
    const result = await db.query<UserRow>(
      `SELECT * FROM users
       WHERE ($1::text IS NULL OR (
           phone = $1 OR email::text ILIKE '%' || $1 || '%' OR name ILIKE '%' || $1 || '%' OR id::text = $1
         ))
         AND ($2::text IS NULL
           OR ($2 = 'active' AND is_suspended = false AND deleted_at IS NULL)
           OR ($2 = 'suspended' AND is_suspended = true AND deleted_at IS NULL)
           OR ($2 = 'deleted' AND deleted_at IS NOT NULL))
         AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::uuid))
       ORDER BY created_at DESC, id DESC
       LIMIT $5`,
      [query.q ?? null, query.status ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
    );
    const last = result.rows[result.rows.length - 1];
    return reply.send({
      items: result.rows.map((row) => toUser(row, { maskPhone: true, maskEmail: true })),
      nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
    });
  });

  app.post(
    "/v1/admin/users/:id/suspend",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(SuspendSchema, request.body);
      const actor = currentUser(request);
      const result = await db.query<{ id: string }>(
        `UPDATE users SET is_suspended = true, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
        [id],
      );
      if (!result.rows[0]) throw notFound("کاربر پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.user.suspend",
        entity: "user",
        entityId: id,
        diff: { kind: body.kind, reason: body.reason, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(204).send();
    },
  );

  app.post(
    "/v1/admin/users/:id/unsuspend",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(UnsuspendSchema, request.body);
      const actor = currentUser(request);
      const result = await db.query<{ id: string }>(
        `UPDATE users SET is_suspended = false, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
        [id],
      );
      if (!result.rows[0]) throw notFound("کاربر پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.user.unsuspend",
        entity: "user",
        entityId: id,
        diff: { reason: body.reason, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(204).send();
    },
  );

  /**
   * تعیین مستقیم نقش محصولی (فاز ۷): فقط مجوز users.role (owner/admin تیمی)،
   * با دلیل در بدنه و هدر و رکورد audit؛ کاربر نمی‌تواند نقش خودش را از این
   * مسیر عوض کند و نقش کاربر حذف‌شده بی‌اثر است.
   */
  app.post(
    "/v1/admin/users/:id/role",
    { preHandler: [app.authenticate, app.requireAdmin("users.role")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(RoleChangeSchema, request.body);
      const actor = currentUser(request);
      if (actor.id === id) throw conflict("نقش خودتان را نمی‌توانید از این مسیر عوض کنید.");
      const before = await db.query<{ role: string }>(
        `SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [id],
      );
      const previousRole = before.rows[0]?.role;
      if (!previousRole) throw notFound("کاربر پیدا نشد.");
      const result = await db.query<UserRow>(
        `UPDATE users SET role = $2, updated_at = now()
          WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
        [id, body.role],
      );
      const row = result.rows[0];
      if (!row) throw notFound("کاربر پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.user.role_change",
        entity: "user",
        entityId: id,
        diff: { from: previousRole, to: body.role, reason: body.reason, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toUser(row, { maskPhone: true, maskEmail: true }));
    },
  );

  app.get(
    "/v1/admin/role-requests",
    { preHandler: [app.authenticate, app.requireAdmin("users.role")] },
    async (request, reply) => {
      const query = parseInput(RoleRequestsQuerySchema, request.query);
      const result = await db.query<{
        id: string;
        user_id: string;
        role: string;
        note: string | null;
        status: string;
        review_note: string | null;
        created_at: string | Date;
        reviewed_at: string | Date | null;
        user_name: string | null;
        user_phone: string | null;
      }>(
        `SELECT r.id, r.user_id, r.role, r.note, r.status, r.review_note, r.created_at, r.reviewed_at,
                u.name AS user_name, u.phone AS user_phone
           FROM role_requests r JOIN users u ON u.id = r.user_id
          WHERE r.status = $1
          ORDER BY r.created_at DESC LIMIT 100`,
        [query.status],
      );
      return reply.send({
        items: result.rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          userName: row.user_name,
          userPhone: maskPhone(row.user_phone),
          role: row.role,
          note: row.note,
          status: row.status,
          reviewNote: row.review_note,
          createdAt: toIso(row.created_at),
          reviewedAt: toIso(row.reviewed_at),
        })),
      });
    },
  );

  const reviewRoleRequest = async (
    request: FastifyRequest,
    id: string,
    decision: "approved" | "rejected",
    reason: string,
  ) => {
    const actor = currentUser(request);
    const found = await db.query<{ user_id: string; role: string; status: string }>(
      `SELECT user_id, role, status FROM role_requests WHERE id = $1 LIMIT 1`,
      [id],
    );
    const existing = found.rows[0];
    if (!existing) throw notFound("درخواست نقش پیدا نشد.");
    if (existing.status !== "pending") throw conflict("این درخواست قبلاً بررسی شده است.");
    if (existing.user_id === actor.id) {
      throw forbidden("درخواست خودتان را نمی‌توانید بررسی کنید؛ ادمین دیگری باید بررسی کند.");
    }
    if (decision === "approved") {
      const target = await db.query<{ id: string }>(
        `SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [existing.user_id],
      );
      if (!target.rows[0]) throw notFound("کاربر پیدا نشد.");
    }
    const updated = await db.query<{
      id: string;
      user_id: string;
      role: string;
      status: string;
      review_note: string | null;
      reviewed_at: string | Date | null;
    }>(
      `UPDATE role_requests SET status = $2, reviewed_by = $3, review_note = $4, reviewed_at = now()
        WHERE id = $1 AND status = 'pending' RETURNING *`,
      [id, decision, actor.id, reason],
    );
    const row = updated.rows[0];
    if (!row) throw conflict("این درخواست قبلاً بررسی شده است.");
    if (decision === "approved") {
      await db.query(`UPDATE users SET role = $2, updated_at = now() WHERE id = $1`, [row.user_id, row.role]);
    }
    await writeAudit(db, {
      actorId: actor.id,
      action: decision === "approved" ? "admin.role_request.approve" : "admin.role_request.reject",
      entity: "role_request",
      entityId: id,
      diff: { role: row.role, userId: row.user_id, reason, adminReason: request.adminReason },
      ip: clientIp(request.headers, request.ip),
    });
    return row;
  };

  const toRoleRequestDto = (row: {
    id: string;
    user_id: string;
    role: string;
    status: string;
    review_note: string | null;
    reviewed_at: string | Date | null;
  }) => ({
    id: row.id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    reviewNote: row.review_note,
    reviewedAt: toIso(row.reviewed_at),
  });

  app.post(
    "/v1/admin/role-requests/:id/approve",
    { preHandler: [app.authenticate, app.requireAdmin("users.role")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(RoleReviewSchema, request.body);
      const row = await reviewRoleRequest(request, id, "approved", body.reason);
      return reply.send(toRoleRequestDto(row));
    },
  );

  app.post(
    "/v1/admin/role-requests/:id/reject",
    { preHandler: [app.authenticate, app.requireAdmin("users.role")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(RoleReviewSchema, request.body);
      const row = await reviewRoleRequest(request, id, "rejected", body.reason);
      return reply.send(toRoleRequestDto(row));
    },
  );

  /** فهرست لینک‌های خانواده برای کنترل ادمین (فاز ۷)؛ فقط اطلاعات ماسک‌شده والد/فرزند. */
  app.get(
    "/v1/admin/family/links",
    { preHandler: [app.authenticate, app.requireAdmin("users.read")] },
    async (request, reply) => {
      const query = parseInput(FamilyLinksQuerySchema, request.query);
      const cursor = decodeCursor(query.cursor);
      const result = await db.query<{
        id: string;
        parent_user_id: string;
        child_user_id: string;
        status: string;
        created_at: string | Date;
        revoked_at: string | Date | null;
        weekly_digest_enabled: boolean;
        last_digest_at: string | Date | null;
        parent_name: string | null;
        parent_phone: string | null;
        parent_email: string | null;
        child_name: string | null;
        child_phone: string | null;
        child_email: string | null;
      }>(
        `SELECT l.id, l.parent_user_id, l.child_user_id, l.status, l.created_at, l.revoked_at,
                l.weekly_digest_enabled, l.last_digest_at,
                pu.name AS parent_name, pu.phone AS parent_phone, pu.email AS parent_email,
                cu.name AS child_name, cu.phone AS child_phone, cu.email AS child_email
           FROM parent_links l
           JOIN users pu ON pu.id = l.parent_user_id
           JOIN users cu ON cu.id = l.child_user_id
          WHERE ($1::text IS NULL OR l.status = $1)
            AND ($2::timestamptz IS NULL OR (l.created_at, l.id) < ($2::timestamptz, $3::uuid))
          ORDER BY l.created_at DESC, l.id DESC
          LIMIT $4`,
        [query.status ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
      );
      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map((row) => ({
          id: row.id,
          status: row.status,
          createdAt: toIso(row.created_at),
          revokedAt: toIso(row.revoked_at),
          weeklyDigestEnabled: Boolean(row.weekly_digest_enabled),
          lastDigestAt: toIso(row.last_digest_at),
          parent: {
            id: row.parent_user_id,
            name: row.parent_name,
            phone: maskPhone(row.parent_phone),
            email: maskEmail(row.parent_email),
          },
          child: {
            id: row.child_user_id,
            name: row.child_name,
            phone: maskPhone(row.child_phone),
            email: maskEmail(row.child_email),
          },
        })),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
      });
    },
  );

  /** اجرای دستی خلاصه‌های هفتگی سررسیدشده (فاز ۷)؛ همان مسیر کارگر با audit و دلیل ادمین. */
  app.post(
    "/v1/admin/family/weekly-digest/run",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const summary = await processDueWeeklyDigests({
        db,
        mailer: deps.mailer,
        env: deps.env,
      });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.family.weekly_digest_run",
        entity: "parent_link",
        diff: { ...summary, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(summary);
    },
  );

  /** لغو هر لینک خانواده توسط ادمین (فاز ۷)؛ والد/دانش‌آموز مسیر خودشان را در modules/family دارند. */
  app.delete(
    "/v1/admin/family/links/:id",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const result = await db.query<{ id: string; parent_user_id: string; child_user_id: string }>(
        `UPDATE parent_links SET status = 'revoked', revoked_at = now(), revoked_by = $2
          WHERE id = $1 AND status = 'active'
          RETURNING id, parent_user_id, child_user_id`,
        [id, actor.id],
      );
      const link = result.rows[0];
      if (!link) throw notFound("لینک خانواده پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.family.link_revoke",
        entity: "parent_link",
        entityId: id,
        diff: { parentId: link.parent_user_id, childId: link.child_user_id, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(204).send();
    },
  );

  app.get(
    "/v1/admin/payments",
    { preHandler: [app.authenticate, app.requireAdmin("payments.read")] },
    async (request, reply) => {
      const query = parseInput(PaymentsQuerySchema, request.query);
      const cursor = decodeCursor(query.cursor);
      const result = await db.query<PaymentRow & { user_id: string; phone: string | null }>(
        `SELECT p.*, o.user_id, u.phone FROM payments p
         JOIN orders o ON o.id = p.order_id
         JOIN users u ON u.id = o.user_id
         WHERE ($1::text IS NULL OR p.status::text = $1)
           AND ($2::int IS NULL OR p.created_at < now() - make_interval(mins => $2))
           AND ($3::timestamptz IS NULL OR (p.created_at, p.id) < ($3::timestamptz, $4::uuid))
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $5`,
        [
          query.status ?? null,
          query.olderThanMinutes ?? null,
          cursor?.createdAt ?? null,
          cursor?.id ?? null,
          query.limit,
        ],
      );
      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map((row) => ({
          ...toPayment(row),
          userId: row.user_id,
          phone: maskPhone(row.phone),
        })),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
      });
    },
  );

  app.post(
    "/v1/admin/payments/:id/inquiry",
    { preHandler: [app.authenticate, app.requireAdmin("payments.inquiry")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const result = await db.query<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [id]);
      const payment = result.rows[0];
      if (!payment) throw notFound("پرداخت پیدا نشد.");
      if (!payment.authority) {
        return reply.send({ ...toPayment(payment), gatewayStatus: "pending" });
      }
      const inquiry = await deps.paymentProviders.forPayment(payment.provider).inquiry({
        authority: payment.authority,
        amountRial: toBigInt(payment.amount_rial),
      });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.payment.inquiry",
        entity: "payment",
        entityId: payment.id,
        diff: { gatewayStatus: inquiry.status, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send({ ...toPayment(payment), gatewayStatus: inquiry.status });
    },
  );

  // تأیید دستی پرداخت معلق: اول استعلام از درگاه؛ فقط اگر درگاه پرداخت‌شده بگوید
  // verify سروری زده و سفارش فعال می‌شود (سند ۲۰ §۷٫۱ و §۱۶٫۱).
  app.post(
    "/v1/admin/payments/:id/manual-verify",
    { preHandler: [app.authenticate, app.requireAdmin("payments.verify")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const result = await db.query<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [id]);
      const payment = result.rows[0];
      if (!payment) throw notFound("پرداخت پیدا نشد.");
      if (payment.status === "verified") return reply.send(toPayment(payment));
      if (["failed", "expired", "refunded"].includes(payment.status)) {
        throw conflict("این پرداخت بسته شده است و تأیید دستی روی آن ممکن نیست.");
      }
      if (!payment.authority) throw conflict("این پرداخت هنوز به درگاه هدایت نشده است.");

      const provider = deps.paymentProviders.forPayment(payment.provider);
      const expected = toBigInt(payment.amount_rial);
      const inquiry = await provider.inquiry({ authority: payment.authority, amountRial: expected });
      if (inquiry.status !== "paid" || (inquiry.amountRial !== undefined && inquiry.amountRial !== expected)) {
        throw conflict("درگاه این پرداخت را پرداخت‌شده اعلام نکرد؛ تأیید دستی انجام نشد.");
      }
      const verified = await provider.verify({ authority: payment.authority, amountRial: expected });
      if (!verified.ok || (verified.amountRial !== undefined && verified.amountRial !== expected)) {
        throw conflict("تأیید پرداخت در درگاه ناموفق بود؛ تأیید دستی انجام نشد.");
      }

      await db.query(
        `UPDATE payments SET status = 'verified', ref_id = $2, card_pan = $3, verified_at = now()
         WHERE id = $1 AND status <> 'verified'`,
        [payment.id, verified.refId ?? null, verified.cardPan ?? null],
      );
      const orderResult = await db.query<OrderRow>(`SELECT * FROM orders WHERE id = $1`, [payment.order_id]);
      const order = orderResult.rows[0];
      if (order) await fulfillOrder(db, order, payment.provider);

      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.payment.manual_verify",
        entity: "payment",
        entityId: payment.id,
        diff: { gatewayStatus: inquiry.status, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(
        toPayment({
          ...payment,
          status: "verified",
          ref_id: verified.refId ?? payment.ref_id,
          card_pan: verified.cardPan ?? payment.card_pan,
          verified_at: new Date().toISOString(),
        }),
      );
    },
  );

  // تطبیق دستی همه پرداخت‌های باز قدیمی (همان منطق چرخه خودکار کارگر).
  app.post(
    "/v1/admin/payments/reconcile",
    { preHandler: [app.authenticate, app.requireAdmin("payments.verify")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const summary = await reconcilePendingPayments({ db, payments: deps.paymentProviders });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.payment.reconcile",
        entity: "payment",
        diff: { ...summary, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(summary);
    },
  );

  app.get(
    "/v1/admin/orders",
    { preHandler: [app.authenticate, app.requireAdmin("payments.read")] },
    async (request, reply) => {
      const query = parseInput(OrdersQuerySchema, request.query);
      const cursor = decodeCursor(query.cursor);
      const result = await db.query<OrderRow & { phone: string | null }>(
        `SELECT o.*, u.phone FROM orders o
         JOIN users u ON u.id = o.user_id
         WHERE ($1::text IS NULL OR o.status::text = $1)
           AND ($2::timestamptz IS NULL OR (o.created_at, o.id) < ($2::timestamptz, $3::uuid))
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT $4`,
        [query.status ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
      );
      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map((row) => ({ ...toOrder(row), phone: maskPhone(row.phone) })),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
      });
    },
  );

  app.get(
    "/v1/admin/coupons",
    { preHandler: [app.authenticate, app.requireAdmin("coupons.read")] },
    async (_request, reply) => {
      const result = await db.query<CouponRow>(`SELECT * FROM coupons ORDER BY created_at DESC LIMIT 100`);
      return reply.send(result.rows.map(toCoupon));
    },
  );

  app.post(
    "/v1/admin/coupons",
    { preHandler: [app.authenticate, app.requireAdmin("coupons.write")] },
    async (request, reply) => {
      const body = parseInput(CouponCreateSchema, request.body);
      const actor = currentUser(request);
      const existing = await db.query<{ id: string }>(`SELECT id FROM coupons WHERE lower(code) = lower($1) LIMIT 1`, [
        body.code,
      ]);
      if (existing.rows[0]) throw conflict("این کد تخفیف قبلاً ساخته شده است.");
      const inserted = await db.query<CouponRow>(
        `INSERT INTO coupons (code, percent, max_uses, expires_at, active)
         VALUES ($1, $2, $3, $4, true) RETURNING *`,
        [body.code, body.percent, body.maxUses ?? null, body.expiresAt ?? null],
      );
      const row = inserted.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ساخت کد تخفیف ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.coupon.create",
        entity: "coupon",
        entityId: row.id,
        diff: { code: row.code, percent: row.percent, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(201).send(toCoupon(row));
    },
  );

  app.patch(
    "/v1/admin/coupons/:id",
    { preHandler: [app.authenticate, app.requireAdmin("coupons.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(CouponPatchSchema, request.body);
      const actor = currentUser(request);
      const beforeResult = await db.query<CouponRow>(`SELECT * FROM coupons WHERE id = $1`, [id]);
      const before = beforeResult.rows[0];
      if (!before) throw notFound("کد تخفیف پیدا نشد.");
      const updated = await db.query<CouponRow>(
        `UPDATE coupons SET
           percent = COALESCE($2, percent),
           max_uses = CASE WHEN $3::boolean THEN $4 ELSE max_uses END,
           expires_at = CASE WHEN $5::boolean THEN $6::timestamptz ELSE expires_at END,
           active = COALESCE($7, active)
         WHERE id = $1 RETURNING *`,
        [
          id,
          body.percent ?? null,
          body.maxUses !== undefined,
          body.maxUses ?? null,
          body.expiresAt !== undefined,
          body.expiresAt ?? null,
          body.active ?? null,
        ],
      );
      const row = updated.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "به‌روزرسانی کد تخفیف ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.coupon.update",
        entity: "coupon",
        entityId: id,
        diff: {
          before: { percent: before.percent, active: before.active },
          percent: body.percent ?? null,
          active: body.active ?? null,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toCoupon(row));
    },
  );

  app.get("/v1/admin/flags", { preHandler: [app.authenticate, app.requireAdmin("flags.read")] }, async (_request, reply) => {
    const result = await db.query<FlagRow>(`SELECT * FROM feature_flags ORDER BY key ASC`);
    return reply.send(result.rows.map(toFlag));
  });

  app.get(
    "/v1/admin/flags/:key",
    { preHandler: [app.authenticate, app.requireAdmin("flags.read")] },
    async (request, reply) => {
      const { key } = parseInput(KeyParamsSchema, request.params);
      const result = await db.query<FlagRow>(`SELECT * FROM feature_flags WHERE key = $1`, [key]);
      const row = result.rows[0];
      if (!row) throw notFound("flag پیدا نشد.");
      return reply.send(toFlag(row));
    },
  );

  app.patch(
    "/v1/admin/flags/:key",
    { preHandler: [app.authenticate, app.requireAdmin("flags.write")] },
    async (request, reply) => {
      const { key } = parseInput(KeyParamsSchema, request.params);
      const body = parseInput(FlagPatchSchema, request.body);
      const actor = currentUser(request);
      const result = await db.query<FlagRow>(
        `INSERT INTO feature_flags (key, description, enabled, rollout, updated_by, updated_at)
         VALUES ($1, '', COALESCE($2, false), COALESCE($3::jsonb, '{}'::jsonb), $4, now())
         ON CONFLICT (key) DO UPDATE SET
           enabled = COALESCE($2, feature_flags.enabled),
           rollout = COALESCE($3::jsonb, feature_flags.rollout),
           updated_by = $4,
           updated_at = now()
         RETURNING *`,
        [key, body.enabled ?? null, body.rollout !== undefined ? JSON.stringify(body.rollout) : null, actor.id],
      );
      const row = result.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "به‌روزرسانی flag ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.flag.update",
        entity: "feature_flag",
        entityId: key,
        diff: { enabled: body.enabled, rollout: body.rollout, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toFlag(row));
    },
  );

  app.get(
    "/v1/admin/settings",
    { preHandler: [app.authenticate, app.requireAdmin("settings.read")] },
    async (_request, reply) => {
      const items = await listSettings(db);
      return reply.send(
        items.map((item) => ({
          key: item.key,
          labelFa: item.labelFa,
          descriptionFa: item.descriptionFa,
          labelEn: item.labelEn,
          descriptionEn: item.descriptionEn,
          type: item.type,
          value: item.value,
          updatedBy: item.updatedBy,
          updatedAt: toIso(item.updatedAt),
        })),
      );
    },
  );

  app.patch(
    "/v1/admin/settings/:key",
    { preHandler: [app.authenticate, app.requireAdmin("settings.write")] },
    async (request, reply) => {
      const { key } = parseInput(KeyParamsSchema, request.params);
      if (!isRuntimeSettingKey(key)) throw notFound("تنظیم پیدا نشد.");
      const definition = RUNTIME_SETTINGS[key];
      const body = parseInput(SettingPatchSchema, request.body);
      if (!isValidSettingValue(definition, body.value)) {
        throw problem({
          status: 422,
          title: "درخواست نامعتبر",
          detail:
            definition.type === "boolean"
              ? "مقدار تنظیم باید true یا false باشد."
              : definition.type === "text"
                ? `مقدار تنظیم باید متنی حداکثر ${definition.maxLength} نویسه باشد.`
                : `مقدار تنظیم باید عدد صحیح بین ${definition.min} و ${definition.max} باشد.`,
        });
      }
      const actor = currentUser(request);
      const result = await db.query<{
        key: string;
        value: unknown;
        updated_by: string | null;
        updated_at: string | Date;
      }>(
        `INSERT INTO app_settings (key, value, updated_by, updated_at)
         VALUES ($1, $2::jsonb, $3, now())
         ON CONFLICT (key) DO UPDATE SET
           value = EXCLUDED.value,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()
         RETURNING *`,
        [key, JSON.stringify(body.value), actor.id],
      );
      const row = result.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "به‌روزرسانی تنظیم ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.settings.update",
        entity: "app_setting",
        entityId: key,
        diff: { value: body.value, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send({
        key: row.key,
        labelFa: definition.labelFa,
        descriptionFa: definition.descriptionFa,
        labelEn: definition.labelEn,
        descriptionEn: definition.descriptionEn,
        type: definition.type,
        value:
          typeof row.value === "boolean" || typeof row.value === "number" || typeof row.value === "string"
            ? row.value
            : body.value,
        updatedBy: row.updated_by,
        updatedAt: toIso(row.updated_at),
      });
    },
  );

  // ساخت بردار معنایی برای تکه‌های بدون بردار (مثلاً ماده‌های قبل از فعال‌شدن
  // سرویس بردار)؛ با صف روشن در کارگر پس‌زمینه انجام می‌شود، وگرنه همین‌جا.
  app.post(
    "/v1/admin/materials/backfill-embeddings",
    { preHandler: [app.authenticate, app.requireAdmin("materials.backfill")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const body = parseInput(BackfillEmbeddingsSchema, request.body ?? {});

      const targets = body.materialId
        ? await db.query<{ id: string; user_id: string }>(
            `SELECT id, user_id FROM materials WHERE id = $1 AND status = 'ready'`,
            [body.materialId],
          )
        : await db.query<{ id: string; user_id: string }>(
            `SELECT m.id, m.user_id FROM materials m
             WHERE m.status = 'ready'
               AND EXISTS (
                 SELECT 1 FROM material_chunks c
                 WHERE c.material_id = m.id AND c.embedding IS NULL
               )
             ORDER BY m.created_at ASC`,
          );
      if (body.materialId && targets.rows.length === 0) {
        throw notFound("ماده آماده‌ای با این شناسه پیدا نشد.");
      }

      const queueEnabled = await readSettingValue(db, "materials_processing_queue_enabled");
      let updated: number | undefined;
      if (queueEnabled) {
        try {
          for (const target of targets.rows) {
            await deps.queue.enqueueEmbedBackfill(target.id, target.user_id);
          }
        } catch {
          throw problem({
            status: 503,
            title: "صف پردازش",
            detail: "صف پردازش فایل در دسترس نیست؛ کمی بعد دوباره تلاش کنید.",
          });
        }
      } else {
        updated = 0;
        for (const target of targets.rows) {
          updated += await backfillMaterialEmbeddings(deps, target.id, target.user_id);
        }
      }

      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.materials.backfill_embeddings",
        entity: "material",
        entityId: body.materialId,
        diff: {
          materialId: body.materialId ?? "all",
          materials: targets.rows.length,
          mode: queueEnabled ? "queue" : "sync",
          updated: updated ?? null,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });

      return reply.send({
        materials: targets.rows.length,
        mode: queueEnabled ? "queue" : "sync",
        ...(updated !== undefined ? { updated } : {}),
      });
    },
  );

  // تکه‌بندی دوبارهٔ ماده‌های آمادهٔ قدیمی (روش نویسه‌ای، chunk_version=۱) با روش
  // توکنی فعلی؛ متن از تکه‌های فعلی بازسازی می‌شود تا ویرایش کاربر حفظ شود. با صف
  // روشن در کارگر پس‌زمینه انجام می‌شود، وگرنه همین‌جا. مادهٔ توکنی رد می‌شود.
  app.post(
    "/v1/admin/materials/rechunk",
    { preHandler: [app.authenticate, app.requireAdmin("materials.backfill")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const body = parseInput(BackfillEmbeddingsSchema, request.body ?? {});

      interface RechunkTarget {
        id: string;
        user_id: string;
        chunk_version?: number | string | null;
      }
      let targets: RechunkTarget[] = [];
      let skipped = 0;
      if (body.materialId) {
        const found = await db.query<RechunkTarget>(
          `SELECT id, user_id, chunk_version FROM materials WHERE id = $1 AND status = 'ready'`,
          [body.materialId],
        );
        if (found.rows.length === 0) {
          throw notFound("ماده آماده‌ای با این شناسه پیدا نشد.");
        }
        const rawVersion = found.rows[0]?.chunk_version;
        const version =
          typeof rawVersion === "string" ? Number.parseInt(rawVersion, 10) : (rawVersion ?? 1);
        if (Number.isInteger(version) && version >= 2) {
          skipped = 1;
        } else {
          targets = found.rows;
        }
      } else {
        const all = await db.query<RechunkTarget>(
          `SELECT id, user_id, chunk_version FROM materials
           WHERE status = 'ready' AND COALESCE(chunk_version, 1) < 2
           ORDER BY created_at ASC`,
        );
        targets = all.rows;
      }

      const queueEnabled = await readSettingValue(db, "materials_processing_queue_enabled");
      let updated: number | undefined;
      if (queueEnabled) {
        try {
          for (const target of targets) {
            await deps.queue.enqueueRechunk(target.id);
          }
        } catch {
          throw problem({
            status: 503,
            title: "صف پردازش",
            detail: "صف پردازش فایل در دسترس نیست؛ کمی بعد دوباره تلاش کنید.",
          });
        }
      } else {
        updated = 0;
        for (const target of targets) {
          updated += await rechunkMaterial(deps, target.id);
        }
      }

      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.materials.rechunk",
        entity: "material",
        entityId: body.materialId,
        diff: {
          materialId: body.materialId ?? "all",
          materials: targets.length,
          skipped,
          mode: queueEnabled ? "queue" : "sync",
          updated: updated ?? null,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });

      return reply.send({
        materials: targets.length,
        skipped,
        mode: queueEnabled ? "queue" : "sync",
        ...(updated !== undefined ? { updated } : {}),
      });
    },
  );

  // ===== بازپرداخت: درخواست (maker) و تأیید شخص دیگر (checker) =====
  app.get(
    "/v1/admin/refunds",
    { preHandler: [app.authenticate, app.requireAdmin("payments.read")] },
    async (request, reply) => {
      const query = parseInput(RefundsQuerySchema, request.query);
      const cursor = decodeCursor(query.cursor);
      const result = await db.query<RefundRow>(
        `SELECT * FROM refunds
         WHERE ($1::text IS NULL OR status = $1)
           AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
         ORDER BY created_at DESC, id DESC
         LIMIT $4`,
        [query.status ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
      );
      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map(toRefund),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
      });
    },
  );

  app.post(
    "/v1/admin/refunds",
    { preHandler: [app.authenticate, app.requireAdmin("payments.refund")] },
    async (request, reply) => {
      const body = parseInput(RefundCreateSchema, request.body);
      const actor = currentUser(request);
      const paymentResult = await db.query<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [body.paymentId]);
      const payment = paymentResult.rows[0];
      if (!payment) throw notFound("پرداخت پیدا نشد.");
      if (payment.status !== "verified") {
        throw conflict("فقط پرداخت تأییدشده قابل بازپرداخت است.");
      }
      const amount = BigInt(body.amountRial);
      const reservedResult = await db.query<{ total: string | number | null }>(
        `SELECT COALESCE(SUM(amount_rial), 0)::text AS total FROM refunds
         WHERE payment_id = $1 AND status IN ('requested', 'approved', 'sent', 'done')`,
        [body.paymentId],
      );
      const reserved = toBigInt(reservedResult.rows[0]?.total ?? 0);
      if (amount > toBigInt(payment.amount_rial) - reserved) {
        throw conflict("مبلغ بازپرداخت از مبلغ باقی‌مانده پرداخت بیشتر است.");
      }
      const inserted = await db.query<RefundRow>(
        `INSERT INTO refunds (payment_id, amount_rial, reason, status, requested_by)
         VALUES ($1, $2, $3, 'requested', $4) RETURNING *`,
        [body.paymentId, amount.toString(), body.reason, actor.id],
      );
      const row = inserted.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت درخواست بازپرداخت ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.refund.request",
        entity: "payment",
        entityId: body.paymentId,
        diff: { refundId: row.id, amountRial: amount.toString(), reason: body.reason, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(201).send(toRefund(row));
    },
  );

  app.post(
    "/v1/admin/refunds/:id/approve",
    { preHandler: [app.authenticate, app.requireAdmin("payments.refund.approve")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const refundResult = await db.query<RefundRow>(`SELECT * FROM refunds WHERE id = $1`, [id]);
      const refund = refundResult.rows[0];
      if (!refund) throw notFound("درخواست بازپرداخت پیدا نشد.");
      if (refund.status !== "requested") {
        throw conflict("این بازپرداخت قبلاً پردازش شده است.");
      }
      // قانون چهار چشم؛ در DB هم با CHECK روی approved_by <> requested_by قفل است.
      if (refund.requested_by === actor.id) {
        throw conflict("درخواست‌کننده و تأییدکننده نباید یک نفر باشند؛ ادمین دیگری باید تأیید کند.");
      }
      const paymentResult = await db.query<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [refund.payment_id]);
      const payment = paymentResult.rows[0];
      if (!payment) throw notFound("پرداخت پیدا نشد.");
      const amount = toBigInt(refund.amount_rial);
      const paymentAmount = toBigInt(payment.amount_rial);
      if (amount > paymentAmount) {
        throw conflict("مبلغ بازپرداخت از مبلغ پرداخت بیشتر است.");
      }
      // متد refund رسمی زرین‌پال مبلغ ندارد و فقط بازپرداخت کامل انجام می‌دهد.
      const refundProvider = deps.paymentProviders.forPayment(payment.provider);
      if (refundProvider.code === "zarinpal" && amount !== paymentAmount) {
        throw conflict("بازپرداخت جزئی با درگاه زرین‌پال ممکن نیست؛ این متد فقط بازپرداخت کامل انجام می‌دهد.");
      }

      let gatewayOk = false;
      let gatewayRef: string | null = null;
      try {
        const gatewayResult = await refundProvider.refund({
          authority: payment.authority ?? "",
          amountRial: amount,
        });
        gatewayOk = gatewayResult.ok;
        gatewayRef = gatewayResult.refId ?? null;
      } catch {
        gatewayOk = false;
      }
      if (!gatewayOk) {
        await db.query(
          `UPDATE refunds SET status = 'failed', approved_by = $2, updated_at = now()
           WHERE id = $1 AND status = 'requested'`,
          [refund.id, actor.id],
        );
        await writeAudit(db, {
          actorId: actor.id,
          action: "admin.refund.failed",
          entity: "payment",
          entityId: payment.id,
          diff: { refundId: refund.id, amountRial: amount.toString(), adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
        throw problem({
          status: 502,
          title: "بازپرداخت ناموفق بود",
          detail: "بازپرداخت در درگاه انجام نشد و مبلغی جابه‌جا نشد. وضعیت پرداخت دست‌نخورده ماند؛ بعد از رفع مشکل درگاه دوباره تلاش کنید.",
        });
      }

      const updated = await db.query<RefundRow>(
        `UPDATE refunds SET status = 'done', approved_by = $2, gateway_ref = $3, updated_at = now()
         WHERE id = $1 AND status = 'requested' RETURNING *`,
        [refund.id, actor.id, gatewayRef],
      );
      const row = updated.rows[0];
      if (!row) throw conflict("این بازپرداخت قبلاً پردازش شده است.");

      const isFullRefund = amount === paymentAmount;
      if (isFullRefund) {
        await db.query(`UPDATE payments SET status = 'refunded' WHERE id = $1 AND status = 'verified'`, [payment.id]);
        await db.query(
          `UPDATE orders SET status = 'refunded' WHERE id = $1 AND status IN ('fulfilled', 'paid')`,
          [payment.order_id],
        );
        await db.query(
          `UPDATE subscriptions SET status = 'cancelled' WHERE order_id = $1 AND status = 'active'`,
          [payment.order_id],
        );
      }
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.refund.approve",
        entity: "payment",
        entityId: payment.id,
        diff: {
          refundId: refund.id,
          amountRial: amount.toString(),
          gatewayRef,
          fullRefund: isFullRefund,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toRefund(row));
    },
  );

  // ===== مدیریت پلن‌ها =====
  app.get(
    "/v1/admin/plans",
    { preHandler: [app.authenticate, app.requireAdmin("plans.read")] },
    async (_request, reply) => {
      const result = await db.query<PlanRow>(
        `SELECT * FROM plans ORDER BY price_rial ASC, code ASC, interval ASC`,
      );
      return reply.send(result.rows.map(toAdminPlan));
    },
  );

  app.patch(
    "/v1/admin/plans/:id",
    { preHandler: [app.authenticate, app.requireAdmin("plans.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(PlanPatchSchema, request.body);
      const actor = currentUser(request);
      const beforeResult = await db.query<PlanRow>(`SELECT * FROM plans WHERE id = $1`, [id]);
      const before = beforeResult.rows[0];
      if (!before) throw notFound("پلن پیدا نشد.");

      // تغییر قیمت فقط روی سفارش‌های جدید اثر دارد؛ سفارش‌های قبلی مبلغ ثبت‌شده خودشان را نگه می‌دارند.
      const limits = asRecord(before.limits);
      if (body.titleFa !== undefined) limits.titleFa = body.titleFa;
      if (body.features !== undefined) limits.features = body.features;
      if (body.chatPerDay !== undefined) limits.chatPerDay = body.chatPerDay;
      if (body.quizzesPerDay !== undefined) limits.quizzesPerDay = body.quizzesPerDay;
      if (body.mockExamsPerMonth !== undefined) limits.mockExamsPerMonth = body.mockExamsPerMonth;

      const updated = await db.query<PlanRow>(
        `UPDATE plans SET
           price_rial = COALESCE($2::bigint, price_rial),
           active = COALESCE($3, active),
           limits = $4::jsonb
         WHERE id = $1 RETURNING *`,
        [id, body.priceRial !== undefined ? String(body.priceRial) : null, body.active ?? null, JSON.stringify(limits)],
      );
      const row = updated.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "به‌روزرسانی پلن ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.plan.update",
        entity: "plan",
        entityId: id,
        diff: {
          before: { priceRial: String(before.price_rial), active: before.active ?? true },
          priceRial: body.priceRial ?? null,
          active: body.active ?? null,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toAdminPlan(row));
    },
  );

  // ===== تیم ادمین: فقط owner =====
  app.get(
    "/v1/admin/team",
    { preHandler: [app.authenticate, app.requireAdmin("admins.read")] },
    async (_request, reply) => {
      const result = await db.query<TeamRow>(
        `SELECT am.user_id, am.role, am.totp_enabled, am.created_at, am.revoked_at, u.name, u.phone
         FROM admin_members am JOIN users u ON u.id = am.user_id
         ORDER BY am.created_at ASC, am.user_id ASC`,
      );
      return reply.send(result.rows.map(toTeamMember));
    },
  );

  app.post(
    "/v1/admin/team",
    { preHandler: [app.authenticate, app.requireAdmin("admins.write")] },
    async (request, reply) => {
      const body = parseInput(TeamUpsertSchema, request.body);
      const actor = currentUser(request);
      if (body.userId === actor.id) {
        throw conflict("برای امنیت، تغییر نقش یا عضویت خودتان را ادمین دیگری انجام می‌دهد؛ اینجا ممکن نیست.");
      }
      const userResult = await db.query<{ id: string; name: string | null; phone: string | null }>(
        `SELECT id, name, phone FROM users WHERE id = $1`,
        [body.userId],
      );
      const user = userResult.rows[0];
      if (!user) throw notFound("کاربر پیدا نشد؛ کاربر باید ابتدا با شماره موبایل وارد برنامه شده باشد.");

      const existingResult = await db.query<{ role: string; revoked_at: string | Date | null }>(
        `SELECT role, revoked_at FROM admin_members WHERE user_id = $1`,
        [body.userId],
      );
      const existing = existingResult.rows[0];
      if (existing?.role === "owner" && !existing.revoked_at && body.role !== "owner") {
        const countResult = await db.query<{ total: number | string }>(
          `SELECT count(*)::int AS total FROM admin_members WHERE role = 'owner' AND revoked_at IS NULL`,
        );
        if (Number(countResult.rows[0]?.total ?? 0) <= 1) {
          throw conflict("آخرین مالک را نمی‌توان به نقش دیگری تغییر داد؛ اول یک مالک دیگر تعیین کنید.");
        }
      }

      const inserted = await db.query<TeamRow>(
        `INSERT INTO admin_members (user_id, role, created_by)
         VALUES ($1, $2::admin_role, $3)
         ON CONFLICT (user_id) DO UPDATE SET
           role = EXCLUDED.role,
           revoked_at = NULL,
           created_by = EXCLUDED.created_by
         RETURNING user_id, role, totp_enabled, created_at, revoked_at`,
        [body.userId, body.role, actor.id],
      );
      const row = inserted.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت عضو تیم ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.team.upsert",
        entity: "user",
        entityId: body.userId,
        diff: { role: body.role, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(201).send(toTeamMember({ ...row, name: user.name, phone: user.phone }));
    },
  );

  app.post(
    "/v1/admin/team/:userId/revoke",
    { preHandler: [app.authenticate, app.requireAdmin("admins.write")] },
    async (request, reply) => {
      const { userId } = parseInput(TeamMemberParamsSchema, request.params);
      const actor = currentUser(request);
      if (userId === actor.id) {
        throw conflict("برای امنیت، لغو عضویت خودتان را ادمین دیگری انجام می‌دهد؛ اینجا ممکن نیست.");
      }
      const existingResult = await db.query<{ role: string; revoked_at: string | Date | null }>(
        `SELECT role, revoked_at FROM admin_members WHERE user_id = $1`,
        [userId],
      );
      const existing = existingResult.rows[0];
      if (!existing?.role || existing.revoked_at) {
        throw notFound("عضویت ادمین فعال برای این کاربر پیدا نشد.");
      }
      if (existing.role === "owner") {
        const countResult = await db.query<{ total: number | string }>(
          `SELECT count(*)::int AS total FROM admin_members WHERE role = 'owner' AND revoked_at IS NULL`,
        );
        if (Number(countResult.rows[0]?.total ?? 0) <= 1) {
          throw conflict("آخرین مالک قابل لغو نیست؛ اول مالک دیگری تعیین کنید.");
        }
      }
      const updated = await db.query<{ user_id: string }>(
        `UPDATE admin_members SET revoked_at = now()
         WHERE user_id = $1 AND revoked_at IS NULL RETURNING user_id`,
        [userId],
      );
      if (!updated.rows[0]) throw notFound("عضویت ادمین فعال برای این کاربر پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.team.revoke",
        entity: "user",
        entityId: userId,
        diff: { role: existing.role, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(204).send();
    },
  );

  app.get(
    "/v1/admin/overview",
    { preHandler: [app.authenticate, app.requireAdmin("users.read")] },
    async (_request, reply) => {
      const summary = await db.query<{
        users: number | string;
        new_users_7d: number | string;
        teachers: number | string;
        parents: number | string;
        materials: number | string;
        messages: number | string;
        ai_events_24h: number | string;
        tokens_in_24h: number | string | null;
        tokens_out_24h: number | string | null;
        open_support: number | string;
        pending_role_requests: number | string;
        pending_refunds: number | string;
        pending_orders: number | string;
        failed_materials: number | string;
        revenue_30d: number | string | null;
        revenue_24h: number | string | null;
        revenue_all: number | string | null;
        paid_orders: number | string;
      }>(
        `SELECT
           (SELECT count(*)::int FROM users WHERE deleted_at IS NULL) AS users,
           (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= now() - interval '7 days') AS new_users_7d,
           (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND role = 'teacher') AS teachers,
           (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND role = 'parent') AS parents,
           (SELECT count(*)::int FROM materials) AS materials,
           (SELECT count(*)::int FROM chat_messages) AS messages,
           (SELECT count(*)::int FROM ai_usage WHERE created_at >= now() - interval '24 hours') AS ai_events_24h,
           (SELECT coalesce(sum(tokens_in), 0)::bigint FROM ai_usage WHERE created_at >= now() - interval '24 hours') AS tokens_in_24h,
           (SELECT coalesce(sum(tokens_out), 0)::bigint FROM ai_usage WHERE created_at >= now() - interval '24 hours') AS tokens_out_24h,
           (SELECT count(*)::int FROM support_requests WHERE status = 'open') AS open_support,
           (SELECT count(*)::int FROM role_requests WHERE status = 'pending') AS pending_role_requests,
           (SELECT count(*)::int FROM refunds WHERE status = 'requested') AS pending_refunds,
           (SELECT count(*)::int FROM orders WHERE status IN ('created', 'pending')) AS pending_orders,
           (SELECT count(*)::int FROM materials WHERE status = 'failed') AS failed_materials,
           (SELECT coalesce(sum(total_rial), 0)::bigint FROM orders WHERE paid_at >= now() - interval '30 days') AS revenue_30d,
           (SELECT coalesce(sum(total_rial), 0)::bigint FROM orders WHERE paid_at >= now() - interval '24 hours') AS revenue_24h,
           (SELECT coalesce(sum(total_rial), 0)::bigint FROM orders WHERE paid_at IS NOT NULL) AS revenue_all,
           (SELECT count(*)::int FROM orders WHERE paid_at IS NOT NULL) AS paid_orders`,
      );
      const row = summary.rows[0];
      const series = await db.query<{
        day: string;
        signups: number | string;
        revenue: number | string;
        messages: number | string;
      }>(
        `WITH days AS (
           SELECT generate_series(
             (now() AT TIME ZONE 'Asia/Tehran')::date - 13,
             (now() AT TIME ZONE 'Asia/Tehran')::date,
             interval '1 day'
           )::date AS day
         )
         SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
           (SELECT count(*)::int FROM users u
             WHERE u.deleted_at IS NULL AND (u.created_at AT TIME ZONE 'Asia/Tehran')::date = d.day) AS signups,
           (SELECT coalesce(sum(o.total_rial), 0)::bigint FROM orders o
             WHERE o.paid_at IS NOT NULL AND (o.paid_at AT TIME ZONE 'Asia/Tehran')::date = d.day) AS revenue,
           (SELECT count(*)::int FROM chat_messages cm
             WHERE (cm.created_at AT TIME ZONE 'Asia/Tehran')::date = d.day) AS messages
         FROM days d ORDER BY d.day ASC`,
      );
      const audit = await db.query<{
        id: number | string;
        action: string;
        entity: string | null;
        entity_id: string | null;
        created_at: string | Date;
        actor_name: string | null;
        actor_phone: string | null;
      }>(
        `SELECT al.id, al.action, al.entity, al.entity_id, al.created_at, u.name AS actor_name, u.phone AS actor_phone
           FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_id
          ORDER BY al.created_at DESC, al.id DESC LIMIT 8`,
      );
      const n = (value: number | string | null | undefined): number => {
        const parsed = Number(value ?? 0);
        return Number.isFinite(parsed) ? parsed : 0;
      };
      return reply.send({
        totals: {
          users: n(row?.users),
          newUsers7d: n(row?.new_users_7d),
          teachers: n(row?.teachers),
          parents: n(row?.parents),
          materials: n(row?.materials),
          messages: n(row?.messages),
          aiEvents24h: n(row?.ai_events_24h),
        },
        revenue: {
          last30d: n(row?.revenue_30d),
          last24h: n(row?.revenue_24h),
          allTime: n(row?.revenue_all),
          paidOrders: n(row?.paid_orders),
        },
        tasks: {
          openSupport: n(row?.open_support),
          pendingRoleRequests: n(row?.pending_role_requests),
          pendingRefunds: n(row?.pending_refunds),
          pendingOrders: n(row?.pending_orders),
          failedMaterials: n(row?.failed_materials),
        },
        ai: {
          events24h: n(row?.ai_events_24h),
          tokensIn24h: n(row?.tokens_in_24h),
          tokensOut24h: n(row?.tokens_out_24h),
        },
        series: series.rows.map((entry) => ({
          day: entry.day,
          signups: n(entry.signups),
          revenue: n(entry.revenue),
          messages: n(entry.messages),
        })),
        recentAudit: audit.rows.map((entry) => ({
          id: Number(entry.id),
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entity_id,
          actorName: entry.actor_name,
          actorPhone: maskPhone(entry.actor_phone),
          createdAt: toIso(entry.created_at),
        })),
      });
    },
  );

  app.get(
    "/v1/admin/audit/filters",
    { preHandler: [app.authenticate, app.requireAdmin("audit.read")] },
    async (_request, reply) => {
      const [actions, entities] = await Promise.all([
        db.query<{ action: string; count: number | string }>(
          `SELECT action, count(*)::int AS count FROM audit_logs GROUP BY action ORDER BY count DESC, action ASC`,
        ),
        db.query<{ entity: string; count: number | string }>(
          `SELECT entity, count(*)::int AS count FROM audit_logs
            WHERE entity IS NOT NULL
            GROUP BY entity ORDER BY count DESC, entity ASC`,
        ),
      ]);
      return reply.send({
        actions: actions.rows.map((row) => ({ action: row.action, count: Number(row.count) })),
        entities: entities.rows.map((row) => ({ entity: row.entity, count: Number(row.count) })),
      });
    },
  );

  app.get(
    "/v1/admin/audit",
    { preHandler: [app.authenticate, app.requireAdmin("audit.read")] },
    async (request, reply) => {
      const query = parseInput(AuditQuerySchema, request.query);
      const cursor = decodeCursor(query.cursor);
      const result = await db.query<AuditRow>(
        `SELECT al.*, u.name AS actor_name, u.avatar AS actor_avatar
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.actor_id
          WHERE ($1::uuid IS NULL OR al.actor_id = $1)
            AND ($2::text IS NULL OR al.action = $2)
            AND ($3::text IS NULL OR al.entity = $3)
            AND ($4::text IS NULL
                 OR al.action ILIKE '%' || $4 || '%'
                 OR al.entity ILIKE '%' || $4 || '%'
                 OR al.entity_id ILIKE '%' || $4 || '%'
                 OR al.diff::text ILIKE '%' || $4 || '%'
                 OR u.name ILIKE '%' || $4 || '%')
            AND ($5::timestamptz IS NULL OR (al.created_at, al.id) < ($5::timestamptz, $6::bigint))
          ORDER BY al.created_at DESC, al.id DESC
          LIMIT $7`,
        [
          query.actorId ?? null,
          query.action ?? null,
          query.entity ?? null,
          query.q ?? null,
          cursor?.createdAt ?? null,
          cursor?.id ?? null,
          query.limit,
        ],
      );
      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map((row) => ({
          id: Number(row.id),
          actorId: row.actor_id,
          actorName: row.actor_name,
          actorAvatar: row.actor_avatar,
          action: row.action,
          entity: row.entity,
          entityId: row.entity_id,
          diff: row.diff,
          ip: row.ip,
          createdAt: toIso(row.created_at),
        })),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
      });
    },
  );
}
