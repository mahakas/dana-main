/**
 * بازیابی منابع چت (فاز ۳، سند ۰۸ §۴): امتیاز واژه‌ای فارسی با شباهت معنایی
 * pgvector ترکیب می‌شود. اگر هیچ تکه‌ای مرتبط نباشد، خروجی خالی است تا
 * فراخواننده (چت) بر اساس محدوده گفتگو تصمیم «پیدا نشد» بگیرد؛ چانک‌های
 * نامرتبط به‌عنوان زمینه عمومی تزریق نمی‌شوند.
 */

const STOP_WORDS = new Set([
  "و", "در", "به", "از", "که", "این", "را", "با", "است", "برای", "آن", "یک", "تا", "هم", "یا",
  "بر", "اما", "اگر", "چه", "چرا", "چگونه", "می", "نمی", "شود", "شد", "هست", "نیست", "کند", "کن",
  "های", "هایی", "بود", "خود", "ما", "شما", "او", "آنها", "من", "تو", "روی", "بین", "پس", "هر",
  // واژه‌های پرسشی و فعل‌های کمکی: در متن کتاب‌های درسی زیاد تکرار می‌شوند و
  // اگر تطابق حساب شوند، هر تکه‌ای «مرتبط» می‌شود (مثلاً «چیست» در پرسش ادبیات
  // و در کتاب فیزیک). تطابق این‌ها شاهد موضوعی نیست.
  "چیست", "چیه", "چی", "کدام", "کجا", "کی", "چند", "چقدر", "چطور", "آیا",
  "باشد", "باشند", "هستند", "بودند", "دارد", "دارند", "کنید", "کنم", "کنی", "بده", "بگو",
  "بنویس", "لطفا", "لطفاً",
]);

/** نرمال‌سازی فارسی (ی/ک عربی، حذف اعراب) و توکن‌سازی. */
export function normalizePersian(text: string): string {
  return text
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u064B-\u065F\u0670]/g, "");
}

export function tokenize(text: string): string[] {
  return normalizePersian(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

/**
 * امتیاز واژه‌ای با تطابق تمام‌واژه (نه زیررشته): در فارسی واژه کوتاه پرسش
 * داخل کلمه دیگر زیاد پیش می‌آید (مثلاً «سه» داخل «هندسه») و زیررشته آن را
 * بی‌ربط مرتبط می‌کرد؛ اینجا همان توکنایزر پرسش ملاک است.
 *
 * خروجی هم شمار تکرار (برای رتبه‌بندی) و هم شمار واژه‌های یکتای پرسش که در متن
 * آمده‌اند (برای دروازهٔ مرتبط‌بودن) را می‌دهد؛ تکرار یک واژه شاهد موضوعی بیشتری
 * از آمدن یک واژه نیست.
 */
export interface ChunkMatchScore {
  score: number;
  matchedTerms: number;
}

export function scoreChunkDetailed(questionTerms: string[], content: string): ChunkMatchScore {
  if (questionTerms.length === 0) return { score: 0, matchedTerms: 0 };
  const wanted = new Set(questionTerms);
  const matched = new Set<string>();
  let score = 0;
  for (const token of tokenize(content)) {
    if (!wanted.has(token)) continue;
    score += 1;
    matched.add(token);
  }
  return { score, matchedTerms: matched.size };
}

export function scoreChunk(questionTerms: string[], content: string): number {
  return scoreChunkDetailed(questionTerms, content).score;
}

export interface RagChunk {
  id: string;
  content: string;
  title?: string;
  materialId?: string;
  page?: number | null;
  idx?: number;
  /** شباهت کسینوسی با پرسش (۰ تا ۱) وقتی از pgvector آمده باشد؛ نبودش یعنی فقط واژه‌ای. */
  cosine?: number | null;
  /** امتیاز جست‌وجوی متن کامل PostgreSQL (ts_rank) وقتی از مسیر FTS آمده باشد. */
  textRank?: number | null;
}

export interface RankedChunk<R extends RagChunk = RagChunk> {
  chunk: R;
  keywordScore: number;
  cosine: number | null;
  /** امتیاز جست‌وجوی متن کامل دیتابیس؛ وقتی مسیر FTS نتیجه داده باشد. */
  textRank?: number | null;
  /** امتیاز کراس‌انکودر وقتی رتبه‌بندی دوباره اجرا شده باشد؛ وگرنه تعریف‌نشده. */
  rerankScore?: number;
}

/** آستانه شباهت معنایی سند ۰۸ §۴: زیر ۰٫۳۵ یعنی منبع مرتبط پیدا نشده است. */
export const VECTOR_RELEVANCE_THRESHOLD = 0.35;

/**
 * حداقل شمار واژه‌های یکتای پرسش که باید در تکه باشد. یک واژهٔ مشترک در پرسش
 * سه‌واژه‌ای شاهد کافی نیست (مثلاً «فارسی» در پرسش ادبیات و در کتاب فیزیک)؛
 * پرسش تک‌واژه‌ای یا دوتایی با همان یک تطابق کار می‌کند.
 */
export function requiredKeywordMatches(termCount: number): number {
  return termCount >= 3 ? 2 : 1;
}

/**
 * K تکه مرتبط با پرسش با امتیاز ترکیبی (واژه‌ای + معنایی). تکه وقتی مرتبط است
 * که تطابق واژه‌ای کافی داشته باشد یا شباهت معنایی‌اش دست‌کم آستانه سند ۰۸
 * باشد؛ در غیر این صورت در خروجی نیست (بدون جایگزین «اولین تکه‌ها»).
 */
export function rankRelevantChunks<R extends RagChunk>(
  question: string,
  chunks: R[],
  k = 4,
): RankedChunk<R>[] {
  const terms = [...new Set(tokenize(question))];
  const minMatches = requiredKeywordMatches(terms.length);
  const scored = chunks.map((chunk, index) => {
    const match = scoreChunkDetailed(terms, `${chunk.title ?? ""} ${chunk.content}`);
    const keywordScore = match.score;
    const cosine =
      typeof chunk.cosine === "number" && Number.isFinite(chunk.cosine) ? chunk.cosine : null;
    // جست‌وجوی متن کامل دیتابیس (ts_rank) وزن سبک‌تری از تطابق دقیق واژه دارد ولی
    // تکه‌هایی را هم که در واژه‌بندی جمله نمی‌گنجند بالا می‌آورد.
    const textRank =
      typeof chunk.textRank === "number" && Number.isFinite(chunk.textRank) ? chunk.textRank : null;
    const hybrid =
      keywordScore +
      (cosine !== null && cosine > 0 ? cosine * 3 : 0) +
      (textRank !== null && textRank > 0 ? textRank * 2 : 0);
    return { chunk, index, keywordScore, cosine, textRank, matchedTerms: match.matchedTerms, hybrid };
  });
  const relevant = scored
    .filter(
      (item) =>
        item.matchedTerms >= minMatches ||
        (item.cosine !== null && item.cosine >= VECTOR_RELEVANCE_THRESHOLD) ||
        (item.textRank !== null && item.textRank > 0),
    )
    .sort((a, b) => b.hybrid - a.hybrid || a.index - b.index)
    .slice(0, k);
  return relevant.map((item) => ({
    chunk: item.chunk,
    keywordScore: item.keywordScore,
    cosine: item.cosine,
    textRank: item.textRank,
  }));
}

/** K چانک مرتبط با پرسش؛ اگر هیچ تطابقی نبود، خروجی خالی است (نه اولین تکه‌ها). */
export function selectRelevantChunks(question: string, chunks: RagChunk[], k = 4): RagChunk[] {
  return rankRelevantChunks(question, chunks, k).map((item) => item.chunk);
}

/** برش متن بلند برای پرامپت با حفظ مرز نویسه‌ها. */
export function truncateForPrompt(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n… (متن ادامه دارد)`;
}
