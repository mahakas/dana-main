import { createHash } from "node:crypto";

/**
 * کش دقیق (exact-match) پاسخ مدل برای درخواست‌های کاملاً یکسان.
 *
 * چرا اینجا و نه روی دروازه: پاسخ مدل با کلید هش کامل پرامپت و پارامترها و
 * شناسه کاربر ذخیره می‌شود، پس پاسخ یک کاربر هرگز به کاربر دیگر داده نمی‌شود
 * و متن شخصی کسی به کش مشترک نمی‌رود. فقط تولید JSON غیرجریانی (کوییز،
 * فلش‌کارت، برنامه امتحان و...) کش می‌شود؛ چت جریانی و وابسته به تاریخچه است
 * و کش نمی‌شود.
 *
 * محدودیت صریح: کش در حافظه همین پروسه است و با ری‌استارت خالی می‌شود؛ بین
 * چند نمونه API مشترک نیست. برای اشتراک بین نمونه‌ها می‌توان بعداً Redis گذاشت
 * بدون تغییر محل استفاده.
 */

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

/** سقف ورودی‌ها تا حافظه سرور با متن‌های طولانی پر نشود. */
const MAX_ENTRIES = 500;

const store = new Map<string, CacheEntry>();

/** کلید پایدار از روی ورودی‌های درخواست (ترتیب کلیدهای آبجکت هم مهم است). */
export function aiCacheKey(parts: unknown): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function getCachedResponse<T>(key: string, now: number = Date.now()): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    store.delete(key);
    return null;
  }
  // تازه‌سازی ترتیب تا پرکاربردترین ورودی آخرین کاندید حذف باشد (LRU ساده).
  store.delete(key);
  store.set(key, entry);
  return entry.value as T;
}

export function setCachedResponse(
  key: string,
  value: unknown,
  ttlSeconds: number,
  now: number = Date.now(),
): void {
  if (ttlSeconds <= 0) return;
  store.delete(key);
  store.set(key, { value, expiresAt: now + ttlSeconds * 1000 });
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

/** خالی‌کردن کش (ابزار ادمین یا تست)؛ تعداد ورودی‌های حذف‌شده را برمی‌گرداند. */
export function clearAiResponseCache(): number {
  const size = store.size;
  store.clear();
  return size;
}

export function aiResponseCacheSize(): number {
  return store.size;
}
