import { sanitizeModelOutput, type ChatMessage, type Providers } from "@dana/ai";
import type { Db } from "../db.js";
import type { Env } from "../env.js";
import { aiCacheKey, getCachedResponse, setCachedResponse } from "./aiCache.js";
import { aiForbiddenTerms } from "./providers.js";
import { readSettingValue } from "./settings.js";
import { recordAiUsage } from "./usage.js";

/**
 * تولید JSON ساخت‌یافته با یک بار تلاش دوباره و پیام تصحیح (سند ۰۸ §۳.۳):
 * خروجی مدل با zodِ فراخواننده پارس می‌شود؛ خرابی اول با ذکر دلیل به مدل برگردانده
 * می‌شود و خرابی دوم خطای فارسی‌دار برمی‌گرداند. مصرف همه فراخوانی‌ها در دفتر ثبت می‌شود.
 */

type UsageFeature =
  | "exam_plan"
  | "flashcards"
  | "essay_grading"
  | "quiz"
  | "mock_exam"
  | "oral_question"
  | "oral_grading"
  | "podcast_script"
  | "daily_challenge"
  | "teacher_lesson"
  | "diagnostic"
  | "staged_feedback"
  | "writing"
  | "concept_map";

export interface JsonGenerationResult<T> {
  value: T;
  promptTokens: number;
  completionTokens: number;
  /** از کش پاسخ آمد (بدون فراخوانی مدل و مصرف). */
  cached?: boolean;
}

export async function generateJsonWithRetry<T>(input: {
  db: Db;
  providers: Providers;
  env: Env;
  userId: string;
  feature: UsageFeature;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  parse: (raw: string) => T;
}): Promise<JsonGenerationResult<T>> {
  let promptTokensTotal = 0;
  let completionTokensTotal = 0;
  let sawUsage = false;
  let lastRaw = "";
  let lastError: Error | null = null;
  let messages = input.messages;

  // کش اختیاری (تنظیم ادمین، پیش‌فرض خاموش): فقط درخواست کاملاً یکسان همان
  // کاربر و همان قابلیت. کلید شامل متن کامل پیام‌ها و پارامترهای تولید است.
  const cacheTtlSeconds = (await readSettingValue(input.db, "ai_response_cache_enabled"))
    ? (await readSettingValue(input.db, "ai_response_cache_ttl_minutes")) * 60
    : 0;
  const cacheKey =
    cacheTtlSeconds > 0
      ? aiCacheKey({
          userId: input.userId,
          feature: input.feature,
          messages: input.messages,
          maxTokens: input.maxTokens,
          temperature: input.temperature ?? 0.3,
        })
      : null;
  if (cacheKey) {
    const cached = getCachedResponse<T>(cacheKey);
    if (cached !== null) {
      return { value: cached, promptTokens: 0, completionTokens: 0, cached: true };
    }
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let usage: { promptTokens: number; completionTokens: number } | null = null;
    let raw = "";
    try {
      for await (const token of input.providers.chat.chat(messages, {
        temperature: input.temperature ?? 0.3,
        maxTokens: input.maxTokens,
        onUsage: (next) => {
          usage = next;
        },
      })) {
        raw += token;
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("فراخوانی مدل ناموفق بود");
      // متن خطای بالادست هرگز در پرامپت بعدی تکرار نمی‌شود تا نام مدل/ارائه‌دهنده یا جزئیات داخلی نشت نکند.
      messages = [
        ...input.messages,
        {
          role: "user",
          content: "فراخوانی قبلی ناموفق بود. دوباره تلاش کن و فقط JSON معتبر مطابق شکل خواسته‌شده برگردان.",
        },
      ];
      continue;
    }
    lastRaw = raw;
    const attemptUsage = usage as { promptTokens: number; completionTokens: number } | null;
    if (attemptUsage) {
      sawUsage = true;
      promptTokensTotal += attemptUsage.promptTokens;
      completionTokensTotal += attemptUsage.completionTokens;
    }
    try {
      const value = input.parse(sanitizeModelOutput(raw, aiForbiddenTerms(input.env)));
      await recordUsage(input, sawUsage, promptTokensTotal, completionTokensTotal, input.messages, lastRaw);
      if (cacheKey) setCachedResponse(cacheKey, value, cacheTtlSeconds);
      return { value, promptTokens: promptTokensTotal, completionTokens: completionTokensTotal };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("خروجی مدل معتبر نبود");
      // جزئیات خطای parse (که ممکن است قطعه‌ای از خروجی خام یا پیام zod داشته باشد) به مدل برنمی‌گردد.
      messages = [
        ...input.messages,
        {
          role: "user",
          content:
            "خروجی قبلی معتبر نبود یا JSON آن درست نبود. دوباره تلاش کن و دقیقاً JSON معتبر با همان شکل و همه فیلدهای لازم برگردان؛ این بار همه سؤال‌ها/موضوع‌ها کامل باشند.",
        },
      ];
    }
  }

  await recordUsage(input, sawUsage, promptTokensTotal, completionTokensTotal, input.messages, lastRaw).catch(
    () => undefined,
  );
  throw lastError ?? new Error("تولید ناموفق بود");
}

async function recordUsage<T>(
  input: {
    db: Db;
    userId: string;
    feature: UsageFeature;
  },
  sawUsage: boolean,
  promptTokensTotal: number,
  completionTokensTotal: number,
  messages: ChatMessage[],
  lastRaw: string,
): Promise<void> {
  try {
    await recordAiUsage(input.db, {
      userId: input.userId,
      feature: input.feature,
      tokensIn: sawUsage
        ? promptTokensTotal
        : Math.ceil(messages.reduce((sum, message) => sum + message.content.length, 0) / 4),
      tokensOut: sawUsage ? completionTokensTotal : Math.ceil(lastRaw.length / 4),
    });
  } catch {
    // ثبت دفتر نباید نتیجه را بشکند.
  }
}
