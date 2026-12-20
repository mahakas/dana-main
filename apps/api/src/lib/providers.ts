import type { Providers } from "@dana/ai";
import type { Env } from "../env.js";

/**
 * ساخت ارائه‌دهنده‌های AI از env. import پویا است تا تست‌های واحد
 * بدون پکیج AI (با تزریق provider ساختگی) اجرا شوند.
 */
export async function loadProviders(env: Env): Promise<Providers> {
  const { createProviders } = await import("@dana/ai");
  return createProviders({
    provider: env.AI_PROVIDER,
    baseUrl: env.AI_BASE_URL,
    apiKey: env.AI_API_KEY,
    chatModel: env.AI_CHAT_MODEL,
    embedModel: env.EMBEDDING_MODEL.trim().length > 0 ? env.EMBEDDING_MODEL : env.AI_EMBED_MODEL,
    embedBaseUrl: env.EMBEDDING_BASE_URL.trim().length > 0 ? env.EMBEDDING_BASE_URL : undefined,
    embedApiKey: env.EMBEDDING_API_KEY.trim().length > 0 ? env.EMBEDDING_API_KEY : undefined,
    rerankBaseUrl: env.RERANK_BASE_URL.trim().length > 0 ? env.RERANK_BASE_URL : undefined,
    rerankApiKey: env.RERANK_API_KEY.trim().length > 0 ? env.RERANK_API_KEY : undefined,
  });
}

/**
 * نام مستعار عمومی مدل در دیتابیس و لاگ داخلی. نام واقعی مدل بالادست فقط در
 * env سرور می‌ماند و هرگز ذخیره یا منتشر نمی‌شود تا از مسیر پشتیبان/لاگ/ادمین
 * هم نشت نکند.
 */
export const PUBLIC_MODEL_ALIAS = "dana-tutor";

const GENERIC_TOKENS = new Set([
  "api",
  "apihub",
  "www",
  "com",
  "org",
  "net",
  "io",
  "ai",
  "v1",
  "v2",
  "http",
  "https",
  "flash",
  "chat",
  "turbo",
  "mini",
  "lite",
  "fast",
  "large",
  "small",
  "embed",
  "embedding",
  "model",
  "text",
  "instruct",
  "base",
  "preview",
  "latest",
  "free",
]);

/**
 * اصطلاحات ممنوعه خروجی مدل، ساخته‌شده پویا از env: نام کامل مدل، بخش‌های
 * متمایز آن و بخش‌های متمایز نام میزبان ارائه‌دهنده. نام واقعی فعلی در کد
 * نوشته نمی‌شود و با تعویض ارائه‌دهنده، نگهبان خودکار به‌روز می‌شود.
 */
export function aiForbiddenTerms(env: Env): string[] {
  const terms = new Set<string>();
  const addToken = (token: string): void => {
    const value = token.trim().toLowerCase();
    if (value.length >= 4 && !GENERIC_TOKENS.has(value)) terms.add(value);
  };
  const model = env.AI_CHAT_MODEL.trim();
  if (model.length >= 3) terms.add(model.toLowerCase());
  for (const token of model.toLowerCase().split(/[^a-z0-9]+/)) addToken(token);
  const provider = env.AI_PROVIDER.trim().toLowerCase();
  if (provider.length >= 3 && provider !== "mock" && provider !== "openai") terms.add(provider);
  try {
    const host = new URL(env.AI_BASE_URL).hostname;
    for (const token of host.split(/[.-]/)) addToken(token);
  } catch {
    // نشانی نامعتبر را نادیده بگیر؛ نام مدل هنوز در فهرست هست.
  }
  return [...terms];
}
