import { describe, expect, it } from "vitest";
import type { Providers } from "@dana/ai";
import {
  embedTexts,
  resetEmbeddingBreakerForTests,
  toVectorLiteral,
} from "../lib/embeddings.js";
import { rankRelevantChunks, selectRelevantChunks, tokenize, type RagChunk, type RankedChunk } from "../lib/rag.js";
import { rerankRankedChunks } from "../lib/rerank.js";
import { parseChatSources } from "../lib/serialize.js";

function chunk(overrides: Partial<RagChunk>): RagChunk {
  return { id: "c1", content: "متن تکه", title: "جزوه", ...overrides };
}

describe("بازیابی منابع چت", () => {
  it("تکه مرتبط واژه‌ای را برمی‌گرداند و نامرتبط را نه", () => {
    const ranked = rankRelevantChunks("مشتق تابع چیست؟", [
      chunk({ id: "a", content: "مشتق تابع یعنی نرخ تغییر لحظه‌ای" }),
      chunk({ id: "b", content: "تاریخ ایران و جنگ‌های قدیم" }),
    ]);
    expect(ranked.map((item) => item.chunk.id)).toEqual(["a"]);
    expect(ranked[0]?.keywordScore).toBeGreaterThan(0);
  });

  it("وقتی هیچ تطابقی نیست خروجی خالی است، نه اولین تکه‌ها", () => {
    const chunks = [chunk({ id: "a", content: "متن تاریخ" }), chunk({ id: "b", content: "متن جغرافیا" })];
    expect(selectRelevantChunks("مشتق تابع چیست؟", chunks)).toEqual([]);
  });

  it("شباهت معنایی بالای آستانه سند ۰۸ بدون تطابق واژه‌ای هم مرتبط است", () => {
    const ranked = rankRelevantChunks("سرعت تغییر لحظه‌ای", [
      chunk({ id: "a", content: "مفاهیم پایه حرکت", cosine: 0.35 }),
      chunk({ id: "b", content: "مفاهیم دیگر", cosine: 0.34 }),
    ]);
    expect(ranked.map((item) => item.chunk.id)).toEqual(["a"]);
    expect(ranked[0]?.cosine).toBe(0.35);
  });

  it("نتیجه جست‌وجوی متن کامل حتی بدون تطابق واژه‌ای/معنایی مرتبط حساب می‌شود", () => {
    const ranked = rankRelevantChunks("معادله درجه دو", [
      chunk({ id: "fts", content: "روش حل معادله", textRank: 0.4 }),
      chunk({ id: "other", content: "تاریخ ایران" }),
    ]);
    expect(ranked.map((item) => item.chunk.id)).toEqual(["fts"]);
    expect(ranked[0]?.textRank).toBe(0.4);
  });

  it("تطابق واژه‌ای قوی از تنها-معنایی جلوتر می‌ایستد", () => {
    const ranked = rankRelevantChunks("مشتق تابع", [
      chunk({ id: "semantic", content: "نرخ تغییر", cosine: 0.9 }),
      chunk({ id: "keyword", content: "مشتق تابع مشتق تابع مشتق" }),
    ]);
    expect(ranked[0]?.chunk.id).toBe("keyword");
  });

  it("واژهٔ پرسشی «چیست» در توکن‌سازی حذف می‌شود", () => {
    expect(tokenize("در ادبیات فارسی استعاره چیست؟")).toEqual(["ادبیات", "فارسی", "استعاره"]);
  });

  it("تکرار واژهٔ پرسشی در متن فیزیک، منبع پرسش ادبیات نمی‌سازد", () => {
    const ranked = rankRelevantChunks("در ادبیات فارسی استعاره چیست؟", [
      chunk({
        id: "physics",
        content: "منشأ نیروی مرکزگرایی که سبب می‌شود جسم حرکت کند چیست؟ چرا این نیرو چیست؟",
      }),
      chunk({ id: "literature", content: "استعاره در ادبیات فارسی، جایگزینی یک واژه با واژه‌ای دیگر است." }),
    ]);
    expect(ranked.map((item) => item.chunk.id)).toEqual(["literature"]);
  });

  it("یک واژهٔ مشترک در پرسش سه‌واژه‌ای برای مرتبط‌بودن کافی نیست", () => {
    const ranked = rankRelevantChunks("ادبیات فارسی استعاره", [
      chunk({ id: "weak", content: "منابع فارسی این کتاب" }),
      chunk({ id: "strong", content: "استعاره در ادبیات فارسی" }),
    ]);
    expect(ranked.map((item) => item.chunk.id)).toEqual(["strong"]);
  });
});

describe("رتبه‌بندی دوباره کراس‌انکودر", () => {
  function ranked(id: string): RankedChunk {
    return { chunk: chunk({ id, content: `محتوای ${id}` }), keywordScore: 1, cosine: null };
  }

  it("نامزدها را با امتیاز کراس‌انکودر از نو می‌چیند و k تای برتر را نگه می‌دارد", async () => {
    const providers = {
      reranker: { rerank: async () => [0.1, 0.9, 0.5] },
    } as unknown as Providers;
    const result = await rerankRankedChunks(providers, "پرسش", [ranked("a"), ranked("b"), ranked("c")], 2);
    expect(result.map((item) => item.chunk.id)).toEqual(["b", "c"]);
    expect(result.map((item) => item.rerankScore)).toEqual([0.9, 0.5]);
  });

  it("امتیاز زیر آستانه کراس‌انکودر یعنی نامرتبط، حتی اگر معنایی رد شده باشد", async () => {
    const providers = {
      reranker: { rerank: async () => [0.01, 0.02] },
    } as unknown as Providers;
    const result = await rerankRankedChunks(providers, "فوتبال", [ranked("a"), ranked("b")], 8);
    expect(result).toEqual([]);
  });

  it("خطای سرویس یا نبود reranker یعنی همان ترتیب ترکیبی قبلی", async () => {
    const failing = {
      reranker: {
        rerank: async () => {
          throw new Error("down");
        },
      },
    } as unknown as Providers;
    const input = [ranked("a"), ranked("b")];
    expect(await rerankRankedChunks(failing, "پرسش", input, 8)).toEqual(input);
    expect(await rerankRankedChunks({} as Providers, "پرسش", input, 8)).toEqual(input);
  });
});

describe("منابع ذخیره‌شده پیام", () => {
  it("منابع سالم attachments را می‌خواند و شکل خراب را حذف می‌کند", () => {
    expect(
      parseChatSources({
        sources: [
          { index: 1, materialId: "m1", title: "جزوه ریاضی", page: 3 },
          { index: 0, materialId: "m2", title: "خراب" },
          { index: 2, materialId: "m3", title: "" },
          "هرزه",
        ],
      }),
    ).toEqual([{ index: 1, materialId: "m1", title: "جزوه ریاضی", page: 3 }]);
    expect(parseChatSources("[]")).toEqual([]);
    expect(parseChatSources(undefined)).toEqual([]);
  });
});

describe("بردار معنایی", () => {
  it("literal فقط برای بردار متناهی ۱۰۲۴بعدی ساخته می‌شود", () => {
    const good = Array.from({ length: 1024 }, () => 0.5);
    expect(toVectorLiteral(good)?.startsWith("[0.5,0.5")).toBe(true);
    expect(toVectorLiteral([0.1, 0.2, 0.3])).toBeNull();
    const withNaN = [...good];
    withNaN[10] = Number.NaN;
    expect(toVectorLiteral(withNaN)).toBeNull();
  });

  it("خطای سرویس بردار همه را خالی و مدارشکن را فعال می‌کند", async () => {
    resetEmbeddingBreakerForTests();
    let calls = 0;
    const providers = {
      embeddings: {
        embed: async () => {
          calls += 1;
          throw new Error("down");
        },
      },
    } as unknown as Providers;
    const first = await embedTexts(providers, ["سلام"]);
    expect(first.vectors).toEqual([null]);
    expect(first.trippedNow).toBe(true);
    const second = await embedTexts(providers, ["سلام"]);
    expect(second.vectors).toEqual([null]);
    expect(second.trippedNow).toBe(false);
    expect(calls).toBe(1);
    resetEmbeddingBreakerForTests();
  });
});
