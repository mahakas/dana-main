import { chunkText, sanitizeModelOutput } from "@dana/ai";
import type { Db } from "../db.js";
import type { Providers } from "@dana/ai";
import { embedTextsForStorage } from "./embeddings.js";
import { readChunkTokenSettings } from "./materialProcessing.js";
import { badRequest, notFound } from "./problem.js";

export interface SchoolBookIdentity {
  id: string;
  edition: string;
}

/** بردارها و تکه‌های یک درس را از نو می‌سازد (فقط همان درس؛ بقیهٔ کتاب دست‌نخورده). */
export async function rebuildLessonChunks(
  deps: { db: Db; providers: Providers },
  actorId: string,
  book: SchoolBookIdentity,
  chapterId: string,
  lessonId: string,
  content: string,
  page: number | null,
): Promise<number> {
  const clean = sanitizeModelOutput(content);
  const { maxTokens, overlapTokens } = await readChunkTokenSettings(deps.db);
  const pieces = chunkText(clean, maxTokens, overlapTokens);
  if (pieces.length === 0) throw badRequest("متن درس پس از پاک‌سازی خالی است.");
  const embeddings = await embedTextsForStorage(deps.db, actorId, deps.providers, pieces);
  await deps.db.query(`DELETE FROM school_book_chunks WHERE lesson_id = $1`, [lessonId]);
  for (const [index, piece] of pieces.entries()) {
    await deps.db.query(
      `INSERT INTO school_book_chunks
         (book_id, edition, chapter_id, lesson_id, page, idx, content, embedding)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector)`,
      [book.id, book.edition, chapterId, lessonId, page, index, piece, embeddings[index] ?? null],
    );
  }
  return pieces.length;
}

export interface SnapshotBookRow {
  id: string;
  [key: string]: unknown;
}

/**
 * عکس فوری نسخهٔ کتاب برای مقایسه/بازگردانی: کتاب، فصل‌ها، درس‌ها و فهرست assetها.
 * امضای نسخه بعدی کتاب را یک واحد جلو می‌برد و snapshot را با همان شماره ثبت می‌کند.
 */
export async function snapshotBookVersion(
  db: Db,
  bookId: string,
  actorId: string,
  reason: string,
  options: { source?: string; protected?: boolean } = {},
): Promise<number> {
  const bookResult = await db.query<SnapshotBookRow>(`SELECT * FROM school_books WHERE id = $1`, [bookId]);
  const book = bookResult.rows[0];
  if (!book) throw notFound("کتاب پیدا نشد.");
  const nextVersion = Number(book.version ?? 0) + 1;
  await db.query(`UPDATE school_books SET version = $2, updated_at = now() WHERE id = $1`, [bookId, nextVersion]);
  const chapters = await db.query(
    `SELECT id, title, order_index, is_active, archived_at FROM school_book_chapters
      WHERE book_id = $1 AND staging_job_id IS NULL ORDER BY order_index, created_at`,
    [bookId],
  );
  const lessons = await db.query(
    `SELECT id, chapter_id, title, order_index, content, page, is_active, archived_at
       FROM school_book_lessons
      WHERE book_id = $1 AND staging_job_id IS NULL ORDER BY chapter_id, order_index`,
    [bookId],
  );
  const assets = await db.query(
    `SELECT a.id, a.original_path, a.original_name, a.mime_type, a.size_bytes, a.sha256,
            a.width, a.height, a.alt, a.caption, a.page, a.status,
            array_remove(array_agg(DISTINCT la.lesson_id), NULL) AS lesson_ids
       FROM school_book_assets a
       LEFT JOIN school_lesson_assets la ON la.asset_id = a.id
      WHERE a.book_id = $1 AND a.staging_job_id IS NULL
      GROUP BY a.id ORDER BY a.created_at`,
    [bookId],
  );
  await db.query(
    `INSERT INTO school_book_versions (book_id, version, snapshot, reason, created_by, protected, source)
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)
     ON CONFLICT (book_id, version) DO NOTHING`,
    [
      bookId,
      nextVersion,
      JSON.stringify({
        book: { ...book, version: nextVersion },
        chapters: chapters.rows,
        lessons: lessons.rows,
        assets: assets.rows,
      }),
      reason.slice(0, 1000),
      actorId,
      options.protected === true,
      options.source ?? "manual",
    ],
  );
  return nextVersion;
}
