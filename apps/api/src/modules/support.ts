import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { notFound, problem } from "../lib/problem.js";
import { toIso } from "../lib/serialize.js";
import { parseInput } from "../lib/validate.js";

/**
 * پشتیبانی: کاربر از صفحهٔ /a/support درخواست می‌فرستد و در فهرست خودش
 * وضعیتش را می‌بیند؛ ادمین با مجوز support.read آن‌ها را در پنل ادمین
 * می‌بیند و با support.write پاسخ/وضعیت ثبت می‌کند. متن پیام فقط برای
 * خود کاربر و ادمین پاسخ می‌آید.
 */

export const SUPPORT_CATEGORIES = [
  "account",
  "billing",
  "learning",
  "technical",
  "privacy",
  "other",
] as const;

export const SUPPORT_STATUSES = ["open", "answered", "closed"] as const;

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه معتبر نیست") });

const CreateSchema = z
  .object({
    category: z.enum(SUPPORT_CATEGORIES).default("other"),
    subject: z.string().trim().min(3, "موضوع حداقل ۳ نویسه است").max(120),
    message: z.string().trim().min(10, "متن درخواست حداقل ۱۰ نویسه است").max(2000),
    contactEmail: z.string().email("ایمیل معتبر نیست").max(200).optional(),
  })
  .strict();

const AdminListQuerySchema = z
  .object({
    status: z.enum(SUPPORT_STATUSES).optional(),
    category: z.enum(SUPPORT_CATEGORIES).optional(),
    q: z.string().trim().max(200).optional(),
    sort: z.enum(["newest", "oldest"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).max(100000).optional(),
  })
  .strict();

const AdminUpdateSchema = z
  .object({
    status: z.enum(SUPPORT_STATUSES).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((value) => value.status !== undefined || value.note !== undefined, {
    message: "چیزی برای تغییر نیست",
  });

const UserReplySchema = z
  .object({
    message: z.string().trim().min(5, "متن پاسخ حداقل ۵ نویسه است").max(2000),
  })
  .strict();

interface SupportRow {
  id: string;
  user_id: string;
  category: string;
  subject: string;
  message: string;
  contact_email: string | null;
  status: string;
  admin_note: string | null;
  user_reply: string | null;
  user_replied_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
}

interface AdminSupportRow extends SupportRow {
  user_name: string | null;
  user_phone: string | null;
  user_email: string | null;
  handled_by_name: string | null;
}

interface SupportCountsRow {
  total: number | string;
  open: number | string;
  answered: number | string;
  closed: number | string;
}

function toSupportRequest(row: SupportRow) {
  return {
    id: row.id,
    category: row.category,
    subject: row.subject,
    message: row.message,
    contactEmail: row.contact_email,
    status: row.status,
    adminNote: row.admin_note,
    userReply: row.user_reply ?? null,
    userRepliedAt: toIso(row.user_replied_at) ?? null,
    createdAt: toIso(row.created_at) ?? "",
    updatedAt: toIso(row.updated_at) ?? "",
  };
}

function toAdminSupportRequest(row: AdminSupportRow) {
  return {
    ...toSupportRequest(row),
    userId: row.user_id,
    userName: row.user_name,
    userPhone: row.user_phone,
    userEmail: row.user_email,
    handledByName: row.handled_by_name ?? null,
  };
}

export async function registerSupportRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.post("/v1/support/requests", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateSchema, request.body);
    const result = await db.query<SupportRow>(
      `INSERT INTO support_requests (user_id, category, subject, message, contact_email)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [user.id, body.category, body.subject, body.message, body.contactEmail ?? null],
    );
    const row = result.rows[0];
    if (!row) {
      throw problem({ status: 500, title: "خطای سرور", detail: "ثبت درخواست پشتیبانی ناموفق بود." });
    }
    return reply.code(201).send(toSupportRequest(row));
  });

  app.get("/v1/support/requests", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<SupportRow>(
      `SELECT * FROM support_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
      [user.id],
    );
    return reply.send({ items: result.rows.map(toSupportRequest) });
  });

  /**
   * پاسخ یا توضیح تکمیلی کاربر روی درخواست خودش. درخواست بسته‌شده قابل
   * پاسخ نیست و پاسخ تازه وضعیت را به open برمی‌گرداند تا در صف ادمین بیاید.
   */
  app.patch(
    "/v1/support/requests/:id/reply",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(UserReplySchema, request.body);
      const result = await db.query<SupportRow>(
        `UPDATE support_requests SET
           user_reply = $3,
           user_replied_at = now(),
           status = 'open',
           updated_at = now()
         WHERE id = $1 AND user_id = $2 AND status <> 'closed'
         RETURNING *`,
        [id, user.id, body.message],
      );
      const row = result.rows[0];
      if (!row) throw notFound("درخواست پشتیبانی پیدا نشد یا بسته شده است.");
      return reply.send(toSupportRequest(row));
    },
  );

  /**
   * فهرست درخواست‌ها برای ادمین: فیلتر وضعیت و موضوع، جست‌وجو، ترتیب و صفحه‌بندی.
   * شمارش هر وضعیت بر اساس همان جست‌وجو برمی‌گردد تا چیپ‌های فیلتر عدد درست بدهند.
   */
  app.get(
    "/v1/admin/support-requests",
    { preHandler: [app.authenticate, app.requireAdmin("support.read")] },
    async (request, reply) => {
      const query = parseInput(AdminListQuerySchema, request.query);
      const limit = query.limit ?? 12;
      const offset = query.offset ?? 0;
      const order = query.sort === "oldest" ? "ASC" : "DESC";
      const search = query.q ?? null;
      const category = query.category ?? null;

      const countsResult = await db.query<SupportCountsRow>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE s.status = 'open')::int AS open,
                count(*) FILTER (WHERE s.status = 'answered')::int AS answered,
                count(*) FILTER (WHERE s.status = 'closed')::int AS closed
           FROM support_requests s JOIN users u ON u.id = s.user_id
          WHERE ($1::text IS NULL OR s.category = $1)
            AND ($2::text IS NULL
                 OR s.subject ILIKE '%' || $2 || '%'
                 OR s.message ILIKE '%' || $2 || '%'
                 OR s.contact_email ILIKE '%' || $2 || '%'
                 OR u.name ILIKE '%' || $2 || '%'
                 OR u.phone ILIKE '%' || $2 || '%'
                 OR u.email ILIKE '%' || $2 || '%')`,
        [category, search],
      );
      const countsRow = countsResult.rows[0];
      const counts = {
        open: Number(countsRow?.open ?? 0),
        answered: Number(countsRow?.answered ?? 0),
        closed: Number(countsRow?.closed ?? 0),
      };
      const total = query.status ? counts[query.status] : counts.open + counts.answered + counts.closed;

      const result = await db.query<AdminSupportRow>(
        `SELECT s.*, u.name AS user_name, u.phone AS user_phone, u.email AS user_email,
                h.name AS handled_by_name
           FROM support_requests s
           JOIN users u ON u.id = s.user_id
           LEFT JOIN users h ON h.id = s.handled_by
          WHERE ($1::text IS NULL OR s.status = $1)
            AND ($2::text IS NULL OR s.category = $2)
            AND ($3::text IS NULL
                 OR s.subject ILIKE '%' || $3 || '%'
                 OR s.message ILIKE '%' || $3 || '%'
                 OR s.contact_email ILIKE '%' || $3 || '%'
                 OR u.name ILIKE '%' || $3 || '%'
                 OR u.phone ILIKE '%' || $3 || '%'
                 OR u.email ILIKE '%' || $3 || '%')
          ORDER BY s.created_at ${order}, s.id ${order}
          LIMIT $4 OFFSET $5`,
        [query.status ?? null, category, search, limit, offset],
      );
      return reply.send({ items: result.rows.map(toAdminSupportRequest), total, counts });
    },
  );

  app.patch(
    "/v1/admin/support-requests/:id",
    { preHandler: [app.authenticate, app.requireAdmin("support.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(AdminUpdateSchema, request.body);
      const actor = currentUser(request);
      const result = await db.query<SupportRow>(
        `UPDATE support_requests SET
           status = COALESCE($2, status),
           admin_note = COALESCE($3, admin_note),
           handled_by = $4,
           updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [id, body.status ?? null, body.note ?? null, actor.id],
      );
      const row = result.rows[0];
      if (!row) throw notFound("درخواست پشتیبانی پیدا نشد.");
      // پاسخ یا بستن به کاربر اعلان می‌رود تا در فهرست درخواست‌هایش گم نشود.
      if (body.status === "answered" || body.status === "closed") {
        const title = body.status === "answered" ? "پاسخ پشتیبانی" : "بسته شدن درخواست پشتیبانی";
        const noteText =
          body.note?.trim() ||
          (body.status === "answered" ? "درخواست شما پاسخ داده شد." : "درخواست شما بسته شد.");
        await db.query(
          `INSERT INTO notifications (user_id, kind, title, body, data)
           VALUES ($1, 'support_reply', $2, $3, $4::jsonb)`,
          [row.user_id, title, noteText, JSON.stringify({ requestId: row.id, status: row.status })],
        );
      }
      await writeAudit(db, {
        actorId: actor.id,
        action: "support.request.update",
        entity: "support_request",
        entityId: row.id,
        diff: {
          status: body.status ?? null,
          note: body.note ?? null,
          adminReason: request.adminReason,
        },
        // پاسخ‌های کاربر در فیلد userReply همان ردیف می‌مانند و با پاسخ ادمین پاک نمی‌شوند.
        ip: request.ip,
      });
      return reply.send(toSupportRequest(row));
    },
  );
}
