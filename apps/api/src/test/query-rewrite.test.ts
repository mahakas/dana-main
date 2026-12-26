import { describe, expect, it } from "vitest";
import { cleanRewrittenQuestion, rewriteQuestionForSearch } from "../lib/queryRewrite.js";
import { USER_ID, fakeDb, fakeProviders } from "./helpers.js";

function usageDb() {
  return fakeDb((sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined));
}

describe("بازنویسی پرسش برای جستجوی جزوه (سند ۰۸ §۴)", () => {
  it("خروجی مدل را به یک خط پرسش پاک تبدیل و مصرفش را جدا ثبت می‌کند", async () => {
    const db = usageDb();
    const providers = fakeProviders({
      chat: {
        chat: async function* (_messages, opts) {
          opts?.onUsage?.({ promptTokens: 11, completionTokens: 7 });
          yield "  «کسر چیست؟ صورت و مخرج»\nسطر دوم اضافی";
        },
      },
    });

    const rewritten = await rewriteQuestionForSearch(
      { db, providers },
      { userId: USER_ID, question: "مثالش را بگو", recentUserQuestions: ["کسر چیست؟"] },
    );

    expect(rewritten).toBe("کسر چیست؟ صورت و مخرج");
    const usageInsert = db.queries.find((query) => query.sql.includes("INSERT INTO ai_usage"));
    expect(usageInsert?.params[1]).toBe("query_rewrite");
    expect(usageInsert?.params[3]).toBe(11);
    expect(usageInsert?.params[4]).toBe(7);
  });

  it("خطای مدل یعنی null تا جستجو با پرسش اصلی ادامه یابد", async () => {
    const providers = fakeProviders({
      chat: {
        chat: async function* () {
          throw new Error("down");
        },
      },
    });

    const rewritten = await rewriteQuestionForSearch(
      { db: usageDb(), providers },
      { userId: USER_ID, question: "کسر چیست؟" },
    );

    expect(rewritten).toBeNull();
  });

  it("خروجی کوتاه یا خالی مدل پذیرفته نمی‌شود", async () => {
    expect(cleanRewrittenQuestion("")).toBeNull();
    expect(cleanRewrittenQuestion("؟؟")).toBeNull();
    expect(cleanRewrittenQuestion("- مشتق تابع چیست؟")).toBe("مشتق تابع چیست؟");

    const providers = fakeProviders({
      chat: {
        chat: async function* () {
          yield "";
        },
      },
    });
    const rewritten = await rewriteQuestionForSearch(
      { db: usageDb(), providers },
      { userId: USER_ID, question: "مشتق چیست؟" },
    );
    expect(rewritten).toBeNull();
  });
});
