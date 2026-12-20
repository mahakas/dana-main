/**
 * قرارداد مشترک لایه هوش مصنوعی «دانا».
 *
 * بک‌اند فقط به این اینترفیس‌ها وابسته است، نه به ارائه‌دهندهٔ مشخص؛
 * بنابراین mock و سرور واقعی سازگار با OpenAI بدون تغییر کد اپ جابه‌جا می‌شوند.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** تعداد واقعی توکن‌های یک تکمیل؛ فقط ارائه‌دهنده‌ای که usage گزارش می‌کند می‌فرستد. */
export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatProvider {
  chat(
    messages: ChatMessage[],
    opts?: { temperature?: number; maxTokens?: number; onUsage?: (usage: ChatUsage) => void },
  ): AsyncIterable<string>;
}

export interface EmbeddingProvider {
  embed(texts: string[]): Promise<number[][]>;
}

/**
 * رتبه‌بندی دوبارهٔ کراس‌انکودر: برای هر متن یک امتیاز ارتباط با پرسش می‌دهد
 * (خروجی هم‌ردیف ورودی، نه مرتب‌شده)؛ مرتب‌سازی با فراخواننده است.
 */
export interface RerankProvider {
  rerank(query: string, texts: string[]): Promise<number[]>;
}

export interface Providers {
  chat: ChatProvider;
  embeddings: EmbeddingProvider;
  /** نبودنش یعنی رتبه‌بندی دوباره در دسترس نیست و ترتیب ترکیبی فعلی می‌ماند. */
  reranker?: RerankProvider;
}
