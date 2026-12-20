import { describe, expect, it } from "vitest";
import {
  MATERIAL_ID,
  OTHER_USER_ID,
  THREAD_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  makeTestEnv,
  threadRow,
  userRow,
  type FakeHandler,
} from "./helpers.js";

const ASSISTANT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

/** هندلرهای کوئری‌های سهمیه/دفتر مصرف؛ پیش‌فرض: بدون اشتراک فعال، سقف رایگان ۲۰ و مصرف امروز صفر. */
function makeUsageHandlers(
  options: { subscriptionLimit?: string | null; freeLimit?: string | null; usedToday?: number } = {},
): FakeHandler[] {
  return [
    (sql) =>
      sql.includes("FROM subscriptions")
        ? {
            rows: [
              {
                subscription_limit: options.subscriptionLimit ?? null,
                free_limit: options.freeLimit ?? "20",
                used_today: options.usedToday ?? 0,
              },
            ],
          }
        : undefined,
    (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
  ];
}

describe("چت و SSE", () => {
  it("پیام کاربر پاسخ stream را به صورت SSE برمی‌گرداند و در DB ذخیره می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("FROM material_chunks")
          ? { rows: [{ id: "chunk-1", content: "متن ماده درسی ریاضی", title: "جزوه ریاضی" }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "سلام";
          yield " دانش‌آموز";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "۲+۲ چند است؟", mode: "step" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const body = response.payload;
    expect(body).toContain("event: token");
    // نگهبان خروجی ۳۲۰ نویسه آخر جریان را نگه می‌دارد؛ متن کامل در flush یکجا منتشر می‌شود.
    expect(body).toContain('data: {"token":"سلام دانش‌آموز"}');
    expect(body).toContain("event: usage");
    expect(body).toContain("event: done");
    expect(body).toContain(ASSISTANT_ID);

    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(saved?.params[1]).toBe("سلام دانش‌آموز");
    // سهمیه پیش از تولید رزرو و پس از ثبت مصرف آزاد می‌شود.
    const reserveIndex = db.queries.findIndex((query) =>
      query.sql.includes("INSERT INTO ai_quota_reservations"),
    );
    const usageIndex = db.queries.findIndex((query) => query.sql.includes("INSERT INTO ai_usage"));
    const releaseIndex = db.queries.findIndex((query) =>
      query.sql.includes("DELETE FROM ai_quota_reservations WHERE id = $1"),
    );
    expect(reserveIndex).toBeGreaterThan(-1);
    expect(reserveIndex).toBeLessThan(usageIndex);
    expect(releaseIndex).toBeGreaterThan(usageIndex);
    await app.close();
  });

  it("گفتگوی کاربر دیگر ۴۰۴ می‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) =>
        sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow({ user_id: OTHER_USER_ID })] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام" },
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("خطای ارائه‌دهنده به event خطا تبدیل می‌شود و متن نیمه‌کاره با پرچم ناتمام ذخیره می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "نیمه";
          throw new Error("boom");
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.payload).toContain("event: error");
    expect(response.payload).not.toContain("event: done");
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(saved?.params[1]).toBe("نیمه");
    expect(String(saved?.params[5])).toContain('"partial":true');
    expect(String(saved?.params[5])).toContain('"reason":"provider_error"');
    await app.close();
  });

  it("ساخت گفتگو با مواد درسی، مالکیت مواد را بررسی و نشانگر ذخیره می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) =>
        sql.includes("INSERT INTO chat_threads") ? { rows: [threadRow()] } : undefined,
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, attachments)")
          ? { rows: [], rowCount: 1 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/chat/threads",
      headers: bearer(app),
      payload: { title: "جبر", materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(201);
    const marker = db.queries.find((query) => query.sql.includes("attachments"));
    expect(String(marker?.params[1])).toContain(MATERIAL_ID);
    // رگرسیون: بررسی مالکیت مواد فقط یک بار انجام می‌شود، نه دو SELECT یکسان.
    expect(db.queries.filter((query) => query.sql.includes("FROM materials WHERE id = ANY")).length).toBe(1);
    await app.close();
  });

  it("فهرست گفتگوها با lastMessageAt برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) =>
        sql.includes("FROM chat_threads t")
          ? { rows: [{ ...threadRow(), last_message_at: "2026-01-02T00:00:00.000Z" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/chat/threads",
      headers: bearer(app, USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: { id: string; lastMessageAt: string | null }[]; nextCursor: string | null };
    expect(body.items[0]?.id).toBe(THREAD_ID);
    expect(body.items[0]?.lastMessageAt).toBe("2026-01-02T00:00:00.000Z");
    expect(body.nextCursor).toBeNull();
    await app.close();
  });

  it("پرسش هویت مدل را بدون فراخوانی ارائه‌دهنده با پاسخ ثابت جواب می‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield "نباید تولید شود";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "تو چه مدلی هستی؟", mode: "step" },
    });

    expect(response.statusCode).toBe(200);
    expect(calls).toBe(0);
    expect(response.payload).toContain("من «دانا» هستم");
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[1])).toContain("دستیار یادگیری");
    expect(String(saved?.params[1])).not.toContain("مدل");
    expect(saved?.params[2]).toBe("dana-tutor");
    await app.close();
  });

  it("پرسش هویت با هدر انگلیسی پاسخ ثابت انگلیسی می‌گیرد و ارائه‌دهنده فراخوانی نمی‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield "must not be generated";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: { ...bearer(app), "accept-language": "en" },
      payload: { content: "What model are you?", mode: "step" },
    });

    expect(response.statusCode).toBe(200);
    expect(calls).toBe(0);
    expect(response.payload).toContain("I am Dana, your learning assistant");
    expect(response.payload).not.toContain("من «دانا» هستم");
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[1])).toContain("I am Dana");
    expect(String(saved?.params[1])).not.toMatch(/\bmodel\b/i);
    await app.close();
  });

  it("خطای ارائه‌دهنده با هدر انگلیسی رویداد خطای انگلیسی می‌فرستد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "half";
          throw new Error("boom");
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: { ...bearer(app), "accept-language": "en" },
      payload: { content: "What is 2+2?", mode: "step" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.payload).toContain("event: error");
    expect(response.payload).toContain("Failed to generate a response; please try again.");
    expect(response.payload).not.toContain("تولید پاسخ با خطا مواجه شد");
    await app.close();
  });

  it("جمله افشای هویت در خروجی مدل را پیش از انتشار و ذخیره پاک می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "سلام! من بر مبنای مدل مدل‌ساختگی-ایکس طراحی شده‌ام. بیا مشتق را یاد بگیریم.";
        },
      },
    });
    const app = await makeTestApp({
      db,
      providers,
      env: makeTestEnv({ AI_CHAT_MODEL: "مدل‌ساختگی-ایکس" }),
    });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "مشتق چیست؟", mode: "step" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.payload).not.toContain("ساختگی");
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[1])).not.toContain("ساختگی");
    expect(String(saved?.params[1])).toContain("من دانا هستم");
    expect(String(saved?.params[1])).toContain("بیا مشتق را یاد بگیریم.");
    expect(saved?.params[2]).toBe("dana-tutor");
    await app.close();
  });

  it("با پرشدن سقف روزانه پلن، پیش از ذخیره پیام با ۴۲۹ و Retry-After برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers({ subscriptionLimit: "1", usedToday: 1 }),
      (sql) => (sql.includes("retry_after_seconds") ? { rows: [{ retry_after_seconds: 3600 }] } : undefined),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
    );
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield "نباید تولید شود";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام", mode: "step" },
    });
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBe("3600");
    expect(response.payload).toContain("سقف پیام چت امروز شما پر شده است");
    expect(calls).toBe(0);
    expect(
      db.queries.some((query) => query.sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")),
    ).toBe(false);
    await app.close();
  });

  it("رویداد usage سهمیه روزانه را دارد و مصرف در دفتر ai_usage ثبت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers({ subscriptionLimit: "200", usedToday: 3 }),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "سلام";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.payload).toContain('"used":4');
    expect(response.payload).toContain('"limit":200');
    expect(response.payload).toContain('"remaining":196');
    const ledger = db.queries.find((query) => query.sql.includes("INSERT INTO ai_usage"));
    expect(ledger?.params[0]).toBe(USER_ID);
    expect(ledger?.params[1]).toBe("chat");
    expect(ledger?.params[2]).toBe("dana-tutor");
    expect(ledger?.params[3]).toBeGreaterThan(0);
    expect(ledger?.params[4]).toBe(1);
    await app.close();
  });

  it("توکن واقعی گزارش‌شده از ارائه‌دهنده جای تخمین را در پیام و دفتر مصرف می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (messages: unknown, opts?: { onUsage?: (u: { promptTokens: number; completionTokens: number }) => void }): AsyncGenerator<string> {
          void messages;
          opts?.onUsage?.({ promptTokens: 111, completionTokens: 22 });
          yield "سلام";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(saved?.params[3]).toBe(111);
    expect(saved?.params[4]).toBe(22);
    const ledger = db.queries.find((query) => query.sql.includes("INSERT INTO ai_usage"));
    expect(ledger?.params[1]).toBe("chat");
    expect(ledger?.params[3]).toBe(111);
    expect(ledger?.params[4]).toBe(22);
    await app.close();
  });

  it("عبور خروجی از سقف طول، پاسخ را ناتمام ذخیره می‌کند و رویداد done نمی‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "الف".repeat(21000);
          yield "این تکه نباید برسد";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.payload).toContain("event: error");
    expect(response.payload).toContain("پاسخ طولانی‌تر از حد مجاز بود");
    expect(response.payload).not.toContain("event: done");
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[5])).toContain('"reason":"length_limit"');
    expect(String(saved?.params[1])).not.toContain("این تکه نباید برسد");
    await app.close();
  });

  it("توقف صریح کاربر تولید را بین تکه‌ها قطع می‌کند و بخش تولیدشده را ناتمام ذخیره می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "بخشی از پاسخ";
          await new Promise((resolve) => setTimeout(resolve, 120));
          yield " ادامه نباید تولید شود";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const streamPromise = app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام", mode: "step" },
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    const stopResponse = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/stop`,
      headers: bearer(app),
    });
    expect(stopResponse.statusCode).toBe(200);
    expect(stopResponse.json()).toEqual({ stopped: true });
    const response = await streamPromise;
    expect(response.statusCode).toBe(200);
    expect(response.payload).toContain("event: error");
    expect(response.payload).toContain("تولید پاسخ متوقف شد.");
    expect(response.payload).not.toContain("event: done");
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[1])).toContain("بخشی از پاسخ");
    expect(String(saved?.params[1])).not.toContain("ادامه نباید تولید شود");
    expect(String(saved?.params[5])).toContain('"reason":"stopped"');

    const idleStop = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/stop`,
      headers: bearer(app),
    });
    expect(idleStop.json()).toEqual({ stopped: false });
    await app.close();
  });

  it("تغییرنام گفتگو عنوان را به‌روز می‌کند و گفتگوی کاربر دیگر ۴۰۴ می‌دهد", async () => {
    const renamed = threadRow({ title: "عنوان تازه" });
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("UPDATE chat_threads SET title") ? { rows: [renamed] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
      payload: { title: "  عنوان تازه  " },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { title: string }).title).toBe("عنوان تازه");
    const update = db.queries.find((query) => query.sql.includes("UPDATE chat_threads SET title"));
    expect(update?.params[1]).toBe("عنوان تازه");

    const otherDb = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM chat_threads WHERE id = $1")
          ? { rows: [threadRow({ user_id: OTHER_USER_ID })] }
          : undefined,
    );
    const otherApp = await makeTestApp({ db: otherDb });
    const other = await otherApp.inject({
      method: "PATCH",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
      payload: { title: "دزدیدن عنوان" },
    });
    expect(other.statusCode).toBe(404);
    await app.close();
    await otherApp.close();
  });

  it("عنوان خالی برای تغییرنام ۴۲۲ می‌دهد", async () => {
    const app = await makeTestApp({ db: fakeDb(usersHandler) });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
      payload: { title: "   " },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });

  it("پین‌کردن گفتگو pinned_at را ست و در پاسخ برمی‌گرداند", async () => {
    const pinnedAt = "2026-01-02T00:00:00.000Z";
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE chat_threads SET pinned_at")
          ? { rows: [threadRow({ pinned_at: pinnedAt })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
      payload: { pinned: true },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { pinned: boolean; pinnedAt: string | null };
    expect(body.pinned).toBe(true);
    expect(body.pinnedAt).toBe(pinnedAt);
    const update = db.queries.find((query) => query.sql.includes("UPDATE chat_threads SET pinned_at"));
    expect(update?.params[1]).toBe(true);
    await app.close();
  });

  it("با خاموش‌بودن تنظیم پین از پنل ادمین، پین‌کردن ۴۰۳ می‌دهد و چیزی آپدیت نمی‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM app_settings") ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] } : undefined,
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
      payload: { pinned: true },
    });
    expect(response.statusCode).toBe(403);
    expect(db.queries.some((query) => query.sql.includes("UPDATE chat_threads"))).toBe(false);
    await app.close();
  });

  it("پین‌کردن گفتگوی کاربر دیگر ۴۰۴ می‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM chat_threads WHERE id = $1")
          ? { rows: [threadRow({ user_id: OTHER_USER_ID })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
      payload: { pinned: true },
    });
    expect(response.statusCode).toBe(404);
    expect(db.queries.some((query) => query.sql.includes("UPDATE chat_threads"))).toBe(false);
    await app.close();
  });

  it("حذف گفتگو نرم است و گفتگوی کاربر دیگر دست نمی‌خورد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) =>
        sql.includes("SET deleted_at = now()") ? { rows: [{ id: THREAD_ID }], rowCount: 1 } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(204);
    expect(db.queries.some((query) => query.sql.includes("SET deleted_at = now()"))).toBe(true);

    const otherDb = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM chat_threads WHERE id = $1")
          ? { rows: [threadRow({ user_id: OTHER_USER_ID })] }
          : undefined,
    );
    const otherApp = await makeTestApp({ db: otherDb });
    const other = await otherApp.inject({
      method: "DELETE",
      url: `/v1/chat/threads/${THREAD_ID}`,
      headers: bearer(app),
    });
    expect(other.statusCode).toBe(404);
    expect(otherDb.queries.some((query) => query.sql.includes("SET deleted_at"))).toBe(false);
    await app.close();
    await otherApp.close();
  });

  it("جستجوی گفتگوها عبارت جستجو را سمت سرور اعمال می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM chat_threads t") ? { rows: [threadRow({ title: "مشتق جلسه اول" })] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: `/v1/chat/threads?q=${encodeURIComponent("مشتق")}`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: { title: string }[] };
    expect(body.items[0]?.title).toBe("مشتق جلسه اول");
    const list = db.queries.find((query) => query.sql.includes("FROM chat_threads t"));
    expect(list?.params).toContain("مشتق");
    expect(list?.sql).toContain("position(lower($3) in lower(t.title))");
    expect(list?.sql).toContain("ORDER BY t.pinned_at DESC NULLS LAST");
    await app.close();
  });

  function boundThreadDb(
    chunkRows: Array<Record<string, unknown>>,
    extra: FakeHandler[] = [],
  ) {
    return fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) =>
        sql.includes("role = 'system'")
          ? { rows: [{ attachments: { materialIds: [MATERIAL_ID] } }] }
          : undefined,
      (sql) => (sql.includes("FROM material_chunks") && !sql.includes("<=>") ? { rows: chunkRows } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
      ...extra,
    );
  }

  it("سؤال خارج از منابع گفتگوی متصل به جزوه پاسخ ثابت «پیدا نشد» می‌گیرد و مدل فراخوانی نمی‌شود", async () => {
    const db = boundThreadDb([
      {
        id: "chunk-1",
        material_id: MATERIAL_ID,
        page: 2,
        idx: 0,
        content: "تاریخ ایران باستان و سلسله‌های قدیم",
        title: "جزوه تاریخ",
      },
    ]);
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield " نباید تولید شود";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "مشتق تابع چیست؟", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.payload).toContain("در منابع درسی‌ات چیزی درباره این پیدا نشد");
    expect(response.payload).toContain("event: done");
    expect(calls).toBe(0);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO ai_usage"))).toBe(false);
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[1])).toContain("پیدا نشد");
    await app.close();
  });

  it("پاسخ مرتبط منابع را با عنوان و صفحه در رویداد done و ذخیره برمی‌گرداند", async () => {
    const db = boundThreadDb([
      {
        id: "chunk-1",
        material_id: MATERIAL_ID,
        page: 3,
        idx: 0,
        content: "تابع یعنی رابطه‌ای که به هر ورودی یک خروجی می‌دهد؛ مشتق تابع نرخ تغییر آن است.",
        title: "جزوه ریاضی",
      },
    ]);
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "تابع رابطه ورودی و خروجی است [۱].";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "تابع چیست؟", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.payload).toContain('"sources"');
    expect(response.payload).toContain('"title":"جزوه ریاضی"');
    expect(response.payload).toContain('"page":3');
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[5])).toContain('"sources"');
    expect(String(saved?.params[5])).toContain('"page":3');
    await app.close();
  });

  it("با خاموش‌بودن نمایش منابع از پنل ادمین، پاسخی بدون فهرست منابع برمی‌گردد", async () => {
    const db = boundThreadDb(
      [
        {
          id: "chunk-1",
          material_id: MATERIAL_ID,
          page: 3,
          idx: 0,
          content: "تابع یعنی رابطه‌ای که به هر ورودی یک خروجی می‌دهد.",
          title: "جزوه ریاضی",
        },
      ],
      [
        (sql, params) =>
          sql.includes("FROM app_settings") && params[0] === "chat_sources_enabled"
            ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
            : undefined,
      ],
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "تابع رابطه است.";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "تابع چیست؟", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.payload).not.toContain('"sources"');
    const saved = db.queries.find((query) =>
      query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, model"),
    );
    expect(String(saved?.params[5])).toBe("[]");
    await app.close();
  });

  it("عنوان پیش‌فرض گفتگو با متن اولین پیام کاربر جایگزین می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeUsageHandlers(),
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: ASSISTANT_ID }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield "مشتق نرخ تغییر است.";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "مشتق چیست؟", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    const titleUpdate = db.queries.find(
      (query) => query.sql.includes("UPDATE chat_threads") && query.sql.includes("title = $2"),
    );
    expect(titleUpdate?.params[1]).toBe("مشتق چیست؟");
    await app.close();
  });
});
