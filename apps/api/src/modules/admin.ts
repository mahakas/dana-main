import { AdminRoleSchema } from "@dana/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { isUniqueViolation, type Db } from "../db.js";
import { normalizeTrackingRef } from "../lib/cardTracking.js";
import {
  assertNotLastActiveOwner,
  countActiveOwners,
  lockAdminMember,
  lockAdminOwnerState,
  runInOwnerTx,
} from "../lib/admin-owner-guard.js";
import {
  ADMIN_PERMISSIONS,
  ADMIN_PERMISSION_CATALOG,
  can,
  OWNER_ONLY_PERMISSIONS,
  resolveEffectivePermissions,
  ROLE_PERMISSIONS,
  type AdminPermission,
} from "../lib/admin-permissions.js";
import {
  isRbacDbCatalogEnabled,
  loadMemberCatalogState,
  resolveMemberPermissionsFromDb,
} from "../lib/rbac-catalog.js";
import { clientIp, writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { decodeCursor, encodeCursor } from "../lib/pagination.js";
import { conflict, forbidden, notFound, problem } from "../lib/problem.js";
import type { OrderRow, PaymentRow, PlanRow, UserRow } from "../lib/serialize.js";
import { toBigInt, toIso, toOrder, toPayment, toPlan, toUser } from "../lib/serialize.js";
import { isUnder13For } from "../lib/gamification.js";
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
import { toPaymentCard, type PaymentCardRow } from "./payments.js";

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
  gateway: z.enum(["zarinpal", "zibal", "idpay", "nextpay", "bazaar", "myket", "wallet", "card"]).optional(),
  q: z.string().trim().max(200).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  olderThanMinutes: z.coerce.number().int().min(0).optional(),
  /** فقط پرداخت‌های معلق (created/redirected/callback_received) قدیمی‌تر از این دقیقه‌ها. */
  staleMinutes: z.coerce.number().int().min(1).max(10080).optional(),
});

interface PaymentFilterInput {
  status?: string;
  gateway?: string;
  q?: string;
  from?: Date;
  to?: Date;
  olderThanMinutes?: number;
  staleMinutes?: number;
}

/** شرط‌های مشترک فهرست و خلاصهٔ پرداخت‌ها تا دو کوئری از هم جدا نیفتند. */
function buildPaymentFilters(query: PaymentFilterInput): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  const clauses: string[] = [];
  const push = (value: unknown, build: (index: number) => string) => {
    params.push(value);
    clauses.push(build(params.length));
  };
  if (query.status) push(query.status, (i) => `p.status::text = $${i}`);
  if (query.olderThanMinutes !== undefined) {
    push(query.olderThanMinutes, (i) => `p.created_at < now() - make_interval(mins => $${i})`);
  }
  if (query.gateway) push(query.gateway, (i) => `p.provider::text = $${i}`);
  if (query.q) {
    push(
      query.q,
      (i) => `(p.ref_id ILIKE '%' || $${i} || '%'
               OR p.authority ILIKE '%' || $${i} || '%'
               OR p.card_pan ILIKE '%' || $${i} || '%'
               OR u.phone ILIKE '%' || $${i} || '%'
               OR u.email ILIKE '%' || $${i} || '%'
               OR o.id::text ILIKE '%' || $${i} || '%'
               OR p.id::text ILIKE '%' || $${i} || '%')`,
    );
  }
  if (query.from) push(query.from, (i) => `p.created_at >= $${i}`);
  if (query.to) push(query.to, (i) => `p.created_at < $${i}`);
  if (query.staleMinutes !== undefined) {
    push(
      query.staleMinutes,
      (i) => `(p.status IN ('created', 'redirected', 'callback_received')
               AND p.created_at < now() - make_interval(mins => $${i}))`,
    );
  }
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

const AuditQuerySchema = ListQuerySchema.extend({
  actorId: z.string().uuid().optional(),
  action: z.string().trim().max(100).optional(),
  entity: z.string().trim().max(60).optional(),
  q: z.string().trim().max(200).optional(),
});

const CardNumberField = z
  .string()
  .trim()
  .transform((value) =>
    value
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
      .replace(/[\s-]/g, ""),
  )
  .refine((value) => /^\d{16}$/.test(value), "شماره کارت باید ۱۶ رقم باشد");

const PaymentCardCreateSchema = z.object({
  cardNumber: CardNumberField,
  holderName: z.string().trim().min(2, "نام دارنده کارت حداقل ۲ نویسه است").max(80),
  bankName: z.string().trim().max(80).nullable().optional(),
  iban: z.string().trim().max(40).nullable().optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

const PaymentCardPatchSchema = z
  .object({
    cardNumber: CardNumberField.optional(),
    holderName: z.string().trim().min(2, "نام دارنده کارت حداقل ۲ نویسه است").max(80).optional(),
    bankName: z.string().trim().max(80).nullable().optional(),
    iban: z.string().trim().max(40).nullable().optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "حداقل یکی از فیلدهای کارت لازم است",
  });

function toAdminPaymentCard(row: PaymentCardRow) {
  return {
    ...toPaymentCard(row),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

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

/** ویرایش کامل حساب کاربر از پنل ادمین؛ همه فیلدها اختیاری‌اند و null مقدار را پاک می‌کند. */
const AdminUserPatchSchema = z
  .object({
    name: z.string().trim().min(1, "نام نباید خالی باشد").max(80).optional(),
    phone: z.string().trim().min(3, "شماره معتبر نیست").max(30).optional(),
    email: z.string().email("ایمیل معتبر نیست").max(200).nullable().optional(),
    role: z.enum(["student", "parent", "teacher"]).optional(),
    grade: z.string().trim().max(40).nullable().optional(),
    birthDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ تولد باید کامل باشد (سال-ماه-روز)")
      .refine((value) => {
        const parsed = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
      }, "تاریخ تولد معتبر نیست")
      .nullable()
      .optional(),
    parentEmail: z.string().email("ایمیل والد معتبر نیست").max(200).nullable().optional(),
    avatar: z.enum(["female", "male"], { message: "آواتار معتبر نیست" }).nullable().optional(),
    reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
  })
  .strict()
  .refine(
    (value) =>
      ["name", "phone", "email", "role", "grade", "birthDate", "parentEmail", "avatar"].some(
        (key) => value[key as keyof typeof value] !== undefined,
      ),
    { message: "حداقل یکی از فیلدهای کاربر لازم است" },
  );

const AdminUserReasonSchema = z.object({
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
});

const RoleReviewSchema = z.object({
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
});

const RoleRequestsQuerySchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  q: z.string().trim().max(200).optional(),
});

const FamilyLinksQuerySchema = ListQuerySchema.extend({
  status: z.enum(["active", "revoked"]).optional(),
  q: z.string().trim().max(200).optional(),
});

const FamilyLinkPatchSchema = z.object({
  weeklyDigestEnabled: z.boolean(),
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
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
  q: z.string().trim().max(200).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

/** بازپرداخت + پرداخت و سفارش و کاربر + درخواست‌کننده/تأییدکننده؛ فهرست و خلاصه از همین می‌خوانند. */
const ADMIN_REFUND_FROM = `FROM refunds r
  JOIN payments p ON p.id = r.payment_id
  JOIN orders o ON o.id = p.order_id
  JOIN users u ON u.id = o.user_id
  LEFT JOIN users req ON req.id = r.requested_by
  LEFT JOIN users appr ON appr.id = r.approved_by`;

interface RefundFilterInput {
  status?: string;
  q?: string;
  from?: Date;
  to?: Date;
}

function buildRefundFilters(query: RefundFilterInput): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  const clauses: string[] = [];
  const push = (value: unknown, build: (index: number) => string) => {
    params.push(value);
    clauses.push(build(params.length));
  };
  if (query.status) push(query.status, (i) => `r.status = $${i}`);
  if (query.q) {
    push(
      query.q,
      (i) => `(r.id::text ILIKE '%' || $${i} || '%'
               OR r.payment_id::text ILIKE '%' || $${i} || '%'
               OR r.reason ILIKE '%' || $${i} || '%'
               OR r.gateway_ref ILIKE '%' || $${i} || '%'
               OR u.phone ILIKE '%' || $${i} || '%'
               OR u.email ILIKE '%' || $${i} || '%'
               OR p.ref_id ILIKE '%' || $${i} || '%'
               OR o.id::text ILIKE '%' || $${i} || '%')`,
    );
  }
  if (query.from) push(query.from, (i) => `r.created_at >= $${i}`);
  if (query.to) push(query.to, (i) => `r.created_at < $${i}`);
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

const PlanCodeSchema = z
  .string()
  .trim()
  .min(2, "کد پلن حداقل ۲ نویسه است")
  .max(40, "کد پلن حداکثر ۴۰ نویسه است")
  .regex(/^[a-z0-9][a-z0-9_-]*$/, "کد پلن فقط حروف کوچک لاتین، عدد، خط تیره و زیرخط");

const PlanIntervalSchema = z.enum(["month", "year"], { message: "دورهٔ پلن باید ماهانه یا سالانه باشد" });

const PlanLimitsShape = {
  titleFa: z.string().trim().min(1, "عنوان نباید خالی باشد").max(80).optional(),
  features: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  chatPerDay: z.number().int().min(0).max(1_000_000).optional(),
  quizzesPerDay: z.number().int().min(0).max(1_000_000).optional(),
  mockExamsPerMonth: z.number().int().min(0).max(1_000_000).optional(),
};

const PlanCreateSchema = z.object({
  code: PlanCodeSchema,
  interval: PlanIntervalSchema,
  priceRial: z
    .number({ message: "قیمت باید عدد صحیح باشد" })
    .int("قیمت باید عدد صحیح باشد")
    .min(0, "قیمت نمی‌تواند منفی باشد")
    .max(Number.MAX_SAFE_INTEGER, "قیمت بیش از حد بزرگ است"),
  active: z.boolean().optional(),
  ...PlanLimitsShape,
});

const PlanPatchSchema = z
  .object({
    code: PlanCodeSchema.optional(),
    interval: PlanIntervalSchema.optional(),
    priceRial: z
      .number({ message: "قیمت باید عدد صحیح باشد" })
      .int("قیمت باید عدد صحیح باشد")
      .min(0, "قیمت نمی‌تواند منفی باشد")
      .max(Number.MAX_SAFE_INTEGER, "قیمت بیش از حد بزرگ است")
      .optional(),
    active: z.boolean().optional(),
    ...PlanLimitsShape,
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "حداقل یکی از فیلدهای پلن لازم است",
  });

const OrdersQuerySchema = ListQuerySchema.extend({
  status: z.enum(["created", "pending", "paid", "fulfilled", "failed", "refunded", "expired"]).optional(),
  kind: z.enum(["subscription", "wallet_topup", "addon"]).optional(),
  q: z.string().trim().max(200).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

/** سفارش + کاربر + پلن + آخرین پرداخت مرتبط؛ فهرست و خلاصه از همین استفاده می‌کنند. */
const ADMIN_ORDER_FROM = `FROM orders o
  JOIN users u ON u.id = o.user_id
  LEFT JOIN plans pl ON pl.id = o.plan_id
  LEFT JOIN LATERAL (
    SELECT p.id, p.status, p.provider, p.ref_id, p.authority
      FROM payments p
     WHERE p.order_id = o.id
     ORDER BY p.created_at DESC
     LIMIT 1
  ) pay ON true`;

interface OrderFilterInput {
  status?: string;
  kind?: string;
  q?: string;
  from?: Date;
  to?: Date;
}

function buildOrderFilters(query: OrderFilterInput): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  const clauses: string[] = [];
  const push = (value: unknown, build: (index: number) => string) => {
    params.push(value);
    clauses.push(build(params.length));
  };
  if (query.status) push(query.status, (i) => `o.status::text = $${i}`);
  if (query.kind) push(query.kind, (i) => `o.kind = $${i}`);
  if (query.q) {
    push(
      query.q,
      (i) => `(u.phone ILIKE '%' || $${i} || '%'
               OR u.email ILIKE '%' || $${i} || '%'
               OR o.id::text ILIKE '%' || $${i} || '%'
               OR pl.code::text ILIKE '%' || $${i} || '%'
               OR o.kind ILIKE '%' || $${i} || '%'
               OR pay.ref_id ILIKE '%' || $${i} || '%'
               OR pay.authority ILIKE '%' || $${i} || '%')`,
    );
  }
  if (query.from) push(query.from, (i) => `o.created_at >= $${i}`);
  if (query.to) push(query.to, (i) => `o.created_at < $${i}`);
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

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

const CouponStatusSchema = z.enum(["active", "inactive", "expired", "exhausted"]);

const CouponsQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: CouponStatusSchema.optional(),
  sort: z.enum(["newest", "uses", "expires"]).default("newest"),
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
    description: z.string().trim().max(200, "توضیح حداکثر ۲۰۰ نویسه است").optional(),
    rollout: z
      .record(z.unknown())
      .refine(
        (value) =>
          value.percent === undefined ||
          (typeof value.percent === "number" && value.percent >= 0 && value.percent <= 100),
        "درصد rollout باید بین ۰ تا ۱۰۰ باشد",
      )
      .refine(
        (value) =>
          value.plans === undefined ||
          (Array.isArray(value.plans) && value.plans.every((item) => typeof item === "string")),
        "پلن‌های rollout باید فهرستی از کدها باشند",
      )
      .optional(),
  })
  .refine(
    (value) => value.enabled !== undefined || value.rollout !== undefined || value.description !== undefined,
    {
      message: "حداقل یکی از enabled، rollout یا description لازم است",
    },
  );

interface FlagRow {
  key: string;
  description: string;
  enabled: boolean;
  rollout: unknown;
  updated_by: string | null;
  updated_by_name?: string | null;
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
  updatedByName: string | null;
  updatedAt: string | null;
} {
  return {
    key: row.key,
    description: row.description,
    enabled: row.enabled,
    rollout: row.rollout,
    updatedBy: row.updated_by,
    updatedByName: row.updated_by_name ?? null,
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

interface AdminRefundRow extends RefundRow {
  payment_amount_rial: string | number;
  payment_status: string;
  payment_provider: string;
  payment_ref_id: string | null;
  payment_authority: string | null;
  payment_card_pan: string | null;
  order_id: string;
  user_phone: string | null;
  user_email: string | null;
  requested_by_name: string | null;
  approved_by_name: string | null;
}

function toAdminRefund(row: AdminRefundRow) {
  return {
    ...toRefund(row),
    payment: {
      id: row.payment_id,
      amountRial: Number(toBigInt(row.payment_amount_rial)),
      status: row.payment_status,
      gateway: row.payment_provider,
      refId: row.payment_ref_id ?? null,
      authority: row.payment_authority ?? null,
      cardPan: row.payment_card_pan ?? null,
      orderId: row.order_id,
    },
    userPhone: row.user_phone ?? null,
    userEmail: row.user_email ?? null,
    requestedByName: row.requested_by_name ?? null,
    approvedByName: row.approved_by_name ?? null,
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
  status?: string | null;
  discount_rial?: string | number | null;
  paid_orders?: number | string | null;
}

type CouponStatus = "active" | "inactive" | "expired" | "exhausted";

/** وضعیت مؤثر کد: تمام‌شده و منقضی مهم‌ترند، بعد غیرفعال‌شدن دستی. */
function couponStatus(row: CouponRow): CouponStatus {
  if (row.max_uses !== null && row.used >= row.max_uses) return "exhausted";
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return "expired";
  if (!row.active) return "inactive";
  return "active";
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
    status: row.status === "active" || row.status === "inactive" || row.status === "expired" || row.status === "exhausted"
      ? row.status
      : couponStatus(row),
    remainingUses: row.max_uses === null ? null : Math.max(row.max_uses - row.used, 0),
    discountRial: Number(toBigInt(row.discount_rial)),
    paidOrders: Number(row.paid_orders ?? 0),
  };
}

/** پایهٔ فهرست کوپن‌ها: وضعیت مؤثر + مجموع تخفیف داده‌شده روی سفارش‌های پرداخت‌شده. */
const COUPON_BASE_SQL = `WITH base AS (
  SELECT c.*,
         coalesce(sum(o.discount_rial) FILTER (WHERE o.status IN ('paid', 'fulfilled')), 0)::bigint AS discount_rial,
         count(o.id) FILTER (WHERE o.status IN ('paid', 'fulfilled'))::int AS paid_orders,
         CASE
           WHEN c.max_uses IS NOT NULL AND c.used >= c.max_uses THEN 'exhausted'
           WHEN c.expires_at IS NOT NULL AND c.expires_at <= now() THEN 'expired'
           WHEN NOT c.active THEN 'inactive'
           ELSE 'active'
         END AS status
    FROM coupons c
    LEFT JOIN orders o ON o.coupon_id = c.id
   GROUP BY c.id
)`;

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

/** پلن به‌همراه شمارش مشترکین و درآمد ماهانهٔ تکرارشونده که در فهرست ادمین محاسبه می‌شود. */
interface AdminPlanRow extends PlanRow {
  active_subscribers?: number | string | null;
  total_subscribers?: number | string | null;
  mrr_rial?: string | number | null;
}

/** شکل پلن در پنل ادمین؛ شامل limits و وضعیت فعال که در پاسخ عمومی نیست. */
function toAdminPlan(row: AdminPlanRow) {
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
    activeSubscribers: Number(row.active_subscribers ?? 0),
    totalSubscribers: Number(row.total_subscribers ?? 0),
    mrrRial: Number(toBigInt(row.mrr_rial)),
  };
}

/** فیلدهای قابل ویرایش پلن را در limits نگه می‌داریم؛ پایه برای create خالی و برای patch کپی مقدار قبلی است. */
function planLimitsInput(
  body: {
    titleFa?: string;
    features?: string[];
    chatPerDay?: number;
    quizzesPerDay?: number;
    mockExamsPerMonth?: number;
  },
  base: Record<string, unknown> = {},
): Record<string, unknown> {
  const limits = { ...base };
  if (body.titleFa !== undefined) limits.titleFa = body.titleFa;
  if (body.features !== undefined) limits.features = body.features;
  if (body.chatPerDay !== undefined) limits.chatPerDay = body.chatPerDay;
  if (body.quizzesPerDay !== undefined) limits.quizzesPerDay = body.quizzesPerDay;
  if (body.mockExamsPerMonth !== undefined) limits.mockExamsPerMonth = body.mockExamsPerMonth;
  return limits;
}

interface TeamRow {
  user_id: string;
  role: string;
  totp_enabled?: boolean | null;
  created_at: string | Date;
  revoked_at?: string | Date | null;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
}

function toTeamMember(row: TeamRow) {
  return {
    userId: row.user_id,
    name: row.name ?? null,
    phone: row.phone ?? null,
    email: row.email ?? null,
    role: row.role,
    totpEnabled: row.totp_enabled ?? false,
    active: !row.revoked_at,
    createdAt: toIso(row.created_at),
    revokedAt: toIso(row.revoked_at),
  };
}

export async function registerAdminRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.get("/v1/admin/me", { preHandler: [app.authenticate, app.requireAdmin()] }, async (request, reply) => {
    const user = currentUser(request);
    const role = request.adminRole;
    if (!role) throw notFound("عضویت ادمین پیدا نشد.");
    const permissions = isRbacDbCatalogEnabled()
      ? await resolveMemberPermissionsFromDb(db, user.id, role)
      : ROLE_PERMISSIONS[role];
    return reply.send({
      userId: user.id,
      role,
      // TOTP در MVP ادمین پیاده نشده؛ در فاز بعد اجباری می‌شود (سند ۲۰).
      totpEnabled: false,
      permissions,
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
      items: result.rows.map((row) => toUser(row)),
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
      await runInOwnerTx(db, async (tx) => {
        // WP-B09-OWNER-RACE-01: تعلیق آخرین owner فعال با قفل مشترک B06-01 (72006001) مسدود می‌شود.
        await lockAdminOwnerState(tx);
        await assertNotLastActiveOwner(
          tx,
          id,
          "آخرین مالک فعال را نمی‌توان تعلیق کرد؛ اول مالک دیگری تعیین کنید.",
        );
        const result = await tx.query<{ id: string }>(
          `UPDATE users SET is_suspended = true, updated_at = now()
           WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
          [id],
        );
        if (!result.rows[0]) throw notFound("کاربر پیدا نشد.");
        await writeAudit(tx, {
          actorId: actor.id,
          action: "admin.user.suspend",
          entity: "user",
          entityId: id,
          diff: { kind: body.kind, reason: body.reason, adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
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
      return reply.send(toUser(row));
    },
  );

  app.get(
    "/v1/admin/users/:id",
    { preHandler: [app.authenticate, app.requireAdmin("users.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const result = await db.query<UserRow>(
        `SELECT *, birth_date::text AS birth_date_text FROM users WHERE id = $1 LIMIT 1`,
        [id],
      );
      const row = result.rows[0];
      if (!row) throw notFound("کاربر پیدا نشد.");
      return reply.send(toUser(row, { includePrivate: true }));
    },
  );

  /** ویرایش حساب: فیلدهای پروفایل، تماس و نقش؛ نقش فقط با مجوز users.role. */
  app.patch(
    "/v1/admin/users/:id",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(AdminUserPatchSchema, request.body);
      const actor = currentUser(request);
      const found = await db.query<UserRow>(
        `SELECT *, birth_date::text AS birth_date_text FROM users
          WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [id],
      );
      const target = found.rows[0];
      if (!target) throw notFound("کاربر پیدا نشد.");

      if (body.role !== undefined && body.role !== target.role) {
        if (actor.id === id) throw conflict("نقش خودتان را نمی‌توانید از این مسیر عوض کنید.");
        if (!request.adminRole || !can(request.adminRole, "users.role")) {
          throw forbidden("نقش ادمین شما برای تغییر نقش کاربر مجوز ندارد.");
        }
      }

      const nextBirthDate = body.birthDate !== undefined ? body.birthDate : (target.birth_date_text ?? null);
      const nextBirthYear =
        body.birthDate !== undefined
          ? body.birthDate
            ? Number.parseInt(body.birthDate.slice(0, 4), 10)
            : null
          : (target.birth_year ?? null);
      const nextParentEmail = body.parentEmail !== undefined ? body.parentEmail : (target.parent_email ?? null);
      if (isUnder13For({ birthDate: nextBirthDate, birthYear: nextBirthYear }) && !nextParentEmail) {
        throw problem({
          status: 422,
          title: "درخواست نامعتبر",
          detail: "برای سن زیر ۱۳ سال، ایمیل والد لازم است.",
        });
      }

      const next = {
        name: body.name ?? target.name,
        phone: body.phone ?? target.phone,
        email: body.email !== undefined ? body.email : (target.email ?? null),
        role: body.role ?? target.role,
        grade: body.grade !== undefined ? body.grade : target.grade_level,
        parentEmail: nextParentEmail,
        avatar: body.avatar !== undefined ? body.avatar : (target.avatar ?? null),
      };

      let row: UserRow | undefined;
      try {
        const result = await db.query<UserRow>(
          `UPDATE users SET
             name = $2, phone = $3, email = $4, role = $5, grade_level = $6,
             birth_year = $7, birth_date = $8::date, parent_email = $9, avatar = $10,
             updated_at = now()
           WHERE id = $1 AND deleted_at IS NULL
           RETURNING *, birth_date::text AS birth_date_text`,
          [
            id,
            next.name,
            next.phone,
            next.email,
            next.role,
            next.grade,
            nextBirthYear,
            nextBirthDate,
            next.parentEmail,
            next.avatar,
          ],
        );
        row = result.rows[0];
      } catch (error) {
        if ((error as { code?: string }).code === "23505") {
          throw conflict("این شماره موبایل یا ایمیل قبلاً برای کاربر دیگری ثبت شده است.");
        }
        throw error;
      }
      if (!row) throw notFound("کاربر پیدا نشد.");

      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.user.update",
        entity: "user",
        entityId: id,
        diff: {
          before: {
            name: target.name,
            phone: target.phone,
            email: target.email ?? null,
            role: target.role,
            grade: target.grade_level,
            birthDate: target.birth_date_text ?? null,
            parentEmail: target.parent_email,
            avatar: target.avatar,
          },
          after: {
            name: row.name,
            phone: row.phone,
            email: row.email ?? null,
            role: row.role,
            grade: row.grade_level,
            birthDate: row.birth_date_text ?? null,
            parentEmail: row.parent_email,
            avatar: row.avatar,
          },
          reason: body.reason,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toUser(row, { includePrivate: true }));
    },
  );

  /** حذف نرم: حساب غیرفعال و نشست‌ها بسته می‌شوند و داده برای بازگردانی می‌ماند. */
  app.delete(
    "/v1/admin/users/:id",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(AdminUserReasonSchema, request.body);
      const actor = currentUser(request);
      if (actor.id === id) throw conflict("حساب خودتان را نمی‌توانید از این مسیر حذف کنید.");
      await runInOwnerTx(db, async (tx) => {
        // WP-B09-OWNER-RACE-01: حذف نرم آخرین owner فعال با قفل مشترک B06-01 (72006001) مسدود می‌شود.
        await lockAdminOwnerState(tx);
        await assertNotLastActiveOwner(
          tx,
          id,
          "آخرین مالک فعال قابل حذف نیست؛ اول مالک دیگری تعیین کنید.",
        );
        const result = await tx.query<{ id: string }>(
          `UPDATE users SET deleted_at = now(), is_suspended = true, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
          [id],
        );
        if (!result.rows[0]) throw notFound("کاربر پیدا نشد یا قبلاً حذف شده است.");
        await tx.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
        await writeAudit(tx, {
          actorId: actor.id,
          action: "admin.user.delete",
          entity: "user",
          entityId: id,
          diff: { reason: body.reason, adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
      });
      return reply.code(204).send();
    },
  );

  app.post(
    "/v1/admin/users/:id/restore",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(AdminUserReasonSchema, request.body);
      const actor = currentUser(request);
      const result = await db.query<{ id: string }>(
        `UPDATE users SET deleted_at = NULL, is_suspended = false, updated_at = now()
          WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id`,
        [id],
      );
      if (!result.rows[0]) throw notFound("کاربر حذف‌شده‌ای پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.user.restore",
        entity: "user",
        entityId: id,
        diff: { reason: body.reason, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(204).send();
    },
  );

  app.post(
    "/v1/admin/users/:id/revoke-sessions",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(AdminUserReasonSchema, request.body);
      const actor = currentUser(request);
      const exists = await db.query<{ id: string }>(`SELECT id FROM users WHERE id = $1 LIMIT 1`, [id]);
      if (!exists.rows[0]) throw notFound("کاربر پیدا نشد.");
      const result = await db.query(
        `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
        [id],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.user.revoke_sessions",
        entity: "user",
        entityId: id,
        diff: { count: result.rowCount ?? 0, reason: body.reason, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send({ revoked: result.rowCount ?? 0 });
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
        user_email: string | null;
        user_role: string;
        reviewer_name: string | null;
      }>(
        `SELECT r.id, r.user_id, r.role, r.note, r.status, r.review_note, r.created_at, r.reviewed_at,
                u.name AS user_name, u.phone AS user_phone, u.email AS user_email, u.role AS user_role,
                rv.name AS reviewer_name
           FROM role_requests r
           JOIN users u ON u.id = r.user_id
           LEFT JOIN users rv ON rv.id = r.reviewed_by
          WHERE ($1::text IS NULL OR r.status = $1)
            AND ($2::text IS NULL OR (
              u.name ILIKE '%' || $2 || '%' OR
              u.phone ILIKE '%' || $2 || '%' OR
              u.email::text ILIKE '%' || $2 || '%' OR
              COALESCE(r.note, '') ILIKE '%' || $2 || '%'
            ))
          ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
          LIMIT 200`,
        [query.status ?? null, query.q ?? null],
      );
      const countsResult = await db.query<{ status: string; total: number | string }>(
        `SELECT status, count(*)::int AS total FROM role_requests GROUP BY status`,
      );
      const counts = { pending: 0, approved: 0, rejected: 0 };
      for (const row of countsResult.rows) {
        if (row.status === "pending" || row.status === "approved" || row.status === "rejected") {
          counts[row.status] = Number(row.total) || 0;
        }
      }
      return reply.send({
        items: result.rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          userName: row.user_name,
          userPhone: row.user_phone,
          userEmail: row.user_email,
          userRole: row.user_role,
          role: row.role,
          note: row.note,
          status: row.status,
          reviewNote: row.review_note,
          reviewerName: row.reviewer_name,
          createdAt: toIso(row.created_at),
          reviewedAt: toIso(row.reviewed_at),
        })),
        counts,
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

  /** فهرست لینک‌های خانواده برای کنترل ادمین (فاز ۷)؛ اطلاعات کامل والد/فرزند. */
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
            AND ($2::text IS NULL OR (
              pu.name ILIKE '%' || $2 || '%' OR pu.phone ILIKE '%' || $2 || '%' OR pu.email::text ILIKE '%' || $2 || '%' OR
              cu.name ILIKE '%' || $2 || '%' OR cu.phone ILIKE '%' || $2 || '%' OR cu.email::text ILIKE '%' || $2 || '%'
            ))
            AND ($3::timestamptz IS NULL OR (l.created_at, l.id) < ($3::timestamptz, $4::uuid))
          ORDER BY l.created_at DESC, l.id DESC
          LIMIT $5`,
        [query.status ?? null, query.q ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
      );
      const countsResult = await db.query<{ status: string; total: number | string }>(
        `SELECT status, count(*)::int AS total FROM parent_links GROUP BY status`,
      );
      const counts = { active: 0, revoked: 0 };
      for (const row of countsResult.rows) {
        if (row.status === "active" || row.status === "revoked") counts[row.status] = Number(row.total) || 0;
      }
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
            phone: row.parent_phone,
            email: row.parent_email,
          },
          child: {
            id: row.child_user_id,
            name: row.child_name,
            phone: row.child_phone,
            email: row.child_email,
          },
        })),
        counts,
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
      });
    },
  );

  /** روشن/خاموش کردن خلاصهٔ هفتگی یک لینک خانواده با دلیل و audit. */
  app.patch(
    "/v1/admin/family/links/:id",
    { preHandler: [app.authenticate, app.requireAdmin("users.act")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(FamilyLinkPatchSchema, request.body);
      const actor = currentUser(request);
      const result = await db.query<{
        id: string;
        parent_user_id: string;
        child_user_id: string;
        weekly_digest_enabled: boolean;
      }>(
        `UPDATE parent_links SET weekly_digest_enabled = $2
          WHERE id = $1 AND status = 'active'
          RETURNING id, parent_user_id, child_user_id, weekly_digest_enabled`,
        [id, body.weeklyDigestEnabled],
      );
      const link = result.rows[0];
      if (!link) throw notFound("لینک فعال خانواده پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.family.link_update",
        entity: "parent_link",
        entityId: id,
        diff: {
          parentId: link.parent_user_id,
          childId: link.child_user_id,
          weeklyDigestEnabled: link.weekly_digest_enabled,
          reason: body.reason,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send({ id: link.id, weeklyDigestEnabled: Boolean(link.weekly_digest_enabled) });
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

  // مدیریت کارت‌های کارت‌به‌کارت (چند کارت، فعال/غیرفعال و ترتیب نمایش).
  app.get(
    "/v1/admin/payment-cards",
    { preHandler: [app.authenticate, app.requireAdmin("payments.read")] },
    async (_request, reply) => {
      const result = await db.query<PaymentCardRow>(
        `SELECT * FROM payment_cards ORDER BY active DESC, sort_order ASC, created_at ASC`,
      );
      return reply.send(result.rows.map(toAdminPaymentCard));
    },
  );

  app.post(
    "/v1/admin/payment-cards",
    { preHandler: [app.authenticate, app.requireAdmin("settings.write")] },
    async (request, reply) => {
      const body = parseInput(PaymentCardCreateSchema, request.body);
      const actor = currentUser(request);
      let row: PaymentCardRow | undefined;
      try {
        const result = await db.query<PaymentCardRow>(
          `INSERT INTO payment_cards (card_number, holder_name, bank_name, iban, active, sort_order, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [
            body.cardNumber,
            body.holderName,
            body.bankName ?? null,
            body.iban ?? null,
            body.active ?? true,
            body.sortOrder ?? 0,
            actor.id,
          ],
        );
        row = result.rows[0];
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict("این شماره کارت قبلاً ثبت شده است.");
        throw error;
      }
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت کارت ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.payment_card.create",
        entity: "payment_card",
        entityId: row.id,
        diff: {
          holderName: row.holder_name,
          cardLast4: row.card_number.slice(-4),
          active: row.active,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(201).send(toAdminPaymentCard(row));
    },
  );

  app.patch(
    "/v1/admin/payment-cards/:id",
    { preHandler: [app.authenticate, app.requireAdmin("settings.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(PaymentCardPatchSchema, request.body);
      const actor = currentUser(request);
      const found = await db.query<PaymentCardRow>(`SELECT * FROM payment_cards WHERE id = $1 LIMIT 1`, [id]);
      const current = found.rows[0];
      if (!current) throw notFound("کارت پیدا نشد.");
      let row: PaymentCardRow | undefined;
      try {
        const result = await db.query<PaymentCardRow>(
          `UPDATE payment_cards SET
             card_number = $2, holder_name = $3, bank_name = $4, iban = $5,
             active = $6, sort_order = $7, updated_at = now()
           WHERE id = $1 RETURNING *`,
          [
            id,
            body.cardNumber ?? current.card_number,
            body.holderName ?? current.holder_name,
            body.bankName !== undefined ? body.bankName : current.bank_name,
            body.iban !== undefined ? body.iban : current.iban,
            body.active ?? current.active,
            body.sortOrder ?? current.sort_order,
          ],
        );
        row = result.rows[0];
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict("این شماره کارت قبلاً ثبت شده است.");
        throw error;
      }
      if (!row) throw notFound("کارت پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.payment_card.update",
        entity: "payment_card",
        entityId: id,
        diff: {
          holderName: row.holder_name,
          cardLast4: row.card_number.slice(-4),
          active: row.active,
          sortOrder: row.sort_order,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toAdminPaymentCard(row));
    },
  );

  // غیرفعال‌سازی کارت (حذف نرم) تا سابقه پرداخت‌های ارجاع‌داده به آن حفظ شود.
  app.delete(
    "/v1/admin/payment-cards/:id",
    { preHandler: [app.authenticate, app.requireAdmin("settings.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const result = await db.query<{ id: string }>(
        `UPDATE payment_cards SET active = false, updated_at = now() WHERE id = $1 RETURNING id`,
        [id],
      );
      if (!result.rows[0]) throw notFound("کارت پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.payment_card.deactivate",
        entity: "payment_card",
        entityId: id,
        diff: { adminReason: request.adminReason },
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
      const filters = buildPaymentFilters(query);
      const cursorIndex = filters.params.length + 1;

      const result = await db.query<
        PaymentRow & { user_id: string; phone: string | null; email: string | null }
      >(
        `SELECT p.*, o.user_id, u.phone, u.email
           FROM payments p
           JOIN orders o ON o.id = p.order_id
           JOIN users u ON u.id = o.user_id
           ${filters.where}
           ${filters.where ? "AND" : "WHERE"} ($${cursorIndex}::timestamptz IS NULL
                 OR (p.created_at, p.id) < ($${cursorIndex}::timestamptz, $${cursorIndex + 1}::uuid))
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $${cursorIndex + 2}`,
        [...filters.params, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
      );

      const summaryResult = await db.query<Record<string, number | string>>(
        `SELECT count(*)::int AS total_count,
                coalesce(sum(p.amount_rial), 0)::bigint AS total_amount,
                count(*) FILTER (WHERE p.status = 'verified')::int AS verified_count,
                coalesce(sum(p.amount_rial) FILTER (WHERE p.status = 'verified'), 0)::bigint AS verified_amount,
                count(*) FILTER (WHERE p.status IN ('created', 'redirected', 'callback_received'))::int AS pending_count,
                coalesce(sum(p.amount_rial) FILTER (WHERE p.status IN ('created', 'redirected', 'callback_received')), 0)::bigint AS pending_amount,
                count(*) FILTER (WHERE p.status IN ('failed', 'expired'))::int AS failed_count,
                coalesce(sum(p.amount_rial) FILTER (WHERE p.status = 'refunded'), 0)::bigint AS refunded_amount,
                count(*) FILTER (WHERE p.status = 'created')::int AS created_count,
                count(*) FILTER (WHERE p.status = 'redirected')::int AS redirected_count,
                count(*) FILTER (WHERE p.status = 'callback_received')::int AS callback_count,
                count(*) FILTER (WHERE p.status = 'failed')::int AS failed_status_count,
                count(*) FILTER (WHERE p.status = 'expired')::int AS expired_count,
                count(*) FILTER (WHERE p.status = 'refunded')::int AS refunded_count
           FROM payments p
           JOIN orders o ON o.id = p.order_id
           JOIN users u ON u.id = o.user_id
           ${filters.where}`,
        filters.params,
      );
      const summaryRow = summaryResult.rows[0] ?? {};
      const num = (key: string): number => Number(summaryRow[key] ?? 0);

      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map((row) => ({
          ...toPayment(row),
          userId: row.user_id,
          phone: row.phone ?? null,
          email: row.email ?? null,
          cardPan: row.card_pan ?? null,
        })),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
        summary: {
          totalCount: num("total_count"),
          totalAmountRial: num("total_amount"),
          verifiedCount: num("verified_count"),
          verifiedAmountRial: num("verified_amount"),
          pendingCount: num("pending_count"),
          pendingAmountRial: num("pending_amount"),
          failedCount: num("failed_count"),
          refundedAmountRial: num("refunded_amount"),
          statusCounts: {
            created: num("created_count"),
            redirected: num("redirected_count"),
            callback_received: num("callback_count"),
            verified: num("verified_count"),
            failed: num("failed_status_count"),
            expired: num("expired_count"),
            refunded: num("refunded_count"),
          },
        },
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
      if (payment.provider === "card") {
        const status =
          payment.status === "verified" ? "paid" : ["failed", "expired"].includes(payment.status) ? "failed" : "pending";
        return reply.send({ ...toPayment(payment), gatewayStatus: status });
      }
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
      // کارت‌به‌کارت دستی: ادمین پس از بررسی گردش حساب، واریز را تأیید می‌کند.
      if (payment.provider === "card") {
        if (!payment.receipt_ref && !payment.receipt_submitted_at && payment.status !== "callback_received") {
          throw conflict("کاربر هنوز مشخصات واریز کارت‌به‌کارت را ثبت نکرده است؛ تأیید ممکن نیست.");
        }
        const normalizedRef = payment.receipt_ref ? normalizeTrackingRef(payment.receipt_ref) : "";
        if (normalizedRef) {
          // یک شماره پیگیری نباید دو پرداخت تأییدشده (حتی برای دو حساب) داشته باشد.
          const duplicate = await db.query<{ id: string }>(
            `SELECT id FROM payments WHERE id <> $1 AND provider = 'card' AND status = 'verified'
               AND receipt_ref IS NOT NULL
               AND upper(regexp_replace(translate(receipt_ref, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^A-Za-z0-9]', '', 'g')) = $2
             LIMIT 1`,
            [payment.id, normalizedRef],
          );
          if (duplicate.rows[0]) {
            throw conflict(
              "این شماره پیگیری قبلاً برای پرداخت تأییدشدهٔ دیگری استفاده شده است؛ تأیید ممکن نیست.",
            );
          }
        }
        const refId = payment.receipt_ref ?? `CARD-${payment.id.slice(0, 8).toUpperCase()}`;
        const maskedCard = payment.payer_card_last4 ? `****${payment.payer_card_last4}` : null;
        await db.query(
          `UPDATE payments SET status = 'verified', ref_id = COALESCE(ref_id, $2),
             card_pan = COALESCE(card_pan, $3), verified_at = now()
           WHERE id = $1 AND status <> 'verified'`,
          [payment.id, refId, maskedCard],
        );
        const orderResult = await db.query<OrderRow>(`SELECT * FROM orders WHERE id = $1`, [payment.order_id]);
        const order = orderResult.rows[0];
        if (order) await fulfillOrder(db, order, payment.provider);
        await writeAudit(db, {
          actorId: actor.id,
          action: "admin.payment.card_verify",
          entity: "payment",
          entityId: payment.id,
          diff: { receiptRef: payment.receipt_ref ?? null, adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
        return reply.send(
          toPayment({
            ...payment,
            status: "verified",
            ref_id: payment.ref_id ?? refId,
            card_pan: payment.card_pan ?? maskedCard,
            verified_at: new Date().toISOString(),
          }),
        );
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

  // رد پرداخت معلق (مثلاً واریز کارت‌به‌کارت تأییدنشده) با ثبت دلیل در audit.
  app.post(
    "/v1/admin/payments/:id/reject",
    { preHandler: [app.authenticate, app.requireAdmin("payments.verify")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const result = await db.query<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [id]);
      const payment = result.rows[0];
      if (!payment) throw notFound("پرداخت پیدا نشد.");
      if (payment.status === "verified") {
        throw conflict("پرداخت تأییدشده را نمی‌توان رد کرد؛ برای برگشت وجه درخواست بازپرداخت ثبت کنید.");
      }
      if (payment.status === "failed") return reply.send(toPayment(payment));
      if (payment.status === "refunded") throw conflict("این پرداخت بازپرداخت شده است.");
      const updated = await db.query<PaymentRow>(
        `UPDATE payments SET status = 'failed' WHERE id = $1 RETURNING *`,
        [payment.id],
      );
      await db.query(
        `UPDATE orders SET status = 'failed' WHERE id = $1 AND status IN ('created', 'pending')`,
        [payment.order_id],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.payment.reject",
        entity: "payment",
        entityId: payment.id,
        diff: { previousStatus: payment.status, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toPayment(updated.rows[0] ?? { ...payment, status: "failed" }));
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
      const filters = buildOrderFilters(query);
      const cursorIndex = filters.params.length + 1;

      const result = await db.query<
        OrderRow & {
          phone: string | null;
          email: string | null;
          plan_code: string | null;
          plan_interval: string | null;
          payment_id: string | null;
          payment_status: string | null;
          payment_provider: string | null;
          payment_ref_id: string | null;
        }
      >(
        `SELECT o.*, u.phone, u.email,
                pl.code::text AS plan_code, pl.interval AS plan_interval,
                pay.id AS payment_id, pay.status::text AS payment_status,
                pay.provider::text AS payment_provider, pay.ref_id AS payment_ref_id
         ${ADMIN_ORDER_FROM}
         ${filters.where}
         ${filters.where ? "AND" : "WHERE"} ($${cursorIndex}::timestamptz IS NULL
               OR (o.created_at, o.id) < ($${cursorIndex}::timestamptz, $${cursorIndex + 1}::uuid))
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT $${cursorIndex + 2}`,
        [...filters.params, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
      );

      const summaryResult = await db.query<Record<string, number | string>>(
        `SELECT count(*)::int AS total_count,
                coalesce(sum(o.total_rial), 0)::bigint AS total_amount,
                count(*) FILTER (WHERE o.status IN ('paid', 'fulfilled'))::int AS paid_count,
                coalesce(sum(o.total_rial) FILTER (WHERE o.status IN ('paid', 'fulfilled')), 0)::bigint AS paid_amount,
                count(*) FILTER (WHERE o.status IN ('created', 'pending'))::int AS pending_count,
                count(*) FILTER (WHERE o.status IN ('failed', 'expired'))::int AS failed_count,
                count(*) FILTER (WHERE o.status = 'refunded')::int AS refunded_count,
                count(*) FILTER (WHERE o.status = 'created')::int AS created_count,
                count(*) FILTER (WHERE o.status = 'pending')::int AS pending_status_count,
                count(*) FILTER (WHERE o.status = 'paid')::int AS paid_status_count,
                count(*) FILTER (WHERE o.status = 'fulfilled')::int AS fulfilled_count,
                count(*) FILTER (WHERE o.status = 'failed')::int AS failed_status_count,
                count(*) FILTER (WHERE o.status = 'refunded')::int AS refunded_status_count,
                count(*) FILTER (WHERE o.status = 'expired')::int AS expired_count
           ${ADMIN_ORDER_FROM}
           ${filters.where}`,
        filters.params,
      );
      const summaryRow = summaryResult.rows[0] ?? {};
      const num = (key: string): number => Number(summaryRow[key] ?? 0);

      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map((row) => ({
          ...toOrder(row),
          phone: row.phone ?? null,
          email: row.email ?? null,
          planCode: row.plan_code ?? null,
          planInterval: row.plan_interval ?? null,
          payment: row.payment_id
            ? {
                id: row.payment_id,
                status: row.payment_status,
                gateway: row.payment_provider,
                refId: row.payment_ref_id,
              }
            : null,
        })),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
        summary: {
          totalCount: num("total_count"),
          totalAmountRial: num("total_amount"),
          paidCount: num("paid_count"),
          paidAmountRial: num("paid_amount"),
          pendingCount: num("pending_count"),
          failedCount: num("failed_count"),
          refundedCount: num("refunded_count"),
          statusCounts: {
            created: num("created_count"),
            pending: num("pending_status_count"),
            paid: num("paid_status_count"),
            fulfilled: num("fulfilled_count"),
            failed: num("failed_status_count"),
            refunded: num("refunded_status_count"),
            expired: num("expired_count"),
          },
        },
      });
    },
  );

  app.get(
    "/v1/admin/coupons",
    { preHandler: [app.authenticate, app.requireAdmin("coupons.read")] },
    async (request, reply) => {
      const query = parseInput(CouponsQuerySchema, request.query);
      const listResult = await db.query<CouponRow>(
        `${COUPON_BASE_SQL}
         SELECT * FROM base
          WHERE ($1::text IS NULL OR code ILIKE '%' || $1 || '%')
            AND ($2::text IS NULL OR status = $2)
          ORDER BY CASE WHEN $3 = 'uses' THEN used END DESC NULLS LAST,
                   CASE WHEN $3 = 'expires' THEN expires_at END ASC NULLS LAST,
                   created_at DESC
          LIMIT 200`,
        [query.q ?? null, query.status ?? null, query.sort],
      );
      const summaryResult = await db.query<Record<string, number | string>>(
        `${COUPON_BASE_SQL}
         SELECT count(*)::int AS total_count,
                count(*) FILTER (WHERE status = 'active')::int AS active_count,
                count(*) FILTER (WHERE status = 'inactive')::int AS inactive_count,
                count(*) FILTER (WHERE status = 'expired')::int AS expired_count,
                count(*) FILTER (WHERE status = 'exhausted')::int AS exhausted_count,
                coalesce(sum(used), 0)::int AS total_uses,
                coalesce(sum(discount_rial), 0)::bigint AS discount_total_rial
           FROM base
          WHERE ($1::text IS NULL OR code ILIKE '%' || $1 || '%')`,
        [query.q ?? null],
      );
      const summaryRow = summaryResult.rows[0] ?? {};
      const num = (key: string): number => Number(summaryRow[key] ?? 0);
      return reply.send({
        items: listResult.rows.map(toCoupon),
        summary: {
          totalCount: num("total_count"),
          totalUses: num("total_uses"),
          discountTotalRial: num("discount_total_rial"),
          statusCounts: {
            active: num("active_count"),
            inactive: num("inactive_count"),
            expired: num("expired_count"),
            exhausted: num("exhausted_count"),
          },
        },
      });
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
        diff: {
          code: row.code,
          percent: row.percent,
          maxUses: row.max_uses,
          expiresAt: toIso(row.expires_at),
          adminReason: request.adminReason,
        },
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
      if (body.maxUses !== undefined && body.maxUses !== null && body.maxUses < before.used) {
        throw conflict("سقف استفاده نمی‌تواند کمتر از تعداد مصرف‌شده باشد.");
      }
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
          before: {
            percent: before.percent,
            maxUses: before.max_uses,
            expiresAt: toIso(before.expires_at),
            active: before.active,
          },
          after: {
            percent: body.percent ?? null,
            maxUses: body.maxUses !== undefined ? body.maxUses : undefined,
            expiresAt: body.expiresAt !== undefined ? body.expiresAt : undefined,
            active: body.active ?? null,
          },
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send(toCoupon(row));
    },
  );

  app.get("/v1/admin/flags", { preHandler: [app.authenticate, app.requireAdmin("flags.read")] }, async (_request, reply) => {
    const result = await db.query<FlagRow>(
      `SELECT f.*, u.name AS updated_by_name
         FROM feature_flags f
         LEFT JOIN users u ON u.id = f.updated_by
        ORDER BY f.key ASC`,
    );
    return reply.send(result.rows.map(toFlag));
  });

  app.get(
    "/v1/admin/flags/:key",
    { preHandler: [app.authenticate, app.requireAdmin("flags.read")] },
    async (request, reply) => {
      const { key } = parseInput(KeyParamsSchema, request.params);
      const result = await db.query<FlagRow>(
        `SELECT f.*, u.name AS updated_by_name
           FROM feature_flags f
           LEFT JOIN users u ON u.id = f.updated_by
          WHERE f.key = $1`,
        [key],
      );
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
      const beforeResult = await db.query<FlagRow>(`SELECT * FROM feature_flags WHERE key = $1`, [key]);
      const before = beforeResult.rows[0] ?? null;
      const result = await db.query<FlagRow>(
        `INSERT INTO feature_flags (key, description, enabled, rollout, updated_by, updated_at)
         VALUES ($1, COALESCE($2, ''), COALESCE($3, false), COALESCE($4::jsonb, '{}'::jsonb), $5, now())
         ON CONFLICT (key) DO UPDATE SET
           description = COALESCE($2, feature_flags.description),
           enabled = COALESCE($3, feature_flags.enabled),
           rollout = COALESCE($4::jsonb, feature_flags.rollout),
           updated_by = $5,
           updated_at = now()
         RETURNING *`,
        [
          key,
          body.description ?? null,
          body.enabled ?? null,
          body.rollout !== undefined ? JSON.stringify(body.rollout) : null,
          actor.id,
        ],
      );
      const row = result.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "به‌روزرسانی flag ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.flag.update",
        entity: "feature_flag",
        entityId: key,
        diff: {
          before: before
            ? {
                description: before.description,
                enabled: before.enabled,
                rollout: before.rollout,
              }
            : null,
          after: {
            description: body.description ?? null,
            enabled: body.enabled ?? null,
            rollout: body.rollout ?? null,
          },
          adminReason: request.adminReason,
        },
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
          group: item.group,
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
      // حداقل یکی از روش‌های ورود باید فعال بماند تا کاربران قفل نشوند.
      if (
        body.value === false &&
        (key === "auth_sms_enabled" || key === "auth_email_enabled")
      ) {
        const otherKey = key === "auth_sms_enabled" ? "auth_email_enabled" : "auth_sms_enabled";
        if (!(await readSettingValue(db, otherKey))) {
          throw problem({
            status: 422,
            title: "درخواست نامعتبر",
            detail: "حداقل یکی از روش‌های ورود (پیامکی یا ایمیل) باید فعال بماند.",
          });
        }
      }
      const actor = currentUser(request);
      // مقدار قبلی برای diff در audit؛ اگر خواندن ممکن نباشد پیش‌فرض رجیستری ثبت می‌شود.
      let beforeValue: boolean | number | string = definition.defaultValue;
      try {
        const beforeRow = await db.query<{ value: unknown }>(
          `SELECT value FROM app_settings WHERE key = $1`,
          [key],
        );
        if (isValidSettingValue(definition, beforeRow.rows[0]?.value)) {
          beforeValue = beforeRow.rows[0]?.value as boolean | number | string;
        }
      } catch {
        beforeValue = definition.defaultValue;
      }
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
        diff: { before: beforeValue, after: body.value, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.send({
        key: row.key,
        group: definition.group,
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
      const filters = buildRefundFilters(query);
      const cursorIndex = filters.params.length + 1;

      const result = await db.query<AdminRefundRow>(
        `SELECT r.*,
                p.amount_rial AS payment_amount_rial, p.status::text AS payment_status,
                p.provider::text AS payment_provider, p.ref_id AS payment_ref_id,
                p.authority AS payment_authority, p.card_pan AS payment_card_pan,
                o.id AS order_id, u.phone AS user_phone, u.email AS user_email,
                req.name AS requested_by_name, appr.name AS approved_by_name
         ${ADMIN_REFUND_FROM}
         ${filters.where}
         ${filters.where ? "AND" : "WHERE"} ($${cursorIndex}::timestamptz IS NULL
               OR (r.created_at, r.id) < ($${cursorIndex}::timestamptz, $${cursorIndex + 1}::uuid))
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $${cursorIndex + 2}`,
        [...filters.params, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
      );

      const summaryResult = await db.query<Record<string, number | string>>(
        `SELECT count(*)::int AS total_count,
                count(*) FILTER (WHERE r.status = 'requested')::int AS requested_count,
                coalesce(sum(r.amount_rial) FILTER (WHERE r.status = 'requested'), 0)::bigint AS requested_amount,
                count(*) FILTER (WHERE r.status = 'done')::int AS done_count,
                coalesce(sum(r.amount_rial) FILTER (WHERE r.status = 'done'), 0)::bigint AS done_amount,
                count(*) FILTER (WHERE r.status = 'failed')::int AS failed_count,
                count(*) FILTER (WHERE r.status = 'rejected')::int AS rejected_count,
                count(*) FILTER (WHERE r.status = 'approved')::int AS approved_count,
                count(*) FILTER (WHERE r.status = 'sent')::int AS sent_count
           ${ADMIN_REFUND_FROM}
           ${filters.where}`,
        filters.params,
      );
      const summaryRow = summaryResult.rows[0] ?? {};
      const num = (key: string): number => Number(summaryRow[key] ?? 0);

      const last = result.rows[result.rows.length - 1];
      return reply.send({
        items: result.rows.map(toAdminRefund),
        nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
        summary: {
          totalCount: num("total_count"),
          requestedCount: num("requested_count"),
          requestedAmountRial: num("requested_amount"),
          doneCount: num("done_count"),
          doneAmountRial: num("done_amount"),
          failedCount: num("failed_count"),
          rejectedCount: num("rejected_count"),
          statusCounts: {
            requested: num("requested_count"),
            approved: num("approved_count"),
            sent: num("sent_count"),
            done: num("done_count"),
            failed: num("failed_count"),
            rejected: num("rejected_count"),
          },
        },
      });
    },
  );

  app.post(
    "/v1/admin/refunds",
    { preHandler: [app.authenticate, app.requireAdmin("payments.refund")] },
    async (request, reply) => {
      const body = parseInput(RefundCreateSchema, request.body);
      const actor = currentUser(request);
      const amount = BigInt(body.amountRial);
      const createRefund = async (tx: Db): Promise<RefundRow> => {
        const paymentResult = await tx.query<PaymentRow>(
          `SELECT * FROM payments WHERE id = $1 FOR UPDATE`,
          [body.paymentId],
        );
        const payment = paymentResult.rows[0];
        if (!payment) throw notFound("پرداخت پیدا نشد.");
        if (payment.status !== "verified") {
          throw conflict("فقط پرداخت تأییدشده قابل بازپرداخت است.");
        }
        const reservedResult = await tx.query<{ total: string | number | null }>(
          `SELECT COALESCE(SUM(amount_rial), 0)::text AS total FROM refunds
           WHERE payment_id = $1 AND status IN ('requested', 'approved', 'sent', 'done')`,
          [body.paymentId],
        );
        const reserved = toBigInt(reservedResult.rows[0]?.total ?? 0);
        if (amount > toBigInt(payment.amount_rial) - reserved) {
          throw conflict("مبلغ بازپرداخت از مبلغ باقی‌مانده پرداخت بیشتر است.");
        }
        const inserted = await tx.query<RefundRow>(
          `INSERT INTO refunds (payment_id, amount_rial, reason, status, requested_by)
           VALUES ($1, $2, $3, 'requested', $4) RETURNING *`,
          [body.paymentId, amount.toString(), body.reason, actor.id],
        );
        const row = inserted.rows[0];
        if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت درخواست بازپرداخت ناموفق بود." });
        return row;
      };
      const row = db.transaction ? await db.transaction(createRefund) : await createRefund(db);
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

      // claim اتمیک پیش از فراخوانی درگاه تا درخواست‌های هم‌زمان فقط یک‌بار درگاه را صدا بزنند.
      const claimed = await db.query<RefundRow>(
        `UPDATE refunds SET status = 'sent', approved_by = $2, updated_at = now()
         WHERE id = $1 AND status = 'requested' AND requested_by <> $2 RETURNING *`,
        [refund.id, actor.id],
      );
      if (!claimed.rows[0]) {
        throw conflict("این بازپرداخت قبلاً پردازش شده یا در حال ارسال است.");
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
           WHERE id = $1 AND status = 'sent'`,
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
         WHERE id = $1 AND status = 'sent' RETURNING *`,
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

  // رد درخواست بازپرداخت: پولی جابه‌جا نمی‌شود، پس قانون چهار چشم لازم نیست؛ فقط audit ثبت می‌شود.
  app.post(
    "/v1/admin/refunds/:id/reject",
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
      const updated = await db.query<RefundRow>(
        `UPDATE refunds SET status = 'rejected', updated_at = now()
         WHERE id = $1 AND status = 'requested' RETURNING *`,
        [refund.id],
      );
      const row = updated.rows[0];
      if (!row) throw conflict("این بازپرداخت قبلاً پردازش شده است.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.refund.reject",
        entity: "payment",
        entityId: refund.payment_id,
        diff: {
          refundId: refund.id,
          amountRial: String(refund.amount_rial),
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
      // شمارش مشترکین فعال و MRR هر پلن: پلن سالانه به معادل ماهانه تقسیم می‌شود.
      const result = await db.query<AdminPlanRow>(
        `SELECT p.*,
                count(s.id) FILTER (WHERE s.status = 'active' AND s.ends_at > now())::int AS active_subscribers,
                count(s.id)::int AS total_subscribers,
                coalesce(
                  sum(CASE WHEN p.interval = 'year' THEN p.price_rial / 12 ELSE p.price_rial END)
                    FILTER (WHERE s.status = 'active' AND s.ends_at > now()),
                  0
                )::bigint AS mrr_rial
           FROM plans p
           LEFT JOIN subscriptions s ON s.plan_id = p.id
          GROUP BY p.id
          ORDER BY p.price_rial ASC, p.code ASC, p.interval ASC`,
      );
      return reply.send(result.rows.map(toAdminPlan));
    },
  );

  app.post(
    "/v1/admin/plans",
    { preHandler: [app.authenticate, app.requireAdmin("plans.write")] },
    async (request, reply) => {
      const body = parseInput(PlanCreateSchema, request.body);
      const actor = currentUser(request);
      const limits = planLimitsInput(body);
      let inserted;
      try {
        inserted = await db.query<PlanRow>(
          `INSERT INTO plans (code, interval, price_rial, limits, active)
           VALUES ($1, $2, $3::bigint, $4::jsonb, $5)
           RETURNING *`,
          [body.code, body.interval, String(body.priceRial), JSON.stringify(limits), body.active ?? true],
        );
      } catch (createError) {
        if ((createError as { code?: string }).code === "23505") {
          throw conflict("پلنی با این کد و دوره از قبل وجود دارد؛ کد یا دوره را عوض کنید.");
        }
        throw createError;
      }
      const row = inserted.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ساخت پلن ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.plan.create",
        entity: "plan",
        entityId: row.id,
        diff: {
          code: row.code,
          interval: row.interval,
          priceRial: String(row.price_rial),
          active: row.active ?? true,
          limits,
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return reply.code(201).send(toAdminPlan(row));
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
      // کپی می‌کنیم تا تغییرات روی شیء before اثر نگذارد و diff واقعی در audit بماند.
      const limits = planLimitsInput(body, asRecord(before.limits));

      let updated;
      try {
        updated = await db.query<PlanRow>(
          `UPDATE plans SET
             code = COALESCE($2, code),
             interval = COALESCE($3, interval),
             price_rial = COALESCE($4::bigint, price_rial),
             active = COALESCE($5, active),
             limits = $6::jsonb
           WHERE id = $1 RETURNING *`,
          [
            id,
            body.code ?? null,
            body.interval ?? null,
            body.priceRial !== undefined ? String(body.priceRial) : null,
            body.active ?? null,
            JSON.stringify(limits),
          ],
        );
      } catch (updateError) {
        if ((updateError as { code?: string }).code === "23505") {
          throw conflict("پلنی با این کد و دوره از قبل وجود دارد؛ کد یا دوره را عوض کنید.");
        }
        throw updateError;
      }
      const row = updated.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "به‌روزرسانی پلن ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.plan.update",
        entity: "plan",
        entityId: id,
        diff: {
          before: {
            code: before.code,
            interval: before.interval,
            priceRial: String(before.price_rial),
            active: before.active ?? true,
            limits: asRecord(before.limits),
          },
          after: {
            code: row.code,
            interval: row.interval,
            priceRial: String(row.price_rial),
            active: row.active ?? true,
            limits,
          },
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
        `SELECT am.user_id, am.role, am.totp_enabled, am.created_at, am.revoked_at, u.name, u.phone, u.email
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
      const userResult = await db.query<{ id: string; name: string | null; phone: string | null; email: string | null }>(
        `SELECT id, name, phone, email FROM users WHERE id = $1 AND deleted_at IS NULL`,
        [body.userId],
      );
      const user = userResult.rows[0];
      if (!user) throw notFound("کاربر پیدا نشد؛ کاربر باید ابتدا با شماره موبایل وارد برنامه شده باشد.");

      const row = await runInOwnerTx(db, async (tx) => {
        // B06-01 / WP-B09-OWNER-RACE-01: سریال‌سازی تمام تغییرات تیم ادمین در تراکنش با قفل مشترک 72006001.
        await lockAdminOwnerState(tx);

        const existing = await lockAdminMember(tx, body.userId);
        if (existing?.role === "owner" && !existing.revoked_at && body.role !== "owner") {
          const activeOwners = await countActiveOwners(tx);
          if (activeOwners <= 1) {
            throw conflict("آخرین مالک را نمی‌توان به نقش دیگری تغییر داد؛ اول یک مالک دیگر تعیین کنید.");
          }
        }

        const inserted = await tx.query<TeamRow>(
          `INSERT INTO admin_members (user_id, role, created_by)
           VALUES ($1, $2::admin_role, $3)
           ON CONFLICT (user_id) DO UPDATE SET
             role = EXCLUDED.role,
             revoked_at = NULL,
             created_by = EXCLUDED.created_by
           RETURNING user_id, role, totp_enabled, created_at, revoked_at`,
          [body.userId, body.role, actor.id],
        );
        const saved = inserted.rows[0];
        if (!saved) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت عضو تیم ناموفق بود." });
        await writeAudit(tx, {
          actorId: actor.id,
          action: "admin.team.upsert",
          entity: "user",
          entityId: body.userId,
          diff: { role: body.role, adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
        return saved;
      });
      return reply.code(201).send(toTeamMember({ ...row, name: user.name, phone: user.phone, email: user.email }));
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

      await runInOwnerTx(db, async (tx) => {
        // B06-01 / WP-B09-OWNER-RACE-01: قفل اتمیک تراکنشی مشترک 72006001 برای جلوگیری از لغو هم‌زمان آخرین owner فعال.
        await lockAdminOwnerState(tx);

        const existing = await lockAdminMember(tx, userId);
        if (!existing?.role || existing.revoked_at) {
          throw notFound("عضویت ادمین فعال برای این کاربر پیدا نشد.");
        }
        if (existing.role === "owner") {
          const activeOwners = await countActiveOwners(tx);
          if (activeOwners <= 1) {
            throw conflict("آخرین مالک قابل لغو نیست؛ اول مالک دیگری تعیین کنید.");
          }
        }
        const updated = await tx.query<{ user_id: string }>(
          `UPDATE admin_members SET revoked_at = now()
           WHERE user_id = $1 AND revoked_at IS NULL RETURNING user_id`,
          [userId],
        );
        if (!updated.rows[0]) throw notFound("عضویت ادمین فعال برای این کاربر پیدا نشد.");
        await writeAudit(tx, {
          actorId: actor.id,
          action: "admin.team.revoke",
          entity: "user",
          entityId: userId,
          diff: { role: existing.role, adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
      });
      return reply.code(204).send();
    },
  );

  // ===== RBAC-01 Phase 3: کاتالوگ مجوزها و override (فقط owner) =====
  // نکته: تا فعال‌سازی Enforcement در فاز ۴، این جداول فقط برای Shadow و پیش‌نمایش هستند.
  const RoleParamSchema = z.object({ role: AdminRoleSchema });
  const RolePermissionsUpdateSchema = z.object({
    permissions: z.array(z.enum(ADMIN_PERMISSIONS)).max(ADMIN_PERMISSIONS.length),
  });
  const OverrideUpsertSchema = z.object({
    permissionKey: z.enum(ADMIN_PERMISSIONS),
    effect: z.enum(["allow", "deny"]),
    reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(500),
    expiresAt: z.string().datetime().nullable().optional(),
  });
  const OverrideDeleteParamsSchema = z.object({
    userId: z.string().uuid("شناسه کاربر معتبر نیست"),
    permissionKey: z.enum(ADMIN_PERMISSIONS),
  });

  app.get(
    "/v1/admin/permissions/catalog",
    { preHandler: [app.authenticate, app.requireAdmin("admins.read")] },
    async (_request, reply) => {
      const roleRows = await db.query<{ role: string; permission_key: string }>(
        `SELECT role::text AS role, permission_key FROM admin_role_permissions WHERE enabled = true ORDER BY role, permission_key`,
      );
      const roleMap: Record<string, string[]> = {};
      for (const row of roleRows.rows) {
        if (!roleMap[row.role]) roleMap[row.role] = [];
        roleMap[row.role]!.push(row.permission_key);
      }
      return reply.send({
        enforcementEnabled: isRbacDbCatalogEnabled(),
        catalog: ADMIN_PERMISSION_CATALOG,
        rolePermissions: roleMap,
      });
    },
  );

  app.put(
    "/v1/admin/permissions/roles/:role",
    { preHandler: [app.authenticate, app.requireAdmin("admins.write")] },
    async (request, reply) => {
      const { role } = parseInput(RoleParamSchema, request.params);
      const body = parseInput(RolePermissionsUpdateSchema, request.body);
      const actor = currentUser(request);

      if (role === "owner") {
        throw conflict("مجوزهای نقش owner غیرقابل‌محدود است و قابل تغییر نیست.");
      }
      const forbiddenPerm = body.permissions.find((p) => OWNER_ONLY_PERMISSIONS.has(p));
      if (forbiddenPerm) {
        throw forbidden(`مجوز ${forbiddenPerm} فقط مختص نقش owner است.`);
      }

      const uniquePerms = [...new Set<AdminPermission>(body.permissions)];
      const runInTx = db.transaction
        ? (work: (tx: Db) => Promise<void>) => db.transaction!(work)
        : (work: (tx: Db) => Promise<void>) => work(db);

      await runInTx(async (tx) => {
        await tx.query(`SELECT pg_advisory_xact_lock(72006001)`);
        await tx.query(`DELETE FROM admin_role_permissions WHERE role = $1::admin_role`, [role]);
        for (const perm of uniquePerms) {
          await tx.query(
            `INSERT INTO admin_role_permissions (role, permission_key, enabled, updated_by, updated_at)
             VALUES ($1::admin_role, $2, true, $3, now())
             ON CONFLICT (role, permission_key) DO UPDATE SET enabled = true, updated_by = $3, updated_at = now()`,
            [role, perm, actor.id],
          );
        }
        await writeAudit(tx, {
          actorId: actor.id,
          action: "admin.permissions.role.update",
          entity: "admin_role",
          entityId: role,
          diff: { permissions: uniquePerms, adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
      });

      return reply.send({ role, permissions: uniquePerms, enforcementEnabled: isRbacDbCatalogEnabled() });
    },
  );

  app.get(
    "/v1/admin/team/:userId/permissions",
    { preHandler: [app.authenticate, app.requireAdmin("admins.read")] },
    async (request, reply) => {
      const { userId } = parseInput(TeamMemberParamsSchema, request.params);
      const memberRes = await db.query<{ role: string; revoked_at: string | Date | null }>(
        `SELECT role, revoked_at FROM admin_members WHERE user_id = $1`,
        [userId],
      );
      const member = memberRes.rows[0];
      if (!member || member.revoked_at) throw notFound("عضویت ادمین فعال برای این کاربر پیدا نشد.");
      const role = AdminRoleSchema.parse(member.role);
      const { rolePermissions, overrides } = await loadMemberCatalogState(db, userId, role);
      const catalogEffective = resolveEffectivePermissions(role, {
        dbCatalogEnabled: true,
        rolePermissions,
        overrides,
      });
      return reply.send({
        userId,
        role,
        enforcementEnabled: isRbacDbCatalogEnabled(),
        legacyPermissions: ROLE_PERMISSIONS[role],
        catalogEffectivePermissions: catalogEffective,
        overrides,
      });
    },
  );

  app.put(
    "/v1/admin/team/:userId/permissions",
    { preHandler: [app.authenticate, app.requireAdmin("admins.write")] },
    async (request, reply) => {
      const { userId } = parseInput(TeamMemberParamsSchema, request.params);
      const body = parseInput(OverrideUpsertSchema, request.body);
      const actor = currentUser(request);

      if (userId === actor.id) {
        throw conflict("برای جلوگیری از Self-Escalation، تغییر مجوزهای خودتان مجاز نیست.");
      }
      if (OWNER_ONLY_PERMISSIONS.has(body.permissionKey)) {
        throw forbidden(`مجوز ${body.permissionKey} فقط مختص نقش owner است.`);
      }

      const runInTx = db.transaction
        ? (work: (tx: Db) => Promise<void>) => db.transaction!(work)
        : (work: (tx: Db) => Promise<void>) => work(db);

      await runInTx(async (tx) => {
        await tx.query(`SELECT pg_advisory_xact_lock(72006001)`);
        const memberRes = await tx.query<{ role: string; revoked_at: string | Date | null }>(
          `SELECT role, revoked_at FROM admin_members WHERE user_id = $1 FOR UPDATE`,
          [userId],
        );
        const member = memberRes.rows[0];
        if (!member || member.revoked_at) throw notFound("عضویت ادمین فعال برای این کاربر پیدا نشد.");
        if (member.role === "owner") {
          throw conflict("نقش owner همیشه غیرقابل‌محدود است و override نمی‌پذیرد.");
        }
        await tx.query(
          `INSERT INTO admin_member_permission_overrides (user_id, permission_key, effect, reason, expires_at, granted_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, permission_key) DO UPDATE SET
             effect = EXCLUDED.effect,
             reason = EXCLUDED.reason,
             expires_at = EXCLUDED.expires_at,
             granted_by = EXCLUDED.granted_by,
             created_at = now()`,
          [userId, body.permissionKey, body.effect, body.reason, body.expiresAt ?? null, actor.id],
        );
        await writeAudit(tx, {
          actorId: actor.id,
          action: "admin.permissions.override.upsert",
          entity: "user",
          entityId: userId,
          diff: {
            permissionKey: body.permissionKey,
            effect: body.effect,
            expiresAt: body.expiresAt ?? null,
            reason: body.reason,
            adminReason: request.adminReason,
          },
          ip: clientIp(request.headers, request.ip),
        });
      });

      return reply.code(200).send({
        userId,
        permissionKey: body.permissionKey,
        effect: body.effect,
        expiresAt: body.expiresAt ?? null,
        enforcementEnabled: isRbacDbCatalogEnabled(),
      });
    },
  );

  app.delete(
    "/v1/admin/team/:userId/permissions/:permissionKey",
    { preHandler: [app.authenticate, app.requireAdmin("admins.write")] },
    async (request, reply) => {
      const { userId, permissionKey } = parseInput(OverrideDeleteParamsSchema, request.params);
      const actor = currentUser(request);

      if (userId === actor.id) {
        throw conflict("برای جلوگیری از Self-Escalation، تغییر مجوزهای خودتان مجاز نیست.");
      }

      const runInTx = db.transaction
        ? (work: (tx: Db) => Promise<void>) => db.transaction!(work)
        : (work: (tx: Db) => Promise<void>) => work(db);

      await runInTx(async (tx) => {
        await tx.query(`SELECT pg_advisory_xact_lock(72006001)`);
        await tx.query(
          `DELETE FROM admin_member_permission_overrides WHERE user_id = $1 AND permission_key = $2`,
          [userId, permissionKey],
        );
        await writeAudit(tx, {
          actorId: actor.id,
          action: "admin.permissions.override.delete",
          entity: "user",
          entityId: userId,
          diff: { permissionKey, adminReason: request.adminReason },
          ip: clientIp(request.headers, request.ip),
        });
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
          actorPhone: entry.actor_phone,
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
