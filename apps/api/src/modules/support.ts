import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { notFound, problem } from "../lib/problem.js";
import { maskEmail, maskPhone, toIso } from "../lib/serialize.js";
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
    q: z.string().trim().max(200).optional(),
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

interface SupportRow {
  id: string;
  user_id: string;
  category: string;
  subject: string;
  message: string;
  contact_email: string | null;
  status: string;
  admin_note: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

interface AdminSupportRow extends SupportRow {
  user_name: string | null;
  user_phone: string | null;
  user_email: string | null;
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
    createdAt: toIso(row.created_at) ?? "",
    updatedAt: toIso(row.updated_at) ?? "",
  };
}

function toAdminSupportRequest(row: AdminSupportRow) {
  return {
    ...toSupportRequest(row),
    userId: row.user_id,
    userName: row.user_name,
    userPhone: maskPhone(row.user_phone),
    userEmail: maskEmail(row.user_email),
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

  /** فهرست درخواست‌ها برای ادمین؛ پیش‌فرض همهٔ وضعیت‌ها و فیلتر اختیاری status. */
  app.get(
    "/v1/admin/support-requests",
    { preHandler: [app.authenticate, app.requireAdmin("support.read")] },
    async (request, reply) => {
      const query = parseInput(AdminListQuerySchema, request.query);
      const result = await db.query<AdminSupportRow>(
        `SELECT s.*, u.name AS user_name, u.phone AS user_phone, u.email AS user_email
           FROM support_requests s JOIN users u ON u.id = s.user_id
          WHERE ($1::text IS NULL OR s.status = $1)
            AND ($2::text IS NULL
                 OR s.subject ILIKE '%' || $2 || '%'
                 OR s.message ILIKE '%' || $2 || '%'
                 OR u.name ILIKE '%' || $2 || '%'
                 OR u.phone ILIKE '%' || $2 || '%')
          ORDER BY s.created_at DESC LIMIT 100`,
        [query.status ?? null, query.q ?? null],
      );
      return reply.send({ items: result.rows.map(toAdminSupportRequest) });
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
        ip: request.ip,
      });
      return reply.send(toSupportRequest(row));
    },
  );
}
