/**
 * نرمال‌سازی شمارهٔ پیگیری کارت‌به‌کارت برای جلوگیری از ثبت تکراری:
 * ارقام فارسی/عربی به لاتین تبدیل می‌شوند، فاصله و خط‌تیره حذف و حروف بزرگ می‌شوند.
 * مثلاً «۵۶۹۶ ۷۸۹۰» و «56967890» هر دو یک مقدار می‌دهند.
 */
export function normalizeTrackingRef(input: string): string {
  return input
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase();
}
