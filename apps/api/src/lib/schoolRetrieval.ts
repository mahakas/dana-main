import type { Providers } from "@dana/ai";
import type { Db } from "../db.js";
import { embedQuestion, toVectorLiteral } from "./embeddings.js";
import { rankRelevantChunks, type RagChunk } from "./rag.js";
import { readSettingValue } from "./settings.js";

/**
 * بازیابی مشترک مدرسه (چت، آزمون آزمایشی مدیر): ابتدا FTS روی ایندکس GIN
 * `school_book_chunks_search_idx` با top-K محدود و سپس vector top-K؛ نتایج بر اساس
 * ID ادغام و با ranker مشترک چت مرتب می‌شوند. محدوده دقیقاً کتاب/ویرایش و در صورت
 * تعیین فصل/درس است و فقط کتاب/فصل/درس منتشرشده، فعال و آرشیونشده را برمی‌گرداند.
 */
export interface SchoolRetrievalChunk extends RagChunk {
  id: string;
  chapter_id: string;
  lesson_id: string;
  idx: number;
  page: number | null;
  content: string;
  book_title: string;
  edition: string;
  chapter_title: string;
  lesson_title: string;
  title: string;
  similarity?: number | null;
  text_rank?: number | null;
}

export interface RetrieveSchoolChunksInput {
  bookId: string;
  edition: string;
  chapterId?: string | null;
  lessonId?: string | null;
  question: string;
  limit?: number;
  /** فقط برای ابزار QA مدیر: کتاب پیش‌نویس/غیرفعال هم قابل بازیابی است. */
  includeInactive?: boolean;
}

export async function retrieveSchoolChunks(
  deps: { db: Db; providers: Providers },
  input: RetrieveSchoolChunksInput,
): Promise<SchoolRetrievalChunk[]> {
  const { db } = deps;
  const scopeSql = input.includeInactive
    ? `b.id = $1 AND k.edition = $2
       AND ($3::uuid IS NULL OR k.chapter_id = $3)
       AND ($4::uuid IS NULL OR k.lesson_id = $4)
       AND c.archived_at IS NULL AND c.staging_job_id IS NULL
       AND l.archived_at IS NULL AND l.staging_job_id IS NULL`
    : `b.id = $1 AND k.edition = $2
       AND b.status = 'published' AND b.is_active
       AND ($3::uuid IS NULL OR k.chapter_id = $3)
       AND ($4::uuid IS NULL OR k.lesson_id = $4)
       AND c.archived_at IS NULL AND c.is_active AND c.staging_job_id IS NULL
       AND l.archived_at IS NULL AND l.is_active AND l.staging_job_id IS NULL`;

  const byId = new Map<string, SchoolRetrievalChunk>();
  const ftsLimit = Math.max(8, Math.min(30, input.limit ?? 4) * 3);

  try {
    const fts = await db.query<SchoolRetrievalChunk>(
      `SELECT k.id, k.chapter_id, k.lesson_id, k.idx, k.page, k.content,
              b.title AS book_title, b.edition, c.title AS chapter_title, l.title AS lesson_title,
              ts_rank(to_tsvector('simple', k.content), plainto_tsquery('simple', $5)) AS text_rank
         FROM school_book_chunks k
         JOIN school_books b ON b.id = k.book_id
         JOIN school_book_chapters c ON c.id = k.chapter_id
         JOIN school_book_lessons l ON l.id = k.lesson_id
        WHERE ${scopeSql}
          AND to_tsvector('simple', k.content) @@ plainto_tsquery('simple', $5)
        ORDER BY text_rank DESC, k.idx ASC
        LIMIT $6`,
      [input.bookId, input.edition, input.chapterId ?? null, input.lessonId ?? null, input.question, ftsLimit],
    ).catch(() => ({ rows: [] as SchoolRetrievalChunk[] }));
    for (const row of fts.rows) {
      byId.set(row.id, {
        ...row,
        title: `${row.book_title} — ${row.lesson_title}`,
        textRank: row.text_rank ?? null,
      });
    }
  } catch {
    // خطای FTS نباید مسیر vector را متوقف کند.
  }

  const embeddingsEnabled = await readSettingValue(db, "rag_embeddings_enabled").catch(() => true);
  if (embeddingsEnabled) {
    try {
      const vector = await embedQuestion(deps.providers, input.question);
      const literal = vector ? toVectorLiteral(vector) : null;
      if (literal) {
        const semantic = await db.query<SchoolRetrievalChunk & { similarity: number | null }>(
          `SELECT k.id, k.chapter_id, k.lesson_id, k.idx, k.page, k.content,
                  b.title AS book_title, b.edition, c.title AS chapter_title, l.title AS lesson_title,
                  (1 - (k.embedding <=> $5::vector)) AS similarity
             FROM school_book_chunks k
             JOIN school_books b ON b.id = k.book_id
             JOIN school_book_chapters c ON c.id = k.chapter_id
             JOIN school_book_lessons l ON l.id = k.lesson_id
            WHERE ${scopeSql}
              AND k.embedding IS NOT NULL
            ORDER BY k.embedding <=> $5::vector
            LIMIT 20`,
          [input.bookId, input.edition, input.chapterId ?? null, input.lessonId ?? null, literal],
        );
        for (const row of semantic.rows) {
          const existing = byId.get(row.id);
          if (existing) {
            existing.similarity = row.similarity;
            existing.cosine = row.similarity;
          } else {
            byId.set(row.id, {
              ...row,
              title: `${row.book_title} — ${row.lesson_title}`,
              cosine: row.similarity,
            });
          }
        }
      }
    } catch {
      // خطای embedding فقط مسیر معنایی را حذف می‌کند؛ FTS کافی است.
    }
  }

  if (byId.size === 0) return [];
  const candidates = [...byId.values()];
  const ranked = rankRelevantChunks(
    input.question,
    candidates.map((chunk) => ({
      ...chunk,
      materialId: chunk.lesson_id,
      page: chunk.page,
      idx: chunk.idx,
      cosine: chunk.similarity ?? null,
      textRank: chunk.textRank ?? null,
    })),
    input.limit ?? 4,
  );
  return ranked.map((entry) => entry.chunk);
}

export interface LessonImageRow {
  assetId: string;
  originalPath: string;
  alt: string;
  caption: string;
  page: number | null;
  orderIndex: number;
}

/** تصاویر متصل به هر درس (برای منابع چت/نمایش کتاب)؛ فقط assetهای سالم. */
export async function loadLessonImages(
  db: Db,
  lessonIds: string[],
): Promise<Map<string, LessonImageRow[]>> {
  const map = new Map<string, LessonImageRow[]>();
  if (lessonIds.length === 0) return map;
  const result = await db.query<{
    lesson_id: string;
    asset_id: string;
    original_path: string;
    alt: string;
    caption: string;
    page: number | null;
    order_index: number;
  }>(
    `SELECT la.lesson_id, la.asset_id, la.original_path, la.alt, la.caption, la.page, la.order_index
       FROM school_lesson_assets la
       JOIN school_book_assets a ON a.id = la.asset_id AND a.status = 'ready'
      WHERE la.lesson_id = ANY($1::uuid[])
      ORDER BY la.lesson_id, la.order_index, la.created_at`,
    [lessonIds],
  );
  for (const row of result.rows) {
    const list = map.get(row.lesson_id) ?? [];
    list.push({
      assetId: row.asset_id,
      originalPath: row.original_path,
      alt: row.alt,
      caption: row.caption,
      page: row.page,
      orderIndex: row.order_index,
    });
    map.set(row.lesson_id, list);
  }
  return map;
}
