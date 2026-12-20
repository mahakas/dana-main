import type { ChatMessage, ChatProvider, EmbeddingProvider, RerankProvider } from "../types.js";

/** ابعاد بردار embedding آزمایشی؛ برای mock سریع و کافی است. */
export const MOCK_EMBEDDING_DIMENSIONS = 64;

const WORDS_PER_STREAM_CHUNK = 3;

function findLastUserMessage(messages: ChatMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message !== undefined && message.role === "user" && message.content.trim().length > 0) {
      return message.content.trim();
    }
  }
  return "سؤال تو";
}

function buildMockAnswer(question: string): string {
  return [
    `صورت مسئله: «${question}»`,
    "۱) اول داده‌ها و خواستهٔ مسئله را مرتب می‌کنیم: چه چیزهایی معلوم است و دنبال چه چیزی هستیم.",
    "۲) بعد رابطهٔ مناسب را انتخاب می‌کنیم و آن را گام‌به‌گام روی مسئله اعمال می‌کنیم.",
    "۳) هر گام را با یک مثال کوچک بررسی می‌کنیم تا مطمئن شویم نتیجه منطقی است.",
    "جواب نهایی: این پاسخ نمونهٔ محیط توسعه است؛ با تنظیم AI_PROVIDER=openai پاسخ واقعی مدل نمایش داده می‌شود.",
    "تمرین مشابه: یک مثال ساده‌تر با همان رابطه حل کن و جوابت را با این الگو مقایسه کن.",
  ].join("\n\n");
}

/** متن را به تکه‌های چندکلمه‌ای می‌شکند؛ چسباندن تکه‌ها دقیقاً متن اصلی را برمی‌گرداند. */
function splitForStream(text: string, wordsPerChunk: number): string[] {
  const words = text.split(" ");
  const chunks: string[] = [];
  for (let index = 0; index < words.length; index += wordsPerChunk) {
    const part = words.slice(index, index + wordsPerChunk).join(" ");
    const isLast = index + wordsPerChunk >= words.length;
    chunks.push(isLast ? part : `${part} `);
  }
  return chunks;
}

/**
 * ارائه‌دهندهٔ آزمایشی چت: پاسخ نمونهٔ فارسی را به صورت تکه‌تکه و دترمینیستیک stream می‌کند.
 * برای تست قرارداد و کار محلی بدون شبکه استفاده می‌شود.
 */
export class MockChatProvider implements ChatProvider {
  async *chat(messages: ChatMessage[], opts?: { temperature?: number }) {
    void opts; // mock به دما حساس نیست
    const answer = buildMockAnswer(findLastUserMessage(messages));
    for (const chunk of splitForStream(answer, WORDS_PER_STREAM_CHUNK)) {
      yield chunk;
    }
  }
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

/** هش FNV-1a با seed؛ برای embedding آزمایشی دترمینیستیک. */
function hashToken(token: string, seed: number): number {
  let hash = 2166136261 ^ seed;
  for (const char of token) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * embedding سادهٔ hash-based: هر توکن در دو خانه از بردار اثر می‌گذارد و نتیجه نرمال می‌شود.
 * برای RAG در MVP کافی است و هیچ وابستگی شبکه‌ای ندارد.
 */
export function embedText(text: string, dimensions: number = MOCK_EMBEDDING_DIMENSIONS): number[] {
  if (!Number.isInteger(dimensions) || dimensions <= 0) {
    throw new Error("ابعاد بردار embedding باید عدد صحیح مثبت باشد.");
  }
  const weights = new Map<number, number>();
  for (const token of tokenize(text)) {
    const primary = hashToken(token, 0) % dimensions;
    const secondary = hashToken(token, 1) % dimensions;
    const sign = hashToken(token, 2) % 2 === 0 ? 1 : -1;
    weights.set(primary, (weights.get(primary) ?? 0) + sign);
    weights.set(secondary, (weights.get(secondary) ?? 0) + sign * 0.5);
  }
  const vector = Array.from({ length: dimensions }, (_, index) => weights.get(index) ?? 0);
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

export class MockEmbeddingProvider implements EmbeddingProvider {
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => embedText(text));
  }
}

/** رتبه‌بندی دوبارهٔ آزمایشی: نسبت واژه‌های مشترک پرسش با هر متن (۰ تا ۱). */
export class MockRerankProvider implements RerankProvider {
  async rerank(query: string, texts: string[]): Promise<number[]> {
    const queryTokens = new Set(tokenize(query));
    if (queryTokens.size === 0) return texts.map(() => 0);
    return texts.map((text) => {
      const textTokens = new Set(tokenize(text));
      let shared = 0;
      for (const token of queryTokens) {
        if (textTokens.has(token)) shared += 1;
      }
      return shared / queryTokens.size;
    });
  }
}
