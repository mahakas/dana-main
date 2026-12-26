import { describe, expect, it } from "vitest";
import { compressIndexRanges, groupChatSources } from "./chat-sources";
import type { ChatSource } from "./types";

function source(index: number, title: string, page?: number, materialId = `mat-${title}`): ChatSource {
  return { index, title, materialId, ...(page !== undefined ? { page } : {}) };
}

describe("groupChatSources", () => {
  it("تکه‌های یک کتاب را یک ردیف می‌کند و صفحه‌ها را یکتا و مرتب می‌آورد", () => {
    const grouped = groupChatSources([
      source(1, "فیزیک ۳", 42),
      source(2, "فیزیک ۳", 7),
      source(3, "فیزیک ۳", 103),
      source(4, "فیزیک ۳", 12),
      source(5, "فیزیک ۳", 7),
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({
      title: "فیزیک ۳",
      pages: [7, 12, 42, 103],
      indices: [1, 2, 3, 4, 5],
    });
  });

  it("کتاب‌های مختلف را جدا نگه می‌دارد و با اولین شمارهٔ ارجاع مرتب می‌کند", () => {
    const grouped = groupChatSources([
      source(1, "فیزیک ۳", 10),
      source(2, "ریاضی دهم", 4, "mat-math"),
      source(3, "فیزیک ۳", 25),
    ]);
    expect(grouped.map((group) => group.title)).toEqual(["فیزیک ۳", "ریاضی دهم"]);
    expect(grouped[0]?.pages).toEqual([10, 25]);
    expect(grouped[1]?.indices).toEqual([2]);
  });

  it("منبع بدون صفحه یا با شناسهٔ خالی را درست جا می‌دهد", () => {
    const grouped = groupChatSources([
      { index: 1, materialId: "", title: "جزوهٔ قدیمی" },
      { index: 2, materialId: "", title: "جزوهٔ قدیمی", page: 3 },
      { index: 3, materialId: "", title: "جزوهٔ دیگر" },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toMatchObject({ title: "جزوهٔ قدیمی", pages: [3], indices: [1, 2] });
    expect(grouped[1]).toMatchObject({ title: "جزوهٔ دیگر", pages: [] });
  });

  it("ورودی خالی چیزی برنمی‌گرداند", () => {
    expect(groupChatSources([])).toEqual([]);
  });
});

describe("compressIndexRanges", () => {
  it("شماره‌های پیوسته را به بازه تبدیل می‌کند", () => {
    expect(compressIndexRanges([1, 2, 3, 5, 6, 8])).toEqual([
      { from: 1, to: 3 },
      { from: 5, to: 6 },
      { from: 8, to: 8 },
    ]);
  });

  it("تکراری/نامرتب/نامعتبر را نادیده می‌گیرد", () => {
    expect(compressIndexRanges([3, 1, 2, 2, 0, -4, 1.5])).toEqual([{ from: 1, to: 3 }]);
    expect(compressIndexRanges([])).toEqual([]);
  });
});
