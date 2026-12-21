import type { BadgeTone } from "@/components/ui/Badge";
import type { IconName } from "@/components/ui/Icon";
import type { Messages } from "@/lib/i18n";

/**
 * کمک‌تابع‌های نمایش گزارش ممیزی: برچسب انسانی برای action، رکورد و کلیدهای diff،
 * آیکن/رنگ هر دسته و خوانا کردن مقدارهای JSON. actionهای ناشناس خام نمایش داده
 * نمی‌شوند و با جداکنندهٔ خوانا برمی‌گردند تا نسخه‌های بعدی هم بدون شکستن UI اضافه شوند.
 */

const labelOf = (dictionary: Record<string, string>, key: string, fallback: string): string =>
  dictionary[key] ?? fallback;

export function auditActionLabel(action: string, m: Messages): string {
  return labelOf(
    m.admin.auditActions as Record<string, string>,
    action,
    action.replace(/[._]/g, " · "),
  );
}

export function auditEntityLabel(entity: string | null, m: Messages): string | null {
  if (!entity) return null;
  return labelOf(m.admin.auditEntities as Record<string, string>, entity, entity);
}

export function auditDiffKeyLabel(key: string, m: Messages): string {
  return labelOf(m.admin.auditDiffKeys as Record<string, string>, key, key);
}

/** آیکن و رنگ بر اساس دامنهٔ action؛ بدون وابستگی به فهرست کامل actionها. */
export function auditActionVisual(action: string): { icon: IconName; tone: BadgeTone } {
  if (action.startsWith("admin.user") || action.startsWith("user.")) {
    return { icon: "user", tone: action.includes("suspend") ? "warning" : "primary" };
  }
  if (action.startsWith("support")) return { icon: "chat", tone: "primary" };
  if (action.startsWith("notification")) return { icon: "bell", tone: "iris" };
  if (action.startsWith("family")) return { icon: "home", tone: "aqua" };
  if (
    action.startsWith("admin.payment") ||
    action.startsWith("admin.refund") ||
    action.startsWith("admin.plan") ||
    action.startsWith("admin.coupon")
  ) {
    return { icon: "credit", tone: "gold" };
  }
  if (action.startsWith("admin.settings") || action.startsWith("admin.flag")) {
    return { icon: "settings", tone: "neutral" };
  }
  if (action.startsWith("admin.content") || action.startsWith("admin.materials")) {
    return { icon: "book", tone: "success" };
  }
  if (action.startsWith("admin.team")) return { icon: "shield", tone: "primary" };
  if (action.startsWith("teacher")) return { icon: "school", tone: "success" };
  return { icon: "file", tone: "neutral" };
}

/** ردیف‌های diff به‌صورت جفت کلید/مقدار؛ خروجی غیرآبجکت خالی است. */
export function auditDiffEntries(diff: unknown): Array<[string, unknown]> {
  if (!diff || typeof diff !== "object" || Array.isArray(diff)) return [];
  return Object.entries(diff as Record<string, unknown>);
}

export function formatAuditValue(value: unknown, m: Messages): string {
  if (value === null || value === undefined || value === "") return m.admin.auditValueEmpty;
  if (typeof value === "boolean") return value ? m.common.yes : m.common.no;
  if (typeof value === "string") {
    return (m.admin.auditDiffValues as Record<string, string>)[value] ?? value;
  }
  if (Array.isArray(value)) return value.map((item) => formatAuditValue(item, m)).join("، ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
