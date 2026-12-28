/** کمک‌تابع‌های نمایش: عدد، تومان، تاریخ (فارسی شمسی / انگلیسی میلادی)، حجم فایل. */

import type { Locale } from "./i18n";

const intlLocale = (locale: Locale) => (locale === "en" ? "en-US" : "fa-IR");

export function formatNumber(value: number, locale: Locale = "fa"): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value);
}

/** ورودی همیشه ریال است؛ نمایش به تومان (واحد از دیکشنری فعال می‌آید). */
export function formatToman(rial: number | bigint, locale: Locale = "fa", unit = "تومان"): string {
  const rials = typeof rial === "bigint" ? rial : BigInt(Math.trunc(rial));
  const toman = rials / 10n;
  return `${formatNumber(Number(toman), locale)} ${unit}`;
}

export function formatPercent(value: number, digits = 0, locale: Locale = "fa"): string {
  const clamped = Math.max(0, Math.min(100, value));
  if (locale === "en") {
    return `${clamped.toLocaleString("en-US", {
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
    })}%`;
  }
  return `٪${clamped.toLocaleString("fa-IR", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  })}`;
}

const FALLBACK_DATE = "—";

export function formatDate(iso: string | null | undefined, locale: Locale = "fa"): string {
  if (!iso) return FALLBACK_DATE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fa-IR-u-ca-persian", {
      dateStyle: "medium",
      timeZone: "Asia/Tehran",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      dateStyle: "medium",
      timeZone: "Asia/Tehran",
    }).format(date);
  }
}

export function formatDateTime(iso: string | null | undefined, locale: Locale = "fa"): string {
  if (!iso) return FALLBACK_DATE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fa-IR-u-ca-persian", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Asia/Tehran",
    }).format(date);
  } catch {
    return formatDate(iso, locale);
  }
}

/** تاریخ کوتاه (ماه و روز) برای محور نمودارها و برچسب‌های فشرده. */
export function formatShortDate(iso: string | null | undefined, locale: Locale = "fa"): string {
  if (!iso) return FALLBACK_DATE;
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fa-IR-u-ca-persian", {
      month: "short",
      day: "numeric",
      timeZone: "Asia/Tehran",
    }).format(date);
  } catch {
    return iso;
  }
}

/** ساعت محلی تهران (برای زمان پیام‌ها و رویدادهای کوتاه همان روز). */
export function formatTime(iso: string | null | undefined, locale: Locale = "fa"): string {
  if (!iso) return FALLBACK_DATE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fa-IR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Tehran",
    }).format(date);
  } catch {
    return FALLBACK_DATE;
  }
}

/** زمان نسبی («۳ ساعت پیش») برای فهرست‌های زمانی؛ زمان دقیق در tooltip می‌ماند. */
export function formatRelativeTime(iso: string | null | undefined, locale: Locale = "fa"): string {
  if (!iso) return FALLBACK_DATE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  const diffMs = date.getTime() - Date.now();
  const abs = Math.abs(diffMs);
  try {
    const rtf = new Intl.RelativeTimeFormat(locale === "en" ? "en-US" : "fa-IR", { numeric: "auto" });
    const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
      ["year", 1000 * 60 * 60 * 24 * 365],
      ["month", 1000 * 60 * 60 * 24 * 30],
      ["day", 1000 * 60 * 60 * 24],
      ["hour", 1000 * 60 * 60],
      ["minute", 1000 * 60],
      ["second", 1000],
    ];
    for (const [unit, ms] of units) {
      if (abs >= ms || unit === "second") return rtf.format(Math.round(diffMs / ms), unit);
    }
  } catch {
    return formatDateTime(iso, locale);
  }
  return formatDateTime(iso, locale);
}

/**
 * درصد پیشرفت آپلود از رویداد XHR؛ وقتی اندازه کل معلوم نیست (lengthComputable=false)
 * یا کل صفر است، درصد نامعلوم است و null برمی‌گردد تا رابط درصد نسازد.
 */
export function uploadPercent(loaded: number, total: number, lengthComputable: boolean): number | null {
  if (!lengthComputable || !Number.isFinite(loaded) || !Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((loaded / total) * 100)));
}

export function formatBytes(bytes: number, locale: Locale = "fa"): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return locale === "en" ? "0" : "۰";
  const units =
    locale === "en"
      ? ["B", "KB", "MB", "GB"]
      : ["بایت", "کیلوبایت", "مگابایت", "گیگابایت"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / Math.pow(1024, exponent);
  const unit = units[exponent] ?? units[0] ?? "B";
  return `${value.toLocaleString(intlLocale(locale), { maximumFractionDigits: 1 })} ${unit}`;
}

/** تبدیل ارقام فارسی/عربی کد الفبایی (مثل کد کلاس) به لاتین و بزرگ‌کردن حروف؛ حروف حفظ می‌شوند. */
export function normalizeAlphanumericCode(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
}

/** تبدیل ارقام فارسی/عربی به لاتین و حذف فاصله و خط تیره برای ورودی موبایل و کد. */
export function normalizeDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[^\d]/g, "");
}

/**
 * سال تولد از ورودی کاربر: ارقام فارسی/عربی لاتین می‌شوند و سال شمسی (۱۳۹۲)
 * به میلادی (۲۰۱۳) تبدیل می‌شود. بازهٔ ۱۲۰۰ تا ۱۵۹۹ شمسی است؛ چهاررقمی
 * دیگر همان سال میلادی است. برای سال شمسی، ماه و روز در دست نیست، پس
 * تبدیل فقط بر پایهٔ سال انجام می‌شود.
 */
export function normalizeBirthYear(value: string): number | null {
  const digits = normalizeDigits(value);
  if (!digits) return null;
  const year = Number(digits);
  if (!Number.isInteger(year)) return null;
  return year >= 1200 && year <= 1599 ? year + 621 : year;
}

export function maskPhone(phone: string): string {
  if (phone.length < 7) return phone;
  return `${phone.slice(0, 4)}***${phone.slice(-3)}`;
}

export function initialOf(name: string | null | undefined, fallback = "د"): string {
  const trimmed = (name ?? "").trim();
  return trimmed.length > 0 ? (trimmed[0] ?? fallback) : fallback;
}

/** نرمال‌سازی خطا به پیام رشته‌ای */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return fallback;
}
