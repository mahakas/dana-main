import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { previewExamImport, processExamImportJob, type ImportJobRow } from "../lib/contentImport.js";
import { ImportQuestionSchema } from "../lib/examImport.js";
import { conflict, forbidden, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه معتبر نیست") });
const RequestIdParamsSchema = z.object({ id: z.string().uuid("شناسه درخواست معتبر نیست") });
const VersionParamsSchema = z.object({
  id: z.string().uuid("شناسه معتبر نیست"),
  version: z.coerce.number().int().min(1).max(100000),
});

const ImportBodySchema = z.object({
  format: z.enum(["json", "markdown"]),
  filename: z.string().trim().max(200).optional(),
  content: z.string().min(1, "محتوای ایمپورت خالی است").max(12 * 1024 * 1024),
});

const ImportQuerySchema = z.object({
  format: z.enum(["json", "markdown"]).optional(),
});

const ExamListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(["all", "active", "inactive", "archived"]).default("all"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const ArchiveRequestListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(["all", "pending", "executed", "rejected"]).default("all"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const ExamPatchSchema = z
  .object({
    nameFa: z.string().trim().min(2).max(200).optional(),
    nameEn: z.string().trim().max(200).nullable().optional(),
    country: z.string().trim().max(80).nullable().optional(),
    grade: z.string().trim().max(80).nullable().optional(),
    examType: z.string().trim().max(80).nullable().optional(),
    description: z.string().max(5000).nullable().optional(),
    instructions: z.string().max(5000).nullable().optional(),
    durationMinutes: z.number().int().min(5).max(600).optional(),
    topics: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
    isActive: z.boolean().optional(),
    questions: z.array(ImportQuestionSchema).min(1).max(2000).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "حداقل یک فیلد برای ویرایش لازم است" });

const ArchiveRequestSchema = z.object({
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(1000),
});

const ArchiveDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(1000).optional(),
});

const RestoreSchema = z.object({
  reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(1000),
});

interface ExamAdminRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name_fa: string;
  name_en: string | null;
  country: string | null;
  grade: string | null;
  exam_type: string | null;
  description: string | null;
  instructions: string | null;
  duration_minutes: number;
  topics: unknown;
  is_active: boolean;
  version: number;
  published_at: string | Date | null;
  deleted_at: string | Date | null;
  archive_reason: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  question_count?: number;
}

function toExamAdmin(row: ExamAdminRow) {
  return {
    id: row.id,
    slug: row.slug,
    nameFa: row.name_fa,
    nameEn: row.name_en,
    country: row.country,
    grade: row.grade,
    examType: row.exam_type,
    description: row.description,
    instructions: row.instructions,
    durationMinutes: row.duration_minutes,
    topics: Array.isArray(row.topics) ? row.topics : [],
    isActive: row.is_active,
    version: row.version,
    publishedAt: row.published_at,
    deletedAt: row.deleted_at,
    archiveReason: row.archive_reason,
    questionCount: row.question_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toJobSummary(row: ImportJobRow) {
  const preview = (row.preview ?? null) as { summary?: unknown; errors?: unknown } | null;
  return {
    id: row.id,
    kind: row.kind,
    format: row.format,
    filename: row.filename,
    status: row.status,
    error: row.error,
    previewSummary: preview?.summary ?? null,
    report: row.report ?? null,
    createdBy: row.created_by,
    confirmedBy: row.confirmed_by,
    createdAt: (row as unknown as { created_at?: unknown }).created_at ?? null,
    confirmedAt: (row as unknown as { confirmed_at?: unknown }).confirmed_at ?? null,
    completedAt: (row as unknown as { completed_at?: unknown }).completed_at ?? null,
  };
}

function formatFromFilename(filename: string | undefined): "json" | "markdown" | null {
  if (!filename) return null;
  const lower = filename.toLowerCase();
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  return null;
}

function decodeUtf8(buffer: Buffer): string {
  if (buffer.includes(0)) {
    throw problem({ status: 422, title: "درخواست نامعتبر", detail: "فایل متنی نباید بایت صفر داشته باشد." });
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw problem({ status: 422, title: "درخواست نامعتبر", detail: "فایل باید متن UTF-8 معتبر باشد." });
  }
}

async function readImportInput(
  request: FastifyRequest,
  deps: RouteDeps,
): Promise<{ format: "json" | "markdown"; filename?: string; content: string }> {
  const maxMb = await readSettingValue(deps.db, "content_import_max_mb");
  const maxBytes = maxMb * 1024 * 1024;
  if (request.isMultipart()) {
    const query = parseInput(ImportQuerySchema, request.query ?? {});
    let file;
    try {
      file = await request.file({ limits: { fileSize: maxBytes, files: 1 } });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT") {
        throw problem({ status: 413, title: "حجم فایل بیش از حد مجاز", detail: `حداکثر حجم فایل ${maxMb} مگابایت است.` });
      }
      throw error;
    }
    if (!file) {
      throw problem({ status: 422, title: "درخواست نامعتبر", detail: "فایل ارسال نشده یا خالی است." });
    }
    const buffer = await file.toBuffer();
    if (buffer.byteLength === 0) {
      throw problem({ status: 422, title: "درخواست نامعتبر", detail: "فایل ارسال‌شده خالی است." });
    }
    if (buffer.byteLength > maxBytes) {
      throw problem({ status: 413, title: "حجم فایل بیش از حد مجاز", detail: `حداکثر حجم فایل ${maxMb} مگابایت است.` });
    }
    const format = query.format ?? formatFromFilename(file.filename);
    if (!format) {
      throw problem({
        status: 422,
        title: "درخواست نامعتبر",
        detail: "فرمت فایل باید json یا markdown باشد (پسوند json/md یا پارامتر format).",
      });
    }
    return { format, filename: file.filename, content: decodeUtf8(buffer) };
  }

  const body = parseInput(ImportBodySchema, request.body);
  if (Buffer.byteLength(body.content, "utf8") > maxBytes) {
    throw problem({ status: 413, title: "حجم فایل بیش از حد مجاز", detail: `حداکثر حجم فایل ${maxMb} مگابایت است.` });
  }
  if (body.content.includes("\u0000")) {
    throw problem({ status: 422, title: "درخواست نامعتبر", detail: "محتوای ایمپورت نباید نویسهٔ صفر داشته باشد." });
  }
  return { format: body.format, filename: body.filename, content: body.content };
}

/**
 * مسیرهای ادمین محتوا (سند ۲۰ §۹ و §۱۶٫۵): کاتالوگ امتحانات، ایمپورت با
 * پیش‌نمایش/تأیید/صف/گزارش، ویرایش تک‌صفحه‌ای با تاریخچه نسخه، و حذف آرشیوی
 * با چهار چشم. همهٔ نوشتن‌ها X-Admin-Reason و audit دارند.
 */
export async function registerAdminContentRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.get(
    "/v1/admin/content/exams",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(ExamListQuerySchema, request.query ?? {});
      const where: string[] = [];
      const params: unknown[] = [];
      if (query.q) {
        params.push(`%${query.q}%`);
        const like = `$${params.length}`;
        where.push(
          `(e.name_fa ILIKE ${like} OR e.name_en ILIKE ${like} OR e.slug ILIKE ${like}
            OR e.country ILIKE ${like} OR e.grade ILIKE ${like} OR e.exam_type ILIKE ${like})`,
        );
      }
      if (query.status === "archived") where.push("e.deleted_at IS NOT NULL");
      else if (query.status === "active") where.push("e.deleted_at IS NULL AND e.is_active");
      else if (query.status === "inactive") where.push("e.deleted_at IS NULL AND NOT e.is_active");
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const limitParam = params.length + 1;
      const offsetParam = params.length + 2;
      const result = await db.query<ExamAdminRow & { filtered_total?: number }>(
        `SELECT e.*,
                (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count,
                count(*) OVER()::int AS filtered_total
           FROM official_exams e
           ${whereSql}
          ORDER BY e.deleted_at NULLS FIRST, e.updated_at DESC
          LIMIT $${limitParam} OFFSET $${offsetParam}`,
        [...params, query.limit, query.offset],
      );
      const counts = await db.query<{
        all: number;
        active: number;
        inactive: number;
        archived: number;
        questions: number;
      }>(
        `SELECT count(*)::int AS all,
                count(*) FILTER (WHERE deleted_at IS NULL AND is_active)::int AS active,
                count(*) FILTER (WHERE deleted_at IS NULL AND NOT is_active)::int AS inactive,
                count(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS archived,
                (SELECT count(*)::int FROM official_exam_questions) AS questions
           FROM official_exams`,
      );
      return reply.send({
        items: result.rows.map(toExamAdmin),
        total: result.rows[0]?.filtered_total ?? 0,
        counts: counts.rows[0] ?? { all: 0, active: 0, inactive: 0, archived: 0, questions: 0 },
      });
    },
  );

  app.get(
    "/v1/admin/content/exams/import",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      const result = await db.query<ImportJobRow>(
        `SELECT id, kind, format, filename, raw_content, payload, preview, report, status, error,
                created_by, confirmed_by, created_at, confirmed_at, completed_at
           FROM content_import_jobs
          ORDER BY created_at DESC
          LIMIT 50`,
      );
      return reply.send({ items: result.rows.map(toJobSummary) });
    },
  );

  app.get(
    "/v1/admin/content/exams/archive-requests",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(ArchiveRequestListQuerySchema, request.query ?? {});
      const where: string[] = [];
      const params: unknown[] = [];
      if (query.status !== "all") {
        params.push(query.status);
        where.push(`r.status = $${params.length}`);
      }
      if (query.q) {
        params.push(`%${query.q}%`);
        const like = `$${params.length}`;
        where.push(
          `(e.name_fa ILIKE ${like} OR e.slug ILIKE ${like} OR r.reason ILIKE ${like}
            OR u.name ILIKE ${like} OR u.phone ILIKE ${like})`,
        );
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const limitParam = params.length + 1;
      const offsetParam = params.length + 2;
      const result = await db.query(
        `SELECT r.id, r.exam_id, r.reason, r.requested_by, r.status, r.decided_by, r.decided_at, r.created_at,
                e.slug, e.name_fa,
                u.name AS requested_by_name, u.phone AS requested_by_phone,
                d.name AS decided_by_name,
                count(*) OVER()::int AS filtered_total
           FROM content_exam_archive_requests r
           JOIN official_exams e ON e.id = r.exam_id
           LEFT JOIN users u ON u.id = r.requested_by
           LEFT JOIN users d ON d.id = r.decided_by
           ${whereSql}
          ORDER BY r.created_at DESC
          LIMIT $${limitParam} OFFSET $${offsetParam}`,
        [...params, query.limit, query.offset],
      );
      const counts = await db.query<{ all: number; pending: number; executed: number; rejected: number }>(
        `SELECT count(*)::int AS all,
                count(*) FILTER (WHERE status = 'pending')::int AS pending,
                count(*) FILTER (WHERE status = 'executed')::int AS executed,
                count(*) FILTER (WHERE status = 'rejected')::int AS rejected
           FROM content_exam_archive_requests`,
      );
      return reply.send({
        items: result.rows,
        total: (result.rows[0] as { filtered_total?: number } | undefined)?.filtered_total ?? 0,
        counts: counts.rows[0] ?? { all: 0, pending: 0, executed: 0, rejected: 0 },
      });
    },
  );

  app.get(
    "/v1/admin/content/exams/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const examResult = await db.query<ExamAdminRow>(
        `SELECT e.*,
                (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count
           FROM official_exams e WHERE e.id = $1`,
        [id],
      );
      const exam = examResult.rows[0];
      if (!exam) throw notFound("امتحان پیدا نشد.");
      const questions = await db.query(
        `SELECT id, subject_id, prompt, options, answer, explanation, difficulty, year, order_idx
           FROM official_exam_questions WHERE exam_id = $1 ORDER BY order_idx ASC, id ASC`,
        [id],
      );
      const versions = await db.query(
        `SELECT v.version, v.reason, v.created_by, v.created_at, u.name AS created_by_name
           FROM official_exam_versions v
           LEFT JOIN users u ON u.id = v.created_by
          WHERE v.exam_id = $1 ORDER BY v.version DESC`,
        [id],
      );
      return reply.send({ exam: toExamAdmin(exam), questions: questions.rows, versions: versions.rows });
    },
  );

  app.get(
    "/v1/admin/content/exams/:id/versions",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const versions = await db.query(
        `SELECT v.version, v.snapshot, v.reason, v.created_by, v.created_at, u.name AS created_by_name
           FROM official_exam_versions v
           LEFT JOIN users u ON u.id = v.created_by
          WHERE v.exam_id = $1 ORDER BY v.version DESC`,
        [id],
      );
      return reply.send({ items: versions.rows });
    },
  );

  // ویرایش تک‌صفحه‌ای با ثبت نسخه: تغییر فیلدها و/یا جای‌گزینی سؤال‌ها.
  app.patch(
    "/v1/admin/content/exams/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(ExamPatchSchema, request.body);
      const actor = currentUser(request);
      let beforeExam: Record<string, unknown> | null = null;
      const updated = await (db.transaction ?? (<T>(work: (tx: typeof db) => Promise<T>) => work(db)))(async (tx) => {
        const currentResult = await tx.query<ExamAdminRow>(
          `SELECT e.*,
                  (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count
             FROM official_exams e WHERE e.id = $1 FOR UPDATE`,
          [id],
        );
        const current = currentResult.rows[0];
        if (!current) throw notFound("امتحان پیدا نشد.");
        if (current.deleted_at) throw conflict("امتحان آرشیو شده است؛ ابتدا آن را بازگردانی کنید.");
        const oldSnapshot = {
          exam: {
            slug: current.slug,
            nameFa: current.name_fa,
            nameEn: current.name_en,
            country: current.country,
            grade: current.grade,
            examType: current.exam_type,
            description: current.description,
            instructions: current.instructions,
            durationMinutes: current.duration_minutes,
            topics: current.topics,
            isActive: current.is_active,
            version: current.version,
          },
          questions: (
            await tx.query(`SELECT prompt, options, answer, explanation, difficulty, year, order_idx FROM official_exam_questions WHERE exam_id = $1 ORDER BY order_idx, id`, [id])
          ).rows,
        };
        beforeExam = oldSnapshot.exam;
        await tx.query(
          `INSERT INTO official_exam_versions (exam_id, version, snapshot, reason, created_by)
           VALUES ($1, $2, $3::jsonb, $4, $5) ON CONFLICT (exam_id, version) DO NOTHING`,
          [id, current.version, JSON.stringify(oldSnapshot), "admin-edit (before)", actor.id],
        );
        const nextVersion = current.version + 1;
        await tx.query(
          `UPDATE official_exams
              SET name_fa = $2, name_en = $3, country = $4, grade = $5, exam_type = $6,
                  description = $7, instructions = $8, duration_minutes = $9, topics = $10::jsonb,
                  is_active = $11, version = $12, updated_at = now(), updated_by = $13
            WHERE id = $1`,
          [
            id,
            body.nameFa ?? current.name_fa,
            body.nameEn !== undefined ? body.nameEn : current.name_en,
            body.country !== undefined ? body.country : current.country,
            body.grade !== undefined ? body.grade : current.grade,
            body.examType !== undefined ? body.examType : current.exam_type,
            body.description !== undefined ? body.description : current.description,
            body.instructions !== undefined ? body.instructions : current.instructions,
            body.durationMinutes ?? current.duration_minutes,
            JSON.stringify(body.topics ?? (Array.isArray(current.topics) ? current.topics : [])),
            body.isActive ?? current.is_active,
            nextVersion,
            actor.id,
          ],
        );
        if (body.questions) {
          await tx.query(`DELETE FROM official_exam_questions WHERE exam_id = $1`, [id]);
          for (let index = 0; index < body.questions.length; index += 1) {
            const question = body.questions[index];
            if (!question) continue;
            await tx.query(
              `INSERT INTO official_exam_questions
                 (exam_id, subject_id, prompt, options, answer, explanation, difficulty, year, order_idx)
               VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9)`,
              [
                id,
                question.subjectId ?? null,
                question.prompt,
                JSON.stringify(question.options),
                JSON.stringify({ correct: question.answer }),
                question.explanation ?? null,
                question.difficulty,
                question.year ?? null,
                question.orderIdx ?? index,
              ],
            );
          }
        }
        const questionsNow = await tx.query(
          `SELECT prompt, options, answer, explanation, difficulty, year, order_idx FROM official_exam_questions WHERE exam_id = $1 ORDER BY order_idx, id`,
          [id],
        );
        await tx.query(
          `INSERT INTO official_exam_versions (exam_id, version, snapshot, reason, created_by)
           VALUES ($1, $2, $3::jsonb, $4, $5)
           ON CONFLICT (exam_id, version) DO UPDATE SET snapshot = EXCLUDED.snapshot, reason = EXCLUDED.reason`,
          [
            id,
            nextVersion,
            JSON.stringify({ exam: { ...oldSnapshot.exam, ...body, version: nextVersion }, questions: questionsNow.rows }),
            "admin-edit",
            actor.id,
          ],
        );
        const fresh = await tx.query<ExamAdminRow>(
          `SELECT e.*, (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count
             FROM official_exams e WHERE e.id = $1`,
          [id],
        );
        return fresh.rows[0]!;
      });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.content.exam.update",
        entity: "official_exam",
        entityId: id,
        diff: {
          fields: Object.keys(body),
          before: beforeExam,
          after: toExamAdmin(updated),
          adminReason: request.adminReason,
        },
        ip: request.ip,
      });
      return reply.send({ exam: toExamAdmin(updated) });
    },
  );

  // بازگردانی یک نسخهٔ قبلی به‌عنوان نسخهٔ جدید (تاریخچه حفظ می‌شود).
  app.post(
    "/v1/admin/content/exams/:id/versions/:version/restore",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const { id, version } = parseInput(VersionParamsSchema, request.params);
      const actor = currentUser(request);
      const versionResult = await db.query<{ snapshot: Record<string, unknown> }>(
        `SELECT snapshot FROM official_exam_versions WHERE exam_id = $1 AND version = $2`,
        [id, version],
      );
      const snapshot = versionResult.rows[0]?.snapshot as
        | {
            exam?: Record<string, unknown>;
            questions?: Array<Record<string, unknown>>;
          }
        | undefined;
      if (!snapshot?.exam) throw notFound("نسخه پیدا نشد.");
      const exam = snapshot.exam;
      const questions = snapshot.questions ?? [];
      try {
        const restored = await (db.transaction ?? (<T>(work: (tx: typeof db) => Promise<T>) => work(db)))(async (tx) => {
          const current = await tx.query<ExamAdminRow>(`SELECT * FROM official_exams WHERE id = $1 FOR UPDATE`, [id]);
          const row = current.rows[0];
          if (!row) throw notFound("امتحان پیدا نشد.");
          const nextVersion = row.version + 1;
          await tx.query(
            `UPDATE official_exams
                SET name_fa = $2, description = $3, duration_minutes = $4, topics = $5::jsonb,
                    version = $6, updated_at = now(), updated_by = $7
              WHERE id = $1`,
            [
              id,
              String(exam.nameFa ?? row.name_fa),
              (exam.description as string | null | undefined) ?? null,
              Number(exam.durationMinutes ?? row.duration_minutes),
              JSON.stringify(Array.isArray(exam.topics) ? exam.topics : []),
              nextVersion,
              actor.id,
            ],
          );
          await tx.query(`DELETE FROM official_exam_questions WHERE exam_id = $1`, [id]);
          for (let index = 0; index < questions.length; index += 1) {
            const q = questions[index] as Record<string, unknown>;
            const options = Array.isArray(q.options) ? q.options : [];
            const answerRaw = q.answer as { correct?: number } | number | undefined;
            const correct = typeof answerRaw === "number" ? answerRaw : Number(answerRaw?.correct ?? 0);
            await tx.query(
              `INSERT INTO official_exam_questions (exam_id, prompt, options, answer, explanation, difficulty, year, order_idx)
               VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8)`,
              [
                id,
                String(q.prompt ?? ""),
                JSON.stringify(options),
                JSON.stringify({ correct }),
                (q.explanation as string | null | undefined) ?? null,
                Number(q.difficulty ?? 2),
                q.year === null || q.year === undefined ? null : Number(q.year),
                Number(q.orderIdx ?? index),
              ],
            );
          }
          await tx.query(
            `INSERT INTO official_exam_versions (exam_id, version, snapshot, reason, created_by)
             VALUES ($1, $2, $3::jsonb, $4, $5)`,
            [
              id,
              nextVersion,
              JSON.stringify({ ...snapshot, exam: { ...exam, version: nextVersion } }),
              `restore:v${version}`,
              actor.id,
            ],
          );
          return nextVersion;
        });
        await writeAudit(db, {
          actorId: actor.id,
          action: "admin.content.exam.version.restore",
          entity: "official_exam",
          entityId: id,
          diff: { restoredVersion: version, newVersion: restored, adminReason: request.adminReason },
          ip: request.ip,
        });
        return reply.send({ restored: true, version: restored });
      } catch (error) {
        if ((error as { code?: string }).code === "23505") throw conflict("بازگردانی این نسخه با نسخهٔ موجود تداخل دارد؛ دوباره تلاش کنید.");
        throw error;
      }
    },
  );

  // پیش‌نمایش ایمپورت: JSON در بدنه یا multipart فایل (json/md). خروجی diff است.
  app.post(
    "/v1/admin/content/exams/import/preview",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const input = await readImportInput(request, deps);
      const { preview } = await previewExamImport(db, input.content, input.format);
      const idemHeader = request.headers["idempotency-key"];
      const idempotencyKey = typeof idemHeader === "string" && idemHeader.trim() ? idemHeader.trim().slice(0, 200) : null;
      if (idempotencyKey) {
        const existing = await db.query<ImportJobRow>(
          `SELECT * FROM content_import_jobs WHERE idempotency_key = $1 LIMIT 1`,
          [idempotencyKey],
        );
        if (existing.rows[0]) {
          return reply.send({
            jobId: existing.rows[0].id,
            status: existing.rows[0].status,
            preview: existing.rows[0].preview,
            alreadyExists: true,
          });
        }
      }
      const inserted = await db.query<{ id: string; created_at: string | Date }>(
        `INSERT INTO content_import_jobs (kind, format, filename, raw_content, preview, status, created_by, idempotency_key)
         VALUES ('official_exam', $1, $2, $3, $4::jsonb, 'preview', $5, $6)
         RETURNING id, created_at`,
        [input.format, input.filename ?? null, input.content, JSON.stringify(preview), actor.id, idempotencyKey],
      );
      const job = inserted.rows[0];
      if (!job) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت پیش‌نمایش ایمپورت ناموفق بود." });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.content.import.preview",
        entity: "content_import_job",
        entityId: job.id,
        diff: {
          format: input.format,
          filename: input.filename ?? null,
          summary: preview.summary,
          adminReason: request.adminReason,
        },
        ip: request.ip,
      });
      return reply.code(201).send({ jobId: job.id, status: "preview", preview, createdAt: job.created_at });
    },
  );

  app.get(
    "/v1/admin/content/exams/import/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const result = await db.query<ImportJobRow>(
        `SELECT id, kind, format, filename, raw_content, payload, preview, report, status, error,
                created_by, confirmed_by, created_at, confirmed_at, completed_at
           FROM content_import_jobs WHERE id = $1`,
        [id],
      );
      const job = result.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      return reply.send({ ...toJobSummary(job), preview: job.preview });
    },
  );

  // تأیید ایمپورت: فقط پیش‌نمایش بدون خطا؛ ثبت در صف BullMQ برای کارگر.
  app.post(
    "/v1/admin/content/exams/import/:id/confirm",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const existingResult = await db.query<ImportJobRow>(`SELECT * FROM content_import_jobs WHERE id = $1`, [id]);
      const existing = existingResult.rows[0];
      if (!existing) throw notFound("کار ایمپورت پیدا نشد.");
      if (["queued", "processing", "completed"].includes(existing.status)) {
        return reply.code(202).send({ jobId: id, status: existing.status, alreadyConfirmed: true });
      }
      if (existing.status !== "preview") {
        throw conflict("این کار ایمپورت در وضعیت قابل تأیید نیست.");
      }
      const preview = existing.preview as { summary?: { create?: number; update?: number; errors?: number } } | null;
      if ((preview?.summary?.errors ?? 0) > 0) {
        throw conflict("این ایمپورت خطا دارد؛ ابتدا خطاها را اصلاح کنید.");
      }
      if ((preview?.summary?.create ?? 0) + (preview?.summary?.update ?? 0) === 0) {
        throw conflict("این ایمپورت موردی برای ایجاد یا به‌روزرسانی ندارد.");
      }
      const updated = await db.query<{ id: string }>(
        `UPDATE content_import_jobs
            SET status = 'queued', confirmed_by = $2, confirmed_at = now(), error = NULL
          WHERE id = $1 AND status = 'preview' RETURNING id`,
        [id, actor.id],
      );
      if (!updated.rows[0]) {
        const raced = await db.query<ImportJobRow>(`SELECT * FROM content_import_jobs WHERE id = $1`, [id]);
        return reply.code(202).send({ jobId: id, status: raced.rows[0]?.status ?? "queued", alreadyConfirmed: true });
      }
      try {
        await deps.contentQueue.enqueueExamImport(id);
      } catch {
        await db.query(
          `UPDATE content_import_jobs SET status = 'preview', confirmed_by = NULL, confirmed_at = NULL, error = $2 WHERE id = $1`,
          [id, "queue-unavailable"],
        );
        throw problem({
          status: 503,
          title: "صف پردازش در دسترس نیست",
          detail: "اتصال به صف پس‌زمینه برقرار نشد؛ کمی بعد دوباره تأیید کنید.",
          code: "queue-unavailable",
        });
      }
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.content.import.confirm",
        entity: "content_import_job",
        entityId: id,
        diff: { summary: preview?.summary ?? null, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.code(202).send({ jobId: id, status: "queued" });
    },
  );

  app.get(
    "/v1/admin/content/exams/import/:id/report",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const result = await db.query<ImportJobRow>(`SELECT status, report, error FROM content_import_jobs WHERE id = $1`, [id]);
      const job = result.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      if (!job.report) throw conflict("گزارش این ایمپورت هنوز آماده نیست.");
      reply.header("Content-Disposition", `attachment; filename="dana-import-report-${id}.json"`);
      reply.header("Content-Type", "application/json; charset=utf-8");
      return reply.send(JSON.stringify(job.report, null, 2));
    },
  );

  // درخواست حذف آرشیوی (soft delete) — تأیید با ادمین دوم؛ استثنای owner در تصمیم‌گیری.
  app.post(
    "/v1/admin/content/exams/:id/archive-request",
    { preHandler: [app.authenticate, app.requireAdmin("content.archive")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(ArchiveRequestSchema, request.body);
      const actor = currentUser(request);
      const exam = await db.query<{ id: string; deleted_at: string | Date | null }>(
        `SELECT id, deleted_at FROM official_exams WHERE id = $1`,
        [id],
      );
      if (!exam.rows[0]) throw notFound("امتحان پیدا نشد.");
      if (exam.rows[0].deleted_at) throw conflict("این امتحان قبلاً آرشیو شده است.");
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO content_exam_archive_requests (exam_id, reason, requested_by)
         VALUES ($1, $2, $3) RETURNING id`,
        [id, body.reason, actor.id],
      );
      const requestId = inserted.rows[0]?.id;
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.content.exam.archive.request",
        entity: "official_exam",
        entityId: id,
        diff: { requestId, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.code(201).send({ requestId, status: "pending" });
    },
  );

  app.post(
    "/v1/admin/content/exams/archive-requests/:id/decide",
    { preHandler: [app.authenticate, app.requireAdmin("content.archive")] },
    async (request, reply) => {
      const { id } = parseInput(RequestIdParamsSchema, request.params);
      const body = parseInput(ArchiveDecisionSchema, request.body);
      const actor = currentUser(request);
      const role = request.adminRole;
      const reqResult = await db.query<{
        id: string;
        exam_id: string;
        reason: string;
        requested_by: string;
        status: string;
      }>(`SELECT * FROM content_exam_archive_requests WHERE id = $1`, [id]);
      const archiveRequest = reqResult.rows[0];
      if (!archiveRequest) throw notFound("درخواست آرشیو پیدا نشد.");
      if (archiveRequest.status !== "pending") throw conflict("این درخواست قبلاً بررسی شده است.");
      if (archiveRequest.requested_by === actor.id && role !== "owner") {
        throw forbidden("درخواست خودتان را نمی‌توانید تأیید کنید؛ ادمین دیگری باید تصمیم بگیرد.");
      }
      if (body.decision === "reject") {
        await db.query(
          `UPDATE content_exam_archive_requests SET status = 'rejected', decided_by = $2, decided_at = now() WHERE id = $1`,
          [id, actor.id],
        );
        await writeAudit(db, {
          actorId: actor.id,
          action: "admin.content.exam.archive.reject",
          entity: "official_exam",
          entityId: archiveRequest.exam_id,
          diff: { requestId: id, note: body.note ?? null, adminReason: request.adminReason },
          ip: request.ip,
        });
        return reply.send({ requestId: id, status: "rejected" });
      }
      await (db.transaction ?? (<T>(work: (tx: typeof db) => Promise<T>) => work(db)))(async (tx) => {
        await tx.query(
          `UPDATE official_exams
              SET deleted_at = now(), deleted_by = $2, archive_reason = $3, is_active = false,
                  updated_at = now(), updated_by = $2
            WHERE id = $1 AND deleted_at IS NULL`,
          [archiveRequest.exam_id, actor.id, archiveRequest.reason],
        );
        await tx.query(
          `UPDATE content_exam_archive_requests SET status = 'executed', decided_by = $2, decided_at = now() WHERE id = $1`,
          [id, actor.id],
        );
      });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.content.exam.archive.execute",
        entity: "official_exam",
        entityId: archiveRequest.exam_id,
        diff: {
          requestId: id,
          requestedBy: archiveRequest.requested_by,
          reason: archiveRequest.reason,
          ownerOverride: archiveRequest.requested_by === actor.id,
          adminReason: request.adminReason,
        },
        ip: request.ip,
      });
      return reply.send({ requestId: id, status: "executed", examId: archiveRequest.exam_id });
    },
  );

  app.post(
    "/v1/admin/content/exams/:id/restore",
    { preHandler: [app.authenticate, app.requireAdmin("content.archive")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(RestoreSchema, request.body);
      const actor = currentUser(request);
      const result = await db.query<{ id: string }>(
        `UPDATE official_exams
            SET deleted_at = NULL, deleted_by = NULL, archive_reason = NULL, is_active = true, updated_at = now(), updated_by = $2
          WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id`,
        [id, actor.id],
      );
      if (!result.rows[0]) throw conflict("این امتحان در آرشیو نیست یا پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.content.exam.restore",
        entity: "official_exam",
        entityId: id,
        diff: { reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ restored: true, examId: id });
    },
  );

  // اعمال مستقیم job برای بازیابی/تست ادمین در صورت گیرکردن صف (اختیاری، با audit).
  app.post(
    "/v1/admin/content/exams/import/:id/process",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const { id } = parseInput(IdParamsSchema, request.params);
      const actor = currentUser(request);
      const existing = await db.query<ImportJobRow>(`SELECT * FROM content_import_jobs WHERE id = $1`, [id]);
      const job = existing.rows[0];
      if (!job) throw notFound("کار ایمپورت پیدا نشد.");
      if (job.status === "preview") throw conflict("ابتدا ایمپورت را تأیید کنید.");
      const report = await processExamImportJob(db, id);
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.content.import.process",
        entity: "content_import_job",
        entityId: id,
        diff: { summary: report?.summary ?? null, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ jobId: id, report });
    },
  );
}
