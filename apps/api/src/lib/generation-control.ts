/**
 * کنترل تولید پاسخ در حال جریان (توقف صریح کاربر).
 *
 * الگو از راهنمای resumable stream در AI SDK: قطع اتصال مرورگر (بستن تب، رفرش،
 * قطع شبکه) «توقف» نیست و تولید ادامه پیدا می‌کند تا پاسخ کامل ذخیره شود؛
 * فقط دکمه توقف از مسیر جدا درخواست قطع می‌دهد و سرور تولید را بین تکه‌ها
 * متوقف و همان بخش تولیدشده را با پرچم ناتمام ذخیره می‌کند.
 *
 * وضعیت در حافظه همین پروسس است؛ برای چند نمونه سرور باید به Redis منتقل شود
 * (کار مقیاس‌پذیری فاز سخت‌سازی) و تا آن زمان stop روی همان نمونه‌ای کار می‌کند
 * که جریان را تولید می‌کند.
 */
const activeGenerations = new Set<string>();
const stopRequestedGenerations = new Set<string>();

export function registerActiveGeneration(key: string): void {
  activeGenerations.add(key);
}

export function unregisterActiveGeneration(key: string): void {
  activeGenerations.delete(key);
  stopRequestedGenerations.delete(key);
}

/** اگر تولید فعالی برای این کلید باشد درخواست توقف ثبت می‌شود؛ خروجی یعنی «در حال تولید بود؟». */
export function requestGenerationStop(key: string): boolean {
  if (!activeGenerations.has(key)) return false;
  stopRequestedGenerations.add(key);
  return true;
}

export function isGenerationStopRequested(key: string): boolean {
  return stopRequestedGenerations.has(key);
}
