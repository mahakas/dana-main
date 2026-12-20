import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { currentUser } from "../lib/auth.js";
import { badRequest, notFound, problem, resolveProblemLocale } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * تخته سفید تعاملی (فاز ۶، سند ۰۱ §۳.۳): صحنه به‌صورت JSON (ضربه‌های قلم با
 * زمان شروع هر ضربه برای بازپخش تدریجی + متن‌ها) و تصویر PNG از بوم ذخیره
 * می‌شود؛ بازپخش سمت وب از روی همان صحنه است. نوشتن با تنظیم ادمین بسته
 * می‌شود ولی مشاهده و بازپخش تخته‌های قبلی می‌ماند.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه تخته معتبر نیست") });

const PointSchema = z.tuple([
  z.number().finite().min(-10000).max(10000),
  z.number().finite().min(-10000).max(10000),
]);

const StrokeSchema = z.object({
  tool: z.enum(["pen", "eraser"]),
  color: z.string().trim().min(1).max(30).optional(),
  width: z.number().finite().min(1).max(50),
  points: z.array(PointSchema).min(1).max(2000),
  startMs: z.number().int().min(0).max(86_400_000),
});

const BoardTextSchema = z.object({
  text: z.string().trim().min(1).max(200),
  x: z.number().finite().min(-10000).max(10000),
  y: z.number().finite().min(-10000).max(10000),
  color: z.string().trim().min(1).max(30).optional(),
  size: z.number().finite().min(8).max(120).optional(),
});

const SceneSchema = z.object({
  version: z.literal(1),
  width: z.number().int().min(1).max(8000),
  height: z.number().int().min(1).max(8000),
  strokes: z.array(StrokeSchema).max(500).default([]),
  texts: z.array(BoardTextSchema).max(100).default([]),
});

const SaveWhiteboardSchema = z
  .object({
    title: z.string().trim().max(200, "عنوان تخته حداکثر ۲۰۰ نویسه است").optional(),
    scene: SceneSchema.optional(),
    pngDataUrl: z.string().max(3_000_000, "تصویر تخته بیش از حد بزرگ است.").optional(),
  })
  .refine((value) => value.title !== undefined || value.scene !== undefined || value.pngDataUrl !== undefined, {
    message: "چیزی برای ذخیره ارسال نشده است.",
  });

interface WhiteboardRow {
  id: string;
  user_id: string;
  title: string;
  scene: unknown;
  png_key: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

const MAX_PNG_BYTES = 2_000_000;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG ارسالی کلاینت با data URL؛ امضای واقعی فایل سمت سرور چک می‌شود. */
function decodePngDataUrl(dataUrl: string): Buffer {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl.trim());
  if (!match?.[1]) throw badRequest("تصویر تخته باید PNG باشد.");
  const buffer = Buffer.from(match[1], "base64");
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_PNG_BYTES) {
    throw badRequest("تصویر تخته خالی است یا بیش از حد بزرگ است.");
  }
  if (!buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    throw badRequest("تصویر تخته PNG معتبر نیست.");
  }
  return buffer;
}

export function toWhiteboard(row: WhiteboardRow) {
  return {
    id: row.id,
    title: row.title,
    scene: row.scene,
    hasPng: typeof row.png_key === "string" && row.png_key.length > 0,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function registerWhiteboardRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  const assertWriteEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "whiteboard_enabled"))) {
      throw problem({
        status: 503,
        title: "تخته سفید",
        detail: "تخته سفید در حال حاضر توسط مدیریت غیرفعال است؛ تخته‌های قبلی را می‌توانید ببینید و بازپخش کنید.",
      });
    }
  };

  const loadOwned = async (id: string, userId: string): Promise<WhiteboardRow> => {
    const result = await db.query<WhiteboardRow>(`SELECT * FROM whiteboards WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    const row = result.rows[0];
    if (!row) throw notFound("تخته پیدا نشد.");
    return row;
  };

  const storePng = async (userId: string, pngDataUrl: string | undefined): Promise<string | null> => {
    if (pngDataUrl === undefined) return null;
    const buffer = decodePngDataUrl(pngDataUrl);
    const key = `boards/${userId}/${randomUUID()}.png`;
    await deps.storage.put(key, buffer, "image/png");
    return key;
  };

  app.post("/v1/whiteboards", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(SaveWhiteboardSchema, request.body);
    await assertWriteEnabled();

    const locale = resolveProblemLocale(request.headers["accept-language"]);
    const title =
      body.title && body.title.length > 0 ? body.title : locale === "en" ? "New whiteboard" : "تخته سفید تازه";
    const scene = body.scene ?? { version: 1, width: 1200, height: 700, strokes: [], texts: [] };
    const pngKey = await storePng(user.id, body.pngDataUrl);

    const inserted = await db.query<WhiteboardRow>(
      `INSERT INTO whiteboards (user_id, title, scene, png_key) VALUES ($1, $2, $3::jsonb, $4) RETURNING *`,
      [user.id, title, JSON.stringify(scene), pngKey],
    );
    const row = inserted.rows[0];
    if (!row) {
      if (pngKey) await deps.storage.delete(pngKey).catch(() => undefined);
      throw problem({ status: 500, title: "خطای سرور", detail: "ثبت تخته ناموفق بود." });
    }
    return reply.code(201).send(toWhiteboard(row));
  });

  app.get("/v1/whiteboards", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<WhiteboardRow>(
      `SELECT * FROM whiteboards WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 50`,
      [user.id],
    );
    return reply.send(result.rows.map(toWhiteboard));
  });

  app.get("/v1/whiteboards/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    return reply.send(toWhiteboard(await loadOwned(id, user.id)));
  });

  app.put("/v1/whiteboards/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(SaveWhiteboardSchema, request.body);
    await assertWriteEnabled();
    const existing = await loadOwned(id, user.id);

    const newPngKey = await storePng(user.id, body.pngDataUrl);
    const updated = await db.query<WhiteboardRow>(
      `UPDATE whiteboards
       SET title = COALESCE($2, title),
           scene = COALESCE($3::jsonb, scene),
           png_key = COALESCE($4, png_key),
           updated_at = now()
       WHERE id = $1 AND user_id = $5 RETURNING *`,
      [
        id,
        body.title && body.title.length > 0 ? body.title : null,
        body.scene ? JSON.stringify(body.scene) : null,
        newPngKey,
        user.id,
      ],
    );
    const row = updated.rows[0] ?? existing;
    if (newPngKey && existing.png_key && existing.png_key !== newPngKey) {
      await deps.storage.delete(existing.png_key).catch(() => undefined);
    }
    return reply.send(toWhiteboard(row));
  });

  app.delete("/v1/whiteboards/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await assertWriteEnabled();
    const existing = await loadOwned(id, user.id);
    await db.query(`DELETE FROM whiteboards WHERE id = $1 AND user_id = $2`, [id, user.id]);
    if (existing.png_key) await deps.storage.delete(existing.png_key).catch(() => undefined);
    return reply.code(204).send();
  });

  app.get("/v1/whiteboards/:id/png", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const board = await loadOwned(id, user.id);
    if (!board.png_key) throw notFound("تصویر این تخته ذخیره نشده است.");
    const buffer = await deps.storage.read(board.png_key).catch(() => null);
    if (!buffer) throw notFound("تصویر تخته پیدا نشد.");
    reply.type("image/png");
    return reply.send(buffer);
  });
}
