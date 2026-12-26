import type { Messages } from "./messages/fa";

export type { Messages };

/**
 * زبان‌های پشتیبانی‌شده فاز صفر: فقط fa و en.
 * فارسی پیش‌فرض و راست‌به‌چپ است؛ انگلیسی چپ‌به‌راست.
 * دیکشنری هر زبان فایل جداست و فقط زبان فعال در سرور خوانده می‌شود (locale-server)
 * تا کاربر هیچ‌وقت متن زبان دیگر را دانلود نکند.
 */
export const SUPPORTED_LOCALES = ["fa", "en"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "fa";

export const LOCALE_COOKIE = "dana.locale";

export function isLocale(value: unknown): value is Locale {
  return value === "fa" || value === "en";
}

export function localeDir(locale: Locale): "rtl" | "ltr" {
  return locale === "fa" ? "rtl" : "ltr";
}

/** جای‌گذاری مقدارها در متن‌های i18n: fill("کد به {phone} رفت", { phone }) */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
