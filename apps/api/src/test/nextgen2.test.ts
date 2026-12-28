import { describe, expect, it } from "vitest";
import {
  ATTEMPT_ID,
  EXAM_PREP_ID,
  MATERIAL_ID,
  QUIZ_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  userRow,
} from "./helpers.js";

const DIAGNOSTIC_ID = "abababab-abab-4bab-8bab-abababababab";
const WRITING_ID = "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd";
const ESSAY_QUESTION_ID = "99999999-9999-4999-8999-999999999999";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const settingsHandler = (sql: string, params: unknown[]) => {
  if (!sql.includes("FROM app_settings")) return undefined;
  const key = String(params[0] ?? "");
  if (key === "quiz_staged_feedback_max_tokens") {
    return { rows: [{ value: 700, updated_by: null, updated_at: "2026-12-28T10:00:00.000Z" }] };
  }
  if (key === "diagnostic_max_tokens") {
    return { rows: [{ value: 2500, updated_by: null, updated_at: "2026-12-28T10:00:00.000Z" }] };
  }
  if (key === "writing_max_tokens") {
    return { rows: [{ value: 1200, updated_by: null, updated_at: "2026-12-28T10:00:00.000Z" }] };
  }
  if (key === "ai_response_cache_enabled") return { rows: [{ value: false }] };
  return { rows: [{ value: true, updated_by: null, updated_at: "2026-12-28T10:00:00.000Z" }] };
};

const DIAGNOSTIC_ROW = {
  id: DIAGNOSTIC_ID,
  user_id: USER_ID,
  quiz_id: QUIZ_ID,
  material_ids: [MATERIAL_ID],
  exam_date: null,
  status: "in_progress",
  score: null,
  weak_topics: [],
  suggested_plan_id: null,
  created_at: "2026-12-28T10:00:00.000Z",
  completed_at: null,
};

describe("ارزیابی تشخیصی کوتاه (DANA-DIAG-31)", () => {
  it("از مواد آماده کوییز تشخیصی می‌سازد و رکورد ارزیابی را ثبت می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler,
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [{ content: "متن درس نمونه" }] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO quizzes")
          ? { rows: [{ id: QUIZ_ID }], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("INSERT INTO quiz_questions") ? { rows: [], rowCount: 1 } : undefined),
      (sql) =>
        sql.includes("INSERT INTO diagnostic_assessments") ? { rows: [DIAGNOSTIC_ROW] } : undefined,
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield JSON.stringify({
            questions: [
              {
                type: "single",
                prompt: "۲+۲ چند است؟",
                choices: ["۳", "۴"],
                correctIndex: 1,
                explanation: "چهار است.",
                difficulty: 1,
              },
              {
                type: "short",
                prompt: "پایتخت ایران؟",
                answers: ["تهران"],
                explanation: "تهران پایتخت است.",
                difficulty: 1,
              },
            ],
          });
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/diagnostics",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      id: DIAGNOSTIC_ID,
      quizId: QUIZ_ID,
      questionCount: 2,
      examDate: null,
    });
    const quizInsert = db.queries.find((query) => query.sql.includes("INSERT INTO quizzes"));
    expect(quizInsert?.params).toEqual([USER_ID, "ارزیابی تشخیصی"]);
    expect(quizInsert?.sql).toContain("'diagnostic'");
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO quiz_questions"))).toBe(true);
    await app.close();
  });

  it("ورودی ارزیابی اعتبارسنجی دارد و تاریخ گذشته رد می‌شود", async () => {
    const db = fakeDb(usersHandler, settingsHandler);
    const app = await makeTestApp({ db });
    const empty = await app.inject({
      method: "POST",
      url: "/v1/diagnostics",
      headers: bearer(app),
      payload: { materialIds: [] },
    });
    expect(empty.statusCode).toBe(422);
    const past = await app.inject({
      method: "POST",
      url: "/v1/diagnostics",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID], examDate: "2020-01-01" },
    });
    expect(past.statusCode).toBe(422);
    await app.close();
  });

  it("ساخت برنامهٔ پیشنهادی پیش از پاسخ‌دادن رد می‌شود و پس از تکمیل برنامه را برمی‌گرداند", async () => {
    const incompleteDb = fakeDb(
      usersHandler,
      settingsHandler,
      (sql) =>
        sql.includes("FROM diagnostic_assessments") ? { rows: [DIAGNOSTIC_ROW] } : undefined,
    );
    const incompleteApp = await makeTestApp({ db: incompleteDb });
    const incomplete = await incompleteApp.inject({
      method: "POST",
      url: `/v1/diagnostics/${DIAGNOSTIC_ID}/plan`,
      headers: bearer(incompleteApp),
      payload: {},
    });
    expect(incomplete.statusCode).toBe(422);
    await incompleteApp.close();

    const doneDb = fakeDb(
      usersHandler,
      settingsHandler,
      (sql) =>
        sql.includes("FROM diagnostic_assessments")
          ? {
              rows: [
                {
                  ...DIAGNOSTIC_ROW,
                  status: "completed",
                  score: 40,
                  weak_topics: [{ title: "کسرها", summary: "جمع کسرها", weight: 4 }],
                  suggested_plan_id: EXAM_PREP_ID,
                },
              ],
            }
          : undefined,
    );
    const doneApp = await makeTestApp({ db: doneDb });
    const done = await doneApp.inject({
      method: "POST",
      url: `/v1/diagnostics/${DIAGNOSTIC_ID}/plan`,
      headers: bearer(doneApp),
      payload: {},
    });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toEqual({ planId: EXAM_PREP_ID, examDate: null });
    await doneApp.close();
  });
});

describe("بازخورد مرحله‌ای پاسخ تشریحی (DANA-STAGED-32)", () => {
  const questionHandler = (type: string) => (sql: string) =>
    sql.includes("SELECT id, type, prompt, options, answer, rubric FROM quiz_questions")
      ? {
          rows: [
            {
              id: ESSAY_QUESTION_ID,
              type,
              prompt: "توضیح بده چرا آسمان آبی است.",
              options: null,
              answer: { rubric: "توضیح علمی (۱۰ نمره)" },
              rubric: "توضیح علمی (۱۰ نمره)",
              explanation: null,
            },
          ],
        }
      : undefined;

  const quizOwnedHandler = (sql: string) =>
    sql.includes("SELECT id FROM quizzes WHERE id = $1 AND user_id = $2")
      ? { rows: [{ id: QUIZ_ID }] }
      : undefined;

  it("برای سؤال تشریحی راهنمای قدم بعدی را بدون نمره برمی‌گرداند", async () => {
    const db = fakeDb(usersHandler, settingsHandler, quizOwnedHandler, questionHandler("essay"));
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield JSON.stringify({
            hint: "به دلیل پراکندگی نور اشاره کن.",
            nextSteps: ["نور خورشید را نام ببر", "پراکندگی در جو را توضیح بده"],
          });
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/hint`,
      headers: bearer(app),
      payload: { questionId: ESSAY_QUESTION_ID, text: "چون آسمان قشنگ است." },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      questionId: ESSAY_QUESTION_ID,
      hint: "به دلیل پراکندگی نور اشاره کن.",
      nextSteps: ["نور خورشید را نام ببر", "پراکندگی در جو را توضیح بده"],
    });
    await app.close();
  });

  it("راهنما فقط برای سؤال تشریحی است و متن خالی رد می‌شود", async () => {
    const db = fakeDb(usersHandler, settingsHandler, quizOwnedHandler, questionHandler("single"));
    const app = await makeTestApp({ db });
    const wrongType = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/hint`,
      headers: bearer(app),
      payload: { questionId: ESSAY_QUESTION_ID, text: "یک پاسخ" },
    });
    expect(wrongType.statusCode).toBe(422);
    const empty = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/hint`,
      headers: bearer(app),
      payload: { questionId: ESSAY_QUESTION_ID, text: "   " },
    });
    expect(empty.statusCode).toBe(422);
    await app.close();
  });
});

describe("تمرین نوشتار فارسی (DANA-WRITING-33)", () => {
  it("نوشته را ارزیابی می‌کند و فقط برای همان کاربر ذخیره می‌کند", async () => {
    const stored = {
      id: WRITING_ID,
      user_id: USER_ID,
      material_id: null,
      topic: "پاییز",
      text: "پاییز فصل زیبایی است و برگ‌ها زرد می‌شوند.",
      word_count: 9,
      score: 80,
      feedback: "تصویرسازی خوبی داشتی؛ نشانه‌گذاری را بهتر کن.",
      per_criterion: [{ criterion: "رعایت موضوع", max: 3, given: 2.5, why: "مرتبط بود." }],
      created_at: "2026-12-28T10:00:00.000Z",
    };
    const db = fakeDb(
      usersHandler,
      settingsHandler,
      (sql) =>
        sql.includes("INSERT INTO writing_submissions") ? { rows: [stored], rowCount: 1 } : undefined,
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield JSON.stringify({
            score: 8,
            perCriterion: [{ criterion: "رعایت موضوع", max: 3, given: 2.5, why: "مرتبط بود." }],
            feedback: "تصویرسازی خوبی داشتی؛ نشانه‌گذاری را بهتر کن.",
          });
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/writing/submissions",
      headers: bearer(app),
      payload: { topic: "پاییز", text: "پاییز فصل زیبایی است و برگ‌ها زرد می‌شوند." },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { id: string; score: number; wordCount: number; feedback: string };
    expect(body.id).toBe(WRITING_ID);
    expect(body.score).toBe(80);
    expect(body.wordCount).toBe(9);
    expect(body.feedback).toContain("تصویرسازی");
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO writing_submissions"));
    expect(insert?.params?.[0]).toBe(USER_ID);
    await app.close();
  });

  it("نوشتهٔ کوتاه و ورودی نامعتبر رد می‌شود و فهرست فقط نوشته‌های کاربر را می‌آورد", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler,
      (sql) =>
        sql.includes("SELECT * FROM writing_submissions WHERE user_id = $1")
          ? {
              rows: [
                {
                  id: WRITING_ID,
                  user_id: USER_ID,
                  material_id: null,
                  topic: "پاییز",
                  text: "متن نمونه",
                  word_count: 2,
                  score: 60,
                  feedback: "خوب",
                  per_criterion: [],
                  created_at: "2026-12-28T10:00:00.000Z",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const tooShort = await app.inject({
      method: "POST",
      url: "/v1/writing/submissions",
      headers: bearer(app),
      payload: { topic: "پاییز", text: "کوتاه" },
    });
    expect(tooShort.statusCode).toBe(422);
    const list = await app.inject({
      method: "GET",
      url: "/v1/writing/submissions?limit=5",
      headers: bearer(app),
    });
    expect(list.statusCode).toBe(200);
    const body = list.json() as { items: Array<{ id: string; score: number }> };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.id).toBe(WRITING_ID);
    const select = db.queries.find((query) => query.sql.includes("SELECT * FROM writing_submissions"));
    expect(select?.params).toEqual([USER_ID, 5]);
    await app.close();
  });
});
