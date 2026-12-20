import { redactSensitiveText, type Providers } from "@dana/ai";
import type { Db } from "../db.js";
import { embedQuestion, toVectorLiteral } from "./embeddings.js";
import { truncateForPrompt, VECTOR_RELEVANCE_THRESHOLD } from "./rag.js";
import { readSettingValue } from "./settings.js";

/** تا `max` تکه را با فاصله یکنواخت از کل فهرست برمی‌دارد (شروع و پایان هم هستند). */
export function sampleChunksEvenly<T>(rows: T[], max: number): T[] {
  if (rows.length <= max) return rows;
  const picked: T[] = [];
  const step = (rows.length - 1) / Math.max(1, max - 1);
  for (let i = 0; i < max; i += 1) {
    const item = rows[Math.round(i * step)];
    if (item !== undefined) picked.push(item);
  }
  return picked;
}

/**
 * بافت متنی مواد آماده برای پرامپت‌های تولید (کوییز/برنامه/فلش‌کارت):
 * برای جزوه بلند نمونه پراکنده از کل متن گرفته می‌شود تا تولید فقط از
 * صفحه‌های اول نباشد؛ سقف نهایی همان ۱۲هزار نویسه پرامپت است.
 */
export async function loadMaterialContext(db: Db, materialIds: string[]): Promise<string> {
  const chunks = await db.query<{ content: string }>(
    `SELECT content FROM material_chunks WHERE material_id = ANY($1::uuid[]) ORDER BY material_id, idx LIMIT 2000`,
    [materialIds],
  );
  const sampledRows = sampleChunksEvenly(chunks.rows, 150);
  return truncateForPrompt(
    redactSensitiveText(sampledRows.map((row) => row.content).join("\n\n")),
    12000,
  );
}

interface ChunkRef {
  material_id?: string;
  idx?: number;
  content: string;
}

/**
 * بافت موضوعی برای تولید از یک موضوع مشخص (کوییز/فلش‌کارت/سؤال شفاهی موضوع):
 * تکه‌های معنایی نزدیک به عنوان و خلاصه موضوع (همان مسیر pgvector چت، سند ۰۸ §۴)
 * اول می‌آیند و بقیه سقف با نمونه پراکنده کل متن پر می‌شود تا زمینه از موضوع
 * بیرون نزند ولی از بقیه جزوه هم بی‌خبر نماند. نبود بردار یا خاموش‌بودن تنظیم
 * `rag_embeddings_enabled` یعنی دقیقاً همان رفتار نمونه پراکنده قبلی.
 * ساخت برنامه و امتحان آزمایشی عمداً از نمونه پراکنده می‌مانند چون پوشش کل
 * جزوه می‌خواهند نه تمرکز روی یک موضوع.
 */
export async function loadTopicMaterialContext(
  db: Db,
  providers: Providers,
  materialIds: string[],
  query: string,
): Promise<string> {
  const chunks = await db.query<ChunkRef>(
    `SELECT material_id, idx, content FROM material_chunks
      WHERE material_id = ANY($1::uuid[]) ORDER BY material_id, idx LIMIT 2000`,
    [materialIds],
  );

  const semanticRows: ChunkRef[] = [];
  if (query.trim().length > 0 && (await readSettingValue(db, "rag_embeddings_enabled"))) {
    const vector = await embedQuestion(providers, query);
    const literal = vector ? toVectorLiteral(vector) : null;
    if (literal) {
      const found = await db.query<ChunkRef & { similarity: number | string }>(
        `SELECT c.material_id, c.idx, c.content,
                (1 - (c.embedding <=> $2::vector)) AS similarity
           FROM material_chunks c
          WHERE c.material_id = ANY($1::uuid[]) AND c.embedding IS NOT NULL
          ORDER BY c.embedding <=> $2::vector ASC LIMIT 40`,
        [materialIds, literal],
      );
      for (const row of found.rows) {
        const similarity = Number(row.similarity);
        if (Number.isFinite(similarity) && similarity >= VECTOR_RELEVANCE_THRESHOLD) {
          semanticRows.push(row);
        }
      }
    }
  }

  const semanticKeys = new Set(semanticRows.map((row) => `${row.material_id ?? ""}:${row.idx ?? ""}`));
  const rest = chunks.rows.filter((row) => !semanticKeys.has(`${row.material_id ?? ""}:${row.idx ?? ""}`));
  const ordered = [...semanticRows, ...sampleChunksEvenly(rest, 150)];
  return truncateForPrompt(
    redactSensitiveText(ordered.map((row) => row.content).join("\n\n")),
    12000,
  );
}
