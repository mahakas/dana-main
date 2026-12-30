import { sanitizeModelOutput } from "@dana/ai";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { isUniqueViolation } from "../db.js";
import { badRequest, conflict, notFound, problem } from "../lib/problem.js";
import { SCHOOL_GRADES, STUDY_BRANCHES } from "../lib/schoolValidation.js";
import { parseInput } from "../lib/validate.js";
import { parseSchoolImport } from "../lib/schoolImport.js";
import { readSettingValue } from "../lib/settings.js";
import { rebuildLessonChunks, snapshotBookVersion as snapshotBookVersionShared } from "../lib/schoolContent.js";

const Uuid = z.string().uuid("شناسه معتبر نیست");
const IdParams = z.object({ id: Uuid });
const BookIdParams = z.object({ id: Uuid });
const BookLessonParams = z.object({ id: Uuid, lessonId: Uuid });

const ListQuery = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(["all", "draft", "published", "archived"]).default("all"),
  kind: z.enum(["all", "official", "supplementary", "handout", "other"]).default("all"),
  gradeLevel: z.enum(["all", ...SCHOOL_GRADES]).default("all"),
  educationPeriod: z.enum(["all", "primary", "lower_secondary", "upper_secondary"]).default("all"),
  studyBranch: z.enum(["all", ...STUDY_BRANCHES]).default("all"),
  active: z.enum(["all", "active", "inactive"]).default("all"),
  subject: z.string().trim().max(80).optional(),
  edition: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const BookFields = z.object({
  slug: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "اسلاگ فقط حروف کوچک لاتین، رقم و خط تیره")
    .optional(),
  title: z.string().trim().min(2, "عنوان کتاب لازم است").max(200),
  author: z.string().trim().max(160).nullable().optional(),
  publisher: z.string().trim().max(160).nullable().optional(),
  subject: z.string().trim().max(80).default(""),
  kind: z.enum(["official", "supplementary", "handout", "other"]).default("supplementary"),
  educationPeriod: z.enum(["primary", "lower_secondary", "upper_secondary"]).default("upper_secondary"),
  gradeLevel: z.enum(SCHOOL_GRADES).default("10"),
  studyBranch: z.enum(STUDY_BRANCHES).nullable().optional(),
  studyField: z.string().trim().max(80).nullable().optional(),
  edition: z.string().trim().min(1).max(40).default("1"),
  sourceLabel: z.string().trim().max(160).default(""),
  sourceUrl: z.string().trim().url("نشانی منبع معتبر نیست").max(500).nullable().optional(),
  licenseNote: z.string().trim().max(500).default(""),
  description: z.string().trim().max(4000).default(""),
}).strict();

const BookCreateSchema = BookFields;

const BookPatchSchema = BookFields.partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: "حداقل یک فیلد برای ویرایش لازم است" });

const ReasonSchema = z.object({ reason: z.string().trim().min(5, "دلیل حداقل ۵ نویسه است").max(1000) }).strict();

const ChapterCreateSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    orderIndex: z.number().int().min(0).max(10000).optional(),
  })
  .strict();

const ChapterPatchSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    orderIndex: z.number().int().min(0).max(10000).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: "حداقل یک فیلد برای ویرایش لازم است" });

const LessonCreateSchema = z
  .object({
    chapterId: Uuid.optional(),
    title: z.string().trim().min(2).max(240),
    orderIndex: z.number().int().min(0).max(10000).optional(),
    content: z.string().trim().min(1, "متن درس لازم است").max(250000),
    page: z.number().int().min(1).max(5000).optional(),
  })
  .strict();

const LessonPatchSchema = z
  .object({
    title: z.string().trim().min(2).max(240).optional(),
    orderIndex: z.number().int().min(0).max(10000).optional(),
    content: z.string().trim().min(1).max(250000).optional(),
    page: z.number().int().min(1).max(5000).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: "حداقل یک فیلد برای ویرایش لازم است" });

interface AdminBookRow extends Record<string, unknown> {
  id: string;
  slug: string;
  title: string;
  author: string | null;
  publisher: string | null;
  subject: string;
  kind: string;
  education_period: string;
  grade_level: string;
  study_branch: string | null;
  study_field: string | null;
  edition: string;
  version: number;
  source_label: string;
  source_url: string | null;
  license_note: string;
  description: string;
  status: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  published_at: string | Date | null;
  archived_at: string | Date | null;
  chapter_count?: number;
  lesson_count?: number;
  chunk_count?: number;
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toAdminBook(row: AdminBookRow) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    author: row.author,
    publisher: row.publisher,
    subject: row.subject,
    kind: row.kind,
    educationPeriod: row.education_period,
    gradeLevel: row.grade_level,
    studyBranch: row.study_branch,
    studyField: row.study_field,
    edition: row.edition,
    version: row.version,
    sourceLabel: row.source_label,
    sourceUrl: row.source_url,
    licenseNote: row.license_note,
    description: row.description,
    status: row.status,
    isActive: row.is_active !== false,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    publishedAt: toIso(row.published_at),
    archivedAt: toIso(row.archived_at),
    chapterCount: row.chapter_count ?? 0,
    lessonCount: row.lesson_count ?? 0,
    chunkCount: row.chunk_count ?? 0,
  };
}

async function snapshotBookVersion(
  db: RouteDeps["db"],
  bookId: string,
  actorId: string,
  reason: string,
  options: { source?: string; protected?: boolean } = {},
): Promise<number> {
  return snapshotBookVersionShared(db, bookId, actorId, reason, options);
}

export async function registerSchoolAdminRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.get(
    "/v1/admin/school/overview",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (_request, reply) => {
      const counts = await db.query<{
        books_total: number;
        draft: number;
        published: number;
        archived: number;
        inactive_books: number;
        chapters: number;
        lessons: number;
        chunks: number;
        embedded_chunks: number;
        selected_learners: number;
        assets_count: number;
        assets_bytes: string;
        versions_bytes: string;
        content_bytes: string;
        chunks_bytes: string;
        pending_imports: number;
        temp_import_bytes: string;
        embedding_bytes: string;
      }>(
        `SELECT count(*)::int AS books_total,
                count(*) FILTER (WHERE status = 'draft')::int AS draft,
                count(*) FILTER (WHERE status = 'published')::int AS published,
                count(*) FILTER (WHERE status = 'archived')::int AS archived,
                count(*) FILTER (WHERE is_active = false)::int AS inactive_books,
                (SELECT count(*)::int FROM school_book_chapters WHERE archived_at IS NULL AND staging_job_id IS NULL) AS chapters,
                (SELECT count(*)::int FROM school_book_lessons WHERE archived_at IS NULL AND staging_job_id IS NULL) AS lessons,
                (SELECT count(*)::int FROM school_book_chunks) AS chunks,
                (SELECT count(*)::int FROM school_book_chunks WHERE embedding IS NOT NULL)::int AS embedded_chunks,
                (SELECT count(DISTINCT user_id)::int FROM learner_school_books WHERE removed_at IS NULL)::int AS selected_learners,
                (SELECT count(*)::int FROM school_book_assets WHERE status = 'ready') AS assets_count,
                (SELECT COALESCE(sum(size_bytes), 0)::bigint::text FROM school_book_assets WHERE status = 'ready') AS assets_bytes,
                (SELECT COALESCE(sum(octet_length(snapshot::text)), 0)::bigint::text FROM school_book_versions) AS versions_bytes,
                (SELECT COALESCE(sum(octet_length(content)), 0)::bigint::text FROM school_book_lessons WHERE archived_at IS NULL AND staging_job_id IS NULL) AS content_bytes,
                (SELECT COALESCE(sum(octet_length(content)), 0)::bigint::text FROM school_book_chunks) AS chunks_bytes,
                (SELECT count(*)::int FROM school_import_jobs WHERE status IN ('preview_ready','awaiting_approval','queued','processing')) AS pending_imports,
                (SELECT COALESCE(sum(source_bytes), 0)::bigint::text FROM school_import_jobs WHERE source_key IS NOT NULL AND cleanup_status = 'none' AND status <> 'completed') AS temp_import_bytes,
                (SELECT COALESCE(sum(pg_column_size(embedding)), 0)::bigint::text FROM school_book_chunks WHERE embedding IS NOT NULL) AS embedding_bytes
           FROM school_books`,
      );
      const audit = await db.query(
        `SELECT a.id, a.actor_id, a.action, a.entity_id, a.diff, a.created_at, u.name AS actor_name
           FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
          WHERE a.action LIKE 'school.%'
          ORDER BY a.created_at DESC LIMIT 30`,
      );
      const raw = counts.rows[0];
      const quotaMb = await readSettingValue(db, "school_storage_quota_mb");
      const assetBytes = Number(raw?.assets_bytes ?? 0);
      const tempImportBytes = Number(raw?.temp_import_bytes ?? 0);
      const storageUsedBytes = assetBytes + tempImportBytes;
      const quotaBytes = quotaMb * 1024 * 1024;
      const storage = {
        assetsCount: raw?.assets_count ?? 0,
        assetBytes,
        tempImportBytes,
        storageUsedBytes,
        quotaBytes,
        quotaPercent: quotaBytes > 0 ? Math.min(100, Math.round((storageUsedBytes / quotaBytes) * 100)) : 0,
        nearQuota: quotaBytes > 0 && storageUsedBytes >= quotaBytes * 0.9,
        estimated: {
          contentBytes: Number(raw?.content_bytes ?? 0),
          chunksBytes: Number(raw?.chunks_bytes ?? 0),
          versionsBytes: Number(raw?.versions_bytes ?? 0),
          embeddingBytes: Number(raw?.embedding_bytes ?? 0),
        },
        note: "حجم Storage تصاویر و ZIPهای موقت اندازه‌گیری واقعی از رکوردهاست؛ متن/تکه/نسخه/embedding از اندازهٔ واقعی ستون‌ها در DB محاسبه می‌شود (بدون سربار ایندکس).",
      };
      return reply.send({
        counts: {
          books_total: raw?.books_total ?? 0,
          draft: raw?.draft ?? 0,
          published: raw?.published ?? 0,
          archived: raw?.archived ?? 0,
          inactive_books: raw?.inactive_books ?? 0,
          chapters: raw?.chapters ?? 0,
          lessons: raw?.lessons ?? 0,
          chunks: raw?.chunks ?? 0,
          embedded_chunks: raw?.embedded_chunks ?? 0,
          selected_learners: raw?.selected_learners ?? 0,
          assets_count: raw?.assets_count ?? 0,
          pending_imports: raw?.pending_imports ?? 0,
        },
        storage,
        recentAudit: audit.rows,
      });
    },
  );

  app.get(
    "/v1/admin/school/books",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const query = parseInput(ListQuery, request.query ?? {});
      const where: string[] = [];
      const params: unknown[] = [];
      if (query.status !== "all") {
        params.push(query.status);
        where.push(`b.status = $${params.length}`);
      }
      if (query.kind !== "all") {
        params.push(query.kind);
        where.push(`b.kind = $${params.length}`);
      }
      if (query.gradeLevel !== "all") {
        params.push(query.gradeLevel);
        where.push(`b.grade_level = $${params.length}`);
      }
      if (query.educationPeriod !== "all") {
        params.push(query.educationPeriod);
        where.push(`b.education_period = $${params.length}`);
      }
      if (query.studyBranch !== "all") {
        params.push(query.studyBranch);
        where.push(`b.study_branch = $${params.length}`);
      }
      if (query.active !== "all") where.push(query.active === "active" ? "b.is_active = true" : "b.is_active = false");
      if (query.subject) {
        params.push(`%${query.subject}%`);
        where.push(`b.subject ILIKE $${params.length}`);
      }
      if (query.edition) {
        params.push(query.edition);
        where.push(`b.edition = $${params.length}`);
      }
      if (query.q) {
        params.push(`%${query.q}%`);
        const like = `$${params.length}`;
        where.push(
          `(b.title ILIKE ${like} OR b.author ILIKE ${like} OR b.subject ILIKE ${like}
            OR b.slug ILIKE ${like} OR b.source_label ILIKE ${like})`,
        );
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const limitParam = params.length + 1;
      const offsetParam = params.length + 2;
      const result = await db.query<AdminBookRow>(
        `SELECT b.*,
                (SELECT count(*)::int FROM school_book_chapters c WHERE c.book_id = b.id AND c.archived_at IS NULL AND c.staging_job_id IS NULL) AS chapter_count,
                (SELECT count(*)::int FROM school_book_lessons l WHERE l.book_id = b.id AND l.archived_at IS NULL AND l.staging_job_id IS NULL) AS lesson_count,
                (SELECT count(*)::int FROM school_book_chunks k WHERE k.book_id = b.id) AS chunk_count,
                count(*) OVER()::int AS filtered_total
           FROM school_books b
           ${whereSql}
          ORDER BY (b.status = 'draft') DESC, b.updated_at DESC
          LIMIT $${limitParam} OFFSET $${offsetParam}`,
        [...params, query.limit, query.offset],
      );
      const statusCounts = await db.query<{ draft: number; published: number; archived: number }>(
        `SELECT count(*) FILTER (WHERE status = 'draft')::int AS draft,
                count(*) FILTER (WHERE status = 'published')::int AS published,
                count(*) FILTER (WHERE status = 'archived')::int AS archived
           FROM school_books`,
      );
      return reply.send({
        items: result.rows.map(toAdminBook),
        total: (result.rows[0] as { filtered_total?: number } | undefined)?.filtered_total ?? 0,
        counts: statusCounts.rows[0] ?? { draft: 0, published: 0, archived: 0 },
      });
    },
  );

  app.get(
    "/v1/admin/school/books/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.read")] },
    async (request, reply) => {
      const { id } = parseInput(BookIdParams, request.params);
      const bookResult = await db.query<AdminBookRow>(
        `SELECT b.*,
                (SELECT count(*)::int FROM school_book_chapters c WHERE c.book_id = b.id) AS chapter_count,
                (SELECT count(*)::int FROM school_book_lessons l WHERE l.book_id = b.id) AS lesson_count,
                (SELECT count(*)::int FROM school_book_chunks k WHERE k.book_id = b.id) AS chunk_count
           FROM school_books b WHERE b.id = $1`,
        [id],
      );
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      const chapters = await db.query<{
        id: string; title: string; order_index: number; archived_at: string | Date | null; is_active: boolean;
      }>(
        `SELECT id, title, order_index, archived_at, is_active FROM school_book_chapters
          WHERE book_id = $1 AND staging_job_id IS NULL AND archived_at IS NULL ORDER BY order_index, created_at`,
        [id],
      );
      const lessons = await db.query<{
        id: string; chapter_id: string; title: string; order_index: number;
        content: string; archived_at: string | Date | null; is_active: boolean; page: number | null;
        chunk_count: number; embedded_count: number;
      }>(
        `SELECT l.id, l.chapter_id, l.title, l.order_index, l.content, l.archived_at, l.is_active, l.page,
                (SELECT count(*)::int FROM school_book_chunks k WHERE k.lesson_id = l.id) AS chunk_count,
                (SELECT count(*)::int FROM school_book_chunks k WHERE k.lesson_id = l.id AND k.embedding IS NOT NULL) AS embedded_count
           FROM school_book_lessons l WHERE l.book_id = $1 AND l.staging_job_id IS NULL AND l.archived_at IS NULL
          ORDER BY l.chapter_id, l.order_index, l.created_at`,
        [id],
      );
      const lessonAssets = await db.query<{
        lesson_id: string; asset_id: string; original_path: string; link_path: string; alt: string;
        caption: string; page: number | null; mime_type: string; size_bytes: string | number;
        width: number | null; height: number | null; sha256: string;
      }>(
        `SELECT la.lesson_id, la.asset_id, a.original_path, la.original_path AS link_path, la.alt,
                la.caption, la.page, a.mime_type, a.size_bytes, a.width, a.height, a.sha256
           FROM school_lesson_assets la
           JOIN school_book_assets a ON a.id = la.asset_id
           JOIN school_book_lessons l ON l.id = la.lesson_id
          WHERE l.book_id = $1 AND a.status = 'ready' AND l.staging_job_id IS NULL
          ORDER BY la.lesson_id, la.order_index`,
        [id],
      );
      const versions = await db.query(
        `SELECT v.version, v.reason, v.created_at, v.created_by, u.name AS created_by_name,
                v.protected, v.source, octet_length(v.snapshot::text) AS size_bytes
           FROM school_book_versions v LEFT JOIN users u ON u.id = v.created_by
          WHERE v.book_id = $1 ORDER BY v.version DESC LIMIT 50`,
        [id],
      );
      return reply.send({
        book: toAdminBook(book),
        chapters: chapters.rows.map((row) => ({
          id: row.id,
          title: row.title,
          orderIndex: row.order_index,
          archivedAt: toIso(row.archived_at),
          isActive: row.is_active !== false,
          lessons: lessons.rows
            .filter((lesson) => lesson.chapter_id === row.id)
            .map((lesson) => ({
              id: lesson.id,
              chapterId: lesson.chapter_id,
              title: lesson.title,
              orderIndex: lesson.order_index,
              content: lesson.content,
              page: lesson.page,
              archivedAt: toIso(lesson.archived_at),
              isActive: lesson.is_active !== false,
              chunkCount: lesson.chunk_count,
              embeddedCount: lesson.embedded_count,
              assets: lessonAssets.rows
                .filter((asset) => asset.lesson_id === lesson.id)
                .map((asset) => ({
                  id: asset.asset_id,
                  originalPath: asset.original_path,
                  linkPath: asset.link_path,
                  alt: asset.alt,
                  caption: asset.caption,
                  page: asset.page,
                  mimeType: asset.mime_type,
                  sizeBytes: Number(asset.size_bytes),
                  width: asset.width,
                  height: asset.height,
                  sha256: asset.sha256,
                  contentUrl: `/admin/school/assets/${asset.asset_id}/content`,
                })),
            })),
        })),
        versions: versions.rows.map((row: Record<string, unknown>) => ({
          version: row.version,
          reason: row.reason,
          createdAt: toIso(row.created_at),
          createdBy: row.created_by,
          createdByName: row.created_by_name,
          protected: row.protected === true,
          source: row.source,
          sizeBytes: Number(row.size_bytes ?? 0),
        })),
      });
    },
  );

  app.post(
    "/v1/admin/school/books",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const body = parseInput(BookCreateSchema, request.body);
      const slug = body.slug ?? `school-${randomUUID().slice(0, 8)}`;
      try {
        const result = await db.query<AdminBookRow>(
          `INSERT INTO school_books
             (slug, title, author, publisher, subject, kind, education_period, grade_level,
              study_branch, study_field, edition, source_label, source_url, license_note,
              description, status, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'draft',$16)
           RETURNING *`,
          [
            slug, body.title, body.author ?? null, body.publisher ?? null, body.subject,
            body.kind, body.educationPeriod, body.gradeLevel, body.studyBranch ?? null,
            body.studyField ?? null, body.edition, body.sourceLabel, body.sourceUrl ?? null,
            body.licenseNote, body.description, actor.id,
          ],
        );
        const book = result.rows[0]!;
        await writeAudit(db, {
          actorId: actor.id,
          action: "school.book.create",
          entity: "school_book",
          entityId: book.id,
          diff: { slug: book.slug, title: book.title, adminReason: request.adminReason },
          ip: request.ip,
        });
        return reply.code(201).send({ book: toAdminBook({ ...book, chapter_count: 0, lesson_count: 0, chunk_count: 0 }) });
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict("این اسلاگ قبلاً ثبت شده است.");
        throw error;
      }
    },
  );

  app.patch(
    "/v1/admin/school/books/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(BookPatchSchema, request.body);
      const existing = await db.query<AdminBookRow>(`SELECT * FROM school_books WHERE id = $1`, [id]);
      const current = existing.rows[0];
      if (!current) throw notFound("کتاب پیدا نشد.");
      if (current.status === "archived") throw conflict("کتاب بایگانی‌شده را ابتدا بازیابی کنید.");
      try {
        const next = {
          title: body.title ?? current.title,
          author: body.author !== undefined ? body.author : current.author,
          publisher: body.publisher !== undefined ? body.publisher : current.publisher,
          subject: body.subject ?? current.subject,
          kind: body.kind ?? current.kind,
          education_period: body.educationPeriod ?? current.education_period,
          grade_level: body.gradeLevel ?? current.grade_level,
          study_branch: body.studyBranch !== undefined ? body.studyBranch : current.study_branch,
          study_field: body.studyField !== undefined ? body.studyField : current.study_field,
          edition: body.edition ?? current.edition,
          source_label: body.sourceLabel ?? current.source_label,
          source_url: body.sourceUrl !== undefined ? body.sourceUrl : current.source_url,
          license_note: body.licenseNote ?? current.license_note,
          description: body.description ?? current.description,
          slug: body.slug ?? current.slug,
        };
        if (body.edition && body.edition !== current.edition && current.status === "published") {
          throw conflict("برای تغییر ویرایش یک کتاب منتشرشده، ابتدا آن را بایگانی یا به پیش‌نویس منتقل کنید.");
        }
        const updated = await db
          .query<AdminBookRow>(
            `UPDATE school_books SET
               slug=$2, title=$3, author=$4, publisher=$5, subject=$6, kind=$7,
               education_period=$8, grade_level=$9, study_branch=$10, study_field=$11,
               edition=$12, source_label=$13, source_url=$14, license_note=$15,
               description=$16, updated_at=now()
             WHERE id=$1 RETURNING *`,
            [
              id, next.slug, next.title, next.author, next.publisher, next.subject, next.kind,
              next.education_period, next.grade_level, next.study_branch, next.study_field,
              next.edition, next.source_label, next.source_url, next.license_note, next.description,
            ],
          )
          .catch((error: unknown) => {
            if (isUniqueViolation(error)) throw conflict("این اسلاگ قبلاً ثبت شده است.");
            throw error;
          });
        const version = await snapshotBookVersion(db, id, actor.id, `book.patch: ${request.adminReason}`);
        await writeAudit(db, {
          actorId: actor.id,
          action: "school.book.update",
          entity: "school_book",
          entityId: id,
          diff: { before: current, after: updated.rows[0], version, adminReason: request.adminReason },
          ip: request.ip,
        });
        return reply.send({ book: toAdminBook(updated.rows[0]!), version });
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict("این اسلاگ قبلاً ثبت شده است.");
        throw error;
      }
    },
  );

  app.post(
    "/v1/admin/school/books/:id/publish",
    { preHandler: [app.authenticate, app.requireAdmin("school.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(ReasonSchema, request.body ?? {});
      const existing = await db.query<AdminBookRow>(
        `SELECT b.*,
                (SELECT count(*)::int FROM school_book_lessons l WHERE l.book_id = b.id AND l.archived_at IS NULL) AS lesson_count,
                (SELECT count(*)::int FROM school_book_chunks k WHERE k.book_id = b.id AND k.edition = b.edition) AS chunk_count
           FROM school_books b WHERE b.id = $1`,
        [id],
      );
      const book = existing.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("کتاب بایگانی‌شده بدون بازیابی منتشر نمی‌شود.");
      if ((book.lesson_count ?? 0) < 1) throw conflict("کتاب بدون درس قابل انتشار نیست.");
      if ((book.chunk_count ?? 0) < 1) throw conflict("کتاب بدون محتوای قابل جستجو قابل انتشار نیست.");
      await db.query(
        `UPDATE school_books SET status = 'published', published_at = COALESCE(published_at, now()), updated_at = now()
          WHERE id = $1`,
        [id],
      );
      const version = await snapshotBookVersion(db, id, actor.id, `publish: ${body.reason}`, { source: "publish", protected: true });
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.publish",
        entity: "school_book",
        entityId: id,
        diff: { version, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      const updated = await db.query<AdminBookRow>(`SELECT * FROM school_books WHERE id = $1`, [id]);
      return reply.send({ book: toAdminBook(updated.rows[0]!), version });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/archive",
    { preHandler: [app.authenticate, app.requireAdmin("school.archive")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(ReasonSchema, request.body ?? {});
      const existing = await db.query<AdminBookRow>(`SELECT * FROM school_books WHERE id = $1`, [id]);
      const book = existing.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("این کتاب از قبل بایگانی شده است.");
      await db.query(
        `UPDATE school_books SET status = 'archived', archived_at = now(), updated_at = now() WHERE id = $1`,
        [id],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.archive",
        entity: "school_book",
        entityId: id,
        diff: { previousStatus: book.status, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, status: "archived", reason: body.reason });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/restore",
    { preHandler: [app.authenticate, app.requireAdmin("school.archive")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(ReasonSchema, request.body ?? {});
      const existing = await db.query<AdminBookRow>(`SELECT * FROM school_books WHERE id = $1`, [id]);
      const book = existing.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status !== "archived") throw conflict("فقط کتاب بایگانی‌شده قابل بازیابی است.");
      await db.query(
        `UPDATE school_books SET status = 'draft', archived_at = NULL, updated_at = now() WHERE id = $1`,
        [id],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.restore",
        entity: "school_book",
        entityId: id,
        diff: { fromStatus: "archived", toStatus: "draft", reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, status: "draft", reason: body.reason });
    },
  );

  /** حذف نرم کتاب: بایگانی + غیرفعال‌سازی؛ سوابق یادگیری دست‌نخورده می‌ماند. */
  app.delete(
    "/v1/admin/school/books/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.archive")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(ReasonSchema, request.body ?? {});
      const existing = await db.query<AdminBookRow>(`SELECT * FROM school_books WHERE id = $1`, [id]);
      const book = existing.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("این کتاب از قبل حذف یا بایگانی شده است.");
      await db.query(
        `UPDATE school_books SET status = 'archived', archived_at = now(), is_active = false, updated_at = now() WHERE id = $1`,
        [id],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.delete",
        entity: "school_book",
        entityId: id,
        diff: { previousStatus: book.status, softDelete: true, reason: body.reason, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, status: "archived", deleted: true, soft: true, reason: body.reason });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/chapters",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(ChapterCreateSchema, request.body);
      const bookResult = await db.query<{ status: string }>(`SELECT status FROM school_books WHERE id = $1`, [id]);
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("کتاب بایگانی‌شده قابل ویرایش نیست.");
      let orderIndex = body.orderIndex;
      if (orderIndex === undefined) {
        const next = await db.query<{ next: number }>(
          `SELECT COALESCE(max(order_index) + 1, 0)::int AS next FROM school_book_chapters WHERE book_id = $1`,
          [id],
        );
        orderIndex = next.rows[0]?.next ?? 0;
      }
      const created = await db.query<{ id: string; title: string; order_index: number }>(
        `INSERT INTO school_book_chapters (book_id, title, order_index) VALUES ($1, $2, $3)
         RETURNING id, title, order_index`,
        [id, body.title, orderIndex],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.chapter.create",
        entity: "school_book",
        entityId: id,
        diff: { chapter: created.rows[0], adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.code(201).send({
        id: created.rows[0]!.id,
        bookId: id,
        title: created.rows[0]!.title,
        orderIndex: created.rows[0]!.order_index,
      });
    },
  );

  app.patch(
    "/v1/admin/school/chapters/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const body = parseInput(ChapterPatchSchema, request.body);
      const existing = await db.query<{ id: string; book_id: string; title: string; order_index: number }>(
        `SELECT c.id, c.book_id, c.title, c.order_index
           FROM school_book_chapters c JOIN school_books b ON b.id = c.book_id
          WHERE c.id = $1 AND b.status <> 'archived'`,
        [id],
      );
      const chapter = existing.rows[0];
      if (!chapter) throw notFound("فصل پیدا نشد یا کتاب بایگانی شده است.");
      const updated = await db.query<{ id: string; book_id: string; title: string; order_index: number }>(
        `UPDATE school_book_chapters SET title = $2, order_index = $3, updated_at = now()
          WHERE id = $1 RETURNING id, book_id, title, order_index`,
        [id, body.title ?? chapter.title, body.orderIndex ?? chapter.order_index],
      );
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.chapter.update",
        entity: "school_book",
        entityId: chapter.book_id,
        diff: { before: chapter, after: updated.rows[0], adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({
        id: updated.rows[0]!.id,
        bookId: updated.rows[0]!.book_id,
        title: updated.rows[0]!.title,
        orderIndex: updated.rows[0]!.order_index,
      });
    },
  );

  app.delete(
    "/v1/admin/school/chapters/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const updated = await db.query<{ book_id: string; title: string }>(
        `UPDATE school_book_chapters c
            SET archived_at = now(), is_active = false, updated_at = now()
           FROM school_books b
          WHERE c.id = $1 AND b.id = c.book_id AND b.status <> 'archived' AND c.archived_at IS NULL
          RETURNING c.book_id, c.title`,
        [id],
      );
      const row = updated.rows[0];
      if (!row) throw notFound("فصل پیدا نشد یا قبلاً حذف شده است.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.chapter.delete",
        entity: "school_book",
        entityId: row.book_id,
        diff: { chapterId: id, title: row.title, softDelete: true, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, deleted: true, soft: true });
    },
  );

  app.post(
    "/v1/admin/school/books/:id/lessons",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const body = parseInput(LessonCreateSchema, request.body);
      const bookResult = await db.query<{ id: string; edition: string; status: string }>(
        `SELECT id, edition, status FROM school_books WHERE id = $1`,
        [id],
      );
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("کتاب بایگانی‌شده قابل ویرایش نیست.");
      let chapterId = body.chapterId;
      if (!chapterId) {
        const latest = await db.query<{ id: string }>(
          `SELECT id FROM school_book_chapters WHERE book_id = $1 AND archived_at IS NULL
            ORDER BY order_index DESC, created_at DESC LIMIT 1`,
          [id],
        );
        chapterId = latest.rows[0]?.id;
        if (!chapterId) throw conflict("ابتدا حداقل یک فصل برای کتاب بسازید.");
      } else {
        const ownedChapter = await db.query<{ id: string }>(
          `SELECT id FROM school_book_chapters WHERE id = $1 AND book_id = $2 AND archived_at IS NULL`,
          [chapterId, id],
        );
        if (!ownedChapter.rows[0]) throw notFound("فصل انتخاب‌شده در این کتاب پیدا نشد.");
      }
      let orderIndex = body.orderIndex;
      if (orderIndex === undefined) {
        const next = await db.query<{ next: number }>(
          `SELECT COALESCE(max(order_index) + 1, 0)::int AS next FROM school_book_lessons
            WHERE book_id = $1 AND chapter_id = $2`,
          [id, chapterId],
        );
        orderIndex = next.rows[0]?.next ?? 0;
      }
      const lesson = await db.query<{ id: string; created_at: string | Date }>(
        `INSERT INTO school_book_lessons (book_id, chapter_id, title, order_index, content)
         VALUES ($1, $2, $3, $4, '') RETURNING id, created_at`,
        [id, chapterId, body.title, orderIndex],
      );
      const lessonId = lesson.rows[0]!.id;
      const chunkCount = await rebuildLessonChunks(
        deps, actor.id, book, chapterId, lessonId, body.content, body.page ?? null,
      );
      await db.query(`UPDATE school_book_lessons SET content = $2, updated_at = now() WHERE id = $1`, [
        lessonId,
        sanitizeModelOutput(body.content),
      ]);
      const version = await snapshotBookVersion(db, id, actor.id, `lesson.create: ${request.adminReason}`);
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.lesson.create",
        entity: "school_book",
        entityId: id,
        diff: {
          lessonId, chapterId, title: body.title, orderIndex, chunkCount, version,
          adminReason: request.adminReason,
        },
        ip: request.ip,
      });
      return reply.code(201).send({
        id: lessonId,
        bookId: id,
        chapterId,
        title: body.title,
        orderIndex,
        chunkCount,
        version,
        createdAt: toIso(lesson.rows[0]!.created_at),
      });
    },
  );

  /** ایمپورت فایل PDF/JSON/Markdown/HTML: ساخت خودکار فصل‌ها و درس‌ها از روی سرفصل‌ها. */
  app.post(
    "/v1/admin/school/books/:id/import",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(BookIdParams, request.params);
      const bookResult = await db.query<{ id: string; edition: string; status: string }>(
        `SELECT id, edition, status FROM school_books WHERE id = $1`,
        [id],
      );
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("کتاب بایگانی‌شده قابل ویرایش نیست.");
      if (!request.isMultipart()) {
        throw problem({
          status: 415,
          title: "نوع درخواست پشتیبانی نمی‌شود",
          detail: "فایل را با multipart/form-data ارسال کنید.",
        });
      }
      const maxBytes = 20 * 1024 * 1024;
      let file;
      try {
        file = await request.file({ limits: { fileSize: maxBytes, files: 1 } });
      } catch (error) {
        const code = (error as { code?: string } | null)?.code;
        if (code === "FST_REQ_FILE_TOO_LARGE" || code === "FST_FILES_LIMIT") {
          throw problem({
            status: 413,
            title: "حجم فایل بیش از حد مجاز",
            detail: "حداکثر حجم فایل ۲۰ مگابایت است.",
          });
        }
        throw error;
      }
      if (!file) throw badRequest("فایل ارسال نشده یا خالی است.");
      const buffer = await file.toBuffer();
      if (buffer.byteLength === 0) throw badRequest("فایل ارسال‌شده خالی است.");
      if (buffer.byteLength > maxBytes) {
        throw problem({
          status: 413,
          title: "حجم فایل بیش از حد مجاز",
          detail: "حداکثر حجم فایل ۲۰ مگابایت است.",
        });
      }

      reply.header("Deprecation", "true");
      reply.header("Sunset", "Wed, 31 Mar 2027 00:00:00 GMT");
      reply.header("Warning", '299 - "مسیر قدیمی ایمپورت تک‌فایل؛ از /v1/admin/school/imports با پیش‌نمایش استفاده کنید."');
      const parsed = await parseSchoolImport({ filename: file.filename, buffer });
      const prepared = parsed.chapters
        .map((chapter) => ({
          title: chapter.title,
          lessons: chapter.lessons
            .map((lesson) => ({ title: lesson.title, content: sanitizeModelOutput(lesson.content).trim() }))
            .filter((lesson) => lesson.content.length > 0),
        }))
        .filter((chapter) => chapter.lessons.length > 0);
      if (prepared.length === 0) {
        throw badRequest("پس از پاک‌سازی، محتوایی برای ساخت درس پیدا نشد.");
      }

      const nextChapter = await db.query<{ next: number }>(
        `SELECT COALESCE(max(order_index) + 1, 0)::int AS next FROM school_book_chapters WHERE book_id = $1`,
        [id],
      );
      let chapterOrder = nextChapter.rows[0]?.next ?? 0;
      let chapterCount = 0;
      let lessonCount = 0;
      let chunkCount = 0;

      for (const chapter of prepared) {
        const insertedChapter = await db.query<{ id: string }>(
          `INSERT INTO school_book_chapters (book_id, title, order_index) VALUES ($1, $2, $3) RETURNING id`,
          [id, chapter.title, chapterOrder],
        );
        chapterOrder += 1;
        const chapterId = insertedChapter.rows[0]!.id;
        chapterCount += 1;
        let lessonOrder = 0;
        for (const lesson of chapter.lessons) {
          const insertedLesson = await db.query<{ id: string }>(
            `INSERT INTO school_book_lessons (book_id, chapter_id, title, order_index, content)
             VALUES ($1, $2, $3, $4, '') RETURNING id`,
            [id, chapterId, lesson.title, lessonOrder],
          );
          lessonOrder += 1;
          const lessonId = insertedLesson.rows[0]!.id;
          const chunks = await rebuildLessonChunks(deps, actor.id, book, chapterId, lessonId, lesson.content, null);
          await db.query(`UPDATE school_book_lessons SET content = $2, updated_at = now() WHERE id = $1`, [
            lessonId,
            lesson.content,
          ]);
          lessonCount += 1;
          chunkCount += chunks;
        }
      }

      const version = await snapshotBookVersion(db, id, actor.id, `book.import: ${request.adminReason}`);
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.book.import",
        entity: "school_book",
        entityId: id,
        diff: {
          filename: file.filename,
          format: parsed.format,
          chapters: chapterCount,
          lessons: lessonCount,
          chunks: chunkCount,
          version,
          adminReason: request.adminReason,
        },
        ip: request.ip,
      });
      return reply.code(201).send({
        bookId: id,
        format: parsed.format,
        chapters: chapterCount,
        lessons: lessonCount,
        chunks: chunkCount,
        version,
      });
    },
  );

  app.patch(
    "/v1/admin/school/books/:id/lessons/:lessonId",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id, lessonId } = parseInput(BookLessonParams, request.params);
      const body = parseInput(LessonPatchSchema, request.body);
      const bookResult = await db.query<{ id: string; edition: string; status: string }>(
        `SELECT id, edition, status FROM school_books WHERE id = $1`,
        [id],
      );
      const book = bookResult.rows[0];
      if (!book) throw notFound("کتاب پیدا نشد.");
      if (book.status === "archived") throw conflict("کتاب بایگانی‌شده قابل ویرایش نیست.");
      const lessonResult = await db.query<{
        id: string; chapter_id: string; title: string; order_index: number; content: string;
      }>(
        `SELECT id, chapter_id, title, order_index, content FROM school_book_lessons
          WHERE id = $1 AND book_id = $2 AND archived_at IS NULL`,
        [lessonId, id],
      );
      const lesson = lessonResult.rows[0];
      if (!lesson) throw notFound("درس پیدا نشد.");
      let chunkCount: number | null = null;
      if (body.content !== undefined) {
        chunkCount = await rebuildLessonChunks(
          deps, actor.id, book, lesson.chapter_id, lessonId, body.content, body.page ?? null,
        );
      }
      const updated = await db.query<{ id: string; title: string; order_index: number }>(
        `UPDATE school_book_lessons SET
           title = $2, order_index = $3, content = $4, updated_at = now()
         WHERE id = $1 RETURNING id, title, order_index`,
        [
          lessonId,
          body.title ?? lesson.title,
          body.orderIndex ?? lesson.order_index,
          body.content !== undefined ? sanitizeModelOutput(body.content) : lesson.content,
        ],
      );
      const version = await snapshotBookVersion(db, id, actor.id, `lesson.patch: ${request.adminReason}`);
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.lesson.update",
        entity: "school_book",
        entityId: id,
        diff: {
          lessonId, title: updated.rows[0]!.title, contentChanged: body.content !== undefined,
          chunkCount, version, adminReason: request.adminReason,
        },
        ip: request.ip,
      });
      return reply.send({
        id: updated.rows[0]!.id,
        bookId: id,
        chapterId: lesson.chapter_id,
        title: updated.rows[0]!.title,
        orderIndex: updated.rows[0]!.order_index,
        contentChanged: body.content !== undefined,
        chunkCount,
        version,
      });
    },
  );

  app.delete(
    "/v1/admin/school/lessons/:id",
    { preHandler: [app.authenticate, app.requireAdmin("school.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(IdParams, request.params);
      const updated = await db.query<{ book_id: string; title: string }>(
        `UPDATE school_book_lessons l
            SET archived_at = now(), is_active = false, updated_at = now()
           FROM school_books b
          WHERE l.id = $1 AND b.id = l.book_id AND b.status <> 'archived' AND l.archived_at IS NULL
          RETURNING l.book_id, l.title`,
        [id],
      );
      const row = updated.rows[0];
      if (!row) throw notFound("درس پیدا نشد یا قبلاً حذف شده است.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "school.lesson.delete",
        entity: "school_book",
        entityId: row.book_id,
        diff: { lessonId: id, title: row.title, softDelete: true, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({ id, deleted: true, soft: true });
    },
  );
}
