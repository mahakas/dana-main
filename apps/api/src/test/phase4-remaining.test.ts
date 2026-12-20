import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  EXAM_PREP_ID,
  MATERIAL_ID,
  MOCK_ATTEMPT_ID,
  MOCK_EXAM_ID,
  ORAL_EXAM_ID,
  TOPIC_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  userRow,
  type FakeHandler,
} from "./helpers.js";

/**
 * تست‌های باقی‌مانده فاز ۴: اشتراک برنامه با لینک، امتحان آزمایشی زمان‌دار و
 * امتحان شفاهی. همه رفتارها با دیتابیس ساختگی و ارائه‌دهنده چت ساختگی سنجیده می‌شوند.
 */

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const settingHandler =
  (key: string, value: boolean): FakeHandler =>
  (sql, params) =>
    sql.includes("FROM app_settings") && params[0] === key
      ? { rows: [{ value, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
      : undefined;

function futureExamDate(): string {
  return new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
}

function prepRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: EXAM_PREP_ID,
    user_id: USER_ID,
    title: "برنامه ریاضی",
    subject_id: null,
    exam_date: futureExamDate(),
    share_token: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function topicRow(id: string, title: string, order: number): Record<string, unknown> {
  return {
    id,
    exam_prep_id: EXAM_PREP_ID,
    title,
    summary: "خلاصه موضوع",
    weight: 3,
    est_minutes: 30,
    order_idx: order,
    mastery: "new",
    mastery_score: 0,
    study_date: futureExamDate(),
  };
}

const SECOND_TOPIC_ID = "dddddddd-dddd-4ddd-8ddd-ddddddddddde";

describe("اشتراک برنامه با لینک", () => {
  it("توکن خام فقط در پاسخ ساخت برمی‌گردد و در دیتابیس هش آن ذخیره می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM exam_preps WHERE id = $1") ? { rows: [prepRow()] } : undefined,
      (sql) => (sql.includes("UPDATE exam_preps SET share_token = $2") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/exam-preps/${EXAM_PREP_ID}/share`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { shareToken: string; sharePath: string; shared: boolean };
    expect(body.shareToken).toHaveLength(43);
    expect(body.sharePath).toBe(`/shared/exam-prep/${body.shareToken}`);

    const update = db.queries.find((query) => query.sql.includes("UPDATE exam_preps SET share_token = $2"));
    expect(update).toBeDefined();
    const storedHash = String(update?.params[1]);
    expect(storedHash).not.toBe(body.shareToken);
    expect(storedHash).toBe(createHash("sha256").update(body.shareToken, "utf8").digest("hex"));
    await app.close();
  });

  it("نمای عمومی لینک اشتراک فقط‌خواندنی و بدون شناسه کاربر/مواد است", async () => {
    const token = "A".repeat(43);
    const hash = createHash("sha256").update(token, "utf8").digest("hex");
    const db = fakeDb(
      (sql, params) =>
        sql.includes("SELECT * FROM exam_preps WHERE share_token = $1") && params[0] === hash
          ? { rows: [prepRow({ share_token: hash })] }
          : undefined,
      (sql) =>
        sql.includes("SELECT * FROM exam_topics WHERE exam_prep_id = $1")
          ? { rows: [topicRow(TOPIC_ID, "کسرها", 0)] }
          : undefined,
      (sql) =>
        sql.includes("SELECT material_id FROM exam_materials") ? { rows: [{ material_id: MATERIAL_ID }] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: `/v1/exam-preps/shared/${token}` });
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(body.shared).toBe(true);
    expect((body.topics as Array<Record<string, unknown>>)[0]?.title).toBe("کسرها");
    expect(body.materialIds).toBeUndefined();
    expect(body.userId).toBeUndefined();
    expect(body.user_id).toBeUndefined();
    await app.close();
  });

  it("لینک باطل‌شده و توکن بدقالب هر دو ۴۰۴ فارسی می‌دهد", async () => {
    const token = "B".repeat(43);
    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT * FROM exam_preps WHERE share_token = $1") ? { rows: [] } : undefined,
    );
    const app = await makeTestApp({ db });
    const revoked = await app.inject({ method: "GET", url: `/v1/exam-preps/shared/${token}` });
    expect(revoked.statusCode).toBe(404);
    const malformed = await app.inject({ method: "GET", url: "/v1/exam-preps/shared/abc" });
    expect(malformed.statusCode).toBe(404);
    await app.close();
  });

  it("با خاموش‌بودن اشتراک‌گذاری، ساخت لینک تازه بسته می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      settingHandler("exam_prep_sharing_enabled", false),
      (sql) =>
        sql.includes("SELECT * FROM exam_preps WHERE id = $1") ? { rows: [prepRow()] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/exam-preps/${EXAM_PREP_ID}/share`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(503);
    expect(db.queries.some((query) => query.sql.includes("SET share_token = $2"))).toBe(false);
    await app.close();
  });
});

// ===== امتحان آزمایشی =====

const Q1 = "11111111-2222-4333-8444-555555555501";
const Q2 = "11111111-2222-4333-8444-555555555502";
const Q3 = "11111111-2222-4333-8444-555555555503";
const Q4 = "11111111-2222-4333-8444-555555555504";
const Q5 = "11111111-2222-4333-8444-555555555505";

function storedMockQuestions() {
  return [
    { id: Q1, type: "single", prompt: "یک دوم یعنی؟", choices: ["نصف", "ربع"], correctIndex: 0, explanation: "نصف", topicId: TOPIC_ID, topicLabel: "کسرها" },
    { id: Q2, type: "single", prompt: "سه‌چهارم یعنی؟", choices: ["نصف", "سه قسمت از چهار"], correctIndex: 1, explanation: "سه قسمت", topicId: TOPIC_ID, topicLabel: "کسرها" },
    { id: Q3, type: "short", prompt: "شکل سه‌ضلعی نامش؟", choices: [], answers: ["مثلث"], explanation: "مثلث", topicId: SECOND_TOPIC_ID, topicLabel: "هندسه" },
    { id: Q4, type: "multi", prompt: "کدام درست‌اند؟", choices: ["الف", "ب", "ج"], correctIndices: [0, 2], explanation: "الف و ج", topicId: SECOND_TOPIC_ID, topicLabel: "هندسه" },
    { id: Q5, type: "single", prompt: "پرسش عمومی؟", choices: ["الف", "ب"], correctIndex: 0, explanation: "الف", topicId: null, topicLabel: "موضوع ناشناس" },
  ];
}

function mockExamRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: MOCK_EXAM_ID,
    user_id: USER_ID,
    exam_prep_id: EXAM_PREP_ID,
    title: "آزمون آزمایشی: برنامه ریاضی",
    exam_slug: `exam-prep-${EXAM_PREP_ID}`,
    duration_min: 30,
    status: "in_progress",
    questions: storedMockQuestions(),
    created_at: "2026-01-01T00:00:00.000Z",
    submitted_at: null,
    ...overrides,
  };
}

function jsonChat(payload: unknown, seen?: { maxTokens?: number }): { chat: (messages: unknown, opts?: { maxTokens?: number }) => AsyncGenerator<string> } {
  return {
    chat: async function* (_messages: unknown, opts?: { maxTokens?: number }) {
      if (seen) seen.maxTokens = opts?.maxTokens;
      yield JSON.stringify(payload);
    },
  };
}

describe("امتحان آزمایشی", () => {
  it("از برنامه سؤال می‌سازد، موضوع هر سؤال را نگاشت می‌کند و کلید را در پاسخ نمی‌دهد", async () => {
    let storedJson = "";
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("mockExamsPerMonth")
          ? { rows: [{ subscription_limit: null, free_limit: "1", used_today: 0 }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT id, title FROM exam_preps") ? { rows: [{ id: EXAM_PREP_ID, title: "برنامه ریاضی" }] } : undefined,
      (sql) =>
        sql.includes("SELECT id, title, summary FROM exam_topics")
          ? { rows: [topicRow(TOPIC_ID, "کسرها", 0), topicRow(SECOND_TOPIC_ID, "هندسه", 1)] }
          : undefined,
      (sql) =>
        sql.includes("SELECT material_id FROM exam_materials") ? { rows: [{ material_id: MATERIAL_ID }] } : undefined,
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) =>
        sql.includes("FROM material_chunks") ? { rows: [{ content: "کسر یعنی قسمت‌هایی از یک واحد؛ مثلث شکلی سه‌ضلعی است." }] } : undefined,
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
      (sql, params) => {
        if (!sql.includes("INSERT INTO mock_exams")) return undefined;
        storedJson = String(params[5]);
        return { rows: [mockExamRow({ questions: storedJson })] };
      },
    );
    const seen: { maxTokens?: number } = {};
    const providers = fakeProviders({
      chat: jsonChat(
        {
          questions: [
            { type: "single", prompt: "کدام کسر بزرگ‌تر است؟", choices: ["یک دوم", "یک چهارم"], correctIndex: 0, explanation: "نصف بزرگ‌تر است", difficulty: 2, topicTitle: "کسرها" },
            { type: "essay", prompt: "تشریحی نباید بیاید", rubric: "معیار (۱۰)", difficulty: 3, topicTitle: "کسرها" },
            { type: "short", prompt: "نام شکل سه‌ضلعی؟", answers: ["مثلث"], explanation: "مثلث", difficulty: 1, topicTitle: "هندسه" },
            { type: "single", prompt: "پرسش موضوع دیگر؟", choices: ["الف", "ب"], correctIndex: 1, difficulty: 2, topicTitle: "موضوع ناشناس" },
            { type: "multi", prompt: "کدام درست‌اند؟", choices: ["الف", "ب"], correctIndices: [0], difficulty: 2, topicTitle: "کسر ها — خلاصه کامل کسرها" },
          ],
        },
        seen,
      ),
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/mock-exams",
      headers: bearer(app),
      payload: { examPrepId: EXAM_PREP_ID, count: 10 },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { questionCount: number; durationMin: number; questions: Array<Record<string, unknown>> };
    expect(body.questionCount).toBe(4); // essay حذف شد
    expect(body.durationMin).toBe(30);
    expect(JSON.stringify(body)).not.toContain("correctIndex");
    expect(seen.maxTokens).toBe(4000);

    const stored = JSON.parse(storedJson) as Array<Record<string, unknown>>;
    expect(stored[0]?.topicId).toBe(TOPIC_ID);
    expect(stored[1]?.topicId).toBe(SECOND_TOPIC_ID);
    expect(stored[2]?.topicId).toBeNull();
    expect(stored[2]?.topicLabel).toBe("موضوع ناشناس");
    // «عنوان — خلاصه» مدل با پیشوند عنوان موضوع نگاشت می‌شود و برچسب، عنوان رسمی برنامه است.
    expect(stored[3]?.topicId).toBe(TOPIC_ID);
    expect(stored[3]?.topicLabel).toBe("کسرها");
    await app.close();
  });

  it("شروع امتحان کلید تصحیح را نمی‌دهد و مهلت را از شروع تلاش می‌دهد", async () => {
    const startedAt = new Date().toISOString();
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("SELECT * FROM mock_exams WHERE id = $1") ? { rows: [mockExamRow()] } : undefined),
      (sql) =>
        sql.includes("finished_at IS NULL")
          ? {
              rows: [
                {
                  id: MOCK_ATTEMPT_ID,
                  mock_exam_id: MOCK_EXAM_ID,
                  user_id: USER_ID,
                  started_at: startedAt,
                  finished_at: null,
                  score: null,
                  report: null,
                  answers: [],
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/mock-exams/${MOCK_EXAM_ID}/start`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { attemptId: string; durationMin: number; questions: unknown[] };
    expect(body.attemptId).toBe(MOCK_ATTEMPT_ID);
    expect(JSON.stringify(body)).not.toContain("correctIndex");
    expect(JSON.stringify(body)).not.toContain("answers");
    await app.close();
  });

  it("ثبت پاسخ: نمره کل، تفکیک موضوعی و ضعف‌ها را قطعی حساب می‌کند", async () => {
    const startedAt = new Date(Date.now() - 60000).toISOString();
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("SELECT * FROM mock_exams WHERE id = $1") ? { rows: [mockExamRow()] } : undefined),
      (sql) =>
        sql.includes("FROM mock_attempts WHERE id = $1")
          ? {
              rows: [
                {
                  id: MOCK_ATTEMPT_ID,
                  mock_exam_id: MOCK_EXAM_ID,
                  user_id: USER_ID,
                  started_at: startedAt,
                  finished_at: null,
                  score: null,
                  report: null,
                  answers: [],
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("UPDATE mock_attempts SET") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("UPDATE mock_exams SET") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/mock-exams/${MOCK_EXAM_ID}/attempts/${MOCK_ATTEMPT_ID}/submit`,
      headers: bearer(app),
      payload: {
        answers: [
          { questionId: Q1, choice: 0 }, // درست
          { questionId: Q2, choice: 0 }, // غلط (درست ۱)
          { questionId: Q3, text: "مثلث" }, // درست
          { questionId: Q4, choices: [2, 0] }, // درست (مجموعه)
          // Q5 بی‌پاسخ = غلط
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      score: number;
      correct: number;
      total: number;
      timedOut: boolean;
      sections: Array<{ topicLabel: string; correct: number; total: number; percent: number }>;
      weaknesses: string[];
      explanations: unknown[];
    };
    expect(body.correct).toBe(3);
    expect(body.total).toBe(5);
    expect(body.score).toBe(60);
    expect(body.timedOut).toBe(false);
    expect(body.explanations).toHaveLength(5);
    const byLabel = new Map(body.sections.map((section) => [section.topicLabel, section]));
    expect(byLabel.get("کسرها")).toMatchObject({ correct: 1, total: 2, percent: 50 });
    expect(byLabel.get("هندسه")).toMatchObject({ correct: 2, total: 2, percent: 100 });
    expect(byLabel.get("موضوع ناشناس")).toMatchObject({ correct: 0, total: 1, percent: 0 });
    expect(body.weaknesses[0]).toBe("موضوع ناشناس");
    await app.close();
  });

  it("پاسخ بعد از مهلت امتحان (با مهلت شبکه) ثبت نمی‌شود", async () => {
    const startedAt = new Date(Date.now() - 60 * 60000).toISOString(); // مدت ۳۰ دقیقه، یک ساعت گذشته
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("SELECT * FROM mock_exams WHERE id = $1") ? { rows: [mockExamRow()] } : undefined),
      (sql) =>
        sql.includes("FROM mock_attempts WHERE id = $1")
          ? {
              rows: [
                {
                  id: MOCK_ATTEMPT_ID,
                  mock_exam_id: MOCK_EXAM_ID,
                  user_id: USER_ID,
                  started_at: startedAt,
                  finished_at: null,
                  score: null,
                  report: null,
                  answers: [],
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/mock-exams/${MOCK_EXAM_ID}/attempts/${MOCK_ATTEMPT_ID}/submit`,
      headers: bearer(app),
      payload: { answers: [{ questionId: Q1, choice: 0 }] },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("UPDATE mock_attempts SET"))).toBe(false);
    await app.close();
  });

  it("با پرشدن سقف ماهانه پلن، امتحان تازه بدون فراخوانی مدل رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("mockExamsPerMonth")
          ? { rows: [{ subscription_limit: null, free_limit: "1", used_today: 1 }] }
          : undefined,
    );
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield "{}";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/mock-exams",
      headers: bearer(app),
      payload: { examPrepId: EXAM_PREP_ID },
    });
    expect(response.statusCode).toBe(429);
    expect(calls).toBe(0);
    await app.close();
  });

  it("با خاموش‌بودن امتحان آزمایشی، ساخت تازه بسته می‌شود", async () => {
    const db = fakeDb(usersHandler, settingHandler("mock_exam_enabled", false));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/mock-exams",
      headers: bearer(app),
      payload: { examPrepId: EXAM_PREP_ID },
    });
    expect(response.statusCode).toBe(503);
    await app.close();
  });
});

// ===== امتحان شفاهی =====

function oralRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ORAL_EXAM_ID,
    user_id: USER_ID,
    topic_id: TOPIC_ID,
    question: "عدد صحیح چیست؟ توضیح بده.",
    rubric: "تعریف (۴۰)؛ مثال (۳۰)؛ جمع‌بندی (۳۰)",
    status: "awaiting_answer",
    transcript: null,
    score: null,
    feedback: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("امتحان شفاهی", () => {
  it("سؤال و rubric را سرور می‌سازد و ذخیره می‌کند تا به متن کاربر اعتماد نشود", async () => {
    let insertParams: unknown[] = [];
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM exam_topics t")
          ? { rows: [{ id: TOPIC_ID, title: "اعداد صحیح", summary: "خلاصه", prep_id: EXAM_PREP_ID }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT material_id FROM exam_materials") ? { rows: [{ material_id: MATERIAL_ID }] } : undefined,
      (sql) =>
        sql.includes("FROM material_chunks") ? { rows: [{ content: "عدد صحیح مجموعه اعداد مثبت و منفی و صفر است." }] } : undefined,
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
      (sql, params) => {
        if (!sql.includes("INSERT INTO oral_exams")) return undefined;
        insertParams = params;
        return { rows: [oralRow({ question: params[2] as string, rubric: params[3] as string })] };
      },
    );
    const providers = fakeProviders({
      chat: jsonChat({
        question: "عدد صحیح چیست؟ با مثال توضیح بده.",
        rubric: "تعریف (۴۰)؛ مثال (۳۰)؛ جمع‌بندی (۳۰)",
        expectedPoints: ["عددهای مثبت و منفی و صفر"],
      }),
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/oral-exams/question",
      headers: bearer(app),
      payload: { topicId: TOPIC_ID },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { question: string; rubric: string; expectedPoints?: string[] };
    expect(body.question).toContain("عدد صحیح");
    expect(body.expectedPoints).toEqual(["عددهای مثبت و منفی و صفر"]);
    expect(String(insertParams[3])).toContain("۴۰");
    await app.close();
  });

  it("پاسخ شفاهی با rubric ذخیره‌شده نمره و بازخورد می‌گیرد", async () => {
    const transcript = "عدد صحیح یعنی عددهای مثبت و منفی و صفر؛ مثل منفی سه.";
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("SELECT * FROM oral_exams WHERE id = $1") ? { rows: [oralRow()] } : undefined),
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
      (sql, params) =>
        sql.includes("UPDATE oral_exams")
          ? {
              rows: [
                oralRow({
                  status: "graded",
                  transcript: params[1] as string,
                  score: params[2] as number,
                  feedback: params[3] as string,
                }),
              ],
            }
          : undefined,
    );
    const providers = fakeProviders({
      chat: jsonChat({
        score: 73,
        strengths: ["تعریف درست بود"],
        gaps: ["جمع‌بندی نداشت"],
        suggestedAnswer: "عدد صحیح یعنی ...",
        feedback: "آفرین؛ دفعه بعد جمع‌بندی هم بگو.",
      }),
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/oral-exams/${ORAL_EXAM_ID}/answer`,
      headers: bearer(app),
      payload: { transcript },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      score: number;
      status: string;
      feedback: { strengths: string[]; gaps: string[] } | null;
    };
    expect(body.score).toBe(73);
    expect(body.status).toBe("graded");
    expect(body.feedback?.strengths).toEqual(["تعریف درست بود"]);
    expect(body.feedback?.gaps).toEqual(["جمع‌بندی نداشت"]);
    await app.close();
  });

  it("با خاموش‌بودن امتحان شفاهی، سؤال تازه صادر نمی‌شود", async () => {
    const db = fakeDb(usersHandler, settingHandler("oral_exam_enabled", false));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/oral-exams/question",
      headers: bearer(app),
      payload: { topicId: TOPIC_ID },
    });
    expect(response.statusCode).toBe(503);
    await app.close();
  });
});
