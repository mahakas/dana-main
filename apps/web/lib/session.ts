import { publishSessionEvent } from "./session-channel";
import type { User } from "./types";

/**
 * نگهداری نشست در مرورگر.
 * توکن دسترسی فقط در حافظه صفحه می‌ماند (با رفرش از بین می‌رود و با
 * refresh چرخشیِ کوکی httpOnly دوباره گرفته می‌شود) تا XSS نتواند آن را
 * از localStorage بدزدد. فقط پروفایل نمایشی کاربر در localStorage ذخیره می‌شود.
 * ورود/خروج به تب‌های دیگر هم اعلام می‌شود تا هر تب نشست را خودکار برقرار کند.
 */
const USER_KEY = "dana.user";
const LEGACY_TOKEN_KEY = "dana.accessToken";

let memoryToken: string | null = null;

function safeLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function dropLegacyToken(): void {
  try {
    safeLocalStorage()?.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // حذف کلید قدیمی حیاتی نیست.
  }
}

export function readToken(): string | null {
  return memoryToken;
}

/** ذخیره توکن دسترسی در حافظه؛ توکن قدیمی localStorage هم پاک می‌شود. */
export function saveAccessToken(token: string): void {
  memoryToken = token;
  dropLegacyToken();
}

export function readUser(): User | null {
  const raw = safeLocalStorage()?.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

function clearPrivatePageCache(): void {
  // صفحه‌های کش‌شده در service worker نباید پس از خروج/تغییر حساب بمانند.
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.controller?.postMessage({ type: "CLEAR_PRIVATE_CACHE" });
}

export function saveSession(token: string, user: User): void {
  saveAccessToken(token);
  clearPrivatePageCache();
  safeLocalStorage()?.setItem(USER_KEY, JSON.stringify(user));
  publishSessionEvent("login");
}

/** رویداد هم‌تبی برای وقتی پروفایل نمایشی کاربر در همین تب عوض می‌شود (مثلاً آواتار). */
export const USER_UPDATED_EVENT = "dana:user-updated";

export function saveUser(user: User): void {
  safeLocalStorage()?.setItem(USER_KEY, JSON.stringify(user));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<User>(USER_UPDATED_EVENT, { detail: user }));
  }
}

/**
 * پاک‌کردن نشست محلی. `broadcast: false` برای وقتی است که همین تب پیام
 * خروج/انقضای تب دیگری را اجرا می‌کند تا پیام دوباره منتشر نشود.
 */
export function clearSession(options: { broadcast?: boolean } = {}): void {
  memoryToken = null;
  dropLegacyToken();
  clearPrivatePageCache();
  safeLocalStorage()?.removeItem(USER_KEY);
  if (options.broadcast !== false) publishSessionEvent("logout");
}
