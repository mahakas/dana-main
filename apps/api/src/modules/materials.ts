import { chunkText } from "@dana/ai";
import { PaginationSchema } from "@dana/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { currentUser } from "../lib/auth.js";
import { kindForFilename } from "../lib/extract.js";
import {
  buildChunkEmbeddings,
  processMaterial,
  readChunkTokenSettings,
} from "../lib/materialProcessing.js";
import { decodeCursor, encodeCursor } from "../lib/pagination.js";
import { badRequest, conflict, forbidden, notFound, problem, resolveProblemLocale } from "../lib/problem.js";
import type { MaterialRow } from "../lib/serialize.js";
import { toMaterial } from "../lib/serialize.js";
import { readSettingValue } from "../lib/settings.js";
import { newStoredKey } from "../lib/storage.js";
import { parseInput } from "../lib/validate.js";

/**
 * مسیرهای مواد درسی (فاز ۳، سند ۰۵ §۶): آپلود presigned مستقیم به فضای ذخیره
 * یا multipart به سرور، سپس پردازش در صف پس‌زمینه (یا هم‌زمان اگر ادمین صف را
 * خاموش کند). هر دو مسیر به هستهٔ مشترک materialProcessing می‌رسند.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه ماده معتبر نیست") });

const InitUploadSchema = z.object({
  filename: z.string().trim().min(1, "نام فایل خالی است").max(255, "نام فایل بیش از حد طولانی است"),
  title: z.string().trim().max(200, "عنوان حداکثر ۲۰۰ نویسه است").optional(),
  sizeBytes: z.number().int().positive("حجم فایل نامعتبر است"),
});

const PatchMaterialSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, "متن استخراجی خالی است")
      .max(2_000_000, "متن استخراجی بیش از حد طولانی است")
      .optional(),
    title: z.string().trim().min(1, "عنوان خالی است").max(200, "عنوان حداکثر ۲۰۰ نویسه است").optional(),
  })
  .refine((value) => value.text !== undefined || value.title !== undefined, {
    message: "متن یا عنوان را ارسال کنید.",
  });

interface ChunkRow {
  content: string;
}

/** مدت اعتبار لینک امضاشده آپلود مستقیم؛ پنج دقیقه طبق سند ۱۱ (پنجره کوچک نشت لینک). */
const PRESIGNED_EXPIRES_SECONDS = 300;

export async function registerMaterialRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env } = deps;
  const maxUploadBytes = (): number => env.MAX_UPLOAD_MB * 1024 * 1024;

  const defaultTitleFor = (filename: string, acceptLanguage: string | string[] | undefined): string =>
    filename.replace(/\.[^.]+$/, "") ||
    (resolveProblemLocale(acceptLanguage) === "en" ? "Study material" : "ماده درسی");

  const loadOwnedMaterial = async (id: string, userId: string): Promise<MaterialRow> => {
    const result = await db.query<MaterialRow>(
      `SELECT * FROM materials WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const material = result.rows[0];
    if (!material) throw notFound("ماده درسی پیدا نشد.");
    return material;
  };

  const insertUploadedMaterial = async (input: {
    userId: string;
    title: string;
    kind: string;
    s3Key: string;
    mime: string;
    bytes: number;
  }): Promise<MaterialRow> => {
    const result = await db.query<MaterialRow>(
      `INSERT INTO materials (user_id, title, kind, s3_key, mime, bytes, pages, status)
       VALUES ($1, $2, $3, $4, $5, $6, NULL, 'uploaded')
       RETURNING *`,
      [input.userId, input.title, input.kind, input.s3Key, input.mime, input.bytes],
    );
    const material = result.rows[0];
    if (!material) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت ماده ناموفق بود." });
    return material;
  };

  const queueProblem = (): ReturnType<typeof problem> =>
    problem({
      status: 503,
      title: "صف پردازش",
      detail: "صف پردازش فایل در دسترس نیست؛ کمی بعد دوباره تلاش کنید.",
    });

  /** شروع آپلود مستقیم: ردیف ماده با وضعیت uploaded ساخته و لینک امضاشده برگردانده می‌شود. */
  app.post("/v1/materials/uploads", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(InitUploadSchema, request.body);

    if (!(await readSettingValue(db, "materials_upload_enabled"))) {
      throw forbidden("آپلود فایل درسی در حال حاضر توسط مدیریت غیرفعال است.");
    }
    const kindInfo = kindForFilename(body.filename);
    if (!kindInfo) {
      throw badRequest("این نوع فایل پشتیبانی نمی‌شود؛ فایل متنی، PDF، Word یا تصویر ارسال کنید.");
    }
    if (body.sizeBytes > maxUploadBytes()) {
      throw problem({
        status: 413,
        title: "حجم فایل بیش از حد مجاز",
        detail: `حداکثر حجم فایل ${env.MAX_UPLOAD_MB} مگابایت است.`,
      });
    }

    const presignedEnabled =
      (await readSettingValue(db, "materials_presigned_upload_enabled")) &&
      deps.storage.presignedConfigured;
    if (!presignedEnabled) {
      return reply.send({ mode: "multipart" as const });
    }

    const s3Key = newStoredKey(user.id, body.filename);
    if (!s3Key) {
      throw badRequest("این نوع فایل پشتیبانی نمی‌شود؛ فایل متنی، PDF، Word یا تصویر ارسال کنید.");
    }
    const material = await insertUploadedMaterial({
      userId: user.id,
      title: body.title && body.title.length > 0 ? body.title : defaultTitleFor(body.filename, request.headers["accept-language"]),
      kind: kindInfo.kind,
      s3Key,
      mime: kindInfo.mime,
      bytes: body.sizeBytes,
    });

    let uploadUrl: string;
    try {
      uploadUrl = await deps.storage.signPresignedPut(s3Key, PRESIGNED_EXPIRES_SECONDS);
    } catch (error) {
      await db.query(`DELETE FROM materials WHERE id = $1`, [material.id]).catch(() => undefined);
      throw error;
    }

    return reply.code(201).send({
      mode: "presigned" as const,
      materialId: material.id,
      s3Key,
      uploadUrl,
      expiresInSeconds: PRESIGNED_EXPIRES_SECONDS,
    });
  });

  /**
   * پایان آپلود مستقیم (یا تلاش دوباره): وجود و حجم واقعی فایل در فضای ذخیره
   * سمت سرور بررسی می‌شود، بعد پردازش در صف ثبت می‌شود؛ با خاموش‌بودن صف
   * همین‌جا هم‌زمان انجام و ماده آماده برمی‌گردد.
   */
  app.post("/v1/materials/:id/complete", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const material = await loadOwnedMaterial(id, user.id);

    if (material.status === "ready" || material.status === "extracting") {
      return reply.send(toMaterial(material));
    }

    let head: { bytes: number } | null;
    try {
      head = await deps.storage.head(material.s3_key);
    } catch {
      throw problem({
        status: 503,
        title: "فضای ذخیره‌سازی",
        detail: "بررسی فایل آپلودشده ممکن نشد؛ کمی بعد دوباره تلاش کنید.",
      });
    }
    if (!head || head.bytes === 0) {
      const detail = "فایل آپلودشده یافت نشد؛ دوباره آپلود کنید.";
      await db
        .query(`UPDATE materials SET status = 'failed', error = $2 WHERE id = $1`, [id, detail])
        .catch(() => undefined);
      throw badRequest(detail);
    }
    if (head.bytes > maxUploadBytes()) {
      const detail = `حداکثر حجم فایل ${env.MAX_UPLOAD_MB} مگابایت است.`;
      await db
        .query(`UPDATE materials SET status = 'failed', error = $2 WHERE id = $1`, [id, detail])
        .catch(() => undefined);
      throw problem({ status: 413, title: "حجم فایل بیش از حد مجاز", detail });
    }

    if (await readSettingValue(db, "materials_processing_queue_enabled")) {
      try {
        await deps.queue.enqueueExtract(material.id);
      } catch {
        throw queueProblem();
      }
      const fresh = await loadOwnedMaterial(id, user.id);
      return reply.code(202).send(toMaterial(fresh));
    }

    const processed = await processMaterial(deps, material.id);
    return reply.send(toMaterial(processed));
  });

  /** آپلود multipart به سرور (مسیر جایگزین وقتی presigned تنظیم نشده یا ادمین خاموشش کرده). */
  app.post("/v1/materials", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    if (!request.isMultipart()) {
      throw problem({
        status: 415,
        title: "نوع محتوا پشتیبانی نمی‌شود",
        detail: "فایل را با multipart/form-data ارسال کنید.",
      });
    }

    let buffer: Buffer | null = null;
    let filename = "";
    let title: string | undefined;

    try {
      for await (const part of request.parts()) {
        if (part.type === "file") {
          if (buffer) {
            part.file.resume();
            continue;
          }
          filename = part.filename ?? "";
          buffer = await part.toBuffer();
        } else if (part.fieldname === "title" && typeof part.value === "string") {
          title = part.value.slice(0, 200);
        }
      }
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
        throw problem({
          status: 413,
          title: "حجم فایل بیش از حد مجاز",
          detail: `حداکثر حجم فایل ${env.MAX_UPLOAD_MB} مگابایت است.`,
        });
      }
      throw error;
    }

    if (!buffer || buffer.byteLength === 0) {
      throw badRequest("فایل ارسال نشده یا خالی است.");
    }

    if (!(await readSettingValue(db, "materials_upload_enabled"))) {
      throw forbidden("آپلود فایل درسی در حال حاضر توسط مدیریت غیرفعال است.");
    }

    const kindInfo = kindForFilename(filename);
    const s3Key = newStoredKey(user.id, filename);
    if (!kindInfo || !s3Key) {
      throw problem({
        status: 422,
        title: "درخواست نامعتبر",
        detail: "این نوع فایل پشتیبانی نمی‌شود؛ فایل متنی، PDF، Word یا تصویر ارسال کنید.",
      });
    }

    await deps.storage.put(s3Key, buffer, kindInfo.mime);
    const material = await insertUploadedMaterial({
      userId: user.id,
      title: title && title.length > 0 ? title : defaultTitleFor(filename, request.headers["accept-language"]),
      kind: kindInfo.kind,
      s3Key,
      mime: kindInfo.mime,
      bytes: buffer.byteLength,
    });

    if (await readSettingValue(db, "materials_processing_queue_enabled")) {
      try {
        await deps.queue.enqueueExtract(material.id);
      } catch {
        throw queueProblem();
      }
      return reply.code(201).send(toMaterial(material));
    }

    // حالت هم‌زمان (صف خاموش): رفتار قبلی؛ فایل بی‌متن/خراب هیچ ماده‌ای نمی‌سازد.
    try {
      const processed = await processMaterial(deps, material.id);
      return reply.code(201).send(toMaterial(processed));
    } catch (error) {
      await deps.storage.delete(s3Key).catch(() => undefined);
      await db.query(`DELETE FROM materials WHERE id = $1`, [material.id]).catch(() => undefined);
      throw error;
    }
  });

  app.get("/v1/materials", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(PaginationSchema, request.query);
    const cursor = decodeCursor(query.cursor);
    const result = await db.query<MaterialRow>(
      `SELECT * FROM materials
       WHERE user_id = $1
         AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
       ORDER BY created_at DESC, id DESC
       LIMIT $4`,
      [user.id, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
    );
    const items = result.rows.map(toMaterial);
    const last = result.rows[result.rows.length - 1];
    const nextCursor =
      result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null;
    return reply.send({ items, nextCursor });
  });

  app.get("/v1/materials/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const material = await loadOwnedMaterial(id, user.id);
    const chunks = await db.query<ChunkRow>(
      `SELECT content FROM material_chunks WHERE material_id = $1 ORDER BY idx ASC`,
      [material.id],
    );
    return reply.send({
      ...toMaterial(material),
      text: chunks.rows.map((row) => row.content).join("\n\n"),
    });
  });

  // ویرایش متن استخراجی (سند ۰۸ §۵: «متن استخراجی درست است؟ اصلاح کن»): با ذخیره متن،
  // همه تکه‌های قبلی در یک دستور اتمیک پاک و متن تازه تکه‌بندی توکنی و بردارگذاری می‌شود؛
  // پس تکه حذف‌شده از متن دیگر در چت و کوییز پیدا نمی‌شود (دروازه فاز ۳).
  app.patch("/v1/materials/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(PatchMaterialSchema, request.body);

    if (!(await readSettingValue(db, "materials_text_edit_enabled"))) {
      throw forbidden("ویرایش متن استخراجی مواد درسی در حال حاضر توسط مدیریت غیرفعال است.");
    }

    const owned = await loadOwnedMaterial(id, user.id);

    if (body.text !== undefined && owned.status !== "ready") {
      throw conflict("این فایل هنوز در حال پردازش است؛ وقتی آماده شد می‌توانید متنش را ویرایش کنید.");
    }

    if (body.title !== undefined && body.text === undefined) {
      await db.query(`UPDATE materials SET title = $2 WHERE id = $1 AND user_id = $3`, [
        id,
        body.title,
        user.id,
      ]);
    } else if (body.text !== undefined) {
      const { maxTokens, overlapTokens } = await readChunkTokenSettings(db);
      const chunks = chunkText(body.text, maxTokens, overlapTokens).map((content) => ({
        content,
        page: null as number | null,
      }));
      const chunkEmbeddings = await buildChunkEmbeddings(deps, user.id, chunks);
      await db.query(
        `WITH upd AS (
           UPDATE materials SET title = COALESCE($2, title), status = 'ready', error = NULL, chunk_version = 2
           WHERE id = $1 AND user_id = $3 RETURNING id
         ), del AS (
           DELETE FROM material_chunks WHERE material_id IN (SELECT id FROM upd) RETURNING id
         )
         INSERT INTO material_chunks (material_id, idx, content, page, embedding)
         SELECT u.id, t.idx, t.content, t.page, t.embedding::vector
         FROM upd u, unnest($4::int[], $5::text[], $6::int[], $7::text[]) AS t(idx, content, page, embedding)
         RETURNING id`,
        [
          id,
          body.title ?? null,
          user.id,
          chunks.map((_, index) => index),
          chunks.map((chunk) => chunk.content),
          chunks.map(() => null),
          chunkEmbeddings,
        ],
      );
    }

    const fresh = await loadOwnedMaterial(id, user.id);
    const chunks = await db.query<ChunkRow>(
      `SELECT content FROM material_chunks WHERE material_id = $1 ORDER BY idx ASC`,
      [fresh.id],
    );
    return reply.send({
      ...toMaterial(fresh),
      text: chunks.rows.map((row) => row.content).join("\n\n"),
    });
  });

  app.delete("/v1/materials/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const result = await db.query<{ s3_key: string }>(
      `DELETE FROM materials WHERE id = $1 AND user_id = $2 RETURNING s3_key`,
      [id, user.id],
    );
    const row = result.rows[0];
    if (!row) throw notFound("ماده درسی پیدا نشد.");
    await deps.storage.delete(row.s3_key);
    return reply.code(204).send();
  });
}
