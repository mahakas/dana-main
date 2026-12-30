import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { sanitizeModelOutput } from "@dana/ai";
import type { Db } from "../db.js";
import type { Providers } from "@dana/ai";
import { badRequest, conflict } from "../lib/problem.js";
import { enqueueStorageDeleteOutbox, buildStorageDeleteIdempotencyKey } from "./outboxStorageCleanup.js";
import {
  parseSchoolPackage,
  validateFinalMetadata,
  type PackageChapter,
  type PackageImage,
  type ParsedSchoolPackage,
} from "./schoolPackage.js";
import { rebuildLessonChunks, snapshotBookVersion } from "./schoolContent.js";
import { toVectorLiteral } from "./embeddings.js";
import type { StorageOps } from "./storage.js";

export type SchoolImportStatus =
  | "uploaded"
  | "validating"
  | "preview_ready"
  | "awaiting_approval"
  | "queued"
  | "processing"
  | "activating"
  | "completed"
  | "failed"
  | "cancelled"
  | "cleanup_pending";

export interface SchoolImportJobRow extends Record<string, unknown> {
  id: string;
  book_id: string | null;
  target_mode: "new_book" | "replace";
  status: SchoolImportStatus;
  filename: string;
  format: string;
  source_key: string | null;
  source_bytes: string | number;
  source_sha256: string | null;
  content_hash: string | null;
  idempotency_key: string | null;
  metadata: Record<string, unknown>;
  preview: SchoolImportPreview | null;
  report: Record<string, unknown> | null;
  progress: Record<string, unknown>;
  error: string | null;
  reason: string | null;
  cancel_requested: boolean;
  cleanup_status: "none" | "pending" | "deleted" | "failed";
  created_by: string | null;
  confirmed_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  confirmed_at: string | Date | null;
  started_at: string | Date | null;
  completed_at: string | Date | null;
}

export interface SchoolImportPreview {
  format: string;
  contentFile: string | null;
  contentCandidates: string[];
  needsContentSelection: boolean;
  metadata: {
    title: string | null;
    gradeLevel: string | null;
    educationPeriod: string | null;
    subject: string | null;
    kind: string | null;
    studyBranch: string | null;
    studyField: string | null;
    edition: string | null;
    author: string | null;
    publisher: string | null;
    sourceLabel: string;
    sourceUrl: string | null;
    licenseNote: string;
    description: string;
    source: string;
  };
  stats: {
    chapters: number;
    lessons: number;
    images: number;
    validImages: number;
    files: number;
    contentBytes: number;
    sourceBytes: number;
    sourceSha256: string;
    contentHash: string;
  };
  outline: Array<{
    title: string;
    lessons: Array<{
      title: string;
      contentPreview: string;
      contentLength: number;
      page: number | null;
      images: Array<{ path: string; alt: string; status: string }>;
    }>;
  }>;
  images: Array<{
    path: string;
    mime: string;
    bytes: number;
    width: number;
    height: number;
    sha256: string;
    status: "valid";
  }>;
  missingImages: Array<{ path: string; lessonTitle: string }>;
  externalImages: Array<{ path: string; lessonTitle: string }>;
  unusedFiles: string[];
  errors: Array<{ code: string; message: string; path?: string }>;
  warnings: Array<{ code: string; message: string; path?: string }>;
  duplicate: {
    job: { id: string; status: string; createdAt: string | null; bookId: string | null } | null;
    contentJob: { id: string; status: string; createdAt: string | null } | null;
    existingBooks: Array<{ id: string; title: string; status: string; version: number; edition: string }>;
  };
  diff: SchoolImportDiff | null;
}

export interface SchoolImportDiff {
  bookId: string;
  chaptersAdded: number;
  chaptersRemoved: number;
  chaptersChanged: number;
  chaptersUnchanged: number;
  lessonsAdded: number;
  lessonsRemoved: number;
  lessonsChanged: number;
  lessonsUnchanged: number;
  imagesAdded: number;
  imagesUnchanged: number;
  imagesRemoved: number;
  details: {
    addedLessons: string[];
    changedLessons: string[];
    removedLessons: string[];
  };
}

function contentDigest(title: string, content: string): string {
  return createHash("sha256").update(`${title.trim()}\u0001${content.replace(/\r\n?/g, "\n").trim()}`).digest("hex");
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

interface ExistingBookContentRow {
  id: string;
  title: string;
  order_index: number;
  archived_at: string | Date | null;
  content: string | null;
  chapter_title: string;
  chapter_id: string;
}

export async function buildSchoolImportDiff(
  db: Db,
  bookId: string,
  parsed: ParsedSchoolPackage,
): Promise<SchoolImportDiff | null> {
  const bookResult = await db.query<{ id: string; title: string }>(
    `SELECT id, title FROM school_books WHERE id = $1`,
    [bookId],
  );
  if (!bookResult.rows[0]) return null;
  const existing = await db.query<ExistingBookContentRow>(
    `SELECT l.id, l.title, l.order_index, l.archived_at, l.content,
            c.title AS chapter_title, c.id AS chapter_id
       FROM school_book_lessons l
       JOIN school_book_chapters c ON c.id = l.chapter_id
      WHERE l.book_id = $1 AND l.archived_at IS NULL AND l.staging_job_id IS NULL
        AND c.archived_at IS NULL AND c.staging_job_id IS NULL
      ORDER BY c.order_index, l.order_index`,
    [bookId],
  );
  const existingByTitle = new Map<string, string>();
  for (const row of existing.rows) {
    existingByTitle.set(row.title.trim(), contentDigest(row.title, row.content ?? ""));
  }
  const existingChapters = await db.query<{ title: string }>(
    `SELECT title FROM school_book_chapters WHERE book_id = $1 AND archived_at IS NULL AND staging_job_id IS NULL`,
    [bookId],
  );
  const existingChapterSet = new Set(existingChapters.rows.map((row) => row.title.trim()));
  const parsedChapterSet = new Set(parsed.chapters.map((chapter) => chapter.title.trim()));

  let chaptersAdded = 0;
  let chaptersChanged = 0;
  let chaptersUnchanged = 0;
  for (const chapter of parsed.chapters) {
    const normalizedTitle = chapter.title.trim();
    if (!existingChapterSet.has(normalizedTitle)) chaptersAdded += 1;
    else {
      const hasChanged = chapter.lessons.some((lesson) => {
        const before = existingByTitle.get(lesson.title.trim());
        return before !== undefined && before !== contentDigest(lesson.title, lesson.content);
      });
      if (hasChanged) chaptersChanged += 1;
      else chaptersUnchanged += 1;
    }
  }
  let chaptersRemoved = 0;
  for (const title of existingChapterSet) {
    if (!parsedChapterSet.has(title)) chaptersRemoved += 1;
  }

  const parsedByTitle = new Map<string, string>();
  const addedLessons: string[] = [];
  const changedLessons: string[] = [];
  let lessonsAdded = 0;
  let lessonsChanged = 0;
  let lessonsUnchanged = 0;
  for (const chapter of parsed.chapters) {
    for (const lesson of chapter.lessons) {
      const normalizedTitle = lesson.title.trim();
      const digest = contentDigest(lesson.title, lesson.content);
      parsedByTitle.set(normalizedTitle, digest);
      const before = existingByTitle.get(normalizedTitle);
      if (before === undefined) {
        lessonsAdded += 1;
        if (addedLessons.length < 30) addedLessons.push(`${chapter.title} / ${lesson.title}`);
      } else if (before !== digest) {
        lessonsChanged += 1;
        if (changedLessons.length < 30) changedLessons.push(`${chapter.title} / ${lesson.title}`);
      } else {
        lessonsUnchanged += 1;
      }
    }
  }
  const removedLessons: string[] = [];
  let lessonsRemoved = 0;
  for (const row of existing.rows) {
    if (!parsedByTitle.has(row.title.trim())) {
      lessonsRemoved += 1;
      if (removedLessons.length < 30) removedLessons.push(`${row.chapter_title} / ${row.title}`);
    }
  }

  const existingAssets = await db.query<{ sha256: string }>(
    `SELECT sha256 FROM school_book_assets WHERE book_id = $1 AND status = 'ready'`,
    [bookId],
  );
  const existingShas = new Set(existingAssets.rows.map((row) => row.sha256));
  const parsedShas = new Set(parsed.images.map((image) => image.sha256));
  let imagesAdded = 0;
  let imagesUnchanged = 0;
  for (const sha of parsedShas) {
    if (existingShas.has(sha)) imagesUnchanged += 1;
    else imagesAdded += 1;
  }
  let imagesRemoved = 0;
  for (const sha of existingShas) if (!parsedShas.has(sha)) imagesRemoved += 1;

  return {
    bookId,
    chaptersAdded,
    chaptersRemoved,
    chaptersChanged,
    chaptersUnchanged,
    lessonsAdded,
    lessonsRemoved,
    lessonsChanged,
    lessonsUnchanged,
    imagesAdded,
    imagesUnchanged,
    imagesRemoved,
    details: { addedLessons, changedLessons, removedLessons },
  };
}

export async function buildSchoolImportPreview(
  db: Db,
  parsed: ParsedSchoolPackage,
  options: { targetBookId?: string | null; sourceBytes: number },
): Promise<SchoolImportPreview> {
  const missingImages: SchoolImportPreview["missingImages"] = [];
  const externalImages: SchoolImportPreview["externalImages"] = [];
  const outline: SchoolImportPreview["outline"] = parsed.chapters.map((chapter) => ({
    title: chapter.title,
    lessons: chapter.lessons.map((lesson) => {
      for (const image of lesson.images) {
        if (image.status === "missing") missingImages.push({ path: image.path, lessonTitle: lesson.title });
        if (image.status === "external") externalImages.push({ path: image.path, lessonTitle: lesson.title });
      }
      return {
        title: lesson.title,
        contentPreview: lesson.content.slice(0, 240),
        contentLength: lesson.content.length,
        page: lesson.page,
        images: lesson.images.map((image) => ({ path: image.path, alt: image.alt, status: image.status })),
      };
    }),
  }));

  const usedImagePaths = new Set<string>();
  for (const chapter of parsed.chapters) {
    for (const lesson of chapter.lessons) {
      for (const image of lesson.images) if (image.status === "ok") usedImagePaths.add(image.path);
    }
  }
  const unusedFiles = parsed.images.filter((image) => !usedImagePaths.has(image.path)).map((image) => image.path);

  let duplicateJob: SchoolImportPreview["duplicate"]["job"] = null;
  if (parsed.sourceSha256) {
    const jobRows = await db.query<{ id: string; status: string; created_at: string | Date; book_id: string | null }>(
      `SELECT id, status, created_at, book_id FROM school_import_jobs
        WHERE source_sha256 = $1 AND status IN ('preview_ready','awaiting_approval','queued','processing','completed')
        ORDER BY created_at DESC LIMIT 1`,
      [parsed.sourceSha256],
    );
    const row = jobRows.rows[0];
    if (row) duplicateJob = { id: row.id, status: row.status, createdAt: toIso(row.created_at), bookId: row.book_id };
  }
  let duplicateContentJob: SchoolImportPreview["duplicate"]["contentJob"] = null;
  if (parsed.contentHash) {
    const jobRows = await db.query<{ id: string; status: string; created_at: string | Date }>(
      `SELECT id, status, created_at FROM school_import_jobs
        WHERE content_hash = $1 AND status IN ('completed','queued','processing','preview_ready')
        ORDER BY created_at DESC LIMIT 1`,
      [parsed.contentHash],
    );
    const row = jobRows.rows[0];
    if (row) duplicateContentJob = { id: row.id, status: row.status, createdAt: toIso(row.created_at) };
  }
  const existingBooksRows = parsed.metadata.title
    ? await db.query<{ id: string; title: string; status: string; version: number; edition: string }>(
        `SELECT id, title, status, version, edition FROM school_books
          WHERE lower(title) = lower($1) OR ($2::text IS NOT NULL AND grade_level = $2 AND subject = $3)
          ORDER BY updated_at DESC LIMIT 5`,
        [parsed.metadata.title, parsed.metadata.gradeLevel ?? null, parsed.metadata.subject ?? ""],
      )
    : { rows: [] };

  const diff = options.targetBookId ? await buildSchoolImportDiff(db, options.targetBookId, parsed) : null;
  const meta = parsed.metadata;
  return {
    format: parsed.format,
    contentFile: parsed.contentFile,
    contentCandidates: parsed.contentCandidates,
    needsContentSelection: parsed.needsContentSelection,
    metadata: {
      title: meta.title ?? null,
      gradeLevel: meta.gradeLevel ?? null,
      educationPeriod: meta.educationPeriod ?? null,
      subject: meta.subject ?? null,
      kind: meta.kind ?? "supplementary",
      studyBranch: meta.studyBranch ?? null,
      studyField: meta.studyField ?? null,
      edition: meta.edition ?? "1",
      author: meta.author ?? null,
      publisher: meta.publisher ?? null,
      sourceLabel: meta.sourceLabel ?? "",
      sourceUrl: meta.sourceUrl ?? null,
      licenseNote: meta.licenseNote ?? "",
      description: meta.description ?? "",
      source: meta.source,
    },
    stats: {
      chapters: parsed.chapters.length,
      lessons: parsed.chapters.reduce((sum, chapter) => sum + chapter.lessons.length, 0),
      images: parsed.images.length,
      validImages: parsed.images.length,
      files: parsed.files.length,
      contentBytes: parsed.totalContentBytes,
      sourceBytes: options.sourceBytes,
      sourceSha256: parsed.sourceSha256,
      contentHash: parsed.contentHash,
    },
    outline,
    images: parsed.images.map((image: PackageImage) => ({
      path: image.path,
      mime: image.mime,
      bytes: image.bytes,
      width: image.width,
      height: image.height,
      sha256: image.sha256,
      status: "valid" as const,
    })),
    missingImages,
    externalImages,
    unusedFiles,
    errors: parsed.errors,
    warnings: parsed.warnings,
    duplicate: {
      job: duplicateJob,
      contentJob: duplicateContentJob,
      existingBooks: existingBookRows(existingBooksRows.rows),
    },
    diff,
  };
}

function existingBookRows(
  rows: Array<{ id: string; title: string; status: string; version: number; edition: string }>,
): SchoolImportPreview["duplicate"]["existingBooks"] {
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    version: Number(row.version),
    edition: row.edition,
  }));
}

export function finalMetadataFrom(parsed: ParsedSchoolPackage["metadata"], overrides: Record<string, unknown>): {
  title: string;
  gradeLevel: string;
  educationPeriod: string;
  subject: string;
  kind: string;
  studyBranch: string | null;
  studyField: string | null;
  edition: string;
  author: string | null;
  publisher: string | null;
  sourceLabel: string;
  sourceUrl: string | null;
  licenseNote: string;
  description: string;
} {
  // null صریح یعنی پاک‌کردن مقدار قابل‌خالی (مثل studyBranch)؛ undefined یعنی استفاده از metadata بسته.
  const pick = (key: string, fallback: unknown): unknown =>
    overrides[key] !== undefined ? overrides[key] : fallback;
  const str = (value: unknown, fallback = ""): string => (typeof value === "string" ? value.trim() : fallback);
  const nullable = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  };
  return {
    title: str(pick("title", parsed.title)),
    gradeLevel: str(pick("gradeLevel", parsed.gradeLevel)),
    educationPeriod: str(pick("educationPeriod", parsed.educationPeriod)),
    subject: str(pick("subject", parsed.subject)),
    kind: str(pick("kind", parsed.kind ?? "supplementary"), "supplementary"),
    studyBranch: nullable(pick("studyBranch", parsed.studyBranch)),
    studyField: nullable(pick("studyField", parsed.studyField)),
    edition: str(pick("edition", parsed.edition ?? "1"), "1"),
    author: nullable(pick("author", parsed.author)),
    publisher: nullable(pick("publisher", parsed.publisher)),
    sourceLabel: str(pick("sourceLabel", parsed.sourceLabel ?? "")),
    sourceUrl: nullable(pick("sourceUrl", parsed.sourceUrl)),
    licenseNote: str(pick("licenseNote", parsed.licenseNote ?? "")),
    description: str(pick("description", parsed.description ?? "")),
  };
}

interface AssetRow {
  id: string;
  sha256: string;
  storage_key: string;
}

class ImportCancelledError extends Error {
  constructor() {
    super("cancelled");
  }
}

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

async function cleanupStaged(db: Db, storage: StorageOps, jobId: string): Promise<void> {
  const assets = await db.query<{ id: string; storage_key: string }>(
    `SELECT id, storage_key FROM school_book_assets WHERE staging_job_id = $1`,
    [jobId],
  );
  await db.query(`DELETE FROM school_book_chapters WHERE staging_job_id = $1`, [jobId]);
  await db.query(`DELETE FROM school_book_assets WHERE staging_job_id = $1`, [jobId]);
  for (const asset of assets.rows) {
    await storage.deleteStrict(asset.storage_key).catch(() => undefined);
  }
}

async function failJob(db: Db, jobId: string, message: string): Promise<void> {
  await db.query(
    `UPDATE school_import_jobs
        SET status = 'failed', error = $2, updated_at = now(),
            progress = progress || '{"stage":"failed"}'::jsonb
      WHERE id = $1 AND status IN ('processing', 'activating', 'queued')`,
    [jobId, message.slice(0, 1000)],
  );
}

async function updateProgress(db: Db, jobId: string, progress: Record<string, unknown>): Promise<void> {
  await db.query(`UPDATE school_import_jobs SET progress = $2::jsonb, updated_at = now() WHERE id = $1`, [
    jobId,
    JSON.stringify(progress),
  ]);
}

async function isCancelRequested(db: Db, jobId: string): Promise<boolean> {
  const result = await db.query<{ cancel_requested: boolean }>(
    `SELECT cancel_requested FROM school_import_jobs WHERE id = $1`,
    [jobId],
  );
  return result.rows[0]?.cancel_requested === true;
}

/**
 * پردازش ایمپورت تأییدشده در worker: خواندن بایت‌ها از Storage، ساخت صحنه (staging)،
 * تکه‌بندی/embedding همان درس‌ها، سپس فعال‌سازی اتمیک و ثبت پاک‌سازی ZIP در outbox.
 */
export async function processSchoolImportJob(
  deps: { db: Db; providers: Providers; storage: StorageOps },
  jobId: string,
): Promise<void> {
  const { db, storage } = deps;
  const claim = await db.query<SchoolImportJobRow>(
    `UPDATE school_import_jobs
        SET status = 'processing', started_at = COALESCE(started_at, now()),
            error = NULL, progress = '{"stage":"processing","percent":0}'::jsonb, updated_at = now()
      WHERE id = $1 AND status = 'queued'
      RETURNING *`,
    [jobId],
  );
  const job = claim.rows[0];
  if (!job) return;
  const actorId = job.confirmed_by ?? job.created_by;
  if (!actorId) {
    await failJob(db, jobId, "شناسهٔ تأییدکنندهٔ ایمپورت ثبت نشده است.");
    return;
  }
  if (!job.book_id) {
    await failJob(db, jobId, "کتاب مقصد ایمپورت مشخص نشده است.");
    return;
  }
  if (!job.source_key) {
    await failJob(db, jobId, "فایل منبع ایمپورت پیدا نشد؛ دوباره بارگذاری کنید.");
    return;
  }

  try {
    await cleanupStaged(db, storage, jobId);
    const bookResult = await db.query<{ id: string; edition: string; status: string }>(
      `SELECT id, edition, status FROM school_books WHERE id = $1`,
      [job.book_id],
    );
    const book = bookResult.rows[0];
    if (!book) throw new Error("کتاب مقصد پیدا نشد.");
    if (book.status === "archived") throw new Error("کتاب مقصد بایگانی شده است؛ ابتدا بازیابی کنید.");

    const source = await storage.read(job.source_key);
    if (!source) throw new Error("فایل منبع ایمپورت در Storage پیدا نشد.");
    if (job.source_sha256) {
      const actual = createHash("sha256").update(source).digest("hex");
      if (actual !== job.source_sha256) throw new Error("فایل منبع با هش ثبت‌شده هم‌خوان نیست.");
    }
    const preview = job.preview;
    const parsed = await parseSchoolPackage({
      filename: job.filename || "book.zip",
      buffer: source,
      contentFile: preview?.contentFile ?? undefined,
    });
    if (parsed.errors.length > 0) {
      throw new Error(parsed.errors.map((error) => error.message).join(" | "));
    }
    const meta = finalMetadataFrom(parsed.metadata, job.metadata ?? {});
    const metaErrors = validateFinalMetadata(meta);
    if (metaErrors.length > 0) throw new Error(metaErrors.map((error) => error.message).join(" | "));
    if (parsed.chapters.length === 0) throw new Error("هیچ فصل یا درسی برای واردکردن پیدا نشد.");

    const chaptersTotal = parsed.chapters.length;
    const lessonsTotal = parsed.chapters.reduce((sum, chapter) => sum + chapter.lessons.length, 0);
    let chaptersDone = 0;
    let lessonsDone = 0;
    let chunksDone = 0;
    let imagesDone = 0;
    const totalSteps = chaptersTotal + lessonsTotal + parsed.images.length + 1;
    const progressPercent = () =>
      Math.min(95, Math.round(((chaptersDone + lessonsDone + imagesDone) / Math.max(1, totalSteps)) * 100));

    // 1) ذخیرهٔ assetها با dedupe بر اساس SHA-256 داخل همان کتاب.
    const pathToSha = new Map<string, string>();
    for (const [path, buffer] of parsed.imageBytes) {
      pathToSha.set(path, createHash("sha256").update(buffer).digest("hex"));
    }
    const imageBySha = new Map<string, PackageImage>();
    for (const image of parsed.images) imageBySha.set(image.sha256, image);
    const assetIdBySha = new Map<string, string>();
    for (const image of parsed.images) {
      if (await isCancelRequested(db, jobId)) throw new ImportCancelledError();
      const existing = await db.query<AssetRow>(
        `SELECT id, sha256, storage_key FROM school_book_assets
          WHERE book_id = $1 AND sha256 = $2 AND staging_job_id IS NULL AND status = 'ready' LIMIT 1`,
        [book.id, image.sha256],
      );
      let assetId = existing.rows[0]?.id;
      if (!assetId) {
        const bytes = parsed.imageBytes.get(image.path) ?? [...parsed.imageBytes.entries()].find(([path]) => pathToSha.get(path) === image.sha256)?.[1];
        if (!bytes) continue;
        const extension = extensionForMime(image.mime);
        const storageKey = `${actorId}/school-assets/${randomUUID()}.${extension}`;
        await storage.put(storageKey, bytes, image.mime);
        const inserted = await db.query<{ id: string }>(
          `INSERT INTO school_book_assets
             (book_id, import_job_id, staging_job_id, storage_key, original_path, original_name, mime_type,
              size_bytes, sha256, width, height, alt, caption, page, status, created_by)
           VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'ready',$14)
           ON CONFLICT (book_id, sha256) DO UPDATE SET status = 'ready'
           RETURNING id`,
          [
            book.id,
            jobId,
            storageKey,
            image.path,
            image.path.split("/").pop() ?? image.path,
            image.mime,
            image.bytes,
            image.sha256,
            image.width,
            image.height || null,
            "",
            "",
            null,
            actorId,
          ],
        );
        assetId = inserted.rows[0]?.id;
        if (!assetId) {
          assetId = (await db.query<AssetRow>(
            `SELECT id, sha256, storage_key FROM school_book_assets WHERE book_id = $1 AND sha256 = $2`,
            [book.id, image.sha256],
          )).rows[0]?.id;
        }
      }
      if (assetId) assetIdBySha.set(image.sha256, assetId);
      imagesDone += 1;
      await updateProgress(db, jobId, {
        stage: "processing",
        percent: progressPercent(),
        chaptersTotal,
        lessonsTotal,
        imagesTotal: parsed.images.length,
        imagesDone,
        chaptersDone,
        lessonsDone,
        chunksDone,
      });
    }

    // 2) ساخت staging فصل/درس/لینک تصویر و chunk/embedding.
    let chapterOrder = 0;
    let chapterIdByTitle = new Map<string, string>();
    void chapterIdByTitle;
    for (const chapter of parsed.chapters) {
      if (await isCancelRequested(db, jobId)) throw new ImportCancelledError();
      const insertedChapter = await db.query<{ id: string }>(
        `INSERT INTO school_book_chapters (book_id, title, order_index, archived_at, is_active, staging_job_id)
         VALUES ($1, $2, $3, now(), true, $4) RETURNING id`,
        [book.id, chapter.title, chapterOrder, jobId],
      );
      chapterOrder += 1;
      const chapterId = insertedChapter.rows[0]?.id;
      if (!chapterId) throw new Error("ساخت فصل staging ناموفق بود.");
      chaptersDone += 1;
      let lessonOrder = 0;
      for (const lesson of chapter.lessons) {
        if (await isCancelRequested(db, jobId)) throw new ImportCancelledError();
        const cleanContent = sanitizeModelOutput(lesson.content).trim();
        if (!cleanContent) {
          lessonOrder += 1;
          continue;
        }
        const insertedLesson = await db.query<{ id: string }>(
          `INSERT INTO school_book_lessons
             (book_id, chapter_id, title, order_index, content, page, archived_at, is_active, staging_job_id)
           VALUES ($1, $2, $3, $4, '', $5, now(), true, $6) RETURNING id`,
          [book.id, chapterId, lesson.title, lessonOrder, lesson.page, jobId],
        );
        lessonOrder += 1;
        const lessonId = insertedLesson.rows[0]?.id;
        if (!lessonId) throw new Error("ساخت درس staging ناموفق بود.");
        const chunks = await rebuildLessonChunks(
          deps,
          actorId,
          { id: book.id, edition: meta.edition },
          chapterId,
          lessonId,
          cleanContent,
          lesson.page,
        );
        await db.query(`UPDATE school_book_lessons SET content = $2, updated_at = now() WHERE id = $1`, [
          lessonId,
          cleanContent,
        ]);
        let imageOrder = 0;
        for (const imageRef of lesson.images) {
          if (imageRef.status !== "ok") continue;
          const sha = pathToSha.get(imageRef.path);
          if (!sha) continue;
          const assetId = assetIdBySha.get(sha);
          if (!assetId) continue;
          await db.query(
            `INSERT INTO school_lesson_assets
               (asset_id, book_id, chapter_id, lesson_id, original_path, alt, caption, page, order_index)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [assetId, book.id, chapterId, lessonId, imageRef.path, imageRef.alt, imageRef.caption, lesson.page, imageOrder],
          );
          imageOrder += 1;
        }
        chunksDone += chunks;
        lessonsDone += 1;
        await updateProgress(db, jobId, {
          stage: "processing",
          percent: progressPercent(),
          chaptersTotal,
          lessonsTotal,
          chaptersDone,
          lessonsDone,
          chunksDone,
          imagesTotal: parsed.images.length,
          imagesDone,
        });
      }
    }

    if (await isCancelRequested(db, jobId)) throw new ImportCancelledError();

    // 3) فعال‌سازی اتمیک: ابتدا نسخهٔ قبلی بایگانی، سپس staging نمایان می‌شود.
    await db.query(`UPDATE school_import_jobs SET status = 'activating', updated_at = now() WHERE id = $1`, [jobId]);
    const runInTransaction = db.transaction ?? (<T>(work: (tx: Db) => Promise<T>) => work(db));
    await runInTransaction(async (tx) => {
      const lockedBook = await tx.query<{ id: string; status: string; edition: string }>(
        `SELECT id, status, edition FROM school_books WHERE id = $1 FOR UPDATE`,
        [book.id],
      );
      if (!lockedBook.rows[0]) throw new Error("کتاب مقصد پیدا نشد.");
      if (lockedBook.rows[0].status === "archived") throw new Error("کتاب مقصد هنگام فعال‌سازی بایگانی شده است.");
      const stagedCounts = await tx.query<{ chapters: number; lessons: number; chunks: number }>(
        `SELECT
           (SELECT count(*)::int FROM school_book_chapters WHERE staging_job_id = $1) AS chapters,
           (SELECT count(*)::int FROM school_book_lessons WHERE staging_job_id = $1) AS lessons,
           (SELECT count(*)::int FROM school_book_chunks k
              JOIN school_book_lessons l ON l.id = k.lesson_id WHERE l.staging_job_id = $1) AS chunks`,
        [jobId],
      );
      const counts = stagedCounts.rows[0];
      if (!counts || counts.chapters < 1 || counts.lessons < 1 || counts.chunks < 1) {
        throw new Error("محتوای آماده‌شده برای فعال‌سازی کامل نیست (فصل/درس/تکه).");
      }
      if (job.target_mode === "replace") {
        await tx.query(
          `UPDATE school_book_chapters SET archived_at = now(), updated_at = now()
            WHERE book_id = $1 AND archived_at IS NULL AND staging_job_id IS NULL`,
          [book.id],
        );
        await tx.query(
          `UPDATE school_book_lessons SET archived_at = now(), updated_at = now()
            WHERE book_id = $1 AND archived_at IS NULL AND staging_job_id IS NULL`,
          [book.id],
        );
      }
      await tx.query(
        `UPDATE school_book_chapters SET archived_at = NULL, staging_job_id = NULL, updated_at = now()
          WHERE staging_job_id = $1`,
        [jobId],
      );
      await tx.query(
        `UPDATE school_book_lessons SET archived_at = NULL, staging_job_id = NULL, updated_at = now()
          WHERE staging_job_id = $1`,
        [jobId],
      );
      await tx.query(
        `UPDATE school_book_assets SET staging_job_id = NULL WHERE staging_job_id = $1`,
        [jobId],
      );
      await tx.query(
        `UPDATE school_books SET
           title = $2, author = $3, publisher = $4, subject = $5, kind = $6,
           education_period = $7, grade_level = $8, study_branch = $9, study_field = $10,
           edition = $11, source_label = $12, source_url = $13, license_note = $14,
           description = $15, updated_at = now()
         WHERE id = $1`,
        [
          book.id,
          meta.title,
          meta.author,
          meta.publisher,
          meta.subject,
          meta.kind,
          meta.educationPeriod,
          meta.gradeLevel,
          meta.studyBranch,
          meta.studyField,
          meta.edition,
          meta.sourceLabel,
          meta.sourceUrl,
          meta.licenseNote,
          meta.description,
        ],
      );
      const version = await snapshotBookVersion(tx, book.id, actorId, `import:${jobId}`, {
        source: "import",
        protected: true,
      });
      const report = {
        jobId,
        bookId: book.id,
        targetMode: job.target_mode,
        chapters: counts.chapters,
        lessons: counts.lessons,
        chunks: counts.chunks,
        images: assetIdBySha.size,
        version,
        filename: job.filename,
        format: parsed.format,
        completedAt: new Date().toISOString(),
      };
      let cleanupStatus: "none" | "pending" = "none";
      if (job.source_key && job.created_by) {
        await enqueueStorageDeleteOutbox(tx, {
          key: job.source_key,
          ownerUserId: job.created_by,
          source: "school_import",
          sourceTable: "school_import_jobs",
        });
        cleanupStatus = "pending";
      }
      await tx.query(
        `UPDATE school_import_jobs
            SET status = 'completed', completed_at = now(), updated_at = now(),
                report = $2::jsonb, cleanup_status = $3,
                progress = '{"stage":"completed","percent":100}'::jsonb
          WHERE id = $1`,
        [jobId, JSON.stringify(report), cleanupStatus],
      );
    });
  } catch (error) {
    await cleanupStaged(db, storage, jobId).catch(() => undefined);
    const cancelRequested = await isCancelRequested(db, jobId).catch(() => false);
    if (error instanceof ImportCancelledError || cancelRequested) {
      await db.query(
        `UPDATE school_import_jobs
            SET status = 'cancelled', error = NULL, updated_at = now(),
                progress = progress || '{"stage":"cancelled"}'::jsonb
          WHERE id = $1 AND status IN ('processing', 'activating', 'queued')`,
        [jobId],
      );
      if (job.source_key && job.created_by) {
        await enqueueStorageDeleteOutbox(db, {
          key: job.source_key,
          ownerUserId: job.created_by,
          source: "school_import_cancel",
          sourceTable: "school_import_jobs",
        }).catch(() => undefined);
        await db.query(
          `UPDATE school_import_jobs SET cleanup_status = 'pending' WHERE id = $1 AND status = 'cancelled'`,
          [jobId],
        );
      }
      return;
    }
    const message = error instanceof Error ? error.message : "پردازش ایمپورت ناموفق بود.";
    await failJob(db, jobId, message);
  }
}

/** وضعیت واقعی پاک‌سازی ZIP را از outbox موجود می‌خواند و روی jobها همگام می‌کند. */
export async function reconcileSchoolImportCleanup(db: Db): Promise<number> {
  const result = await db.query<{ updated: number }>(
    `WITH mapped AS (
       SELECT j.id,
              o.status AS outbox_status,
              j.cleanup_status AS current_status
         FROM school_import_jobs j
         JOIN outbox o
           ON o.idempotency_key = 'storage.delete:' || j.created_by::text || ':' || j.source_key
        WHERE j.cleanup_status = 'pending' AND j.source_key IS NOT NULL AND j.created_by IS NOT NULL
     )
     UPDATE school_import_jobs j
        SET cleanup_status = CASE WHEN m.outbox_status = 'COMPLETED' THEN 'deleted' ELSE 'failed' END,
            updated_at = now()
       FROM mapped m
      WHERE j.id = m.id AND m.current_status = 'pending'
        AND m.outbox_status IN ('COMPLETED', 'FAILED_PERMANENT')
      RETURNING 1 AS updated`,
  );
  return result.rows.length;
}

/** خلاصهٔ خطای job برای نمایش؛ هرگز کلید Storage یا بایت خام برنمی‌گرداند. */
export function jobErrorMessage(job: SchoolImportJobRow): string | null {
  return job.error ? String(job.error).slice(0, 500) : null;
}

export function contentFilePathForJob(job: SchoolImportJobRow): string | null {
  return job.preview?.contentFile ?? null;
}

export { conflict, buildStorageDeleteIdempotencyKey };
export type { PackageChapter };
