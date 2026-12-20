import { countTokens, encode } from "gpt-tokenizer";

/**
 * ابزارهای سادهٔ RAG: تکه‌بندی توکنی متن با همپوشانی (سند ۰۸ §۴: تکه ۸۰۰ توکن
 * با همپوشانی ۱۵۰)، شباهت کسینوسی و انتخاب top-k.
 *
 * شمارش توکن با توکنایزر o200k از بستهٔ gpt-tokenizer (خالص JS، بدون شبکه و
 * بدون مدل بیرونی) انجام می‌شود؛ مرز تکه‌ها روی کلمه می‌افتد تا کلمه‌ای نصف
 * نشود و متن مبنای بازیابی همیشه زیررشته‌ای از متن اصلی بماند.
 */

const segmentTokenCache = new Map<string, number>();

/** تعداد توکن یک قطعه متن؛ نتیجه برای قطعه‌های تکراری کش می‌شود تا متن‌های بلند سریع بشکنند. */
export function countTextTokens(text: string): number {
  if (text.length === 0) return 0;
  const cached = segmentTokenCache.get(text);
  if (cached !== undefined) return cached;
  const count = countTokens(text);
  if (segmentTokenCache.size < 50_000) segmentTokenCache.set(text, count);
  return count;
}

/** قطعه‌ای بلندتر از سقف توکن را به‌صورت بازگشتی نصف می‌کند تا زیررشته‌های در سقف به دست بیاید. */
function splitByTokenLimit(text: string, maxTokens: number): string[] {
  if (encode(text).length <= maxTokens || text.length <= 1) return [text];
  const mid = Math.floor(text.length / 2);
  return [...splitByTokenLimit(text.slice(0, mid), maxTokens), ...splitByTokenLimit(text.slice(mid), maxTokens)];
}

interface ChunkSegment {
  text: string;
  tokens: number;
}

/**
 * متن را به تکه‌های حداکثر `maxTokens` توکنی با همپوشانی `overlapTokens` توکنی می‌شکند.
 * همپوشانی از انتهای هر تکه با واحد کلمه به تکه بعد منتقل می‌شود؛ قطعهٔ بدون فاصلهٔ
 * بلندتر از سقف (مثل رشتهٔ بلند عددی) به زیررشته‌های در سقف شکسته می‌شود.
 */
export function chunkText(text: string, maxTokens = 800, overlapTokens = 150): string[] {
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
    throw new Error("اندازهٔ هر تکه باید عدد صحیح مثبت باشد.");
  }
  if (!Number.isInteger(overlapTokens) || overlapTokens < 0 || overlapTokens >= maxTokens) {
    throw new Error("همپوشانی باید عدد صحیح نامنفی و کوچک‌تر از اندازهٔ تکه باشد.");
  }

  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (normalized.length === 0) return [];

  const rawSegments = normalized.match(/\s*\S+|\s+/g) ?? [];
  const segments: ChunkSegment[] = rawSegments.map((segment) => ({
    text: segment,
    tokens: countTextTokens(segment),
  }));

  const chunks: string[] = [];
  let current: ChunkSegment[] = [];
  let currentTokens = 0;

  const flushCurrent = (): void => {
    const piece = current.map((segment) => segment.text).join("").trim();
    if (piece.length > 0) chunks.push(piece);
  };

  for (const segment of segments) {
    if (segment.tokens > maxTokens) {
      if (current.some((item) => item.text.trim().length > 0)) flushCurrent();
      current = [];
      currentTokens = 0;
      for (const piece of splitByTokenLimit(segment.text, maxTokens)) {
        const trimmed = piece.trim();
        if (trimmed.length > 0) chunks.push(trimmed);
      }
      continue;
    }

    const hasWords = current.some((item) => item.text.trim().length > 0);
    if (hasWords && currentTokens + segment.tokens > maxTokens) {
      flushCurrent();
      // همپوشانی: آخرین قطعه‌های تکه قبلی تا سقف توکن همپوشانی به تکه بعد می‌آیند.
      const carried: ChunkSegment[] = [];
      let carriedTokens = 0;
      for (let index = current.length - 1; index >= 0; index -= 1) {
        const item = current[index] as ChunkSegment;
        if (carriedTokens + item.tokens > overlapTokens) break;
        carried.unshift(item);
        carriedTokens += item.tokens;
      }
      current = carried;
      currentTokens = carriedTokens;
      while (current.length > 0 && currentTokens + segment.tokens > maxTokens) {
        currentTokens -= (current.shift() as ChunkSegment).tokens;
      }
    }

    current.push(segment);
    currentTokens += segment.tokens;
  }
  flushCurrent();
  return chunks;
}

/**
 * شباهت کسینوسی دو بردار. برای بردار صفر مقدار ۰ برمی‌گردد و بُعد ناهم‌خوان خطای فارسی می‌دهد.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error("بُعد دو بردار برای محاسبهٔ شباهت یکسان نیست.");
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const x = a[index] ?? 0;
    const y = b[index] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * k بردار شبیه‌ترین به query را برمی‌گرداند، مرتب‌شده از بیشترین به کمترین امتیاز.
 * در امتیاز مساوی، ترتیب بر اساس id است تا خروجی دترمینیستیک بماند.
 */
export function topK(
  query: number[],
  vectors: { id: string; vector: number[] }[],
  k: number,
): { id: string; score: number }[] {
  if (!Number.isFinite(k) || k < 0) {
    throw new Error("مقدار k باید عدد نامنفی باشد.");
  }
  const scored = vectors.map((item) => ({
    id: item.id,
    score: cosineSimilarity(query, item.vector),
  }));
  scored.sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
  return scored.slice(0, Math.floor(k));
}
