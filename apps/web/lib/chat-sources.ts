import type { ChatSource } from "./types";

/**
 * گروه‌بندی منابع پاسخ چت برای نمایش فشرده.
 *
 * API برای هر تکهٔ بازیابی‌شده یک منبع جدا می‌فرستد؛ وقتی چند تکه از یک کتاب
 * می‌آید، فهرست منابع بی‌جهت بلند می‌شود. اینجا منابع هم‌کتاب یکی می‌شوند،
 * صفحه‌ها یکتا و صعودی مرتب می‌شوند و شماره‌های ارجاع [N] متن پاسخ حفظ
 * می‌مانند تا خواننده بتواند هر شماره را به همان کتاب پیدا کند.
 */

export interface ChatSourceGroup {
  /** کلید یکتا: شناسهٔ ماده، یا عنوان وقتی شناسه خالی است. */
  key: string;
  title: string;
  /** صفحه‌های یکتا و مرتب‌شده؛ منبع بدون صفحه چیزی اضافه نمی‌کند. */
  pages: number[];
  /** شماره‌های ارجاع [N] این گروه، یکتا و مرتب‌شده. */
  indices: number[];
}

export interface IndexRange {
  from: number;
  to: number;
}

/** منابع را بر اساس ماده (کتاب/جزوه) یکی می‌کند؛ ترتیب با اولین شمارهٔ ارجاع است. */
export function groupChatSources(sources: ChatSource[]): ChatSourceGroup[] {
  const groups = new Map<string, ChatSourceGroup>();
  for (const source of sources) {
    const title = source.title.trim();
    const key = source.materialId || `title:${title}`;
    const group = groups.get(key) ?? { key, title, pages: [], indices: [] };
    if (source.page !== undefined) group.pages.push(source.page);
    group.indices.push(source.index);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      pages: [...new Set(group.pages)].sort((a, b) => a - b),
      indices: [...new Set(group.indices)].sort((a, b) => a - b),
    }))
    .sort((a, b) => (a.indices[0] ?? 0) - (b.indices[0] ?? 0));
}

/** شماره‌های پیوسته را به بازه فشرده می‌کند: [1,2,3,5,8,9] → 1-3، 5، 8-9. */
export function compressIndexRanges(indices: number[]): IndexRange[] {
  const sorted = [...new Set(indices)]
    .filter((value) => Number.isInteger(value) && value > 0)
    .sort((a, b) => a - b);
  const ranges: IndexRange[] = [];
  for (const value of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && value === last.to + 1) last.to = value;
    else ranges.push({ from: value, to: value });
  }
  return ranges;
}
