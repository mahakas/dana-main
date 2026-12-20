import { describe, expect, it } from "vitest";
import {
  ATTEMPT_ID,
  MATERIAL_ID,
  QUESTION_ID,
  QUIZ_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  userRow,
  type FakeHandler,
} from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

/** هندلر کوئری سهمیه روزانه کوییز؛ پیش‌فرض: بدون اشتراک فعال، سقف رایگان ۳ و مصرف امروز صفر. */
function makeQuizQuotaHandlers(
  options: { subscriptionLimit?: string | null; freeLimit?: string | null; usedToday?: number } = {},
): FakeHandler[] {
  return [
    (sql) =>
      sql.includes("FROM subscriptions")
        ? {
            rows: [
              {
                subscription_limit: options.subscriptionLimit ?? null,
                free_limit: options.freeLimit ?? "3",
                used_today: options.usedToday ?? 0,
              },
            ],
          }
        : undefined,
  ];
}

const quizRow = {
  id: QUIZ_ID,
  user_id: USER_ID,
  title: "کوییز از مواد درسی",
  status: "ready",
  created_at: "2026-01-01T00:00:00.000Z",
};

describe("کوییز", () => {
  it("از chunks ماده کوییز تولید و سؤال‌ها ذخیره می‌شوند", async () => {
    const raw = JSON.stringify({
      questions: [
        { prompt: "۲+۲ چند است؟", choices: ["۳", "۴"], correctIndex: 1, explanation: "۴ درست است." },
      ],
    });
    const db = fakeDb(
      usersHandler,
      ...makeQuizQuotaHandlers(),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [{ content: "جمع دو عدد" }] } : undefined),
      (sql) => (sql.includes("INSERT INTO quizzes") ? { rows: [quizRow] } : undefined),
      (sql) => (sql.includes("INSERT INTO quiz_questions") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
    );
    let seenMaxTokens: number | undefined;
    const providers = fakeProviders({
      chat: {
        chat: async function* (
          _messages: unknown,
          opts?: {
            maxTokens?: number;
            onUsage?: (u: { promptTokens: number; completionTokens: number }) => void;
          },
        ): AsyncGenerator<string> {
          seenMaxTokens = opts?.maxTokens;
          opts?.onUsage?.({ promptTokens: 111, completionTokens: 222 });
          yield raw;
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/quizzes",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID], count: 3 },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { id: string; questionCount: number };
    expect(body.id).toBe(QUIZ_ID);
    expect(body.questionCount).toBe(1);
    const inserted = db.queries.find((query) => query.sql.includes("INSERT INTO quiz_questions"));
    expect(String(inserted?.params[5])).toContain("correctIndex");
    // سقف توکن تولید کوییز (پیش‌فرض سند ۰۸) به ارائه‌دهنده رسیده و مصرف در دفتر ثبت شده است.
    expect(seenMaxTokens).toBe(2000);
    const ledger = db.queries.find((query) => query.sql.includes("INSERT INTO ai_usage"));
    expect(ledger?.params[0]).toBe(USER_ID);
    expect(ledger?.params[1]).toBe("quiz");
    expect(ledger?.params[3]).toBe(111);
    expect(ledger?.params[4]).toBe(222);
    await app.close();
  });

  it("خروجی خالی مدل دو بار امتحان و بعد با ۴۲۲ فارسی برمی‌گردد، نه ۵۰۰", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeQuizQuotaHandlers(),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) =>
        sql.includes("FROM material_chunks")
          ? { rows: [{ content: "متن درس ریاضی درباره کسرها و مقایسه آن‌ها" }] }
          : undefined,
    );
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield JSON.stringify({ questions: [] });
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/quizzes",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID], count: 5 },
    });
    expect(response.statusCode).toBe(422);
    const body = response.json() as { title: string; detail: string };
    expect(body.title).toBe("تولید کوییز ناموفق");
    expect(body.detail).toContain("سؤال معتبر نساخت");
    expect(calls).toBe(2);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO quizzes"))).toBe(false);
    await app.close();
  });

  it("خروجی نامعتبر تلاش اول با تلاش دوم معتبر ساخته می‌شود", async () => {
    const valid = JSON.stringify({
      questions: [
        { prompt: "کدام کسر بزرگ‌تر است؟", choices: ["۱/۲", "۱/۴"], correctIndex: 0 },
      ],
    });
    const db = fakeDb(
      usersHandler,
      ...makeQuizQuotaHandlers(),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) =>
        sql.includes("FROM material_chunks")
          ? { rows: [{ content: "متن درس ریاضی درباره کسرها و مقایسه آن‌ها" }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO quizzes") ? { rows: [quizRow] } : undefined),
      (sql) => (sql.includes("INSERT INTO quiz_questions") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
    );
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield calls === 1 ? JSON.stringify({ questions: [] }) : valid;
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/quizzes",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID], count: 5 },
    });
    expect(response.statusCode).toBe(201);
    expect(calls).toBe(2);
    await app.close();
  });

  it("با پرشدن سقف روزانه کوییز پلن، پیش از تولید با ۴۲۹ و Retry-After برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeQuizQuotaHandlers({ subscriptionLimit: "1", usedToday: 1 }),
      (sql) => (sql.includes("retry_after_seconds") ? { rows: [{ retry_after_seconds: 3600 }] } : undefined),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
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
      url: "/v1/quizzes",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID], count: 3 },
    });
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBe("3600");
    expect(response.payload).toContain("سقف کوییز امروز شما پر شده است");
    expect(calls).toBe(0);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO quizzes"))).toBe(false);
    await app.close();
  });

  it("سقف صفر پلن هم کوییز تازه نمی‌سازد", async () => {
    const db = fakeDb(
      usersHandler,
      ...makeQuizQuotaHandlers({ freeLimit: "0", usedToday: 0 }),
      (sql) => (sql.includes("retry_after_seconds") ? { rows: [{ retry_after_seconds: 7200 }] } : undefined),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/quizzes",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID], count: 3 },
    });
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBe("7200");
    await app.close();
  });

  it("شروع کوییز attempt می‌سازد و کلید پاسخ را لو نمی‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM quizzes WHERE id = $1 AND user_id = $2")
          ? { rows: [quizRow] }
          : undefined,
      (sql) =>
        sql.includes("SELECT id, idx, prompt, options, type, rubric FROM quiz_questions")
          ? { rows: [{ id: QUESTION_ID, idx: 0, prompt: "سؤال", options: ["الف", "ب"] }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO quiz_attempts") ? { rows: [{ id: ATTEMPT_ID }] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/start`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      attemptId: string;
      questions: { id: string; prompt: string; choices: string[] }[];
    };
    expect(body.attemptId).toBe(ATTEMPT_ID);
    expect(body.questions[0]?.choices).toEqual(["الف", "ب"]);
    expect(JSON.stringify(body)).not.toContain("correctIndex");
    await app.close();
  });

  it("ثبت پاسخ نتیجه با توضیح برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM quiz_attempts WHERE id = $1")
          ? { rows: [{ id: ATTEMPT_ID, quiz_id: QUIZ_ID, user_id: USER_ID, finished_at: null }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT topic_id FROM quizzes") ? { rows: [{ topic_id: null }] } : undefined,
      (sql) =>
        sql.includes("SELECT id, type, prompt, options, answer, rubric, explanation FROM quiz_questions")
          ? {
              rows: [
                {
                  id: QUESTION_ID,
                  type: "single",
                  prompt: "سؤال",
                  options: ["الف", "ب"],
                  answer: { correctIndex: 1 },
                  rubric: null,
                  explanation: "چون ب درست است.",
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("SELECT avg(score) AS avg") ? { rows: [{ avg: null }] } : undefined),
      (sql) =>
        sql.includes("UPDATE quiz_attempts")
          ? { rows: [{ id: ATTEMPT_ID }], rowCount: 1 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/answers`,
      headers: bearer(app),
      payload: { attemptId: ATTEMPT_ID, answers: [{ questionId: QUESTION_ID, choice: 1 }] },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      score: number;
      correct: number;
      total: number;
      explanations: { correct: boolean; why: string }[];
    };
    expect(body.score).toBe(100);
    expect(body.correct).toBe(1);
    expect(body.total).toBe(1);
    expect(body.explanations[0]?.correct).toBe(true);
    expect(body.explanations[0]?.why).toBe("چون ب درست است.");
    await app.close();
  });

  it("رگرسیون: پاسخ تکراری برای یک سؤال و تعداد بیش از سؤال‌ها رد می‌شود", async () => {
    const duplicateDb = fakeDb(usersHandler);
    const duplicateApp = await makeTestApp({ db: duplicateDb });
    const duplicate = await duplicateApp.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/answers`,
      headers: bearer(duplicateApp),
      payload: {
        attemptId: ATTEMPT_ID,
        answers: [
          { questionId: QUESTION_ID, choice: 1 },
          { questionId: QUESTION_ID, choice: 1 },
        ],
      },
    });
    expect(duplicate.statusCode).toBe(422);
    expect(duplicateDb.queries.some((query) => query.sql.includes("FROM quiz_attempts"))).toBe(false);
    await duplicateApp.close();

    const tooManyDb = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM quiz_attempts WHERE id = $1")
          ? {
              rows: [
                { id: ATTEMPT_ID, quiz_id: QUIZ_ID, user_id: USER_ID, finished_at: null },
              ],
            }
          : undefined,
      (sql) => (sql.includes("SELECT topic_id FROM quizzes") ? { rows: [{ topic_id: null }] } : undefined),
      (sql) =>
        sql.includes("SELECT id, type, prompt, options, answer, rubric, explanation FROM quiz_questions")
          ? {
              rows: [
                {
                  id: QUESTION_ID,
                  type: "essay",
                  prompt: "سؤال",
                  options: null,
                  answer: null,
                  rubric: "معیار",
                  explanation: null,
                },
              ],
            }
          : undefined,
    );
    const tooManyApp = await makeTestApp({ db: tooManyDb });
    const tooMany = await tooManyApp.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/answers`,
      headers: bearer(tooManyApp),
      payload: {
        attemptId: ATTEMPT_ID,
        answers: [
          { questionId: QUESTION_ID, text: "الف" },
          { questionId: "11111111-1111-4111-8111-111111111111", text: "ب" },
        ],
      },
    });
    expect(tooMany.statusCode).toBe(422);
    expect(tooManyDb.queries.some((query) => query.sql.includes("UPDATE quiz_attempts"))).toBe(false);
    await tooManyApp.close();
  });

  it("رگرسیون: اگر تصاحب اتمیک تلاش شکست بخورد نمره‌دهی و فراخوانی مدل انجام نمی‌شود", async () => {
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield "{}";
        },
      },
    });
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM quiz_attempts WHERE id = $1")
          ? {
              rows: [
                { id: ATTEMPT_ID, quiz_id: QUIZ_ID, user_id: USER_ID, finished_at: null },
              ],
            }
          : undefined,
      (sql) => (sql.includes("SELECT topic_id FROM quizzes") ? { rows: [{ topic_id: null }] } : undefined),
      (sql) =>
        sql.includes("SELECT id, type, prompt, options, answer, rubric, explanation FROM quiz_questions")
          ? {
              rows: [
                {
                  id: QUESTION_ID,
                  type: "essay",
                  prompt: "سؤال",
                  options: null,
                  answer: null,
                  rubric: "معیار",
                  explanation: null,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("UPDATE quiz_attempts SET finished_at = now() WHERE id = $1 AND finished_at IS NULL")
          ? { rows: [], rowCount: 0 }
          : undefined,
    );
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/answers`,
      headers: bearer(app),
      payload: { attemptId: ATTEMPT_ID, answers: [{ questionId: QUESTION_ID, text: "پاسخ" }] },
    });
    expect(response.statusCode).toBe(409);
    expect(calls).toBe(0);
    await app.close();
  });

  it("تلاش تکراری ۴۰۹ می‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM quiz_attempts WHERE id = $1")
          ? {
              rows: [
                {
                  id: ATTEMPT_ID,
                  quiz_id: QUIZ_ID,
                  user_id: USER_ID,
                  finished_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/answers`,
      headers: bearer(app),
      payload: { attemptId: ATTEMPT_ID, answers: [{ questionId: QUESTION_ID, choice: 0 }] },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("اگر رزرو اتمیک سهمیه در مسابقه پر باشد، مدل فراخوانی نمی‌شود", async () => {
    // چک سریع اولیه خالی است، ولی درست پیش از تولید (داخل قفل مشورتی) رزرو
    // هم‌زمان دیگری سقف را پر کرده؛ درخواست دوم نباید مدل را صدا بزند.
    let quotaChecks = 0;
    const db = fakeDb(
      usersHandler,
      (sql) => {
        if (!sql.includes("FROM subscriptions")) return undefined;
        quotaChecks += 1;
        return {
          rows: [
            {
              subscription_limit: null,
              free_limit: "3",
              used_today: quotaChecks === 1 ? 0 : 3,
            },
          ],
        };
      },
      (sql) => (sql.includes("retry_after_seconds") ? { rows: [{ retry_after_seconds: 3600 }] } : undefined),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [{ content: "جمع دو عدد" }] } : undefined),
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
      url: "/v1/quizzes",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID], count: 3 },
    });
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBe("3600");
    expect(response.payload).toContain("سقف کوییز امروز شما پر شده است");
    expect(calls).toBe(0);
    expect(quotaChecks).toBe(2);
    expect(db.queries.some((query) => query.sql.includes("pg_advisory_xact_lock"))).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO ai_quota_reservations"))).toBe(false);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO quizzes"))).toBe(false);
    await app.close();
  });
});
