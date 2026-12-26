import { countTextTokens, type ChatUsage, type Providers } from "@dana/ai";
import type { Db } from "../db.js";
import { recordAiUsage } from "./usage.js";

/**
 * بازنویسی اختیاری پرسش برای بازیابی (فاز ۳، سند ۰۸ §۴): پرسش کاربر، مخصوصاً
 * پیگیری‌های کوتاه («مثالش را بگو»)، به پرسشی کامل و مستقل تبدیل می‌شود تا
 * جستجوی معنایی جزوه‌ها بهتر شود. این تابع فقط متن بازنویسی‌شده را برمی‌گرداند؛
 * فراخواننده آن را کنار پرسش اصلی می‌گذارد و جستجوی واژه‌ای و دروازه «پیدا
 * نشد» همیشه با پرسش اصلی کار می‌کنند.
 *
 * هر خطا، پاسخ نامعتبر یا عبور از مهلت یعنی null و ادامه با پرسش اصلی؛ این
 * مسیر هرگز نباید چت را بشکند یا وقتش را بی‌دلیل بگیرد.
 */

const REWRITE_DEADLINE_MS = 8_000;
const MAX_REWRITE_CHARS = 500;
const MAX_RAW_OUTPUT_CHARS = 2_000;

export interface QueryRewriteDeps {
  db: Db;
  providers: Providers;
}

const SYSTEM_PROMPT =
  "تو فقط پرسش جستجو را برای بازیابی از جزوه‌های درسی بازنویسی می‌کنی. " +
  "فقط پرسش بازنویسی‌شده را در یک خط برگردان، به همان زبان پرسش کاربر. " +
  "پرسش را کامل و مستقل کن (ضمیرها و اشاره‌های «آن/مثالش» را با توجه به پرسش‌های قبلی روشن کن)، " +
  "نام‌های خاص، عددها و فرمول‌ها را عیناً نگه دار، و مترادها و اصطلاح‌های رایج کتاب درسی را برای همان موضوع اضافه کن. " +
  "موضوع تازه اضافه نکن و به پرسش پاسخ نده؛ هیچ توضیح، فهرست یا علامت نقل‌قول ننویس.";

/** پاک‌کردن خروجی مدل به یک خط پرسش ساده؛ نامعتبر یعنی null. */
export function cleanRewrittenQuestion(raw: string): string | null {
  for (const line of raw.split(/\r?\n/)) {
    let cleaned = line.trim().replace(/\*\*/g, "");
    cleaned = cleaned.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "");
    cleaned = cleaned.replace(/^["'«»`]+\s*/, "").replace(/\s*["'«»`]+$/, "").trim();
    if (cleaned.length >= 3) return cleaned.slice(0, MAX_REWRITE_CHARS);
  }
  return null;
}

export async function rewriteQuestionForSearch(
  deps: QueryRewriteDeps,
  input: { userId: string; question: string; recentUserQuestions?: string[] },
): Promise<string | null> {
  const question = input.question.trim();
  if (question.length === 0) return null;

  const recent = (input.recentUserQuestions ?? [])
    .slice(-2)
    .map((item) => item.trim().slice(0, 500))
    .filter((item) => item.length > 0);
  const userContent =
    recent.length > 0
      ? `پرسش‌های قبلی کاربر:\n${recent.join("\n")}\n\nپرسش فعلی:\n${question}`
      : question;

  let usage: ChatUsage | null = null;
  let output = "";
  let aborted = false;
  const startedAt = Date.now();
  try {
    for await (const token of deps.providers.chat.chat(
      [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
      {
        temperature: 0,
        maxTokens: 80,
        onUsage: (next) => {
          usage = next;
        },
      },
    )) {
      output += token;
      if (output.length > MAX_RAW_OUTPUT_CHARS || Date.now() - startedAt > REWRITE_DEADLINE_MS) {
        aborted = true;
        break;
      }
    }
  } catch {
    return null;
  }
  if (aborted) return null;

  const cleaned = cleanRewrittenQuestion(output);
  if (cleaned === null) return null;

  // مصرف دفتر شود ولی خطای دفتر هرگز جستجو را نمی‌شکند (مثل مسیر embedding).
  try {
    const captured = usage as ChatUsage | null;
    await recordAiUsage(deps.db, {
      userId: input.userId,
      feature: "query_rewrite",
      tokensIn: captured?.promptTokens ?? countTextTokens(`${SYSTEM_PROMPT}\n${userContent}`),
      tokensOut: captured?.completionTokens ?? countTextTokens(cleaned),
    });
  } catch {
    // ثبت دفتر نباید مسیر پرسش را به خطا بیندازد؛ بازنویسی همین حالا قابل استفاده است.
  }
  return cleaned;
}
