import { describe, expect, it } from "vitest";
import { OTHER_USER_ID, USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const BLUEPRINT_ID = "1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a";
const ATTEMPT_ID = "2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b";
const Q1 = "3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c";
const Q2 = "4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminMemberHandler = (sql: string) =>
  sql.includes("FROM admin_members") ? { rows: [{ role: "owner" }] } : undefined;

const noAdminHandler = (sql: string) => (sql.includes("FROM admin_members") ? { rows: [] } : undefined);

function snapshot() {
  return [
    {
      id: Q1,
      prompt: "حاصل ۲+۲ چند است؟",
      options: ["۳", "۴", "۵", "۶"],
      correctIndex: 1,
      explanation: null,
      sectionKey: "general",
      subjectId: "math",
      topicId: "algebra",
      difficulty: "easy",
      scoreMax: 1,
    },
    {
      id: Q2,
      prompt: "حاصل ۳×۳ چند است؟",
      options: ["۶", "۷", "۸", "۹"],
      correctIndex: 3,
      explanation: null,
      sectionKey: "general",
      subjectId: "math",
      topicId: "algebra",
      difficulty: "easy",
      scoreMax: 1,
    },
  ];
}

function attemptRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ATTEMPT_ID,
    user_id: USER_ID,
    blueprint_id: BLUEPRINT_ID,
    blueprint_version: 1,
    status: "in_progress",
    started_at: "2026-01-01T00:00:00.000Z",
    ends_at: new Date(Date.now() + 3_600_000).toISOString(),
    last_saved_at: "2026-01-01T00:00:00.000Z",
    autosave_seq: 0,
    submitted_at: null,
    graded_at: null,
    attempts_count: 1,
    draft_answers: [],
    question_snapshot: snapshot(),
    score: null,
    raw_score: null,
    max_raw_score: null,
    result: null,
    scoring_policy: "raw-v1",
    ...overrides,
  };
}

function blueprintRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: BLUEPRINT_ID,
    slug: "konkur-riazi-1404",
    title_fa: "کنکور ریاضی ۱۴۰۴",
    title_en: "Math Konkur 1404",
    exam_group: "riazi",
    version: 1,
    status: "published",
    duration_min: 60,
    total_questions: 2,
    rules: {},
    sections: [{ key: "general", titleFa: "عمومی", questionCount: 2, minutes: 60 }],
    scoring_policy: "raw-v1",
    question_snapshot: publishedDocument(),
    published_at: "2026-01-01T00:00:00.000Z",
    retired_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/** سند Snapshot منتشرشده، همان ساختاری که انتشار روی Blueprint می‌نویسد. */
function publishedDocument(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: 1,
    blueprint_id: BLUEPRINT_ID,
    blueprint_slug: "konkur-riazi-1404",
    blueprint_version: 1,
    published_at: "2026-01-01T00:00:00.000Z",
    total_questions: 2,
    duration_min: 60,
    scoring_policy: "raw-v1",
    items: [{ subjectId: "math", officialExamId: null, questionCount: 2, sectionKey: "general" }],
    questions: snapshot(),
    ...overrides,
  };
}

/** یک ردیف سؤال بانک رسمی؛ `answer.correct` کلید تصحیح است. */
function questionRow(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    prompt: `سؤال ${id.slice(0, 4)}`,
    options: ["الف", "ب", "ج", "د"],
    answer: { correct: 1 },
    explanation: null,
    difficulty: 2,
    ...overrides,
  };
}

const EXAM_ID = "5e5e5e5e-5e5e-4e5e-8e5e-5e5e5e5e5e5e";
const OTHER_EXAM_ID = "6f6f6f6f-6f6f-4f6f-8f6f-6f6f6f6f6f6f";

/**
 * پاسخ صریح فهرست دروس: درخواست slug شناخته‌شده یک ردیف دارد و slug ناشناخته
 * مجموعهٔ خالی برمی‌گرداند. برگرداندن `undefined` اینجا باعث می‌شد fakeDb
 * کوئری را «غیرمنتظره» بداند و خطای واقعی با ۵۰۰ پنهان شود.
 */
const subjectExists = (slug = "math", requested?: unknown) => ({
  rows: requested === slug ? [{ id: `subject-${slug}` }] : [],
});

/** آزمون رسمی فقط وقتی «موجود» است که شناسه‌اش جزو آزمون‌های شناخته‌شده باشد. */
const examExists = (knownExamId: string, requested?: unknown) => ({
  rows: requested === knownExamId ? [{ id: knownExamId }] : [],
});

/** پاسخ امن: کد ماشین‌خوان در `type` قرار می‌گیرد (RFC 7807). */
function problemCode(res: { json: () => { type?: string } }): string {
  return String(res.json().type ?? "").split("/").pop() ?? "";
}

const attemptLookup = (sql: string) =>
  sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2") ? { rows: [] } : undefined;

describe("کنکور — دسترسی و مالکیت", () => {
  it("دانش‌آموز غیرادمین به آمار ادمین کنکور دسترسی ندارد (۴۰۳)", async () => {
    const app = await makeTestApp({ db: fakeDb(usersHandler, noAdminHandler) });
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/konkur/stats",
      headers: bearer(app, OTHER_USER_ID),
    });
    expect(res.statusCode).toBe(403);
    await app.close();
  });

  it("بدون توکن پاسخ ۴۰۱ است", async () => {
    const app = await makeTestApp();
    const res = await app.inject({ method: "GET", url: "/v1/konkur/blueprints" });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("تلاش کاربر دیگر با ۴۰۴ پاسخ می‌گیرد نه ۴۰۳", async () => {
    const app = await makeTestApp({ db: fakeDb(usersHandler, attemptLookup) });
    const res = await app.inject({
      method: "GET",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}`,
      headers: bearer(app, OTHER_USER_ID),
    });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});

describe("کنکور — ذخیره خودکار و نمره‌دهی", () => {
  it("ذخیره با seq قدیمی‌تر نادیده گرفته می‌شود و روی پاسخ جدید نمی‌نویسد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2")
          ? { rows: [attemptRow({ autosave_seq: 5 })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/answers`,
      headers: bearer(app),
      payload: { seq: 3, answers: [{ questionId: Q1, selected: 1 }] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ saved: false, seq: 5, reason: "stale_seq" });
    expect(db.queries.some((query) => query.sql.includes("UPDATE konkur_attempts"))).toBe(false);
    await app.close();
  });

  it("ذخیره با seq تازه پاسخ‌ها را ادغام و نگه می‌دارد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2")
          ? {
              rows: [
                attemptRow({
                  autosave_seq: 2,
                  draft_answers: [{ questionId: Q1, selected: 1, savedAt: "2026-01-01T00:00:00.000Z" }],
                }),
              ],
            }
          : undefined,
      (sql) => (sql.includes("UPDATE konkur_attempts") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/answers`,
      headers: bearer(app),
      payload: { seq: 4, answers: [{ questionId: Q2, selected: 3 }] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ saved: true, seq: 4 });
    const update = db.queries.find((query) => query.sql.includes("UPDATE konkur_attempts"));
    const payload = JSON.parse(String(update?.params[1] ?? "[]")) as Array<{ questionId: string }>;
    expect(payload.map((entry) => entry.questionId).sort()).toEqual([Q1, Q2].sort());
    await app.close();
  });

  it("ذخیره خودکار پس از پایان وقت رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2")
          ? { rows: [attemptRow({ ends_at: new Date(Date.now() - 60_000).toISOString() })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/answers`,
      headers: bearer(app),
      payload: { seq: 1, answers: [{ questionId: Q1, selected: 1 }] },
    });
    expect(res.statusCode).toBe(409);
    await app.close();
  });

  it("نمره‌دهی قطعی است: دو جواب درست از دو سؤال یعنی ۱۰۰", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2") ? { rows: [attemptRow()] } : undefined,
      (sql) => (sql.includes("FROM konkur_blueprints WHERE id = $1") ? { rows: [{ rules: {} }] } : undefined),
      (sql) => (sql.includes("UPDATE konkur_attempts") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO konkur_answer_sheet_items") ? { rows: [], rowCount: 2 } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/submit`,
      headers: bearer(app),
      payload: {
        answers: [
          { questionId: Q1, selected: 1 },
          { questionId: Q2, selected: 3 },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.result.counts).toEqual({ correct: 2, wrong: 0, blank: 0 });
    expect(body.result.score).toBe(100);
    expect(body.result.rawScore).toBe(2);
    await app.close();
  });

  it("نمره‌دهی نزده و پاسخ غلط را جدا می‌شمارد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2") ? { rows: [attemptRow()] } : undefined,
      (sql) => (sql.includes("FROM konkur_blueprints WHERE id = $1") ? { rows: [{ rules: {} }] } : undefined),
      (sql) => (sql.includes("UPDATE konkur_attempts") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO konkur_answer_sheet_items") ? { rows: [], rowCount: 2 } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/submit`,
      headers: bearer(app),
      payload: { answers: [{ questionId: Q1, selected: 0 }] },
    });
    const body = res.json();
    expect(body.result.counts).toEqual({ correct: 0, wrong: 1, blank: 1 });
    expect(body.result.score).toBe(0);
    await app.close();
  });

  it("نمره منفی از قوانین blueprint اعمال می‌شود ولی نمره زیر صفر نمی‌رود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2") ? { rows: [attemptRow()] } : undefined,
      (sql) =>
        sql.includes("FROM konkur_blueprints WHERE id = $1")
          ? { rows: [{ rules: { negativeMarkPerWrong: 0.33 } }] }
          : undefined,
      (sql) => (sql.includes("UPDATE konkur_attempts") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO konkur_answer_sheet_items") ? { rows: [], rowCount: 2 } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/submit`,
      headers: bearer(app),
      payload: {
        answers: [
          { questionId: Q1, selected: 0 },
          { questionId: Q2, selected: 0 },
        ],
      },
    });
    const body = res.json();
    expect(body.result.counts).toEqual({ correct: 0, wrong: 2, blank: 0 });
    expect(body.result.rawScore).toBeLessThan(0);
    expect(body.result.score).toBeGreaterThanOrEqual(0);
    await app.close();
  });

  it("سؤال عمومی کلید تصحیح را برنمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2") ? { rows: [attemptRow()] } : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "GET",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}`,
      headers: bearer(app),
    });
    expect(res.statusCode).toBe(200);
    const text = JSON.stringify(res.json());
    expect(text).not.toContain("correctIndex");
    expect(text).not.toContain("explanation");
    await app.close();
  });

  it("تحویل دوباره همان نتیجه قبلی را برمی‌گرداند و دوباره نمره نمی‌دهد", async () => {
    const gradedResult = { score: 50, counts: { correct: 1, wrong: 0, blank: 1 } };
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2")
          ? { rows: [attemptRow({ status: "graded", result: gradedResult })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/submit`,
      headers: bearer(app),
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ alreadySubmitted: true, result: gradedResult });
    expect(db.queries.some((query) => query.sql.includes("UPDATE konkur_attempts"))).toBe(false);
    await app.close();
  });

  it("ثبت سیگنال ناهنجاری برای مالک همان تلاش پذیرفته می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE id = $1 AND user_id = $2") ? { rows: [attemptRow()] } : undefined,
      (sql) => (sql.includes("INSERT INTO konkur_anomaly_reports") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/konkur/attempts/${ATTEMPT_ID}/anomalies`,
      headers: bearer(app),
      payload: { kind: "tab_blur", severity: "low", details: { count: 3 } },
    });
    expect(res.statusCode).toBe(201);
    await app.close();
  });
});

describe("کنکور — انتشار ادمین", () => {
  it("منبع سؤال غیرقابل اثبات: ۴۲۲ QUESTION_SOURCE_UNRESOLVED و بدون تغییر وضعیت", async () => {
    const db = fakeDb(
      usersHandler,
      adminMemberHandler,
      (sql) =>
        sql.includes("FROM konkur_blueprints WHERE id = $1")
          ? { rows: [blueprintRow({ status: "draft", total_questions: 5 })] }
          : undefined,
      (sql) =>
        sql.includes("FROM konkur_blueprint_items")
          ? {
              rows: [
                {
                  id: "item-1",
                  subject_id: "math",
                  official_exam_id: null,
                  topic_id: null,
                  question_count: 5,
                  difficulty: "mixed",
                  position: 0,
                },
              ],
            }
          : undefined,
      // درس وجود دارد ولی هیچ سؤالی با آن نشانه‌گذاری نشده؛ پس منبع اثبات‌پذیر نیست.
      (sql, params) => (sql.includes("FROM subjects WHERE slug = $1") ? subjectExists("math", params[0]) : undefined),
      (sql) => (sql.includes("FROM official_exam_questions") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${BLUEPRINT_ID}/publish`,
      headers: { ...bearer(app), "x-admin-reason": "بررسی انتشار آزمون" },
    });
    expect(res.statusCode).toBe(422);
    expect(problemCode(res)).toBe("QUESTION_SOURCE_UNRESOLVED");
    // هیچ نوشتنی نباید انجام شده باشد.
    expect(db.queries.some((query) => query.sql.includes("UPDATE konkur_blueprints"))).toBe(false);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO audit_logs"))).toBe(false);
    await app.close();
  });

  it("منبع معتبر ولی تعداد سؤال ناکافی: ۴۰۹ INSUFFICIENT_QUESTIONS و بدون تغییر وضعیت", async () => {
    const db = fakeDb(
      usersHandler,
      adminMemberHandler,
      (sql) =>
        sql.includes("FROM konkur_blueprints WHERE id = $1")
          ? { rows: [blueprintRow({ status: "draft", total_questions: 5 })] }
          : undefined,
      (sql) =>
        sql.includes("FROM konkur_blueprint_items")
          ? {
              rows: [
                {
                  id: "item-1",
                  subject_id: "math",
                  official_exam_id: EXAM_ID,
                  topic_id: null,
                  question_count: 5,
                  difficulty: "mixed",
                  position: 0,
                },
              ],
            }
          : undefined,
      (sql, params) => (sql.includes("FROM official_exams WHERE id = $1") ? examExists(EXAM_ID, params[0]) : undefined),
      (sql, params) => (sql.includes("FROM subjects WHERE slug = $1") ? subjectExists("math", params[0]) : undefined),
      (sql) => (sql.includes("FROM official_exam_questions") ? { rows: [questionRow(Q1)] } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${BLUEPRINT_ID}/publish`,
      headers: { ...bearer(app), "x-admin-reason": "بررسی انتشار آزمون" },
    });
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("INSUFFICIENT_QUESTIONS");
    expect(res.json().detail).toContain("1 از 5");
    expect(db.queries.some((query) => query.sql.includes("UPDATE konkur_blueprints"))).toBe(false);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO audit_logs"))).toBe(false);
    await app.close();
  });

  it("نسخهٔ منتشرشده ویرایش نمی‌شود و ۴۰۹ می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      adminMemberHandler,
      (sql) => (sql.includes("FROM konkur_blueprints WHERE id = $1") ? { rows: [blueprintRow()] } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/admin/konkur/blueprints/${BLUEPRINT_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "اصلاح عنوان آزمون" },
      payload: { titleFa: "عنوان تازه" },
    });
    expect(res.statusCode).toBe(409);
    await app.close();
  });

  it("آمار ادمین کنکور برای owner برمی‌گردد و ستون متنی پاسخ ندارد", async () => {
    const db = fakeDb(
      usersHandler,
      adminMemberHandler,
      (sql) =>
        sql.includes("konkur_blueprints") && sql.includes("avg(score)")
          ? {
              rows: [
                {
                  blueprints: "3",
                  published: "2",
                  attempts: "10",
                  in_progress: "2",
                  graded: "8",
                  students: "5",
                  avg_score: "61.25",
                  graded_7d: "4",
                  open_anomalies: "1",
                  answer_items: "160",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/konkur/stats",
      headers: bearer(app),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      blueprints: 3,
      published: 2,
      attempts: 10,
      inProgress: 2,
      graded: 8,
      students: 5,
      avgScore: 61.25,
      graded7d: 4,
      openAnomalies: 1,
      answerItems: 160,
    });
    const statsQuery = db.queries.find((query) => query.sql.includes("avg(score)"));
    expect(statsQuery?.sql).not.toMatch(/\bselected\b/);
    expect(statsQuery?.sql).not.toMatch(/\bprompt\b/);
    await app.close();
  });
});

describe("کنکور — موتور انتخاب سؤال", () => {
  /** پیکربندی انتشار با یک قلم ترکیب و پاسخ‌های سفارشی هر مرحله. */
  function publishDb(options: {
    item?: Record<string, unknown>;
    questions?: Record<string, unknown>[];
    exam?: string | null;
    /** آزمون رسمی‌ای که واقعاً در بانک وجود دارد (برای سناریوی آزمون ناموجود). */
    knownExam?: string;
    subject?: string;
    extra?: Parameters<typeof fakeDb>[0][];
  }) {
    const item = {
      id: "item-1",
      subject_id: "math",
      official_exam_id: options.exam === undefined ? EXAM_ID : options.exam,
      topic_id: null,
      question_count: 2,
      difficulty: "mixed",
      position: 0,
      ...options.item,
    };
    return fakeDb(
      usersHandler,
      adminMemberHandler,
      (sql) =>
        sql.includes("FROM konkur_blueprints WHERE id = $1")
          ? { rows: [blueprintRow({ status: "draft", total_questions: 2 })] }
          : undefined,
      (sql) => (sql.includes("FROM konkur_blueprint_items") ? { rows: [item] } : undefined),
      (sql, params) =>
        sql.includes("FROM official_exams WHERE id = $1")
          ? examExists(options.knownExam ?? EXAM_ID, params[0])
          : undefined,
      (sql, params) =>
        sql.includes("FROM subjects WHERE slug = $1")
          ? subjectExists(options.subject ?? "math", params[0])
          : undefined,
      (sql) =>
        sql.includes("FROM official_exam_questions") ? { rows: options.questions ?? [] } : undefined,
      (sql) => (sql.includes("UPDATE konkur_blueprints") ? { rows: [blueprintRow()] } : undefined),
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
  }

  async function publish(db: ReturnType<typeof fakeDb>) {
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${BLUEPRINT_ID}/publish`,
      headers: { ...bearer(app), "x-admin-reason": "انتشار آزمون آزمایشی" },
    });
    await app.close();
    return res;
  }

  it("سؤال‌ها با official_exam_id انتخاب می‌شوند و در Snapshot ذخیره می‌گردند", async () => {
    const db = publishDb({ questions: [questionRow(Q1), questionRow(Q2)] });
    const res = await publish(db);
    expect(res.statusCode).toBe(200);
    const snapshotQuery = db.queries.find((query) => query.sql.includes("FROM official_exam_questions"));
    expect(snapshotQuery?.params[0]).toBe(EXAM_ID);
    const update = db.queries.find((query) => query.sql.includes("UPDATE konkur_blueprints"));
    const document = JSON.parse(String(update?.params[1])) as {
      questions: { id: string }[];
      schema_version: number;
    };
    expect(document.schema_version).toBe(1);
    expect(document.questions.map((question) => question.id)).toEqual([Q1, Q2]);
  });

  it("سؤال آزمون رسمی دیگر انتخاب نمی‌شود؛ فقط همان exam_id خوانده می‌شود", async () => {
    const db = publishDb({ questions: [questionRow(Q1), questionRow(Q2)] });
    const res = await publish(db);
    expect(res.statusCode).toBe(200);
    const seen = db.queries
      .filter((query) => query.sql.includes("FROM official_exam_questions"))
      .map((query) => query.params[0]);
    expect(seen.every((value) => value === EXAM_ID)).toBe(true);
    expect(seen).not.toContain(OTHER_EXAM_ID);
  });

  it("بدون official_exam_id، مسیر سازگاری subject_id استفاده می‌شود", async () => {
    const db = publishDb({ exam: null, questions: [questionRow(Q1), questionRow(Q2)] });
    const res = await publish(db);
    expect(res.statusCode).toBe(200);
    const joinQuery = db.queries.find((query) => query.sql.includes("JOIN subjects"));
    expect(joinQuery?.params[0]).toBe("math");
  });

  it("نبود هر دو منبع قابل اثبات: ۴۲۲ QUESTION_SOURCE_UNRESOLVED", async () => {
    const db = publishDb({ exam: null, subject: "unknown", questions: [] });
    const res = await publish(db);
    expect(res.statusCode).toBe(422);
    expect(problemCode(res)).toBe("QUESTION_SOURCE_UNRESOLVED");
  });

  it("official_exam_id به آزمون ناموجود اشاره دارد: ۴۲۲", async () => {
    const db = publishDb({ exam: OTHER_EXAM_ID, questions: [questionRow(Q1)] });
    const res = await publish(db);
    expect(res.statusCode).toBe(422);
    expect(problemCode(res)).toBe("QUESTION_SOURCE_UNRESOLVED");
  });

  it("ناسازگاری official_exam_id با درس اعلام‌شده: ۴۲۲", async () => {
    const db = publishDb({ exam: EXAM_ID, subject: "biology", questions: [questionRow(Q1), questionRow(Q2)] });
    const res = await publish(db);
    expect(res.statusCode).toBe(422);
    expect(problemCode(res)).toBe("QUESTION_SOURCE_UNRESOLVED");
  });

  it("درس معتبر ولی بدون سؤال واجد شرایط: ۴۲۲ نه انتخاب حدسی", async () => {
    const db = publishDb({ exam: null, questions: [] });
    const res = await publish(db);
    expect(res.statusCode).toBe(422);
    expect(problemCode(res)).toBe("QUESTION_SOURCE_UNRESOLVED");
  });

  it("سؤال تکراری در Snapshot منتشرشده تکرار نمی‌شود", async () => {
    // همان سؤال دوبار در نتیجه آمده؛ موتور باید یک‌بار بردارد و کمبود را ۴۰۹ کند.
    const db = publishDb({ questions: [questionRow(Q1), questionRow(Q1)] });
    const res = await publish(db);
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("INSUFFICIENT_QUESTIONS");
    const update = db.queries.find((query) => query.sql.includes("UPDATE konkur_blueprints"));
    expect(update).toBeUndefined();
  });

  it("سؤال با گزینه/کلید نامعتبر کنار گذاشته می‌شود و باعث کمبود ۴۰۹ می‌شود", async () => {
    const db = publishDb({
      questions: [questionRow(Q1, { answer: { correct: 9 } }), questionRow(Q2)],
    });
    const res = await publish(db);
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("INSUFFICIENT_QUESTIONS");
  });
});

describe("کنکور — شروع آزمون از Snapshot منتشرشده", () => {
  function startDb(blueprint: Record<string, unknown>, existing: Record<string, unknown>[] = []) {
    return fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM konkur_blueprints WHERE id = $1") ? { rows: [blueprint] } : undefined),
      (sql) =>
        sql.includes("FROM konkur_attempts WHERE user_id = $1 AND blueprint_id = $2")
          ? { rows: existing }
          : undefined,
      (sql) => (sql.includes("INSERT INTO konkur_attempts") ? { rows: [attemptRow()] } : undefined),
    );
  }

  async function start(db: ReturnType<typeof fakeDb>) {
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: "/v1/konkur/attempts",
      headers: bearer(app),
      payload: { blueprintId: BLUEPRINT_ID },
    });
    await app.close();
    return res;
  }

  it("Snapshot معتبر: تلاش ساخته می‌شود و بانک سؤال خوانده نمی‌شود", async () => {
    const db = startDb(blueprintRow());
    const res = await start(db);
    expect(res.statusCode).toBe(201);
    expect(res.json().questions).toHaveLength(2);
    // هیچ کوئری‌ای از بانک سؤال نباید اجرا شده باشد.
    expect(db.queries.some((query) => query.sql.includes("official_exam_questions"))).toBe(false);
    expect(db.queries.some((query) => query.sql.includes("konkur_blueprint_items"))).toBe(false);
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO konkur_attempts"));
    const stored = JSON.parse(String(insert?.params[4])) as { id: string }[];
    expect(stored.map((question) => question.id)).toEqual([Q1, Q2]);
  });

  it("Snapshot مفقود: ۴۰۹ SNAPSHOT_MISSING و بدون ساخت تلاش", async () => {
    const db = startDb(blueprintRow({ question_snapshot: null }));
    const res = await start(db);
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("SNAPSHOT_MISSING");
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO konkur_attempts"))).toBe(false);
  });

  it("Snapshot با schema ناسازگار: ۴۰۹ و بدون ساخت تلاش", async () => {
    const db = startDb(blueprintRow({ question_snapshot: publishedDocument({ schema_version: 99 }) }));
    const res = await start(db);
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("SNAPSHOT_MISSING");
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO konkur_attempts"))).toBe(false);
  });

  it("Snapshot با کلید تصحیح خارج از بازه: رد می‌شود", async () => {
    const broken = publishedDocument({
      questions: [{ ...snapshot()[0], correctIndex: 7 }],
    });
    const db = startDb(blueprintRow({ question_snapshot: broken }));
    const res = await start(db);
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("SNAPSHOT_MISSING");
  });

  it("Snapshot با شناسه Blueprint دیگر: رد می‌شود", async () => {
    const db = startDb(
      blueprintRow({ question_snapshot: publishedDocument({ blueprint_id: OTHER_USER_ID }) }),
    );
    const res = await start(db);
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("SNAPSHOT_MISSING");
  });

  it("Snapshot با سؤال تکراری: رد می‌شود", async () => {
    const db = startDb(blueprintRow({ question_snapshot: publishedDocument({ questions: [snapshot()[0], snapshot()[0]] }) }));
    const res = await start(db);
    expect(res.statusCode).toBe(409);
    expect(problemCode(res)).toBe("SNAPSHOT_MISSING");
  });

  it("Blueprint منتشرنشده: شروع ممنوع است", async () => {
    const db = startDb(blueprintRow({ status: "draft" }));
    const res = await start(db);
    expect(res.statusCode).toBe(404);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO konkur_attempts"))).toBe(false);
  });

  it("تلاش باز موجود: همان برگردانده می‌شود و تلاش تازه ساخته نمی‌شود", async () => {
    const db = startDb(blueprintRow(), [attemptRow()]);
    const res = await start(db);
    expect(res.statusCode).toBe(200);
    expect(res.json().resumed).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO konkur_attempts"))).toBe(false);
  });

  it("کلید تصحیح هرگز در پاسخ شروع نمی‌آید", async () => {
    const db = startDb(blueprintRow());
    const res = await start(db);
    expect(JSON.stringify(res.json())).not.toContain("correctIndex");
  });
});
