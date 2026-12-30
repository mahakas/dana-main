import type { ChatSource, ChatThread } from "./types";

/**
 * توابع خالص جریان چت (SSE) و ترتیب گفتگوها.
 * جدا از لایهٔ نمایش تا صفحهٔ چت فقط state و رویدادها را مدیریت کند.
 */

export interface ChatUsage {
  used: number;
  total: number;
}

/** رویداد usage سرور را به {used,total} نرمال می‌کند؛ شکل‌های limit/total/remaining پشتیبانی می‌شوند. */
export function parseUsage(data: string): ChatUsage | null {
  try {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    const total =
      typeof parsed.limit === "number"
        ? parsed.limit
        : typeof parsed.total === "number"
          ? parsed.total
          : null;
    const used =
      typeof parsed.used === "number"
        ? parsed.used
        : typeof parsed.remaining === "number" && total !== null
          ? total - parsed.remaining
          : null;
    if (used !== null && total !== null) return { used, total };
    return null;
  } catch {
    return null;
  }
}

/** پیام خطای رویداد error سرور (JSON یا متن خام). */
export function parseEventMessage(data: string): string | null {
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    if (typeof parsed.detail === "string") return parsed.detail;
    if (typeof parsed.message === "string") return parsed.message;
    if (typeof parsed.title === "string") return parsed.title;
    return null;
  } catch {
    return data;
  }
}

/** متن نهایی پاسخ از رویداد done (اگر سرور آن را برگرداند). */
export function extractDoneText(data: string): string | null {
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    for (const key of ["content", "text", "message"]) {
      if (typeof parsed[key] === "string") return parsed[key] as string;
    }
  } catch {
    return null;
  }
  return null;
}

/** شناسهٔ پیام ذخیره‌شده در رویداد done؛ برای ثبت بازخورد روی همان ردیف سرور. */
export function parseDoneMessageId(data: string): string | null {
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    return typeof parsed.messageId === "string" && parsed.messageId ? parsed.messageId : null;
  } catch {
    return null;
  }
}

/** منابع رویداد done سرور؛ شکل نامعتبر نیمی‌حذف می‌شود تا نمایش هرگز نشکند. */
export function parseDoneSources(data: string): ChatSource[] | undefined {
  try {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    if (!Array.isArray(parsed.sources)) return undefined;
    const sources: ChatSource[] = [];
    for (const item of parsed.sources) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      if (
        typeof record.index !== "number" ||
        !Number.isInteger(record.index) ||
        record.index < 1 ||
        typeof record.title !== "string" ||
        record.title.length === 0
      ) {
        continue;
      }
      sources.push({
        index: record.index,
        materialId: typeof record.materialId === "string" ? record.materialId : "",
        title: record.title,
        ...(typeof record.page === "number" && Number.isInteger(record.page) && record.page >= 1
          ? { page: record.page }
          : {}),
      });
    }
    return sources.length > 0 ? sources : undefined;
  } catch {
    return undefined;
  }
}

/** پین‌شده‌ها با همان ترتیب ورودی بالای بقیه می‌آیند؛ ترتیب داخل هر گروه حفظ می‌شود. */
export function pinnedFirst(list: ChatThread[]): ChatThread[] {
  return [...list.filter((thread) => thread.pinnedAt), ...list.filter((thread) => !thread.pinnedAt)];
}
