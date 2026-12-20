import type { Providers } from "@dana/ai";
import type { RankedChunk } from "./rag.js";

/**
 * رتبه‌بندی دوبارهٔ نامزدهای بازیابی با کراس‌انکودر (فاز ۳، سند ۰۸ §۴ اختیاری):
 * نامزدها قبلاً با رتبهٔ ترکیبی واژه‌ای+معنایی «مرتبط» شده‌اند؛ اینجا ترتیبشان
 * با مدل کراس‌انکودر (TEI جدا) از نو چیده می‌شود، k تای برتر می‌مانند و
 * امتیازهای زیر آستانهٔ ارتباط حذف می‌شوند تا شباهت معنایی کاذبِ بالای آستانه
 * (پرسش نامرتبط روی BGE-M3 تا ۰٫۴۶ هم می‌رسد) دروازهٔ «پیدا نشد» را دور نزند.
 * نبود سرویس یا خطای آن یعنی همان ترتیب ترکیبی فعلی بدون حذف.
 *
 * متن هر تکه برای کراس‌انکودر به ۱۲۰۰ نویسهٔ آغازین بریده می‌شود؛ مدل‌های این
 * خانواده ورودی را عملاً تا چندصد توکن می‌بینند و بریدن، هزینهٔ CPU را معقول
 * نگه می‌دارد. عنوان ماده هم ابتدای متن می‌آید تا سرخط جزوه دیده شود.
 */

const RERANK_TEXT_MAX_CHARS = 1_200;

/**
 * دروازه دوم ارتباط: امتیاز سیگموید کراس‌انکودر زیر این مقدار یعنی نامرتبط،
 * هرچند از آستانهٔ شباهت معنایی رد شده باشد. روی سرور واقعی متن نامرتبط
 * نزدیک صفر (۰٫۰۰۰۰۴) و متن مرتبط ۰٫۹۹۸ گرفت؛ ۰٫۰۵ مرز محافظه‌کارانه است.
 */
export const RERANK_RELEVANCE_THRESHOLD = 0.05;

export async function rerankRankedChunks<R extends RankedChunk>(
  providers: Providers,
  question: string,
  ranked: R[],
  k: number,
): Promise<R[]> {
  if (!providers.reranker || ranked.length === 0) return ranked;

  const texts = ranked.map((item) => {
    const head = item.chunk.content.slice(0, RERANK_TEXT_MAX_CHARS);
    return item.chunk.title ? `${item.chunk.title}\n${head}` : head;
  });

  let scores: number[];
  try {
    scores = await providers.reranker.rerank(question, texts);
  } catch {
    return ranked;
  }
  if (
    scores.length !== texts.length ||
    scores.some((score) => typeof score !== "number" || !Number.isFinite(score))
  ) {
    return ranked;
  }

  return ranked
    .map((item, index) => ({ item, index, score: scores[index] ?? 0 }))
    .filter(({ score }) => score >= RERANK_RELEVANCE_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.max(0, Math.floor(k)))
    .map(({ item, score }) => ({ ...item, rerankScore: score }));
}
