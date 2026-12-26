import { countTokens } from "gpt-tokenizer";
import { describe, expect, it } from "vitest";
import { chunkText, countTextTokens, cosineSimilarity, topK } from "./rag.js";

describe("chunkText", () => {
  it("متن کوتاه را یک تکه برمی‌گرداند", () => {
    expect(chunkText("سلام دانا", 100, 10)).toEqual(["سلام دانا"]);
  });

  it("سقف توکن و همپوشانی واژه‌ای را رعایت می‌کند (سند ۰۸ §۴)", () => {
    const words = Array.from({ length: 60 }, (_, index) => `w${index}`);
    const text = words.join(" ");
    const chunks = chunkText(text, 12, 4);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(countTokens(chunk)).toBeLessThanOrEqual(12);
    }
    // همپوشانی: اولین واژهٔ هر تکه باید در انتهای تکه قبل باشد، نه از وسط کلمه.
    for (let index = 1; index < chunks.length; index += 1) {
      const previousWords = (chunks[index - 1] ?? "").split(" ");
      const firstWord = (chunks[index] ?? "").split(" ")[0];
      expect(previousWords).toContain(firstWord);
    }
  });

  it("رشتهٔ بلند بدون فاصله به زیررشته‌های در سقف توکن شکسته و هیچ نویسه‌ای گم نمی‌شود", () => {
    const text = "0123456789".repeat(100); // ۱۰۰۰ نویسه بدون فاصله
    const chunks = chunkText(text, 30, 10);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(countTokens(chunk)).toBeLessThanOrEqual(30);
    }
    expect(chunks.join("")).toBe(text);
  });

  it("در متن فارسی هر تکه از متن اصلی می‌آید و از سقف توکن بیشتر نیست", () => {
    const text = "دانا معلم هوشمند فارسی است و ریاضی درس می‌دهد. ".repeat(30).trim();
    const chunks = chunkText(text, 80, 20);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(countTokens(chunk)).toBeLessThanOrEqual(80);
      expect(text.includes(chunk)).toBe(true);
    }
  });

  it("countTextTokens برای متن خالی صفر و برای فارسی مثبت است", () => {
    expect(countTextTokens("")).toBe(0);
    expect(countTextTokens("سلام دنیا")).toBe(countTokens("سلام دنیا"));
  });

  it("متن خالی را به فهرست خالی تبدیل می‌کند", () => {
    expect(chunkText("   \n  ")).toEqual([]);
  });

  it("برای اندازه یا همپوشانی نامعتبر خطای فارسی می‌دهد", () => {
    expect(() => chunkText("متن", 0)).toThrow("اندازهٔ هر تکه");
    expect(() => chunkText("متن", 10, 10)).toThrow("همپوشانی");
    expect(() => chunkText("متن", 10, -1)).toThrow("همپوشانی");
  });
});

describe("cosineSimilarity", () => {
  it("بردار یکسان را ۱ و بردارهای متعامد را ۰ می‌دهد", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 10);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it("برای بردار صفر ۰ برمی‌گرداند", () => {
    expect(cosineSimilarity([0, 0], [1, 2])).toBe(0);
  });

  it("بُعد ناهمخوان را رد می‌کند", () => {
    expect(() => cosineSimilarity([1, 2], [1])).toThrow("بُعد");
  });
});

describe("topK", () => {
  it("شبیه‌ترین‌ها را به ترتیب نزولی و به تعداد k برمی‌گرداند", () => {
    const vectors = [
      { id: "a", vector: [1, 0] },
      { id: "b", vector: [0.9, 0.1] },
      { id: "c", vector: [0, 1] },
    ];
    const result = topK([1, 0], vectors, 2);
    expect(result.map((item) => item.id)).toEqual(["a", "b"]);
    const [first, second] = result;
    expect(first?.score ?? 0).toBeGreaterThan(second?.score ?? 0);
  });

  it("در امتیاز مساوی بر اساس id مرتب می‌کند", () => {
    const vectors = [
      { id: "z", vector: [1, 0] },
      { id: "a", vector: [1, 0] },
    ];
    expect(topK([1, 0], vectors, 2).map((item) => item.id)).toEqual(["a", "z"]);
  });

  it("k بزرگ‌تر از تعداد بردارها همه را برمی‌گرداند و k نامعتبر خطا می‌دهد", () => {
    expect(topK([1, 0], [{ id: "a", vector: [1, 0] }], 5)).toHaveLength(1);
    expect(() => topK([1, 0], [], -1)).toThrow("k");
  });
});
