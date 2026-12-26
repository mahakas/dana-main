import { cookies } from "next/headers";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale } from "./i18n";
import type { Locale, Messages } from "./i18n";

const loaders: Record<Locale, () => Promise<{ messages: Messages }>> = {
  fa: () => import("./messages/fa"),
  en: () => import("./messages/en"),
};

/** فقط دیکشنری همان زبان در سرور خوانده می‌شود؛ زبان دیگر به مرورگر نمی‌رود. */
async function getDictionary(locale: Locale): Promise<Messages> {
  const mod = await loaders[locale]();
  return mod.messages;
}

/**
 * سمت سرور: زبان فعال از کوکی خوانده می‌شود و فقط زبان‌های مجاز از API
 * (تنظیم زمان‌اجرای ادمین: english_enabled) پذیرفته می‌شوند.
 * خرابی API یعنی پیش‌فرض امن: فقط فارسی سرو می‌شود؛ انگلیسی نیازمند تأیید
 * صریح API (english_enabled) است.
 */

// این مقدار در مرورگر می‌تواند نسبی باشد (پراکسی هم‌خاستگاه در next.config)؛
// ولی fetch سمت سرور نشانی مطلق می‌خواهد.
const RAW_API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/v1";
const API_URL = (RAW_API_URL.startsWith("/")
  ? `http://127.0.0.1:3001${RAW_API_URL}`
  : RAW_API_URL
).replace(/\/+$/, "");

export async function fetchEnabledLocales(): Promise<Locale[]> {
  try {
    const res = await fetch(`${API_URL}/meta/locales`, {
      headers: { accept: "application/json" },
      next: { revalidate: 30 },
    });
    if (!res.ok) return [DEFAULT_LOCALE];
    const data = (await res.json()) as { locales?: unknown };
    const list = Array.isArray(data.locales) ? data.locales.filter(isLocale) : [];
    if (list.length === 0) return [DEFAULT_LOCALE];
    return list.includes(DEFAULT_LOCALE) ? list : [DEFAULT_LOCALE, ...list];
  } catch {
    return [DEFAULT_LOCALE];
  }
}

export async function resolveServerLocale(enabled: Locale[]): Promise<Locale> {
  const store = await cookies();
  const raw = store.get(LOCALE_COOKIE)?.value;
  return isLocale(raw) && enabled.includes(raw) ? raw : DEFAULT_LOCALE;
}

export interface ServerLocale {
  locale: Locale;
  enabledLocales: Locale[];
  messages: Messages;
}

/** برای Server Componentها و متادیتا: فقط دیکشنری زبان فعال خوانده می‌شود. */
export async function getServerLocale(): Promise<ServerLocale> {
  const enabledLocales = await fetchEnabledLocales();
  const locale = await resolveServerLocale(enabledLocales);
  const messages = await getDictionary(locale);
  return { locale, enabledLocales, messages };
}
