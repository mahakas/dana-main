import { countTextTokens, type Providers } from "@dana/ai";
import type { Db } from "../db.js";
import { recordAiUsage } from "./usage.js";

/**
 * ساخت و ذخیره بردار معنایی تکه‌های مواد درسی در pgvector (فاز ۳، سند ۰۸ §۴).
 *
 * ستون `material_chunks.embedding` از نوع `vector(1024)` است (مثلاً BGE-M3 در
 * سند ۰۸)؛ بردار با بُعد دیگر ذخیره نمی‌شود تا درج روی ستون هرگز خطای تایپماد
 * ندهد. نبود یا خطای سرویس بردار هم آپلود و چت را نمی‌شکند: همه خروجی‌ها
 * null می‌شوند و جستجوی واژه‌ای مثل قبل کار می‌کند.
 *
 * مدارشکن درون‌پروسه‌ای: بعد از خطا یا ناهمخوانی بُعد، به مدت ۶۰ ثانیه تلاش
 * تازه‌ای نمی‌شود تا هر آپلود/پیام یک فراخوانی ناموفق اضافه نسازد؛ بعد از این
 * فرصت دوباره تلاش می‌شود (در کارگر پس‌زمینه ری‌استارت دستی لازم نیست).
 */
export const EMBEDDING_DIMENSIONS = 1024;

const BREAKER_COOLDOWN_MS = 60_000;

let breakerUntil = 0;

export function isEmbeddingBreakerTripped(): boolean {
  return Date.now() < breakerUntil;
}

/** خنثی‌سازی دستی مدارشکن (تست‌ها و شروع پردازش کارگر). */
export function resetEmbeddingBreaker(): void {
  breakerUntil = 0;
}

/** برای تست‌ها: مدارشکن بین سناریوهای یک فایل باید خنثی شود. */
export function resetEmbeddingBreakerForTests(): void {
  resetEmbeddingBreaker();
}

export function toVectorLiteral(vector: number[]): string | null {
  if (vector.length !== EMBEDDING_DIMENSIONS || !vector.every((value) => Number.isFinite(value))) {
    return null;
  }
  return `[${vector.join(",")}]`;
}

export interface EmbedTextsResult {
  /** به ازای هر متن یک بردار معتبر ۱۰۲۴بعدی یا null. */
  vectors: Array<number[] | null>;
  /** همین فراخوانی مدارشکن را تازه فعال کرد (برای یک لاگ هشدار توسط فراخواننده). */
  trippedNow: boolean;
}

/** بردار همه متن‌ها را می‌سازد؛ هر خطا یا بُعد ناهمخوان یعنی null و مدارشکن، نه استثنا. */
export async function embedTexts(providers: Providers, texts: string[]): Promise<EmbedTextsResult> {
  if (texts.length === 0) return { vectors: [], trippedNow: false };
  if (isEmbeddingBreakerTripped()) return { vectors: texts.map(() => null), trippedNow: false };

  let raw: number[][] | null = null;
  try {
    raw = await providers.embeddings.embed(texts);
  } catch {
    raw = null;
  }
  if (!raw || raw.length !== texts.length) {
    breakerUntil = Date.now() + BREAKER_COOLDOWN_MS;
    return { vectors: texts.map(() => null), trippedNow: true };
  }

  const vectors = raw.map((vector) =>
    Array.isArray(vector) && vector.length === EMBEDDING_DIMENSIONS && vector.every(Number.isFinite)
      ? vector
      : null,
  );
  if (vectors.every((vector) => vector === null)) {
    // همه بُعد/مقدار نامعتبر بود یعنی پیکربندی فعلی بردار قابل‌استفاده ندارد.
    breakerUntil = Date.now() + BREAKER_COOLDOWN_MS;
    return { vectors, trippedNow: true };
  }
  return { vectors, trippedNow: false };
}

/**
 * بردار تکه‌ها را می‌سازد و به شکل literal ستون pgvector برمی‌گرداند؛
 * مصرف ساخت بردار (با شمارش واقعی توکن) یک بار در دفتر `ai_usage` با
 * `feature=embedding` ثبت می‌شود و خطای دفتر مسیر آپلود را نمی‌شکند.
 */
export async function embedTextsForStorage(
  db: Db,
  userId: string,
  providers: Providers,
  texts: string[],
): Promise<Array<string | null>> {
  const { vectors } = await embedTexts(providers, texts);
  const literals = vectors.map((vector) => (vector ? toVectorLiteral(vector) : null));
  if (literals.some((literal) => literal !== null)) {
    const totalTokens = texts.reduce((sum, text) => sum + countTextTokens(text), 0);
    try {
      await recordAiUsage(db, {
        userId,
        feature: "embedding",
        tokensIn: totalTokens,
        tokensOut: 0,
      });
    } catch {
      // ثبت دفتر نباید آپلود را به خطا بیندازد؛ بردارها همین حالا ذخیره می‌شوند.
    }
  }
  return literals;
}

/** بردار پرسش چت؛ نبود سرویس یعنی null و مسیر واژه‌ای ادامه می‌یابد. */
export async function embedQuestion(providers: Providers, question: string): Promise<number[] | null> {
  const { vectors } = await embedTexts(providers, [question]);
  return vectors[0] ?? null;
}
