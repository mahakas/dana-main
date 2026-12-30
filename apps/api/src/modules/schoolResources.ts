import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import yazl from "yazl";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { badRequest, conflict, notFound, problem } from "../lib/problem.js";
import { parseInput } from "../lib/validate.js";
import { readSettingValue } from "../lib/settings.js";
import { enqueueStorageDeleteOutbox } from "../lib/outboxStorageCleanup.js";
import {
  buildSchoolImportPreview,
  finalMetadataFrom,
  type SchoolImportJobRow,
} from "../lib/schoolImportJobs.js";
import {
  parseSchoolPackage,
  validateFinalMetadata,
  validateImageBuffer,
  type ParsedSchoolPackage,
} from "../lib/schoolPackage.js";
import { rebuildLessonChunks, snapshotBookVersion } from "../lib/schoolContent.js";
import { retrieveSchoolChunks, loadLessonImages } from "../lib/schoolRetrieval.js";
import { buildSchoolTutorMessages } from "../lib/schoolTutor.js";
import { redactSensitiveText } from "@dana/ai";
import { SCHOOL_GRADES } from "../lib/schoolValidation.js";

const Uuid = z.string().uuid("شناسه معتبر نیست");
const IdParams = z.object({ id: Uuid });
const BookIdParams = z.object({ id: Uuid });
const LessonParams = z.object({ id: Uuid, lessonId: Uuid });
const AssetParams = z.object({ id: Uuid });
const LessonAssetParams = z.object({ id: Uuid, lessonId: Uuid, assetId: Uuid });
const VersionParams = z.object({ id: Uuid, version: z.coerce.number().int().min(1).max(100000) });
const CompareQuery = z.object({
  from: z.coerce.number().int().min(1).max(100000),
  to: z.coerce.number().int().min(1).max(100000),
});
const ReasonSchema = z.object({ reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(1000) }).strict();
const AvailabilitySchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(1000),
}).strict();
const BulkAvailabilitySchema = z.object({
  items: z
    .array(
      z.object({
        type: z.enum(["book", "chapter", "lesson"]),
        id: Uuid,
        isActive: z.boolean(),
      }),
    )
    .min(1)
    .max(200),
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(1000),
}).strict();
const UploadQuery = z.object({
  targetBookId: Uuid.optional(),
  contentFile: z.string().trim().max(300).optional(),
});
const ListJobsQuery = z.object({
  status: z.string().trim().max(30).optional(),
  bookId: Uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const ReparseSchema = z.object({ contentFile: z.string().trim().min(1).max(300) }).strict();
const ApproveSchema = z.object({
  targetMode: z.enum(["new_book", "replace"]).optional(),
  bookId: Uuid.optional(),
  contentFile: z.string().trim().min(1).max(300).optional(),
  reason: z.string().trim().min(5, "دلیل تأیید حداقل ۵ نویسه است").max(1000),
  metadata: z
    .object({
      title: z.string().trim().min(2).max(200).optional(),
      author: z.string().trim().max(160).nullable().optional(),
      publisher: z.string().trim().max(160).nullable().optional(),
      subject: z.string().trim().max(80).optional(),
      kind: z.enum(["official", "supplementary", "handout", "other"]).optional(),
      gradeLevel: z.enum(SCHOOL_GRADES).optional(),
      educationPeriod: z.enum(["primary", "lower_secondary", "upper_secondary"]).optional(),
      studyBranch: z.enum(["theoretical", "technical_vocational", "kar_danesh"]).nullable().optional(),
      studyField: z.string().trim().max(80).nullable().optional(),
      edition: z.string().trim().min(1).max(40).optional(),
      sourceLabel: z.string().trim().max(160).optional(),
      sourceUrl: z.string().trim().max(500).nullable().optional(),
      licenseNote: z.string().trim().max(500).optional(),
      description: z.string().trim().max(4000).optional(),
    })
    .optional(),
}).strict();
const AssetPatchSchema = z
  .object({
    alt: z.string().trim().max(500).optional(),
    caption: z.string().trim().max(1000).optional(),
    page: z.number().int().min(1).max(100000).nullable().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: "حداقل یک فیلد برای ویرایش لازم است" });
const ProtectSchema = z.object({ protected: z.boolean(), reason: z.string().trim().min(5).max(1000) }).strict();
const RetentionSchema = z.object({
  keep: z.coerce.number().int().min(1).max(500),
  reason: z.string().trim().min(5).max(1000),
}).strict();
const QaSchema = z.object({
  bookId: Uuid,
  chapterId: Uuid.optional(),
  lessonId: Uuid.optional(),
  question: z.string().trim().min(2, "پرسش آزمایشی لازم است").max(1000),
}).strict();
const AssetUploadQuery = z.object({
  alt: z.string().trim().max(500).optional(),
  caption: z.string().trim().max(1000).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  originalPath: z.string().trim().max(300).optional(),
});

function toIso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function jobDto(row: SchoolImportJobRow) {
  return {
    id: row.id,
    bookId: row.book_id,
    targetMode: row.target_mode,
    status: row.status,
    filename: row.filename,
    format: row.format,
    sourceBytes: Number(row.source_bytes ?? 0),
    sourceSha256: row.source_sha256,
    contentHash: row.content_hash,
    metadata: row.metadata ?? {},
    preview: row.preview ?? null,
    report: row.report ?? null,
    progress: row.progress ?? {},
    error: row.error,
    reason: row.reason,
    cancelRequested: row.cancel_requested === true,
    cleanupStatus: row.cleanup_status,
    createdBy: row.created_by,
    confirmedBy: row.confirmed_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    confirmedAt: toIso(row.confirmed_at),
    startedAt: toIso(row.started_at),
    completedAt: toIso(row.completed_at),
  };
}

async function readUploadedImage(request: {
  isMultipart: () => boolean;
  file: (options: { limits: { fileSize: number; files: number } }) => Promise<{ filename: string; toBuffer: () => Promise<Buffer> } | undefined>;
}, maxBytes: number): Promise<{ filename: string; buffer: Buffer }> {
  if (!request.isMultipart()) {
    throw problem({ status: 415, title: "نوع درخواست پشتیبانی نمی‌شود", detail: "فایل را با multipart/form-data ارسال کنید." });
  }
  let file;
  try {
    file = await request.file({ limits: { fileSize: maxBytes, files: 1 } });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT") {
      throw problem({ status: 413, title: "حجم فایل بیش از حد مجاز", detail: "حجم فایل تصویر بیش از سقف مجاز است." });
    }
    throw error;
  }
  if (!file) throw badRequest("فایل ارسال نشده یا خالی است.");
  const buffer = await file.toBuffer();
  if (buffer.byteLength === 0) throw badRequest("فایل ارسال‌شده خالی است.");
  if (buffer.byteLength > maxBytes) {
    throw problem({ status: 413, title: "حجم فایل بیش از حد مجاز", detail: "حجم فایل تصویر بیش از سقف مجاز است." });
  }
  return { filename: file.filename, buffer };
}

function extFromFilename(filename: string): string {
  const match = /\.([a-zA-Z0-9]{1,8})$/.exec(filename);
  return match ? match[1]!.toLowerCase() : "bin";
}

interface SnapshotPayload {
  book?: Record<string, unknown>;
  chapters?: Array<Record<string, unknown>>;
  lessons?: Array<Record<string, unknown>>;
  assets?: Array<Record<string, unknown>>;
}

function snapshotLessonKey(chapterTitle: string, lessonTitle: string): string {
  return `${chapterTitle.trim()} / ${lessonTitle.trim()}`;
}

async function reparseJobFromStorage(deps: RouteDeps, job: SchoolImportJobRow, contentFile?: string): Promise<{
  parsed: ParsedSchoolPackage;
  preview: NonNullable<SchoolImportJobRow["preview"]>;
}> {
  if (!job.source_key) throw conflict("فایل منبع این ایمپورت در دسترس نیست؛ دوباره بارگذاری کنید.");
  const source = await deps.storage.read(job.source_key);
  if (!source) throw conflict("فایل منبع این ایمپورت پیدا نشد؛ دوباره بارگذاری کنید.");
  const parsed = await parseSchoolPackage({
    filename: job.filename || "book.zip",
    buffer: source,
    contentFile: contentFile ?? job.preview?.contentFile ?? undefined,
  });
  const preview = await buildSchoolImportPreview(deps.db, parsed, {
    targetBookId: job.preview?.diff?.bookId ?? null,
    sourceBytes: source.byteLength,
  });
  return { parsed, preview };
}

function sendZip(reply: { header: (name: string, value: string) => unknown; send: (payload: Buffer) => unknown }, filename: string, buffer: Buffer) {
  reply.header("Content-Type", "application/zip");
  reply.header("Content-Disposition", `attachment; filename="book.zip"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  reply.header("X-Content-Type-Options", "nosniff");
  return reply.send(buffer);
}

/**
 * مسیرهای مدیریت منابع مدرسه: ایمپورت بستهٔ ZIP با پیش‌نمایش/تأیید/صف، دارایی‌های تصویری،
 * فعال/غیرفعال‌سازی سه‌سطحی، خروجی ZIP، مقایسه/بازگردانی نسخه‌ها و ابزار QA.
 */
export async function registerSchoolResourceRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, storage } = deps;

  // ===== Import jobs =====
  app.post(
    "/v1/admin/school/imports",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const query = parseInput(UploadQuery, request.query ?? {});
      const maxMb = await readSettingValue(db, "school_import_max_mb");
      const maxBytes = maxMb * 1024 * 1024;
      const uploaded = await readUploadedImage(request, maxBytes);
      const sourceSha256 = createHash("sha256").update(uploaded.buffer).digest("hex");
      const headerKey = request.headers["idempotency-key"];
      const headerValue = Array.isArray(headerKey) ? headerKey[0] : headerKey;
      const idempotencyKey =
        typeof headerValue === "string" && headerValue.trim().length > 0
          ? headerValue.trim().slice(0, 180)
          : `upload:${actor.id}:${sourceSha256}:${query.targetBookId ?? "new"}`;

      const existing = await db.query<SchoolImportJobRow>(
        `SELECT * FROM school_import_jobs
          WHERE idempotency_key = $1 AND status NOT IN ('failed', 'cancelled')
          ORDER BY created_at DESC LIMIT 1`,
        [idempotencyKey],
      );
      if (existing.rows[0]) {
        return reply.send({ job: jobDto(existing.rows[0]), duplicate: true });
      }
      const existingSource = await db.query<SchoolImportJobRow>(
        `SELECT * FROM school_import_jobs
          WHERE source_sha256 = $1
            AND COALESCE(book_id, '00000000-0000-0000-0000-000000000000'::uuid)
              = COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
            AND status IN ('preview_ready', 'awaiting_approval', 'queued', 'processing', 'completed')
          ORDER BY created_at DESC LIMIT 1`,
        [sourceSha256, query.targetBookId ?? null],
      );
      if (existingSource.rows[0]) {
        return reply.send({ job: jobDto(existingSource.rows[0]), duplicate: true });
      }

      const parsed = await parseSchoolPackage({
        filename: uploaded.filename,
        buffer: uploaded.buffer,
        contentFile: query.contentFile,
      });
      const preview = await buildSchoolImportPreview(db, parsed, {
        targetBookId: query.targetBookId ?? null,
        sourceBytes: uploaded.buffer.byteLength,
      });
      const sourceKey = `${actor.id}/school-imports/${randomUUID()}.${extFromFilename(uploaded.filename)}`;
      await storage.put(sourceKey, uploaded.buffer, "application/octet-stream");
      const baseMeta = finalMetadataFrom(parsed.metadata, {});
      try {
        const inserted = await db.query<SchoolImportJobRow>(
          `INSERT INTO school_import_jobs
             (book_id, target_mode, status, filename, format, source_key, source_bytes,
              source_sha256, content_hash, idempotency_key, metadata, preview, created_by)
           VALUES ($1, $2, 'preview_ready', $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12)
           RETURNING *`,
          [
            query.targetBookId ?? null,
            "new_book",
            uploaded.filename.slice(0, 240),
            parsed.format,
            sourceKey,
            uploaded.buffer.byteLength,
            parsed.sourceSha256,
            parsed.contentHash,
            idempotencyKey,
            JSON.stringify(baseMeta),
            JSON.stringify(preview),
            actor.id,
          ],
        );
        const job = inserted.rows[0]!;
        await writeAudit(db, {
          actorId: actor.id,
          action: "school.import.upload",
          entity: "school_import_job",
          entityId: job.id,
          diff: {
            filename: job.filename,
            format: parsed.format,
            sourceBytes: uploaded.buffer.byteLength,
            sourceSha256: parsed.sourceSha256,
            contentHash: parsed.contentHash,
            errors: preview.errors.length,
            warnings: preview.warnings.length,
            adminReason: request.adminReason,
          },
          ip: request.ip,
        });
        return reply.code(201).send({ job: jobDto(job), duplicate: false });
      } catch (error) {
        await storage.deleteStrict(sourceKey).catch(() => undefined);
        throw error;
      }
    },
  );

  app.get(
    "/v1/admin/school/imports",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const query = parseInput(ListJobsQuery, request.query ?? {});
      const where: string[] = [];
      const params: unknown[] = [];
      if (query.status) {
        params.push(query.status);
        where.push(`status = $${params.length}`);
      }
      if (query.bookId) {
        params.push(query.bookId);
        where.push(`book_id = $${params.length}`);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const result = await db.query<SchoolImportJobRow>(
        `SELECT * FROM school_import_jobs ${whereSql} ORDER BY created_at DESC LIMIT $${params.length + 1}`,
        [...params, query.limit],
      );
      return reply.send({ items: result.rows.map(jobDto) });
    },
  );

  app.get(
    "/v1/admin/school/imports/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParams, request.params);
      const result = await db.query<SchoolImportJobRow>(`SELECT * FROM school_import_jobs WHERE id = $1`, [id]);
      const job = result.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      return reply.send({ job: jobDto(job) });
    },
  );

  app.post(
    "/v1/admin/school/imports/:id/reparse",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const body = parseInput(ReparseSchema, request.body ?? {});
      const result = await db.query<SchoolImportJobRow>(`SELECT * FROM school_import_jobs WHERE id = $1`, [id]);
      const job = result.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      if (!["preview_ready", "awaiting_approval"].includes(job.status)) {
        throw conflict("فقط پیش‌نمایش در انتظار تأیید قابل بازخوانی است.");
      }
      const { parsed, preview } = await reparseJobFromStorage(deps, job, body.contentFile);
      const baseMeta = finalMetadataFrom(parsed.metadata, {});
      await db.query(
        `UPDATE school_import_jobs
            SET content_hash = $2, metadata = $3::jsonb, preview = $4::jsonb, updated_at = now()
          WHERE id = $1`,
        [id, parsed.contentHash, JSON.stringify(baseMeta), JSON.stringify(preview)],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.import.reparse",
        entity: "school_import_job",
        entityId: id,
        diff: { contentFile: preview.contentFile, errors: preview.errors.length, adminReason: request.adminReason },
        ip: request.ip,
      });
      const updated = await db.query<SchoolImportJobRow>(`SELECT * FROM school_import_jobs WHERE id = $1`, [id]);
      return reply.send({ job: jobDto(updated.rows[0]!) });
    },
  );

  app.post(
    "/v1/admin/school/imports/:id/approve",
    { preHandler: [app.authenticate, app.requireAdmin("school.write"), app.requireAdmin("school.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const body = parseInput(ApproveSchema, request.body ?? {});
      const currentResult = await db.query<SchoolImportJobRow>(`SELECT * FROM school_import_jobs WHERE id = $1`, [id]);
      const current = currentResult.rows[0];
      if (!current) throw notFound("کار ایمپورت پیدا نشد.");
      if (["queued", "processing", "activating", "completed"].includes(current.status)) {
        // تأیید تکراری/هم‌زمان یک اثر واحد دارد: همان job برمی‌گردد.
        return reply.send({ job: jobDto(current), duplicate: true });
      }
      if (!["preview_ready", "awaiting_approval"].includes(current.status)) {
        throw conflict("این ایمپورت در وضعیت قابل تأیید نیست.");
      }

      let job = current;
      let preview = job.preview;
      let parsedForMeta: ParsedSchoolPackage["metadata"] = {
        source: "none",
        ...(preview?.metadata ?? {}),
      } as ParsedSchoolPackage["metadata"];
      if (body.contentFile && body.contentFile !== preview?.contentFile) {
        const reparsed = await reparseJobFromStorage(deps, job, body.contentFile);
        preview = reparsed.preview;
        parsedForMeta = reparsed.parsed.metadata;
        await db.query(
          `UPDATE school_import_jobs SET content_hash = $2, metadata = $3::jsonb, preview = $4::jsonb, updated_at = now() WHERE id = $1`,
          [id, reparsed.parsed.contentHash, JSON.stringify(finalMetadataFrom(parsedForMeta, {})), JSON.stringify(preview)],
        );
        job = { ...job, preview, content_hash: reparsed.parsed.contentHash };
      }
      if (!preview) throw conflict("پیش‌نمایش ایمپورت آماده نیست؛ دوباره بارگذاری کنید.");
      const blocking = [...preview.errors];
      if (preview.needsContentSelection) {
        blocking.push({ code: "content_ambiguous", message: "فایل اصلی محتوای بسته (contentFile) را مشخص کنید." });
      }
      if (blocking.length > 0) {
        throw conflict(`تأیید ممکن نیست: ${blocking[0]!.message}`);
      }
      const targetMode = body.targetMode ?? job.target_mode;
      const targetBookId = body.bookId ?? job.book_id ?? preview.diff?.bookId ?? null;
      const meta = finalMetadataFrom(parsedForMeta, body.metadata ?? {});
      const metaErrors = validateFinalMetadata(meta);
      if (metaErrors.length > 0) throw badRequest(metaErrors[0]!.message);

      const runInTransaction = db.transaction ?? (<T>(work: (tx: typeof db) => Promise<T>) => work(db));
      const result = await runInTransaction(async (tx) => {
        const lockedResult = await tx.query<SchoolImportJobRow>(
          `SELECT * FROM school_import_jobs WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const locked = lockedResult.rows[0];
        if (!locked) throw notFound("کار ایمپورت پیدا نشد.");
        if (["queued", "processing", "activating", "completed"].includes(locked.status)) {
          return { job: locked, duplicate: true as const, bookId: locked.book_id };
        }
        if (!["preview_ready", "awaiting_approval"].includes(locked.status)) {
          throw conflict("این ایمپورت در وضعیت قابل تأیید نیست.");
        }
        let bookId: string;
        if (targetMode === "replace") {
          if (!targetBookId) throw badRequest("برای جایگزینی نسخه، کتاب مقصد (bookId) را مشخص کنید.");
          const bookResult = await tx.query<{ id: string; status: string }>(
            `SELECT id, status FROM school_books WHERE id = $1 FOR UPDATE`,
            [targetBookId],
          );
          const book = bookResult.rows[0];
          if (!book) throw notFound("کتاب مقصد پیدا نشد.");
          if (book.status === "archived") throw conflict("کتاب بایگانی‌شده قابل جایگزینی نیست؛ ابتدا بازیابی کنید.");
          bookId = book.id;
        } else {
          if (targetBookId) {
            const existingBook = await tx.query<{ id: string; status: string }>(
              `SELECT id, status FROM school_books WHERE id = $1`,
              [targetBookId],
            );
            if (existingBook.rows[0]?.status === "draft") {
              bookId = existingBook.rows[0].id;
              await tx.query(
                `UPDATE school_books SET title=$2, author=$3, publisher=$4, subject=$5, kind=$6,
                   education_period=$7, grade_level=$8, study_branch=$9, study_field=$10,
                   edition=$11, source_label=$12, source_url=$13, license_note=$14,
                   description=$15, updated_at=now()
                 WHERE id=$1`,
                [bookId, meta.title, meta.author, meta.publisher, meta.subject, meta.kind, meta.educationPeriod,
                 meta.gradeLevel, meta.studyBranch, meta.studyField, meta.edition, meta.sourceLabel,
                 meta.sourceUrl, meta.licenseNote, meta.description],
              );
            } else {
              bookId = "";
            }
          } else {
            bookId = "";
          }
          if (!bookId) {
            const slug = `school-${randomUUID().slice(0, 8)}`;
            const created = await tx.query<{ id: string }>(
              `INSERT INTO school_books
                 (slug, title, author, publisher, subject, kind, education_period, grade_level,
                  study_branch, study_field, edition, source_label, source_url, license_note,
                  description, status, created_by)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'draft',$16)
               RETURNING id`,
              [slug, meta.title, meta.author, meta.publisher, meta.subject, meta.kind, meta.educationPeriod,
               meta.gradeLevel, meta.studyBranch, meta.studyField, meta.edition, meta.sourceLabel,
               meta.sourceUrl, meta.licenseNote, meta.description, actor.id],
            );
            bookId = created.rows[0]!.id;
          }
        }
        const updated = await tx.query<SchoolImportJobRow>(
          `UPDATE school_import_jobs
              SET book_id = $2, target_mode = $3, metadata = $4::jsonb, status = 'queued',
                  confirmed_by = $5, confirmed_at = now(), reason = $6, error = NULL,
                  cancel_requested = false, progress = '{"stage":"queued","percent":0}'::jsonb,
                  updated_at = now()
            WHERE id = $1 RETURNING *`,
          [id, bookId, targetMode, JSON.stringify(meta), actor.id, body.reason],
        );
        return { job: updated.rows[0]!, duplicate: false as const, bookId };
      });

      if (!result.duplicate) {
        try {
          await deps.contentQueue.enqueueSchoolImport(id);
        } catch {
          await db.query(
            `UPDATE school_import_jobs SET status = 'preview_ready', error = $2, updated_at = now() WHERE id = $1 AND status = 'queued'`,
            [id, "صف پردازش در دسترس نیست؛ بعداً دوباره تلاش کنید."],
          );
          throw problem({
            status: 503,
            title: "صف پردازش در دسترس نیست",
            detail: "صف پردازش در دسترس نیست؛ پیش‌نمایش و تأیید شما حفظ شد. بعداً دوباره تلاش کنید.",
          });
        }
      }
      if (!result.duplicate) {
        await writeAudit(db, {
          actorId: actor.id,
          action: "school.import.approve",
          entity: "school_import_job",
          entityId: id,
          diff: {
            bookId: result.bookId,
            targetMode,
            reason: body.reason,
            chapters: preview.stats.chapters,
            lessons: preview.stats.lessons,
            images: preview.stats.images,
            adminReason: request.adminReason,
          },
          ip: request.ip,
        });
      }
      return reply.send({ job: jobDto(result.job), duplicate: result.duplicate });
    },
  );

  app.post(
    "/v1/admin/school/imports/:id/cancel",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const reason = parseInput(ReasonSchema, request.body ?? {});
      const result = await db.query<SchoolImportJobRow>(`SELECT * FROM school_import_jobs WHERE id = $1`, [id]);
      const job = result.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      if (job.status === "completed") throw conflict("ایمپورت تکمیل‌شده قابل لغو نیست.");
      if (["cancelled"].includes(job.status)) return reply.send({ job: jobDto(job) });
      if (["processing", "activating"].includes(job.status)) {
        const updated = await db.query<SchoolImportJobRow>(
          `UPDATE school_import_jobs SET cancel_requested = true, updated_at = now() WHERE id = $1 RETURNING *`,
          [id],
        );
        await writeAudit(db, {
          actorId: actor.id,
          action: "school.import.cancel_request",
          entity: "school_import_job",
          entityId: id,
          diff: { reason: reason.reason, adminReason: request.adminReason },
          ip: request.ip,
        });
        return reply.send({ job: jobDto(updated.rows[0]!), pending: true });
      }
      const updated = await db.query<SchoolImportJobRow>(
        `UPDATE school_import_jobs
            SET status = 'cancelled', cancel_requested = true, cleanup_status = CASE WHEN source_key IS NOT NULL THEN 'pending' ELSE cleanup_status END,
                updated_at = now()
          WHERE id = $1 AND status IN ('preview_ready', 'awaiting_approval', 'queued', 'failed', 'uploaded')
          RETURNING *`,
        [id],
      );
      if (job.source_key && job.created_by) {
        await enqueueStorageDeleteOutbox(db, {
          key: job.source_key,
          ownerUserId: job.created_by,
          source: "school_import_cancel",
          sourceTable: "school_import_jobs",
        }).catch(() => undefined);
      }
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.import.cancel",
        entity: "school_import_job",
        entityId: id,
        diff: { previousStatus: job.status, reason: reason.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      const finalJob = updated.rows[0] ?? job;
      return reply.send({ job: jobDto(finalJob) });
    },
  );

  app.post(
    "/v1/admin/school/imports/:id/retry",
    { preHandler: [app.authenticate, app.requireAdmin("school.write"), app.requireAdmin("school.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const reason = parseInput(ReasonSchema, request.body ?? {});
      const result = await db.query<SchoolImportJobRow>(`SELECT * FROM school_import_jobs WHERE id = $1`, [id]);
      const job = result.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      if (!["failed", "cancelled"].includes(job.status)) {
        throw conflict("فقط ایمپورت ناموفق یا لغوشده قابل تلاش دوباره است.");
      }
      if (!job.source_key || job.cleanup_status === "pending" || job.cleanup_status === "deleted") {
        throw conflict("فایل منبع این ایمپورت پاک شده است؛ بسته را دوباره بارگذاری کنید.");
      }
      const updated = await db.query<SchoolImportJobRow>(
        `UPDATE school_import_jobs
            SET status = 'queued', error = NULL, cancel_requested = false,
                progress = '{"stage":"queued","percent":0}'::jsonb, updated_at = now()
          WHERE id = $1 AND status IN ('failed', 'cancelled') RETURNING *`,
        [id],
      );
      if (!updated.rows[0]) throw conflict("وضعیت ایمپورت تغییر کرد؛ دوباره تلاش کنید.");
      try {
        await deps.contentQueue.enqueueSchoolImport(id);
      } catch {
        await db.query(`UPDATE school_import_jobs SET status = $2, updated_at = now() WHERE id = $1`, [id, job.status]);
        throw problem({
          status: 503,
          title: "صف پردازش در دسترس نیست",
          detail: "صف پردازش در دسترس نیست؛ بعداً دوباره تلاش کنید.",
        });
      }
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.import.retry",
        entity: "school_import_job",
        entityId: id,
        diff: { reason: reason.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ job: jobDto(updated.rows[0]) });
    },
  );

  app.post(
    "/v1/admin/school/imports/:id/cleanup",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const result = await db.query<SchoolImportJobRow>(`SELECT * FROM school_import_jobs WHERE id = $1`, [id]);
      const job = result.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      if (!["failed", "cancelled"].includes(job.status)) {
        throw conflict("پاک‌سازی فایل موقت فقط برای ایمپورت ناموفق یا لغوشده مجاز است.");
      }
      if (!job.source_key || !job.created_by) return reply.send({ job: jobDto(job) });
      await enqueueStorageDeleteOutbox(db, {
        key: job.source_key,
        ownerUserId: job.created_by,
        source: "school_import_cleanup",
        sourceTable: "school_import_jobs",
      });
      const updated = await db.query<SchoolImportJobRow>(
        `UPDATE school_import_jobs SET cleanup_status = 'pending', updated_at = now() WHERE id = $1 RETURNING *`,
        [id],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.import.cleanup",
        entity: "school_import_job",
        entityId: id,
        diff: { adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ job: jobDto(updated.rows[0]!) });
    },
  );

  // ===== Availability (book / chapter / lesson) =====
  app.post(
    "/v1/admin/school/books/:id/availability",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(AvailabilitySchema, request.body);
      const updated = await db.query<{ id: string; is_active: boolean }>(
        `UPDATE school_books SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING id, is_active`,
        [id, body.isActive],
      );
      if (!updated.rows[0]) throw notFound("کتاب پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.availability",
        entity: "school_book",
        entityId: id,
        diff: { isActive: body.isActive, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, isActive: body.isActive });
    },
  );

  app.post(
    "/v1/admin/school/chapters/:id/availability",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const body = parseInput(AvailabilitySchema, request.body);
      const updated = await db.query<{ id: string; book_id: string; is_active: boolean }>(
        `UPDATE school_book_chapters c SET is_active = $2, updated_at = now()
          FROM school_books b WHERE c.id = $1 AND b.id = c.book_id AND b.status <> 'archived' AND c.archived_at IS NULL
          RETURNING c.id, c.book_id, c.is_active`,
        [id, body.isActive],
      );
      const row = updated.rows[0];
      if (!row) throw notFound("فصل پیدا نشد یا کتاب بایگانی شده است.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.chapter.availability",
        entity: "school_book",
        entityId: row.book_id,
        diff: { chapterId: id, isActive: body.isActive, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, isActive: body.isActive });
    },
  );

  app.post(
    "/v1/admin/school/lessons/:id/availability",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const body = parseInput(AvailabilitySchema, request.body);
      const updated = await db.query<{ id: string; book_id: string; is_active: boolean }>(
        `UPDATE school_book_lessons l SET is_active = $2, updated_at = now()
          FROM school_books b WHERE l.id = $1 AND b.id = l.book_id AND b.status <> 'archived' AND l.archived_at IS NULL
          RETURNING l.id, l.book_id, l.is_active`,
        [id, body.isActive],
      );
      const row = updated.rows[0];
      if (!row) throw notFound("درس پیدا نشد یا کتاب بایگانی شده است.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.lesson.availability",
        entity: "school_book",
        entityId: row.book_id,
        diff: { lessonId: id, isActive: body.isActive, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, isActive: body.isActive });
    },
  );

  app.post(
    "/v1/admin/school/availability/bulk",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const body = parseInput(BulkAvailabilitySchema, request.body);
      const runInTransaction = db.transaction ?? (<T>(work: (tx: typeof db) => Promise<T>) => work(db));
      const applied: Array<{ type: string; id: string; isActive: boolean }> = [];
      await runInTransaction(async (tx) => {
        for (const item of body.items) {
          let rowCount = 0;
          if (item.type === "book") {
            const result = await tx.query(`UPDATE school_books SET is_active = $2, updated_at = now() WHERE id = $1`, [item.id, item.isActive]);
            rowCount = result.rowCount ?? 0;
          } else if (item.type === "chapter") {
            const result = await tx.query(
              `UPDATE school_book_chapters c SET is_active = $2, updated_at = now()
                 FROM school_books b WHERE c.id = $1 AND b.id = c.book_id AND b.status <> 'archived'`,
              [item.id, item.isActive],
            );
            rowCount = result.rowCount ?? 0;
          } else {
            const result = await tx.query(
              `UPDATE school_book_lessons l SET is_active = $2, updated_at = now()
                 FROM school_books b WHERE l.id = $1 AND b.id = l.book_id AND b.status <> 'archived'`,
              [item.id, item.isActive],
            );
            rowCount = result.rowCount ?? 0;
          }
          if (rowCount > 0) applied.push({ type: item.type, id: item.id, isActive: item.isActive });
        }
      });
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.availability.bulk",
        entity: "school_book",
        diff: { reason: body.reason, requested: body.items.length, applied, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ applied: applied.length, skipped: body.items.length - applied.length, items: applied });
    },
  );

  // ===== Assets =====
  app.get(
    "/v1/admin/school/books/:id/lessons/:lessonId/view",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const { id, lessonId } = parseInput(LessonParams, request.params);
      const lessonResult = await db.query<{
        id: string; chapter_id: string; title: string; content: string; page: number | null;
        order_index: number; is_active: boolean; chapter_title: string;
      }>(
        `SELECT l.id, l.chapter_id, l.title, l.content, l.page, l.order_index, l.is_active,
                c.title AS chapter_title
           FROM school_book_lessons l
           JOIN school_book_chapters c ON c.id = l.chapter_id
          WHERE l.id = $1 AND l.book_id = $2 AND l.archived_at IS NULL AND l.staging_job_id IS NULL
            AND c.staging_job_id IS NULL`,
        [lessonId, id],
      );
      const lesson = lessonResult.rows[0];
      if (!lesson) throw notFound("درس پیدا نشد.");
      const assets = await db.query<{
        id: string; original_path: string; original_name: string; mime_type: string;
        size_bytes: string | number; width: number | null; height: number | null;
        alt: string; caption: string; page: number | null; sha256: string; link_path: string;
      }>(
        `SELECT a.id, a.original_path, a.original_name, a.mime_type, a.size_bytes, a.width, a.height,
                a.alt, a.caption, a.page, a.sha256, la.original_path AS link_path
           FROM school_lesson_assets la
           JOIN school_book_assets a ON a.id = la.asset_id AND a.status = 'ready'
          WHERE la.lesson_id = $1 AND la.book_id = $2
          ORDER BY la.order_index, la.created_at`,
        [lessonId, id],
      );
      return reply.send({
        lesson: {
          id: lesson.id,
          bookId: id,
          chapterId: lesson.chapter_id,
          chapterTitle: lesson.chapter_title,
          title: lesson.title,
          content: lesson.content,
          page: lesson.page,
          orderIndex: lesson.order_index,
          isActive: lesson.is_active,
        },
        assets: assets.rows.map((asset) => ({
          id: asset.id,
          originalPath: asset.original_path,
          linkPath: asset.link_path,
          originalName: asset.original_name,
          mimeType: asset.mime_type,
          sizeBytes: Number(asset.size_bytes),
          width: asset.width,
          height: asset.height,
          alt: asset.alt,
          caption: asset.caption,
          page: asset.page,
          sha256: asset.sha256,
          contentUrl: `/admin/school/assets/${asset.id}/content`,
        })),
      });
    },
  );

  app.get(
    "/v1/admin/school/assets/:id/content",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const { id } = parseInput(AssetParams, request.params);
      const result = await db.query<{ storage_key: string; mime_type: string; status: string }>(
        `SELECT storage_key, mime_type, status FROM school_book_assets WHERE id = $1`,
        [id],
      );
      const asset = result.rows[0];
      if (!asset || asset.status !== "ready") throw notFound("تصویر پیدا نشد.");
      const bytes = await storage.read(asset.storage_key);
      if (!bytes) throw notFound("فایل تصویر در فضای ذخیره پیدا نشد.");
      reply.header("Content-Type", asset.mime_type);
      reply.header("Content-Length", String(bytes.byteLength));
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Cache-Control", "private, max-age=300");
      reply.header("Content-Disposition", "inline");
      return reply.send(bytes);
    },
  );

  app.patch(
    "/v1/admin/school/assets/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(AssetParams, request.params);
      const body = parseInput(AssetPatchSchema, request.body);
      const existing = await db.query<{ id: string; book_id: string; alt: string; caption: string; page: number | null; status: string }>(
        `SELECT id, book_id, alt, caption, page, status FROM school_book_assets WHERE id = $1`,
        [id],
      );
      const asset = existing.rows[0];
      if (!asset) throw notFound("تصویر پیدا نشد.");
      const updated = await db.query(
        `UPDATE school_book_assets SET alt = $2, caption = $3, page = $4, updated_at = now() WHERE id = $1
         RETURNING id, alt, caption, page`,
        [id, body.alt ?? asset.alt, body.caption ?? asset.caption, body.page !== undefined ? body.page : asset.page],
      );
      await db.query(
        `UPDATE school_lesson_assets SET alt = $2, caption = $3, page = $4 WHERE asset_id = $1`,
        [id, body.alt ?? asset.alt, body.caption ?? asset.caption, body.page !== undefined ? body.page : asset.page],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.asset.update",
        entity: "school_book_asset",
        entityId: id,
        diff: { before: asset, after: updated.rows[0], adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ asset: updated.rows[0] });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/lessons/:lessonId/assets",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id, lessonId } = parseInput(LessonParams, request.params);
      const query = parseInput(AssetUploadQuery, request.query ?? {});
      const lessonResult = await db.query<{ id: string; chapter_id: string; status: string }>(
        `SELECT l.id, l.chapter_id, b.status
           FROM school_book_lessons l JOIN school_books b ON b.id = l.book_id
          WHERE l.id = $1 AND l.book_id = $2 AND l.archived_at IS NULL AND l.staging_job_id IS NULL`,
        [lessonId, id],
      );
      const lesson = lessonResult.rows[0];
      if (!lesson) throw notFound("درس پیدا نشد.");
      if (lesson.status === "archived") throw conflict("کتاب بایگانی‌شده قابل ویرایش نیست.");
      const uploaded = await readUploadedImage(request, 8 * 1024 * 1024);
      const validation = validateImageBuffer(uploaded.buffer);
      if (!validation.ok) throw badRequest(validation.reason);
      const extension = validation.mime === "image/png" ? "png" : validation.mime === "image/webp" ? "webp" : "jpg";
      const storageKey = `${actor.id}/school-assets/${randomUUID()}.${extension}`;
      await storage.put(storageKey, uploaded.buffer, validation.mime);
      const originalPath = query.originalPath?.slice(0, 300) || uploaded.filename.slice(0, 200);
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO school_book_assets
           (book_id, storage_key, original_path, original_name, mime_type, size_bytes, sha256,
            width, height, alt, caption, page, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ready',$13)
         ON CONFLICT (book_id, sha256) DO UPDATE SET status = 'ready', updated_at = now()
         RETURNING id`,
        [
          id,
          storageKey,
          originalPath,
          uploaded.filename.slice(0, 200),
          validation.mime,
          uploaded.buffer.byteLength,
          validation.sha256,
          validation.width,
          validation.height,
          query.alt ?? "",
          query.caption ?? "",
          query.page ?? null,
          actor.id,
        ],
      );
      const assetId = inserted.rows[0]!.id;
      await db.query(
        `INSERT INTO school_lesson_assets (asset_id, book_id, chapter_id, lesson_id, original_path, alt, caption, page, order_index)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
                 COALESCE((SELECT max(order_index) + 1 FROM school_lesson_assets WHERE lesson_id = $4), 0))`,
        [assetId, id, lesson.chapter_id, lessonId, originalPath, query.alt ?? "", query.caption ?? "", query.page ?? null],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.lesson.asset.add",
        entity: "school_book",
        entityId: id,
        diff: { lessonId, assetId, originalPath, bytes: uploaded.buffer.byteLength, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.code(201).send({ assetId, lessonId, contentUrl: `/admin/school/assets/${assetId}/content` });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/lessons/:lessonId/assets/:assetId/replace",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id, lessonId, assetId } = parseInput(LessonAssetParams, request.params);
      const link = await db.query<{ original_path: string; alt: string; caption: string; page: number | null; storage_key: string; created_by: string | null }>(
        `SELECT la.original_path, la.alt, la.caption, la.page, a.storage_key, a.created_by
           FROM school_lesson_assets la JOIN school_book_assets a ON a.id = la.asset_id
          WHERE la.lesson_id = $1 AND la.lesson_id IN (SELECT id FROM school_book_lessons WHERE book_id = $2)
            AND la.asset_id = $3`,
        [lessonId, id, assetId],
      );
      const current = link.rows[0];
      if (!current) throw notFound("تصویر متصل به این درس پیدا نشد.");
      const uploaded = await readUploadedImage(request, 8 * 1024 * 1024);
      const validation = validateImageBuffer(uploaded.buffer);
      if (!validation.ok) throw badRequest(validation.reason);
      const extension = validation.mime === "image/png" ? "png" : validation.mime === "image/webp" ? "webp" : "jpg";
      const storageKey = `${actor.id}/school-assets/${randomUUID()}.${extension}`;
      await storage.put(storageKey, uploaded.buffer, validation.mime);
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO school_book_assets
           (book_id, storage_key, original_path, original_name, mime_type, size_bytes, sha256,
            width, height, alt, caption, page, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ready',$13)
         ON CONFLICT (book_id, sha256) DO UPDATE SET status = 'ready', updated_at = now()
         RETURNING id`,
        [
          id, storageKey, current.original_path, uploaded.filename.slice(0, 200), validation.mime,
          uploaded.buffer.byteLength, validation.sha256, validation.width, validation.height,
          current.alt, current.caption, current.page, actor.id,
        ],
      );
      const newAssetId = inserted.rows[0]!.id;
      await db.query(
        `UPDATE school_lesson_assets SET asset_id = $2 WHERE lesson_id = $1 AND asset_id = $3`,
        [lessonId, newAssetId, assetId],
      );
      const remaining = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM school_lesson_assets WHERE asset_id = $1`,
        [assetId],
      );
      if ((remaining.rows[0]?.count ?? 0) === 0) {
        await db.query(`UPDATE school_book_assets SET status = 'removed', updated_at = now() WHERE id = $1`, [assetId]);
      }
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.lesson.asset.replace",
        entity: "school_book",
        entityId: id,
        diff: { lessonId, fromAssetId: assetId, toAssetId: newAssetId, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ assetId: newAssetId, lessonId, contentUrl: `/admin/school/assets/${newAssetId}/content` });
    },
  );

  app.delete(
    "/v1/admin/school/books/:id/lessons/:lessonId/assets/:assetId",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id, lessonId, assetId } = parseInput(LessonAssetParams, request.params);
      const deleted = await db.query<{ id: string }>(
        `DELETE FROM school_lesson_assets
          WHERE lesson_id = $1 AND asset_id = $2
            AND lesson_id IN (SELECT id FROM school_book_lessons WHERE book_id = $3)
          RETURNING id`,
        [lessonId, assetId, id],
      );
      if (!deleted.rows[0]) throw notFound("تصویر متصل به این درس پیدا نشد.");
      const remaining = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM school_lesson_assets WHERE asset_id = $1`,
        [assetId],
      );
      if ((remaining.rows[0]?.count ?? 0) === 0) {
        const asset = await db.query<{ storage_key: string; created_by: string | null }>(
          `UPDATE school_book_assets SET status = 'removed', updated_at = now() WHERE id = $1
           RETURNING storage_key, created_by`,
          [assetId],
        );
        const row = asset.rows[0];
        if (row?.created_by) {
          await enqueueStorageDeleteOutbox(db, {
            key: row.storage_key,
            ownerUserId: row.created_by,
            source: "school_asset_unlink",
            sourceTable: "school_book_assets",
          }).catch(() => undefined);
        }
      }
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.lesson.asset.unlink",
        entity: "school_book",
        entityId: id,
        diff: { lessonId, assetId, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ lessonId, assetId, removed: true });
    },
  );

  // ===== Export package =====
  app.get(
    "/v1/admin/school/books/:id/export",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const bookResult = await db.query<Record<string, unknown>>(`SELECT * FROM school_books WHERE id = $1`, [id]);
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      const chapters = await db.query<{ id: string; title: string; order_index: number }>(
        `SELECT id, title, order_index FROM school_book_chapters
          WHERE book_id = $1 AND archived_at IS NULL AND staging_job_id IS NULL ORDER BY order_index, created_at`,
        [id],
      );
      const lessons = await db.query<{ id: string; chapter_id: string; title: string; content: string; order_index: number }>(
        `SELECT id, chapter_id, title, content, order_index FROM school_book_lessons
          WHERE book_id = $1 AND archived_at IS NULL AND staging_job_id IS NULL ORDER BY chapter_id, order_index, created_at`,
        [id],
      );
      const assets = await db.query<{ id: string; storage_key: string; original_path: string; original_name: string; mime_type: string }>(
        `SELECT id, storage_key, original_path, original_name, mime_type FROM school_book_assets
          WHERE book_id = $1 AND status = 'ready' AND staging_job_id IS NULL ORDER BY created_at`,
        [id],
      );
      const metadata = {
        schemaVersion: 1,
        title: book.title,
        gradeLevel: book.grade_level,
        educationPeriod: book.education_period,
        subject: book.subject,
        kind: book.kind,
        studyBranch: book.study_branch,
        studyField: book.study_field,
        edition: book.edition,
        author: book.author,
        publisher: book.publisher,
        sourceLabel: book.source_label,
        sourceUrl: book.source_url,
        licenseNote: book.license_note,
        description: book.description,
        contentFile: "book.md",
      };
      const lines: string[] = [];
      for (const chapter of chapters.rows) {
        lines.push(`# ${chapter.title}`, "");
        for (const lesson of lessons.rows.filter((item) => item.chapter_id === chapter.id)) {
          lines.push(`## ${lesson.title}`, "", lesson.content, "");
        }
      }
      const zip = new yazl.ZipFile();
      zip.addBuffer(Buffer.from(JSON.stringify(metadata, null, 2), "utf8"), "metadata.json");
      zip.addBuffer(Buffer.from(lines.join("\n"), "utf8"), "book.md");
      const usedPaths = new Set<string>(["metadata.json", "book.md"]);
      for (const asset of assets.rows) {
        const bytes = await storage.read(asset.storage_key);
        if (!bytes) continue;
        let path = asset.original_path && !asset.original_path.startsWith("/") ? asset.original_path : `images/${asset.original_name || asset.id}`;
        if (usedPaths.has(path)) path = `images/${asset.id}-${path.split("/").pop() ?? "image"}`;
        usedPaths.add(path);
        zip.addBuffer(bytes, path);
      }
      zip.end();
      const chunks: Buffer[] = [];
      await new Promise<void>((resolve, reject) => {
        zip.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
        zip.outputStream.on("error", reject);
        zip.outputStream.on("end", () => resolve());
      });
      const buffer = Buffer.concat(chunks);
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.export",
        entity: "school_book",
        entityId: id,
        diff: { bytes: buffer.byteLength, chapters: chapters.rows.length, lessons: lessons.rows.length, assets: assets.rows.length },
        ip: request.ip,
      });
      const filename = `${String(book.slug ?? "book")}-${String(book.edition ?? "1")}.zip`;
      return sendZip(reply, filename, buffer);
    },
  );

  // ===== Versions: compare / rollback / protect / retention =====
  app.get(
    "/v1/admin/school/books/:id/versions/compare",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const { id } = parseInput(BookIdParams, request.params);
      const query = parseInput(CompareQuery, request.query ?? {});
      const rows = await db.query<{ version: number; snapshot: SnapshotPayload }>(
        `SELECT version, snapshot FROM school_book_versions WHERE book_id = $1 AND version = ANY($2::int[])`,
        [id, [query.from, query.to]],
      );
      const fromRow = rows.rows.find((row) => row.version === query.from);
      const toRow = rows.rows.find((row) => row.version === query.to);
      if (!fromRow || !toRow) throw notFound("یکی از نسخه‌های انتخابی پیدا نشد.");
      const from = fromRow.snapshot ?? {};
      const to = toRow.snapshot ?? {};
      const metaFields = ["title", "author", "publisher", "subject", "kind", "education_period", "grade_level", "study_branch", "study_field", "edition", "description"];
      const metadataChanges: Array<{ field: string; before: unknown; after: unknown }> = [];
      for (const field of metaFields) {
        const before = (from.book ?? {})[field] ?? null;
        const after = (to.book ?? {})[field] ?? null;
        if (JSON.stringify(before) !== JSON.stringify(after)) metadataChanges.push({ field, before, after });
      }
      const indexLessons = (snapshot: SnapshotPayload) => {
        const chapterTitle = new Map((snapshot.chapters ?? []).map((chapter) => [String(chapter.id), String(chapter.title ?? "")]));
        const map = new Map<string, { title: string; content: string }>();
        for (const lesson of snapshot.lessons ?? []) {
          const key = snapshotLessonKey(chapterTitle.get(String(lesson.chapter_id)) ?? "", String(lesson.title ?? ""));
          map.set(key, { title: String(lesson.title ?? ""), content: String(lesson.content ?? "") });
        }
        return map;
      };
      const fromLessons = indexLessons(from);
      const toLessons = indexLessons(to);
      const addedLessons: string[] = [];
      const removedLessons: string[] = [];
      const changedLessons: string[] = [];
      let unchangedLessons = 0;
      for (const [key, value] of toLessons) {
        const before = fromLessons.get(key);
        if (!before) addedLessons.push(key);
        else if (before.content.trim() !== value.content.trim()) changedLessons.push(key);
        else unchangedLessons += 1;
      }
      for (const key of fromLessons.keys()) if (!toLessons.has(key)) removedLessons.push(key);

      const chapterTitles = (snapshot: SnapshotPayload) =>
        new Set((snapshot.chapters ?? []).map((chapter) => String(chapter.title ?? "").trim()));
      const fromChapters = chapterTitles(from);
      const toChapters = chapterTitles(to);
      const addedChapters = [...toChapters].filter((title) => !fromChapters.has(title));
      const removedChapters = [...fromChapters].filter((title) => !toChapters.has(title));

      const assetShas = (snapshot: SnapshotPayload) =>
        new Set((snapshot.assets ?? []).map((asset) => String(asset.sha256 ?? "")).filter(Boolean));
      const fromAssets = assetShas(from);
      const toAssets = assetShas(to);
      return reply.send({
        from: query.from,
        to: query.to,
        metadataChanges,
        chapters: { added: addedChapters, removed: removedChapters },
        lessons: {
          added: addedLessons,
          removed: removedLessons,
          changed: changedLessons,
          unchanged: unchangedLessons,
        },
        assets: {
          added: [...toAssets].filter((sha) => !fromAssets.has(sha)).length,
          removed: [...fromAssets].filter((sha) => !toAssets.has(sha)).length,
        },
      });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/versions/:version/rollback",
    { preHandler: [app.authenticate, app.requireAdmin("school.write"), app.requireAdmin("school.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id, version } = parseInput(VersionParams, request.params);
      const body = parseInput(ReasonSchema, request.body ?? {});
      const versionResult = await db.query<{ snapshot: SnapshotPayload }>(
        `SELECT snapshot FROM school_book_versions WHERE book_id = $1 AND version = $2`,
        [id, version],
      );
      const snapshot = versionResult.rows[0]?.snapshot;
      if (!snapshot) throw notFound("نسخهٔ انتخابی پیدا نشد.");
      const bookResult = await db.query<{ id: string; status: string; edition: string }>(
        `SELECT id, status, edition FROM school_books WHERE id = $1`,
        [id],
      );
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("کتاب بایگانی‌شده را ابتدا بازیابی کنید.");
      const chapters = snapshot.chapters ?? [];
      const lessons = snapshot.lessons ?? [];
      if (chapters.length === 0 || lessons.length === 0) {
        throw conflict("نسخهٔ انتخابی محتوای کافی برای بازگردانی ندارد.");
      }
      const runInTransaction = db.transaction ?? (<T>(work: (tx: typeof db) => Promise<T>) => work(db));
      const newVersion = await runInTransaction(async (tx) => {
        await tx.query(
          `UPDATE school_book_chapters SET archived_at = now(), updated_at = now()
            WHERE book_id = $1 AND archived_at IS NULL AND staging_job_id IS NULL`,
          [id],
        );
        await tx.query(
          `UPDATE school_book_lessons SET archived_at = now(), updated_at = now()
            WHERE book_id = $1 AND archived_at IS NULL AND staging_job_id IS NULL`,
          [id],
        );
        for (const chapter of chapters) {
          await tx.query(
            `INSERT INTO school_book_chapters (id, book_id, title, order_index, is_active, archived_at, staging_job_id)
             VALUES ($1,$2,$3,$4,$5,NULL,NULL)
             ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, order_index = EXCLUDED.order_index,
               is_active = EXCLUDED.is_active, archived_at = NULL, staging_job_id = NULL, updated_at = now()`,
            [
              String(chapter.id),
              id,
              String(chapter.title ?? ""),
              Number(chapter.order_index ?? 0),
              chapter.is_active !== false,
            ],
          );
        }
        for (const lesson of lessons) {
          await tx.query(
            `INSERT INTO school_book_lessons
               (id, book_id, chapter_id, title, order_index, content, page, is_active, archived_at, staging_job_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,NULL)
             ON CONFLICT (id) DO UPDATE SET chapter_id = EXCLUDED.chapter_id, title = EXCLUDED.title,
               order_index = EXCLUDED.order_index, content = EXCLUDED.content, page = EXCLUDED.page,
               is_active = EXCLUDED.is_active, archived_at = NULL, staging_job_id = NULL, updated_at = now()`,
            [
              String(lesson.id),
              id,
              String(lesson.chapter_id),
              String(lesson.title ?? ""),
              Number(lesson.order_index ?? 0),
              String(lesson.content ?? ""),
              lesson.page ?? null,
              lesson.is_active !== false,
            ],
          );
        }
        const bookSnapshot = snapshot.book ?? {};
        const field = (key: string, fallback: unknown) => (bookSnapshot[key] !== undefined ? bookSnapshot[key] : fallback);
        const previousBook = await tx.query<{ edition: string }>(`SELECT edition FROM school_books WHERE id = $1`, [id]);
        const edition = String(field("edition", previousBook.rows[0]?.edition ?? book.edition));
        await tx.query(
          `UPDATE school_books SET
             title = COALESCE($2, title), author = $3, publisher = $4, subject = COALESCE($5, subject),
             kind = COALESCE($6, kind), education_period = COALESCE($7, education_period),
             grade_level = COALESCE($8, grade_level), study_branch = $9, study_field = $10,
             edition = $11, source_label = COALESCE($12, source_label), source_url = $13,
             license_note = COALESCE($14, license_note), description = COALESCE($15, description),
             updated_at = now()
           WHERE id = $1`,
          [
            id,
            bookSnapshot.title ?? null,
            bookSnapshot.author ?? null,
            bookSnapshot.publisher ?? null,
            bookSnapshot.subject ?? null,
            bookSnapshot.kind ?? null,
            bookSnapshot.education_period ?? null,
            bookSnapshot.grade_level ?? null,
            bookSnapshot.study_branch ?? null,
            bookSnapshot.study_field ?? null,
            edition,
            bookSnapshot.source_label ?? null,
            bookSnapshot.source_url ?? null,
            bookSnapshot.license_note ?? null,
            bookSnapshot.description ?? null,
          ],
        );
        let chunkTotal = 0;
        for (const lesson of lessons) {
          const content = String(lesson.content ?? "");
          if (!content.trim()) continue;
          chunkTotal += await rebuildLessonChunks(
            { db: tx, providers: deps.providers },
            actor.id,
            { id, edition },
            String(lesson.chapter_id),
            String(lesson.id),
            content,
            lesson.page === undefined || lesson.page === null ? null : Number(lesson.page),
          );
        }
        void chunkTotal;
        const next = await snapshotBookVersion(tx, id, actor.id, `rollback:${version}: ${body.reason}`, {
          source: "rollback",
          protected: true,
        });
        return next;
      });
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.version.rollback",
        entity: "school_book",
        entityId: id,
        diff: { restoredVersion: version, newVersion, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ bookId: id, restoredVersion: version, version: newVersion });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/versions/:version/protect",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id, version } = parseInput(VersionParams, request.params);
      const body = parseInput(ProtectSchema, request.body ?? {});
      const updated = await db.query<{ version: number; protected: boolean }>(
        `UPDATE school_book_versions SET protected = $3 WHERE book_id = $1 AND version = $2 RETURNING version, protected`,
        [id, version, body.protected],
      );
      if (!updated.rows[0]) throw notFound("نسخهٔ انتخابی پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.version.protect",
        entity: "school_book",
        entityId: id,
        diff: { version, protected: body.protected, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ version, protected: body.protected });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/versions/retention",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(RetentionSchema, request.body);
      const deleted = await db.query<{ version: number }>(
        `DELETE FROM school_book_versions v
          WHERE v.book_id = $1 AND v.protected = false
            AND v.version NOT IN (
              SELECT version FROM school_book_versions WHERE book_id = $1 ORDER BY version DESC LIMIT $2
            )
          RETURNING v.version`,
        [id, body.keep],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.version.retention",
        entity: "school_book",
        entityId: id,
        diff: { keep: body.keep, deletedVersions: deleted.rows.map((row) => row.version), reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ deleted: deleted.rows.map((row) => row.version), keep: body.keep });
    },
  );

  // ===== QA test (read-only; no learner mastery writes) =====
  app.post(
    "/v1/admin/school/qa",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const body = parseInput(QaSchema, request.body);
      const bookResult = await db.query<{ id: string; title: string; edition: string }>(
        `SELECT id, title, edition FROM school_books WHERE id = $1`,
        [body.bookId],
      );
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      let chapterTitle: string | null = null;
      let lessonTitle: string | null = null;
      if (body.chapterId) {
        const chapter = await db.query<{ title: string }>(
          `SELECT title FROM school_book_chapters WHERE id = $1 AND book_id = $2 AND archived_at IS NULL`,
          [body.chapterId, body.bookId],
        );
        if (!chapter.rows[0]) throw notFound("فصل انتخاب‌شده در این کتاب پیدا نشد.");
        chapterTitle = chapter.rows[0].title;
      }
      if (body.lessonId) {
        const lesson = await db.query<{ title: string; chapter_id: string }>(
          `SELECT title, chapter_id FROM school_book_lessons WHERE id = $1 AND book_id = $2 AND archived_at IS NULL`,
          [body.lessonId, body.bookId],
        );
        if (!lesson.rows[0]) throw notFound("درس انتخاب‌شده در این کتاب پیدا نشد.");
        lessonTitle = lesson.rows[0].title;
        if (body.chapterId && lesson.rows[0].chapter_id !== body.chapterId) {
          throw badRequest("درس انتخاب‌شده به فصل انتخاب‌شده تعلق ندارد.");
        }
      }
      const chunks = await retrieveSchoolChunks(
        { db, providers: deps.providers },
        {
          bookId: book.id,
          edition: book.edition,
          chapterId: body.chapterId ?? null,
          lessonId: body.lessonId ?? null,
          question: body.question,
          limit: 5,
          includeInactive: true,
        },
      );
      const imagesByLesson = await loadLessonImages(
        db,
        [...new Set(chunks.map((chunk) => chunk.lesson_id))],
      );
      const sources = chunks.map((chunk, index) => ({
        index: index + 1,
        chunkId: chunk.id,
        bookId: book.id,
        bookTitle: chunk.book_title,
        edition: chunk.edition,
        chapterId: chunk.chapter_id,
        chapterTitle: chunk.chapter_title,
        lessonId: chunk.lesson_id,
        lessonTitle: chunk.lesson_title,
        page: chunk.page,
        content: chunk.content.slice(0, 1200),
        cosine: typeof chunk.similarity === "number" ? chunk.similarity : null,
        textRank: typeof chunk.text_rank === "number" ? chunk.text_rank : null,
        images: (imagesByLesson.get(chunk.lesson_id) ?? []).map((image) => ({
          assetId: image.assetId,
          originalPath: image.originalPath,
          alt: image.alt,
          caption: image.caption,
          page: image.page,
          contentUrl: `/admin/school/assets/${image.assetId}/content`,
        })),
      }));
      let answer: string | null = null;
      if (sources.length > 0) {
        try {
          const scopeLabel = `${book.title}${chapterTitle ? ` / ${chapterTitle}` : ""}${lessonTitle ? ` / ${lessonTitle}` : ""}`;
          const messages = buildSchoolTutorMessages({
            question: body.question,
            history: [],
            style: "complete",
            context: chunks.map((chunk) => redactSensitiveText(chunk.content)),
            outsideBook: false,
            scopeLabel,
          });
          let text = "";
          for await (const token of deps.providers.chat.chat(messages, { temperature: 0.2, maxTokens: 600 })) {
            text += token;
            if (text.length > 4000) break;
          }
          answer = text;
        } catch {
          answer = null;
        }
      }
      return reply.send({
        bookId: book.id,
        bookTitle: book.title,
        edition: book.edition,
        question: body.question,
        sources,
        answer,
        notFound: sources.length === 0,
        note: "این آزمون فقط برای بازبینی مدیر است و هیچ شاهد/mastery دانش‌آموزی نمی‌سازد.",
      });
    },
  );

  // ===== Aggregate usage analytics (no private chat content) =====
  app.get(
    "/v1/admin/school/books/:id/usage",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const { id } = parseInput(BookIdParams, request.params);
      const book = await db.query<{ id: string }>(`SELECT id FROM school_books WHERE id = $1`, [id]);
      if (!book.rows[0]) throw notFound("کتاب پیدا نشد.");
      const counts = await db.query<{
        evidence_events: number;
        selected_learners: number;
        quizzes: number;
        chat_threads: number;
        mastered_lessons: number;
        progress_learners: number;
      }>(
        `SELECT
           (SELECT count(*)::int FROM learning_evidence_events WHERE book_id = $1) AS evidence_events,
           (SELECT count(*)::int FROM learner_school_books WHERE book_id = $1 AND removed_at IS NULL) AS selected_learners,
           (SELECT count(*)::int FROM quizzes WHERE school_book_id = $1 AND context = 'school') AS quizzes,
           (SELECT count(*)::int FROM chat_threads WHERE school_book_id = $1 AND context = 'school') AS chat_threads,
           (SELECT count(*)::int FROM school_mastery WHERE book_id = $1 AND scope_type = 'lesson' AND status = 'secure') AS mastered_lessons,
           (SELECT count(DISTINCT p.user_id)::int FROM learner_lesson_progress p
              JOIN school_book_lessons l ON l.id = p.lesson_id WHERE l.book_id = $1) AS progress_learners`,
        [id],
      );
      return reply.send({ bookId: id, usage: counts.rows[0] });
    },
  );
}

