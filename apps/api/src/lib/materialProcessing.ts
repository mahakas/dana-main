import { chunkText, type Providers } from "@dana/ai";
import path from "node:path";
import type { Db } from "../db.js";
import type { Env } from "../env.js";
import { embedTextsForStorage, resetEmbeddingBreaker } from "./embeddings.js";
import { extractUploadText, type ExtractedUpload } from "./extract.js";
import { ProblemError, badRequest } from "./problem.js";
import { readSettingValue } from "./settings.js";
import type { StorageOps } from "./storage.js";
import type { MaterialRow } from "./serialize.js";

/**
 * هستهٔ پردازش مادهٔ درسی (فاز ۳): خواندن فایل، استخراج متن، تکه‌بندی توکنی
 * (سند ۰۸ §۴) و ساخت بردار pgvector. این هسته هم از صف کارگر پس‌زمینه صدا
 * زده می‌شود و هم —وقتی ادمین صف را خاموش کند— داخل درخواست آپلود؛ رفتار و
 * پیام خطا در هر دو مسیر یکی است تا مادهٔ بی‌متن هرگز «آماده» ثبت نشود.
 */

export interface MaterialProcessingDeps {
  db: Db;
  env: Env;
  providers: Providers;
  storage: StorageOps;
}

export interface MaterialChunkInput {
  content: string;
  page: number | null;
}

/** سقف و همپوشانی توکنی از تنظیم‌های زمان‌اجرای ادمین؛ همپوشانی بزرگ‌تر از سقف به سقف-۱ کلمپ می‌شود. */
export async function readChunkTokenSettings(
  db: Db,
): Promise<{ maxTokens: number; overlapTokens: number }> {
  const maxTokens = await readSettingValue(db, "rag_chunk_max_tokens");
  const configuredOverlap = await readSettingValue(db, "rag_chunk_overlap_tokens");
  return { maxTokens, overlapTokens: Math.min(configuredOverlap, Math.max(0, maxTokens - 1)) };
}

/** PDF صفحه‌به‌صفحه تکه می‌شود تا شماره صفحه برای ارجاع منبع بماند؛ بقیه فایل‌ها بی‌صفحه‌اند. */
export function buildChunksFromExtracted(
  extracted: ExtractedUpload,
  maxTokens: number,
  overlapTokens: number,
): MaterialChunkInput[] {
  if (extracted.pages && extracted.pages.length > 0) {
    const chunks: MaterialChunkInput[] = [];
    for (const page of extracted.pages) {
      for (const content of chunkText(page.text, maxTokens, overlapTokens)) {
        chunks.push({ content, page: page.page });
      }
    }
    return chunks;
  }
  return chunkText(extracted.text, maxTokens, overlapTokens).map((content) => ({
    content,
    page: null,
  }));
}

/** بردار تکه‌ها اگر تنظیم ادمین روشن باشد؛ خطای سرویس بردار فقط یعنی embedding خالی و جستجوی واژه‌ای ادامه دارد. */
export async function buildChunkEmbeddings(
  deps: MaterialProcessingDeps,
  userId: string,
  chunks: MaterialChunkInput[],
): Promise<Array<string | null>> {
  if (!(await readSettingValue(deps.db, "rag_embeddings_enabled")) || chunks.length === 0) {
    return chunks.map(() => null);
  }
  try {
    return await embedTextsForStorage(
      deps.db,
      userId,
      deps.providers,
      chunks.map((chunk) => chunk.content),
    );
  } catch {
    return chunks.map(() => null);
  }
}

/**
 * جایگزینی اتمیک تکه‌های قبلی با متن تازه و آماده‌شدن ماده در یک دستور:
 * تکهٔ حذف‌شده از متن در همان لحظه از چت و کوییز بیرون می‌رود (دروازه فاز ۳).
 */
async function replaceChunksAndMarkReady(
  deps: MaterialProcessingDeps,
  material: MaterialRow,
  extracted: ExtractedUpload,
  bufferBytes: number,
  chunks: MaterialChunkInput[],
  embeddings: Array<string | null>,
): Promise<void> {
  await deps.db.query(
    `WITH del AS (
       DELETE FROM material_chunks WHERE material_id = $1 RETURNING id
     ), upd AS (
       UPDATE materials
       SET kind = $2, mime = $3, bytes = $4, pages = $5, status = 'ready', error = NULL, chunk_version = 2
       WHERE id = $1 RETURNING id
     )
     INSERT INTO material_chunks (material_id, idx, content, page, embedding)
     SELECT u.id, t.idx, t.content, t.page, t.embedding::vector
     FROM upd u, unnest($6::int[], $7::text[], $8::int[], $9::text[]) AS t(idx, content, page, embedding)
     RETURNING id`,
    [
      material.id,
      extracted.kind,
      extracted.mime,
      bufferBytes,
      extracted.pageCount ?? null,
      chunks.map((_, index) => index),
      chunks.map((chunk) => chunk.content),
      chunks.map((chunk) => chunk.page),
      embeddings,
    ],
  );
}

async function loadMaterial(db: Db, materialId: string): Promise<MaterialRow | null> {
  const result = await db.query<MaterialRow>(`SELECT * FROM materials WHERE id = $1`, [materialId]);
  return result.rows[0] ?? null;
}

async function markFailed(deps: MaterialProcessingDeps, materialId: string, detail: string): Promise<void> {
  await deps.db
    .query(`UPDATE materials SET status = 'failed', error = $2 WHERE id = $1`, [materialId, detail])
    .catch(() => undefined);
}

/**
 * پردازش کامل یک ماده از روی فایل ذخیره‌شده؛ idempotent است (مادهٔ آماده
 * دوباره پردازش نمی‌شود مگر اینکه وضعیتش uploaded/failed باشد).
 * خطا: وضعیت failed با پیام فارسی ثبت و همان خطا پرتاب می‌شود تا صف در صورت
 * امکان تلاش دوباره کند و مسیر هم‌زمان پیام را به کاربر نشان دهد.
 */
export async function processMaterial(
  deps: MaterialProcessingDeps,
  materialId: string,
): Promise<MaterialRow> {
  resetEmbeddingBreaker();
  const material = await loadMaterial(deps.db, materialId);
  if (!material) throw new Error("مادهٔ درسی برای پردازش پیدا نشد.");
  if (material.status === "ready") return material;

  await deps.db.query(
    `UPDATE materials SET status = 'extracting', error = NULL WHERE id = $1`,
    [materialId],
  );

  try {
    const buffer = await deps.storage.read(material.s3_key);
    if (!buffer || buffer.byteLength === 0) {
      throw badRequest("فایل آپلودشده یافت نشد؛ دوباره آپلود کنید.");
    }
    const bufferBytes = buffer.byteLength;

    const extracted = await extractUploadText(
      {
        // کلید ذخیره پسوند واقعی فایل را دارد و نوع از امضای باینری سنجیده می‌شود.
        filename: material.s3_key,
        buffer,
        ocrCacheDir: path.join(deps.env.STORAGE_DIR, "..", "tessdata-cache"),
      },
      {
        scannedPdfOcrEnabled: await readSettingValue(deps.db, "materials_scanned_pdf_ocr_enabled"),
        scannedPdfMaxPages: await readSettingValue(deps.db, "materials_scanned_pdf_max_pages"),
        ocrProvider: deps.env.OCR_BASE_URL.trim()
          ? { baseUrl: deps.env.OCR_BASE_URL, apiKey: deps.env.OCR_API_KEY, model: deps.env.OCR_MODEL }
          : null,
      },
    );

    const { maxTokens, overlapTokens } = await readChunkTokenSettings(deps.db);
    const chunks = buildChunksFromExtracted(extracted, maxTokens, overlapTokens);
    const embeddings = await buildChunkEmbeddings(deps, material.user_id, chunks);
    await replaceChunksAndMarkReady(deps, material, extracted, bufferBytes, chunks, embeddings);

    const fresh = await loadMaterial(deps.db, materialId);
    if (!fresh) throw new Error("مادهٔ درسی بعد از پردازش پیدا نشد.");
    return fresh;
  } catch (error) {
    const detail =
      error instanceof ProblemError
        ? (error.detail ?? error.message)
        : "پردازش فایل ناموفق بود؛ دوباره تلاش کنید.";
    await markFailed(deps, materialId, detail.slice(0, 500));
    throw error;
  }
}

/**
 * چسباندن تکه‌های پشت‌سرهم یک صفحه به متن پیوسته؛ همپوشانی انتها/ابتدای تکه‌های
 * قدیمی (تا ۲۰۰ نویسه) یک‌بار حساب می‌شود تا متن بازسازی‌شده تکراری نشود.
 * بازسازی از روی تکه‌های فعلی انجام می‌شود نه از فایل، تا ویرایش‌های کاربر روی
 * متن استخراجی هم حفظ شود.
 */
function joinChunkTexts(contents: string[]): string {
  let joined = "";
  for (const content of contents) {
    const piece = content.trim();
    if (piece.length === 0) continue;
    if (joined.length === 0) {
      joined = piece;
      continue;
    }
    let overlap = 0;
    const maxOverlap = Math.min(200, joined.length, piece.length);
    for (let size = maxOverlap; size >= 20; size -= 1) {
      if (joined.endsWith(piece.slice(0, size))) {
        overlap = size;
        break;
      }
    }
    const rest = overlap > 0 ? piece.slice(overlap) : piece;
    if (rest.length > 0) joined += `\n${rest}`;
  }
  return joined;
}

/**
 * تکه‌بندی دوبارهٔ مادهٔ آمادهٔ قدیمی (chunk_version=۱، روش نویسه‌ای) با روش
 * توکنی فعلی (سند ۰۸)؛ متن از تکه‌های فعلی همان صفحه بازسازی و با سقف/همپوشانی
 * زمان‌اجرای ادمین دوباره تکه و بردارگذاری می‌شود. مادهٔ توکنی (نسخه ۲) یا
 * آماده‌نبوده دست نمی‌خورد و ۰ برمی‌گردد تا اجرای دوباره بی‌اثر باشد.
 * خروجی: شمار تکه‌های تازه (۰ یعنی کاری انجام نشد).
 */
export async function rechunkMaterial(
  deps: MaterialProcessingDeps,
  materialId: string,
): Promise<number> {
  resetEmbeddingBreaker();
  const material = await loadMaterial(deps.db, materialId);
  if (!material) throw new Error("مادهٔ درسی برای تکه‌بندی دوباره پیدا نشد.");

  const rawVersion = material.chunk_version;
  const version =
    typeof rawVersion === "string" ? Number.parseInt(rawVersion, 10) : (rawVersion ?? 1);
  if (material.status !== "ready" || !Number.isInteger(version) || version >= 2) return 0;

  const oldChunks = await deps.db.query<{ content: string; page: number | null }>(
    `SELECT content, page FROM material_chunks WHERE material_id = $1 ORDER BY idx ASC`,
    [materialId],
  );
  if (oldChunks.rows.length === 0) return 0;

  // بازسازی صفحه‌به‌صفحه تا شماره صفحهٔ ارجاع منبع مثل قبل بماند.
  const groups: Array<{ page: number | null; contents: string[] }> = [];
  const groupByKey = new Map<string, { page: number | null; contents: string[] }>();
  for (const row of oldChunks.rows) {
    const key = row.page === null || row.page === undefined ? "null" : String(row.page);
    let group = groupByKey.get(key);
    if (!group) {
      group = { page: row.page ?? null, contents: [] };
      groupByKey.set(key, group);
      groups.push(group);
    }
    group.contents.push(row.content);
  }

  const { maxTokens, overlapTokens } = await readChunkTokenSettings(deps.db);
  const chunks: MaterialChunkInput[] = [];
  for (const group of groups) {
    const text = joinChunkTexts(group.contents);
    for (const content of chunkText(text, maxTokens, overlapTokens)) {
      chunks.push({ content, page: group.page });
    }
  }
  if (chunks.length === 0) return 0;

  const embeddings = await buildChunkEmbeddings(deps, material.user_id, chunks);
  await deps.db.query(
    `WITH upd AS (
       UPDATE materials SET chunk_version = 2, status = 'ready', error = NULL
       WHERE id = $1 RETURNING id
     ), del AS (
       DELETE FROM material_chunks WHERE material_id IN (SELECT id FROM upd) RETURNING id
     )
     INSERT INTO material_chunks (material_id, idx, content, page, embedding)
     SELECT u.id, t.idx, t.content, t.page, t.embedding::vector
     FROM upd u, unnest($2::int[], $3::text[], $4::int[], $5::text[]) AS t(idx, content, page, embedding)
     RETURNING id`,
    [
      material.id,
      chunks.map((_, index) => index),
      chunks.map((chunk) => chunk.content),
      chunks.map((chunk) => chunk.page),
      embeddings,
    ],
  );
  return chunks.length;
}

/**
 * پرکردن بردار تکه‌هایی که بردار ندارند (مثلاً ماده‌های قبل از فعال‌شدن سرویس
 * بردار)؛ متن و تکه‌ها دست نمی‌خورند، فقط embedding خالی‌ها ساخته می‌شوند.
 */
export async function backfillMaterialEmbeddings(
  deps: MaterialProcessingDeps,
  materialId: string,
  userId: string,
): Promise<number> {
  resetEmbeddingBreaker();
  if (!(await readSettingValue(deps.db, "rag_embeddings_enabled"))) return 0;

  const chunks = await deps.db.query<{ id: string; content: string }>(
    `SELECT id, content FROM material_chunks
     WHERE material_id = $1 AND embedding IS NULL ORDER BY idx ASC`,
    [materialId],
  );
  if (chunks.rows.length === 0) return 0;

  let updated = 0;
  for (let start = 0; start < chunks.rows.length; start += 32) {
    const batch = chunks.rows.slice(start, start + 32);
    const literals = await embedTextsForStorage(
      deps.db,
      userId,
      deps.providers,
      batch.map((chunk) => chunk.content),
    );
    const ids: string[] = [];
    const values: Array<string | null> = [];
    batch.forEach((chunk, index) => {
      ids.push(chunk.id);
      values.push(literals[index] ?? null);
    });
    const result = await deps.db.query(
      `UPDATE material_chunks c
       SET embedding = t.embedding::vector
       FROM unnest($1::uuid[], $2::text[]) AS t(id, embedding)
       WHERE c.id = t.id AND c.embedding IS NULL AND t.embedding IS NOT NULL`,
      [ids, values],
    );
    updated += result.rowCount ?? 0;
  }
  return updated;
}

function readJobString(data: unknown, field: string): string {
  if (typeof data !== "object" || data === null) throw new Error("دادهٔ job نامعتبر است.");
  const value = (data as Record<string, unknown>)[field];
  if (typeof value !== "string" || value.length === 0) throw new Error("دادهٔ job نامعتبر است.");
  return value;
}

/** اجرای یک job صف مواد در پروسهٔ کارگر؛ نام job نوع کار را مشخص می‌کند. */
export async function processMaterialJob(
  deps: MaterialProcessingDeps,
  job: { name: string; data: unknown },
): Promise<void> {
  if (job.name === "extract") {
    await processMaterial(deps, readJobString(job.data, "materialId"));
    return;
  }
  if (job.name === "rechunk") {
    await rechunkMaterial(deps, readJobString(job.data, "materialId"));
    return;
  }
  if (job.name === "embed-backfill") {
    await backfillMaterialEmbeddings(
      deps,
      readJobString(job.data, "materialId"),
      readJobString(job.data, "userId"),
    );
    return;
  }
  throw new Error("job ناشناخته در صف مواد درسی.");
}
