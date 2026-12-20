import { describe, expect, it } from "vitest";
import { generateJsonWithRetry } from "../lib/aiJson.js";
import { fakeDb, fakeProviders, makeTestEnv, USER_ID } from "./helpers.js";

const usageDb = () =>
  fakeDb((sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined));

describe("generateJsonWithRetry", () => {
  it("رگرسیون: متن خطای ارائه‌دهنده در پرامپت تلاش دوم تکرار نمی‌شود", async () => {
    const seen: string[][] = [];
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (messages) {
          seen.push(messages.map((message) => message.content));
          calls += 1;
          if (calls === 1) throw new Error("upstream super-secret-model-v9 failed");
          yield '{"ok":true}';
        },
      },
    });
    const result = await generateJsonWithRetry({
      db: usageDb(),
      providers,
      env: makeTestEnv(),
      userId: USER_ID,
      feature: "daily_challenge",
      messages: [{ role: "user", content: "سؤال آزمایشی" }],
      maxTokens: 100,
      parse: (raw) => JSON.parse(raw) as { ok: boolean },
    });
    expect(result.value.ok).toBe(true);
    expect(seen).toHaveLength(2);
    const retryText = seen[1]?.join("\n") ?? "";
    expect(retryText).not.toContain("super-secret-model-v9");
    expect(retryText).toContain("فراخوانی قبلی ناموفق بود");
  });

  it("رگرسیون: خطای parse و خروجی خام در پرامپت دوم نمی‌آید و برآورد توکن از پیام اصلی است", async () => {
    const seen: string[][] = [];
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (messages) {
          seen.push(messages.map((message) => message.content));
          calls += 1;
          yield calls === 1 ? "SENSITIVE-RAW-OUTPUT-NOT-JSON" : '{"ok":true}';
        },
      },
    });
    const db = usageDb();
    const original = "12345678";
    const result = await generateJsonWithRetry({
      db,
      providers,
      env: makeTestEnv(),
      userId: USER_ID,
      feature: "daily_challenge",
      messages: [{ role: "user", content: original }],
      maxTokens: 100,
      parse: (raw) => JSON.parse(raw) as { ok: boolean },
    });
    expect(result.value.ok).toBe(true);
    const retryText = seen[1]?.join("\n") ?? "";
    expect(retryText).not.toContain("SENSITIVE-RAW-OUTPUT-NOT-JSON");
    expect(retryText).not.toContain("Unexpected");
    expect(retryText).toContain("خروجی قبلی معتبر نبود");
    const ledger = db.queries.find((query) => query.sql.includes("INSERT INTO ai_usage"));
    // بدون usage از ارائه‌دهنده، برآورد فقط از پیام اصلی (۸ نویسه / ۴ = ۲) است، نه متن تلاش دوباره.
    expect(ledger?.params[3]).toBe(Math.ceil(original.length / 4));
  });
});
