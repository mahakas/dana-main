import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { notFound } from "../lib/problem.js";
import { toIso } from "../lib/serialize.js";
import { parseInput } from "../lib/validate.js";

/**
 * اعلان‌ها: کاربر اعلان‌های خودش را می‌خواند و خواندن را علامت می‌زند؛ ادمین
 * با مجوز settings.write یک اعلان گروهی برای همه یا یک نقش می‌فرستد. لینک
 * مقصد در ستون data نگه داشته می‌شود و فقط مسیر داخلی (شروع با /) پذیرفته
 * می‌شود تا اعلان هرگز به بیرون هدایت نکند.
 */

const AUDIENCES = ["student", "parent", "teacher", "admin"] as const;

const ListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    unread: z.enum(["1", "0"]).optional(),
  })
  .strict();

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه اعلان معتبر نیست") });

const BroadcastSchema = z
  .object({
    title: z.string().trim().min(3, "عنوان حداقل ۳ نویسه است").max(120, "عنوان حداکثر ۱۲۰ نویسه است"),
    body: z.string().trim().max(1000, "متن اعلان حداکثر ۱۰۰۰ نویسه است").default(""),
    link: z
      .string()
      .trim()
      .max(200)
      .refine((value) => value.startsWith("/") && !value.startsWith("//"), "لینک باید مسیر داخلی باشد و با / شروع شود")
      .optional(),
    role: z.enum(AUDIENCES).optional(),
  })
  .strict();

interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  data: unknown;
  read_at: string | Date | null;
  created_at: string | Date;
}

function linkOf(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const link = (data as { link?: unknown }).link;
  return typeof link === "string" && link.startsWith("/") ? link : null;
}

function toNotification(row: NotificationRow) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body ?? "",
    link: linkOf(row.data),
    readAt: toIso(row.read_at),
    createdAt: toIso(row.created_at) ?? "",
  };
}

export async function registerNotificationRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.get("/v1/notifications", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(ListQuerySchema, request.query);
    const result = await db.query<NotificationRow>(
      `SELECT id, kind, title, body, data, read_at, created_at
         FROM notifications
        WHERE user_id = $1 AND ($2::boolean IS NOT TRUE OR read_at IS NULL)
        ORDER BY created_at DESC LIMIT $3`,
      [user.id, query.unread === "1", query.limit],
    );
    const unread = await db.query<{ count: number | string }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [user.id],
    );
    const unreadCount = Number(unread.rows[0]?.count ?? 0);
    return reply.send({
      items: result.rows.map(toNotification),
      unread: Number.isFinite(unreadCount) ? unreadCount : 0,
    });
  });

  app.patch("/v1/notifications/:id/read", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const result = await db.query<{ id: string }>(
      `UPDATE notifications SET read_at = COALESCE(read_at, now())
        WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, user.id],
    );
    if (!result.rows[0]) throw notFound("اعلان پیدا نشد.");
    return reply.send({ ok: true });
  });

  app.post("/v1/notifications/read-all", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<{ id: string }>(
      `UPDATE notifications SET read_at = now()
        WHERE user_id = $1 AND read_at IS NULL RETURNING id`,
      [user.id],
    );
    return reply.send({ ok: true, updated: result.rows.length });
  });

  app.post(
    "/v1/admin/notifications/broadcast",
    { preHandler: [app.authenticate, app.requireAdmin("settings.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const body = parseInput(BroadcastSchema, request.body);
      const data = body.link ? JSON.stringify({ link: body.link }) : "{}";
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO notifications (user_id, kind, title, body, data)
         SELECT id, 'broadcast', $1, $2, $3::jsonb
           FROM users
          WHERE deleted_at IS NULL AND is_suspended = false
            AND ($4::user_role IS NULL OR role = $4::user_role)
          RETURNING id`,
        [body.title, body.body, data, body.role ?? null],
      );
      const recipients = inserted.rows.length;
      const campaign = await db.query<{ id: string }>(
        `INSERT INTO notification_campaigns (title, body, channel, audience, status, created_by, approved_by, stats)
         VALUES ($1, $2, 'inapp', $3::jsonb, 'sent', $4, $4, $5::jsonb) RETURNING id`,
        [
          body.title,
          body.body,
          JSON.stringify({ role: body.role ?? null, link: body.link ?? null }),
          actor.id,
          JSON.stringify({ recipients }),
        ],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "notification.broadcast",
        entity: "notification_campaign",
        entityId: campaign.rows[0]?.id ?? undefined,
        diff: {
          title: body.title,
          role: body.role ?? null,
          link: body.link ?? null,
          recipients,
          adminReason: request.adminReason,
        },
        ip: request.ip,
      });
      return reply.code(201).send({ ok: true, recipients, campaignId: campaign.rows[0]?.id ?? null });
    },
  );
}
