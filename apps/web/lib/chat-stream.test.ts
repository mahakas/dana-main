import { describe, expect, it } from "vitest";
import {
  extractDoneText,
  parseDoneSources,
  parseEventMessage,
  parseUsage,
  pinnedFirst,
} from "./chat-stream";
import type { ChatThread } from "./types";

function thread(id: string, pinnedAt: string | null): ChatThread {
  return {
    id,
    title: id,
    createdAt: "2026-12-17T08:00:00.000Z",
    lastMessageAt: null,
    pinned: pinnedAt !== null,
    pinnedAt,
  };
}

describe("parseUsage", () => {
  it("limit/used و limit/remaining را می‌خواند", () => {
    expect(parseUsage(JSON.stringify({ used: 3, limit: 20 }))).toEqual({ used: 3, total: 20 });
    expect(parseUsage(JSON.stringify({ remaining: 5, limit: 20 }))).toEqual({ used: 15, total: 20 });
    expect(parseUsage(JSON.stringify({ used: 2, total: 10 }))).toEqual({ used: 2, total: 10 });
  });

  it("ورودی ناقص یا نامعتبر را نادیده می‌گیرد", () => {
    expect(parseUsage("")).toBeNull();
    expect(parseUsage("not-json")).toBeNull();
    expect(parseUsage(JSON.stringify({ used: 2 }))).toBeNull();
  });
});

describe("parseEventMessage / extractDoneText", () => {
  it("پیام خطا را از detail، message، title یا متن خام می‌خواند", () => {
    expect(parseEventMessage(JSON.stringify({ detail: "خطا" }))).toBe("خطا");
    expect(parseEventMessage(JSON.stringify({ message: "boom" }))).toBe("boom");
    expect(parseEventMessage("raw-error")).toBe("raw-error");
    expect(parseEventMessage("")).toBeNull();
  });

  it("متن نهایی را از کلیدهای content/text/message برمی‌دارد", () => {
    expect(extractDoneText(JSON.stringify({ content: "سلام" }))).toBe("سلام");
    expect(extractDoneText(JSON.stringify({ text: "hi" }))).toBe("hi");
    expect(extractDoneText(JSON.stringify({ other: 1 }))).toBeNull();
  });
});

describe("parseDoneSources", () => {
  it("منابع معتبر با صفحه را نگه می‌دارد و موارد خراب را حذف می‌کند", () => {
    const data = JSON.stringify({
      sources: [
        { index: 1, materialId: "m1", title: "جزوهٔ ریاضی", page: 4 },
        { index: 0, materialId: "bad", title: "نامعتبر" },
        { index: 2, materialId: 12, title: "بدون صفحه" },
        { index: 3, title: "" },
        null,
      ],
    });
    expect(parseDoneSources(data)).toEqual([
      { index: 1, materialId: "m1", title: "جزوهٔ ریاضی", page: 4 },
      { index: 2, materialId: "", title: "بدون صفحه" },
    ]);
  });

  it("در نبود منبع معتبر undefined برمی‌گرداند", () => {
    expect(parseDoneSources(JSON.stringify({ sources: [] }))).toBeUndefined();
    expect(parseDoneSources(JSON.stringify({ sources: [{ index: 1, title: "" }] }))).toBeUndefined();
    expect(parseDoneSources("not-json")).toBeUndefined();
  });
});

describe("pinnedFirst", () => {
  it("ترتیب پین‌شده‌ها و بقیه را حفظ می‌کند", () => {
    const list = [thread("a", null), thread("b", "2026-12-17T08:00:00.000Z"), thread("c", null), thread("d", "2026-12-16T08:00:00.000Z")];
    expect(pinnedFirst(list).map((item) => item.id)).toEqual(["b", "d", "a", "c"]);
  });
});
