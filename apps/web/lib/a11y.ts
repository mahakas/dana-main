/**
 * تنظیمات دسترس‌پذیری و تمرکز که فقط روی همین مرورگر (localStorage) ذخیره
 * می‌شوند و به حساب کاربر فرستاده نمی‌شوند. مقادیر روی ریشهٔ سند به‌صورت
 * data-a11y-* می‌نشیند و CSS/کامپوننت‌های حرکتی آن را می‌خوانند.
 */
export interface A11ySettings {
  reduceMotion: boolean;
  highContrast: boolean;
  comfortableReading: boolean;
  focusMode: boolean;
}

export const A11Y_STORAGE_KEY = "dana.a11y";
export const A11Y_CHANGE_EVENT = "dana:a11y-change";

export const DEFAULT_A11Y_SETTINGS: A11ySettings = {
  reduceMotion: false,
  highContrast: false,
  comfortableReading: false,
  focusMode: false,
};

const KEYS: Array<keyof A11ySettings> = [
  "reduceMotion",
  "highContrast",
  "comfortableReading",
  "focusMode",
];

function parseSettings(raw: string | null): A11ySettings {
  if (!raw) return { ...DEFAULT_A11Y_SETTINGS };
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    const settings = { ...DEFAULT_A11Y_SETTINGS };
    if (value && typeof value === "object") {
      for (const key of KEYS) settings[key] = value[key] === true;
    }
    return settings;
  } catch {
    return { ...DEFAULT_A11Y_SETTINGS };
  }
}

export function loadA11ySettings(): A11ySettings {
  if (typeof window === "undefined") return { ...DEFAULT_A11Y_SETTINGS };
  try {
    return parseSettings(window.localStorage.getItem(A11Y_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_A11Y_SETTINGS };
  }
}

export function applyA11ySettings(settings: A11ySettings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const set = (name: string, value: string | null) => {
    if (value) root.dataset[name] = value;
    else delete root.dataset[name];
  };
  set("a11yMotion", settings.reduceMotion ? "reduce" : null);
  set("a11yContrast", settings.highContrast ? "high" : null);
  set("a11yReading", settings.comfortableReading ? "comfortable" : null);
  set("a11yFocus", settings.focusMode ? "mode" : null);
  try {
    window.dispatchEvent(new Event(A11Y_CHANGE_EVENT));
  } catch {
    // رویداد فقط برای همگام‌سازی کامپوننت‌هاست؛ نبودش مشکلی ایجاد نمی‌کند.
  }
}

export function saveA11ySettings(settings: A11ySettings): void {
  try {
    window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // اگر حافظهٔ مرورگر در دسترس نباشد، تنظیم فقط برای همین نشست اعمال می‌شود.
  }
  applyA11ySettings(settings);
}

export function storedReduceMotion(): boolean {
  return loadA11ySettings().reduceMotion;
}
