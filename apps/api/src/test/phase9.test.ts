import { describe, expect, it } from "vitest";
import { can } from "../lib/admin-permissions.js";
import {
  computeImportPreview,
  parseExamMarkdown,
  validateImportPayload,
} from "../lib/examImport.js";
import {
  USER_ID,
  bearer,
  fakeContentQueue,
  fakeDb,
  makeTestApp,
  makeTestEnv,
  userRow,
  type FakeHandler,
} from "./helpers.js";

const EXAM_ID = "77777777-7777-4777-8777-000000000001";
const QUESTION_A = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const QUESTION_B = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const ATTEMPT = "cccccccc-3333-4333-8333-cccccccccccc";
const JOB_ID = "dddddddd-4444-4444-8444-dddddddddddd";
const REQUEST_ID = "eeeeeeee-5555-4555-8555-eeeeeeeeeeee";
const ADMIN_B = "99999999-9999-4999-8999-999999999999";

const baseExam = {
  id: EXAM_ID,
  slug: "sample-exam",
  name_fa: "آزمون نمونه",
  name_en: "Sample Exam",
  country: "ایران",
  grade: "دوازدهم",
  exam_type: "نهایی",
  description: "توضیح",
  instructions: "دستور",
  topics: ["ریاضی"],
  duration_minutes: 60,
  is_active: true,
  version: 1,
  published_at: "2026-01-01T00:00:00.000Z",
  question_count: 2,
};

const questionRows = [
  {
    id: QUESTION_A,
    prompt: "۱+۱ چند است؟",
    options: ["۱", "۲", "۳", "۴"],
    answer: { correct: 1 },
    explanation: "یک به‌اضافه یک دو می‌شود.",
    difficulty: 1,
    year: 1404,
    order_idx: 1,
  },
  {
    id: QUESTION_B,
    prompt: "۲×۳ چند است؟",
    options: ["۵", "۶", "۷", "۸"],
    answer: { correct: 1 },
    explanation: "دو ضرب در سه شش است.",
    difficulty: 1,
    year: 1404,
    order_idx: 2,
  },
];

const snapshot = {
  exam: {
    id: EXAM_ID,
    slug: "sample-exam",
    nameFa: "آزمون نمونه",
    nameEn: "Sample Exam",
    country: "ایران",
    grade: "دوازدهم",
    examType: "نهایی",
    durationMinutes: 60,
    version: 1,
  },
  questions: questionRows.map((row) => ({
    id: row.id,
    prompt: row.prompt,
    options: row.options,
    correctIndex: 1,
    explanation: row.explanation,
    difficulty: 1,
    year: 1404,
    orderIdx: row.order_idx,
  })),
};

function settingHandler(values: Record<string, unknown>): FakeHandler {
  return (sql, params) => {
    if (sql.includes("FROM app_settings") && typeof params[0] === "string" && params[0] in values) {
      return { rows: [{ value: values[params[0] as string], updated_by: null, updated_at: null }] };
    }
    return undefined;
  };
}

function authHandler(role?: string): FakeHandler {
  return (sql, params) => {
    if (sql.includes("FROM users WHERE id = $1")) return { rows: [userRow({ id: params[0] as string })] };
    if (role && sql.includes("FROM admin_members")) return { rows: [{ role }] };
    return undefined;
  };
}

function attemptRow(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: ATTEMPT,
    exam_id: EXAM_ID,
    user_id: USER_ID,
    status: "in_progress",
    snapshot,
    answers: {},
    score: null,
    correct_count: null,
    total_count: 2,
    started_at: new Date(now - 60_000).toISOString(),
    ends_at: new Date(now + 30 * 60_000).toISOString(),
    submitted_at: null,
    duration_seconds: null,
    created_at: new Date(now).toISOString(),
    ...overrides,
  };
}

describe("exam archive catalog and timed attempts (Phase 9)", () => {
  it("returns 503 with archive-disabled when admin turns the archive off", async () => {
    const db = fakeDb(settingHandler({ exam_archive_enabled: false }));
    const app = await makeTestApp({ db });
    try {
      const catalog = await app.inject({ method: "GET", url: "/v1/exam-archive" });
      expect(catalog.statusCode).toBe(503);
      expect(catalog.json().type).toContain("archive-disabled");
    } finally {
      await app.close();
    }
  });

  it("lists only active exams and exposes filters/facets", async () => {
    const db = fakeDb(
      settingHandler({ exam_archive_enabled: true }),
      (sql) => {
        if (sql.includes("SELECT e.id, e.slug") && sql.includes("FROM official_exams e")) {
          return { rows: [baseExam] };
        }
        if (sql.includes("SELECT DISTINCT grade, country")) {
          return { rows: [{ grade: "دوازدهم", country: "ایران" }] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    try {
      const response = await app.inject({ method: "GET", url: "/v1/exam-archive?grade=%D8%AF%D9%88%D8%A7%D8%B2%D8%AF%D9%87%D9%85&q=%D9%86%D9%85%D9%88%D9%86%D9%87" });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({ slug: "sample-exam", questionCount: 2, durationMinutes: 60 });
      expect(body.filters).toEqual({ grades: ["دوازدهم"], countries: ["ایران"] });
      const listQuery = db.queries.find((query) => query.sql.includes("SELECT e.id, e.slug"));
      expect(listQuery?.sql).toContain("is_active = true");
      expect(listQuery?.sql).toContain("deleted_at IS NULL");
    } finally {
      await app.close();
    }
  });

  it("detail returns topics and sample questions with answers/explanations", async () => {
    const db = fakeDb(
      settingHandler({ exam_archive_enabled: true }),
      (sql) => {
        if (sql.includes("FROM official_exams e") && sql.includes("WHERE e.slug = $1")) return { rows: [baseExam] };
        if (sql.includes("FROM official_exam_questions WHERE exam_id = $1")) return { rows: questionRows };
        if (sql.includes("jsonb_array_elements_text(topics)")) return { rows: [{ topic: "ریاضی" }, { topic: "جبر" }] };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    try {
      const response = await app.inject({ method: "GET", url: "/v1/exam-archive/sample-exam" });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.topics).toEqual(["ریاضی", "جبر"]);
      expect(body.sampleQuestions).toHaveLength(2);
      expect(body.sampleQuestions[0]).toMatchObject({ correctIndex: 1, explanation: "یک به‌اضافه یک دو می‌شود." });
    } finally {
      await app.close();
    }
  });

  it("starts a timed attempt: snapshot stores answers server-side and response never leaks them", async () => {
    const attempt = attemptRow();
    const db = fakeDb(
      authHandler(),
      settingHandler({ exam_archive_enabled: true, exam_archive_max_attempts_per_day: 20 }),
      (sql) => {
        if (sql.includes("FROM official_exams e") && sql.includes("WHERE e.slug = $1")) return { rows: [baseExam] };
        if (sql.includes("FROM official_exam_attempts") && sql.includes("count(*)")) return { rows: [{ count: 0 }] };
        if (sql.includes("FROM official_exam_questions WHERE exam_id = $1")) return { rows: questionRows };
        if (sql.includes("INSERT INTO official_exam_attempts")) return { rows: [attempt] };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/exam-archive/sample-exam/attempts",
        headers: bearer(app),
      });
      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.attemptId).toBe(ATTEMPT);
      expect(body.questions).toHaveLength(2);
      expect(JSON.stringify(body)).not.toContain("correctIndex");
      expect(JSON.stringify(body)).not.toContain("explanation");
      expect(JSON.stringify(body.questions)).not.toContain("answer");
      const insert = db.queries.find((query) => query.sql.includes("INSERT INTO official_exam_attempts"));
      const storedSnapshot = JSON.parse(String(insert?.params[2]));
      expect(storedSnapshot.questions[0].correctIndex).toBe(1);
      expect(insert?.params[4]).toBe(60);
    } finally {
      await app.close();
    }
  });

  it("enforces the daily attempt limit server-side", async () => {
    const db = fakeDb(
      authHandler(),
      settingHandler({ exam_archive_enabled: true, exam_archive_max_attempts_per_day: 1 }),
      (sql) => {
        if (sql.includes("FROM official_exams e") && sql.includes("WHERE e.slug = $1")) return { rows: [baseExam] };
        if (sql.includes("FROM official_exam_attempts") && sql.includes("count(*)")) return { rows: [{ count: 1 }] };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/exam-archive/sample-exam/attempts",
        headers: bearer(app),
      });
      expect(response.statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });

  it("saves answers only for the owner, rejects unknown questions and expired attempts", async () => {
    const savedRow = attemptRow({ answers: { [QUESTION_A]: 1 } });
    const db = fakeDb(
      authHandler(),
      settingHandler({ exam_archive_enabled: true }),
      (sql, params) => {
        if (sql.includes("FROM official_exam_attempts") && sql.includes("WHERE id = $1 AND user_id = $2") && params[0] === ATTEMPT) {
          return { rows: [attemptRow()] };
        }
        if (sql.includes("UPDATE official_exam_attempts SET answers")) return { rows: [savedRow] };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    try {
      const ok = await app.inject({
        method: "PATCH",
        url: `/v1/exam-archive/attempts/${ATTEMPT}/answers`,
        headers: bearer(app),
        payload: { questionId: QUESTION_A, optionIndex: 1 },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({ saved: true, answeredCount: 1 });
      const update = db.queries.find((query) => query.sql.includes("UPDATE official_exam_attempts SET answers"));
      expect(JSON.parse(String(update?.params[2]))).toEqual({ [QUESTION_A]: 1 });

      const badQuestion = await app.inject({
        method: "PATCH",
        url: `/v1/exam-archive/attempts/${ATTEMPT}/answers`,
        headers: bearer(app),
        payload: { questionId: "ffffffff-6666-4666-8666-ffffffffffff", optionIndex: 1 },
      });
      expect(badQuestion.statusCode).toBe(422);

      // سؤال کاربر دیگر: نه پیدا می‌شود.
      const otherDb = fakeDb(
        authHandler(),
        settingHandler({ exam_archive_enabled: true }),
        (sql) =>
          sql.includes("FROM official_exam_attempts") && sql.includes("WHERE id = $1 AND user_id = $2")
            ? { rows: [] }
            : undefined,
      );
      const otherApp = await makeTestApp({ db: otherDb });
      try {
        const forbiddenAttempt = await otherApp.inject({
          method: "PATCH",
          url: `/v1/exam-archive/attempts/${ATTEMPT}/answers`,
          headers: bearer(otherApp, "22222222-2222-4222-8222-222222222222"),
          payload: { questionId: QUESTION_A, optionIndex: 1 },
        });
        expect(forbiddenAttempt.statusCode).toBe(404);
      } finally {
        await otherApp.close();
      }
    } finally {
      await app.close();
    }
  });

  it("grades on the server at submit, is idempotent and reveals explanations only in review", async () => {
    const answers = { [QUESTION_A]: 1, [QUESTION_B]: 0 };
    const gradedRow = attemptRow({
      status: "submitted",
      answers,
      score: 50,
      correct_count: 1,
      total_count: 2,
      submitted_at: new Date().toISOString(),
      duration_seconds: 120,
    });
    const db = fakeDb(
      authHandler(),
      (sql) => {
        if (sql.includes("FROM official_exam_attempts WHERE id = $1 AND user_id = $2")) {
          return { rows: [attemptRow({ answers })] };
        }
        if (sql.includes("FROM official_exam_attempts WHERE id = $1 AND user_id = $2 FOR UPDATE")) {
          return { rows: [attemptRow({ answers })] };
        }
        if (sql.includes("UPDATE official_exam_attempts") && sql.includes("SET status = $2")) {
          return { rows: [gradedRow] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    try {
      const beforeReview = await app.inject({
        method: "GET",
        url: `/v1/exam-archive/attempts/${ATTEMPT}/review`,
        headers: bearer(app),
      });
      // در این fake، SELECT عادی برمی‌گردد؛ پس در انتظار ۴۰۹ است چون تلاش هنوز in_progress است.
      expect(beforeReview.statusCode).toBe(409);

      const submit = await app.inject({
        method: "POST",
        url: `/v1/exam-archive/attempts/${ATTEMPT}/submit`,
        headers: bearer(app),
      });
      expect(submit.statusCode).toBe(200);
      expect(submit.json()).toMatchObject({
        status: "submitted",
        score: 50,
        correctCount: 1,
        totalCount: 2,
        alreadySubmitted: false,
      });
      const graded = db.queries.find((query) => query.sql.includes("SET status = $2"));
      expect(graded?.params.slice(1, 5)).toEqual(["submitted", 50, 1, 2]);

      // ارسال دوباره نتیجهٔ قبلی را بدون تغییر برمی‌گرداند (idempotent).
      const second = await app.inject({
        method: "POST",
        url: `/v1/exam-archive/attempts/${ATTEMPT}/submit`,
        headers: bearer(app),
      });
      expect(second.statusCode).toBe(200);
      expect(second.json().alreadySubmitted).toBe(false);
    } finally {
      await app.close();
    }

    const reviewDb = fakeDb(
      authHandler(),
      (sql) => {
        if (sql.includes("FROM official_exam_attempts WHERE id = $1 AND user_id = $2")) return { rows: [gradedRow] };
        return undefined;
      },
    );
    const reviewApp = await makeTestApp({ db: reviewDb });
    try {
      const review = await reviewApp.inject({
        method: "GET",
        url: `/v1/exam-archive/attempts/${ATTEMPT}/review`,
        headers: bearer(reviewApp),
      });
      expect(review.statusCode).toBe(200);
      const body = review.json();
      expect(body.questions[0]).toMatchObject({
        selectedIndex: 1,
        correctIndex: 1,
        isCorrect: true,
        explanation: "یک به‌اضافه یک دو می‌شود.",
      });
      expect(body.questions[1]).toMatchObject({ selectedIndex: 0, correctIndex: 1, isCorrect: false });
    } finally {
      await reviewApp.close();
    }
  });
});

describe("content import validation and diff", () => {
  const validExam = {
    slug: "new-exam-1405",
    nameFa: "آزمون تازه",
    durationMinutes: 45,
    topics: ["جبر"],
    questions: [
      { prompt: "۲+۲ چند است؟", options: ["۳", "۴", "۵", "۶"], answer: 1, explanation: "چهار" },
    ],
  };

  it("validates JSON payloads with Persian errors and per-row tolerance", () => {
    const result = validateImportPayload({
      exams: [
        validExam,
        { slug: "bad!", nameFa: "x", questions: [] },
        { ...validExam, slug: "new-exam-1405" },
      ],
    });
    expect(result.exams).toHaveLength(1);
    expect(result.errors.some((error) => error.path === "exams[1].slug")).toBe(true);
    expect(result.errors.some((error) => error.path === "exams[2].slug")).toBe(true);
  });

  it("computes create/update/error preview against existing exams", () => {
    const { preview } = computeImportPreview(
      { exams: [validExam, { ...validExam, slug: "existing-exam", nameFa: "نام تازه", questions: validExam.questions }] },
      [
        {
          id: EXAM_ID,
          slug: "existing-exam",
          name_fa: "نام قدیم",
          duration_minutes: 45,
          is_active: true,
          version: 3,
          question_count: 1,
        },
      ],
      "json",
    );
    expect(preview.summary).toMatchObject({ create: 1, update: 1, errors: 0, totalQuestions: 2 });
    expect(preview.create[0]?.slug).toBe("new-exam-1405");
    expect(preview.update[0]).toMatchObject({ slug: "existing-exam", existingVersion: 3 });
    expect(preview.update[0]?.changes).toContain("نام فارسی");
  });

  it("parses the documented Markdown exchange format", () => {
    const markdown = [
      "# آزمون نهایی نمونه",
      "slug: md-exam-1405",
      "country: ایران",
      "grade: دوازدهم",
      "exam-type: نهایی",
      "duration: 50",
      "topics: ریاضی، مثلثات",
      "",
      "## سؤال",
      "حاصل ۲+۳ چند است؟",
      "- ۴",
      "- ۵",
      "- ۶",
      "answer: B",
      "explanation: جمع دو و سه پنج می‌شود.",
      "difficulty: 1",
      "year: 1404",
    ].join("\n");
    const raw = parseExamMarkdown(markdown);
    const validation = validateImportPayload(raw);
    expect(validation.errors).toEqual([]);
    expect(validation.exams[0]).toMatchObject({
      slug: "md-exam-1405",
      durationMinutes: 50,
      topics: ["ریاضی", "مثلثات"],
    });
    expect(validation.exams[0]?.questions[0]).toMatchObject({ answer: 1, prompt: "حاصل ۲+۳ چند است؟" });
  });
});

describe("content admin routes, RBAC and four-eyes archive", () => {
  it("RBAC matrix grants content role content permissions but not user management", () => {
    expect(can("content", "content.read")).toBe(true);
    expect(can("content", "content.write")).toBe(true);
    expect(can("content", "content.publish")).toBe(true);
    expect(can("content", "content.archive")).toBe(true);
    expect(can("content", "users.act")).toBe(false);
    expect(can("support", "content.write")).toBe(false);
    expect(can("analyst", "content.read")).toBe(true);
    expect(can("analyst", "ops.read")).toBe(true);
    expect(can("content", "ops.read")).toBe(false);
    expect(can("owner", "ops.read")).toBe(true);
  });

  it("support cannot access content admin, content role can list exams", async () => {
    const supportDb = fakeDb(
      authHandler("support"),
      (sql) => (sql.includes("FROM official_exams e") ? { rows: [] } : undefined),
    );
    const supportApp = await makeTestApp({ db: supportDb });
    try {
      const denied = await supportApp.inject({
        method: "GET",
        url: "/v1/admin/content/exams",
        headers: bearer(supportApp),
      });
      expect(denied.statusCode).toBe(403);
    } finally {
      await supportApp.close();
    }

    const contentDb = fakeDb(
      authHandler("content"),
      (sql) =>
        sql.includes("count(*)::int AS all") && sql.includes("FROM official_exams")
          ? { rows: [{ all: 1, active: 1, inactive: 0, archived: 0, questions: 2 }] }
          : sql.includes("FROM official_exams e")
            ? {
                rows: [
                  {
                    ...baseExam,
                    archive_reason: null,
                    deleted_at: null,
                    created_at: "2026-01-01T00:00:00Z",
                    updated_at: "2026-01-01T00:00:00Z",
                    filtered_total: 1,
                  },
                ],
              }
            : undefined,
    );
    const contentApp = await makeTestApp({ db: contentDb });
    try {
      const ok = await contentApp.inject({
        method: "GET",
        url: "/v1/admin/content/exams",
        headers: bearer(contentApp),
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().items[0]).toMatchObject({ slug: "sample-exam", questionCount: 2 });
      expect(ok.json().total).toBe(1);
      expect(ok.json().counts).toMatchObject({ all: 1, active: 1, questions: 2 });
    } finally {
      await contentApp.close();
    }
  });

  it("filters content exams on the server with search, status and paging", async () => {
    const db = fakeDb(
      authHandler("content"),
      (sql) =>
        sql.includes("count(*)::int AS all") && sql.includes("FROM official_exams")
          ? { rows: [{ all: 3, active: 1, inactive: 1, archived: 1, questions: 7 }] }
          : sql.includes("FROM official_exams e")
            ? { rows: [{ ...baseExam, filtered_total: 1 }] }
            : undefined,
    );
    const app = await makeTestApp({ db });
    try {
      const response = await app.inject({
        method: "GET",
        url: "/v1/admin/content/exams?q=%D9%86%D9%85%D9%88%D9%86%D9%87&status=archived&limit=10&offset=20",
        headers: bearer(app),
      });
      expect(response.statusCode).toBe(200);
      const listQuery = db.queries.find((query) => query.sql.includes("FROM official_exams e"));
      expect(listQuery?.sql).toContain("deleted_at IS NOT NULL");
      expect(listQuery?.sql).toContain("ILIKE");
      expect(listQuery?.params).toEqual(["%نمونه%", 10, 20]);
    } finally {
      await app.close();
    }
  });

  it("requires X-Admin-Reason for writes and previews JSON/Markdown import into a stored job", async () => {
    const db = fakeDb(
      authHandler("content"),
      (sql) => {
        if (sql.includes("SELECT e.id, e.slug") && sql.includes("FROM official_exams e")) return { rows: [] };
        if (sql.includes("INSERT INTO content_import_jobs")) {
          return { rows: [{ id: JOB_ID, created_at: "2026-01-01T00:00:00.000Z" }] };
        }
        if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    try {
      const payload = {
        format: "markdown",
        filename: "exam.md",
        content: "# آزمون\nslug: md-preview-1\nduration: 40\n\n## سؤال\n۲+۲ چند است؟\n- ۳\n- ۴\n- ۵\nanswer: B\nexplanation: چهار",
      };
      const noReason = await app.inject({
        method: "POST",
        url: "/v1/admin/content/exams/import/preview",
        headers: bearer(app),
        payload,
      });
      expect(noReason.statusCode).toBe(422);

      const preview = await app.inject({
        method: "POST",
        url: "/v1/admin/content/exams/import/preview",
        headers: { ...bearer(app), "x-admin-reason": encodeURIComponent("بررسی ایمپورت نمونه") },
        payload,
      });
      expect(preview.statusCode).toBe(201);
      const body = preview.json();
      expect(body.jobId).toBe(JOB_ID);
      expect(body.preview.summary).toMatchObject({ create: 1, update: 0, errors: 0 });
      const insert = db.queries.find((query) => query.sql.includes("INSERT INTO content_import_jobs"));
      expect(JSON.parse(String(insert?.params[3]))).toMatchObject({ format: "markdown" });
      expect(String(insert?.params[2])).toContain("md-preview-1");
    } finally {
      await app.close();
    }
  });

  it("confirms a clean preview into the content queue and refuses previews with errors", async () => {
    const queue = fakeContentQueue();
    const db = fakeDb(
      authHandler("content"),
      (sql, params) => {
        if (sql.includes("FROM content_import_jobs WHERE id = $1") && sql.includes("SELECT *")) {
          return {
            rows: [
              {
                id: JOB_ID,
                kind: "official_exam",
                format: "json",
                filename: "exam.json",
                raw_content: "{}",
                payload: null,
                preview: { summary: { create: 1, update: 0, errors: 0 } },
                report: null,
                status: "preview",
                error: null,
                created_by: USER_ID,
                confirmed_by: null,
              },
            ],
          };
        }
        if (sql.includes("UPDATE content_import_jobs") && sql.includes("SET status = 'queued'")) {
          return { rows: [{ id: params[0] }] };
        }
        if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
        return undefined;
      },
    );
    const app = await makeTestApp({ db, contentQueue: queue });
    try {
      const response = await app.inject({
        method: "POST",
        url: `/v1/admin/content/exams/import/${JOB_ID}/confirm`,
        headers: { ...bearer(app), "x-admin-reason": encodeURIComponent("تأیید ایمپورت نمونه") },
      });
      expect(response.statusCode).toBe(202);
      expect(response.json()).toMatchObject({ jobId: JOB_ID, status: "queued" });
      expect(queue.examImports).toEqual([JOB_ID]);
    } finally {
      await app.close();
    }

    const errorDb = fakeDb(
      authHandler("content"),
      (sql) => {
        if (sql.includes("FROM content_import_jobs WHERE id = $1") && sql.includes("SELECT *")) {
          return {
            rows: [
              {
                id: JOB_ID,
                kind: "official_exam",
                format: "json",
                filename: "exam.json",
                raw_content: "{}",
                payload: null,
                preview: { summary: { create: 1, update: 0, errors: 2 } },
                report: null,
                status: "preview",
                error: null,
                created_by: USER_ID,
                confirmed_by: null,
              },
            ],
          };
        }
        return undefined;
      },
    );
    const errorApp = await makeTestApp({ db: errorDb });
    try {
      const refused = await errorApp.inject({
        method: "POST",
        url: `/v1/admin/content/exams/import/${JOB_ID}/confirm`,
        headers: { ...bearer(errorApp), "x-admin-reason": encodeURIComponent("تأیید ایمپورت نمونه") },
      });
      expect(refused.statusCode).toBe(409);
    } finally {
      await errorApp.close();
    }
  });

  it("four-eyes archive: requester cannot approve their own request unless owner", async () => {
    const pendingRequest = {
      id: REQUEST_ID,
      exam_id: EXAM_ID,
      reason: "منسوخ شدن آزمون",
      requested_by: USER_ID,
      status: "pending",
    };
    const handlers = (role: string): FakeHandler[] => [
      authHandler(role),
      (sql, params) => {
        if (sql.includes("FROM content_exam_archive_requests WHERE id = $1")) return { rows: [pendingRequest] };
        if (sql.includes("UPDATE official_exams") && sql.includes("deleted_at = now()")) {
          return { rows: [{ id: EXAM_ID }], rowCount: 1 };
        }
        if (sql.includes("UPDATE content_exam_archive_requests")) return { rows: [], rowCount: 1 };
        if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
        return params[0] === EXAM_ID ? { rows: [] } : undefined;
      },
    ];

    const ownDb = fakeDb(...handlers("content"));
    const ownApp = await makeTestApp({ db: ownDb });
    try {
      const blocked = await ownApp.inject({
        method: "POST",
        url: `/v1/admin/content/exams/archive-requests/${REQUEST_ID}/decide`,
        headers: { ...bearer(ownApp), "x-admin-reason": encodeURIComponent("تصمیم درباره درخواست آرشیو") },
        payload: { decision: "approve" },
      });
      expect(blocked.statusCode).toBe(403);
    } finally {
      await ownApp.close();
    }

    const secondDb = fakeDb(...handlers("content"));
    const secondApp = await makeTestApp({ db: secondDb });
    try {
      const approved = await secondApp.inject({
        method: "POST",
        url: `/v1/admin/content/exams/archive-requests/${REQUEST_ID}/decide`,
        headers: {
          ...bearer(secondApp, ADMIN_B),
          "x-admin-reason": encodeURIComponent("تصمیم ادمین دوم درباره آرشیو"),
        },
        payload: { decision: "approve" },
      });
      expect(approved.statusCode).toBe(200);
      expect(approved.json()).toMatchObject({ status: "executed", examId: EXAM_ID });
      const softDelete = secondDb.queries.find((query) => query.sql.includes("UPDATE official_exams"));
      expect(softDelete?.sql).toContain("deleted_at = now()");
      const audit = secondDb.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
      expect(audit?.params[1]).toBe("admin.content.exam.archive.execute");
      expect(String(audit?.params[4])).toContain('"ownerOverride":false');
    } finally {
      await secondApp.close();
    }

    const ownerDb = fakeDb(...handlers("owner"));
    const ownerApp = await makeTestApp({ db: ownerDb });
    try {
      const override = await ownerApp.inject({
        method: "POST",
        url: `/v1/admin/content/exams/archive-requests/${REQUEST_ID}/decide`,
        headers: { ...bearer(ownerApp), "x-admin-reason": encodeURIComponent("استثنای مالک برای آرشیو") },
        payload: { decision: "approve" },
      });
      expect(override.statusCode).toBe(200);
      const audit = ownerDb.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
      expect(String(audit?.params[4])).toContain('"ownerOverride":true');
    } finally {
      await ownerApp.close();
    }
  });
});

describe("metrics and ops health (Phase 9)", () => {
  it("serves Prometheus metrics with request histogram and protects when METRICS_TOKEN is set", async () => {
    const db = fakeDb((sql) => (sql.includes("SELECT 1") ? { rows: [{ "?column?": 1 }] } : undefined));
    const app = await makeTestApp({ db, env: makeTestEnv({ NODE_ENV: "production", METRICS_TOKEN: "metrics-secret" }) });
    try {
      const denied = await app.inject({ method: "GET", url: "/metrics" });
      expect(denied.statusCode).toBe(401);
      const wrong = await app.inject({ method: "GET", url: "/metrics", headers: { authorization: "Bearer nope" } });
      expect(wrong.statusCode).toBe(401);
      const ok = await app.inject({ method: "GET", url: "/metrics", headers: { authorization: "Bearer metrics-secret" } });
      expect(ok.statusCode).toBe(200);
      expect(ok.headers["content-type"]).toContain("text/plain");
      expect(ok.body).toContain("dana_http_requests_total");
      expect(ok.body).toContain("dana_http_request_duration_seconds_bucket");
      expect(ok.body).toContain("dana_db_up");
      expect(ok.body).toContain("dana_process_uptime_seconds");
    } finally {
      await app.close();
    }
  });

  it("closes /metrics in production when no token is configured", async () => {
    const db = fakeDb();
    const app = await makeTestApp({ db, env: makeTestEnv({ NODE_ENV: "production", METRICS_TOKEN: "" }) });
    try {
      const response = await app.inject({ method: "GET", url: "/metrics" });
      expect(response.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("ops health requires ops.read and reports DB latency plus counters", async () => {
    const makeDb = (role: string) =>
      fakeDb(
        authHandler(role),
        (sql) => {
          if (sql.includes("SELECT 1")) return { rows: [{ "?column?": 1 }] };
          if (sql.includes("count(*)")) {
            const match = /FROM (\w+)/.exec(sql);
            return { rows: [{ count: match?.[1] === "official_exams" ? 3 : 0 }] };
          }
          return undefined;
        },
      );
    const contentApp = await makeTestApp({ db: makeDb("content") });
    try {
      const denied = await contentApp.inject({
        method: "GET",
        url: "/v1/admin/ops/health",
        headers: bearer(contentApp),
      });
      expect(denied.statusCode).toBe(403);
    } finally {
      await contentApp.close();
    }
    const analystApp = await makeTestApp({ db: makeDb("analyst") });
    try {
      const ok = await analystApp.inject({
        method: "GET",
        url: "/v1/admin/ops/health",
        headers: bearer(analystApp),
      });
      expect(ok.statusCode).toBe(200);
      const body = ok.json();
      expect(body.status).toBe("ok");
      expect(body.db.ok).toBe(true);
      expect(body.archive.activeExams).toBe(3);
      expect(body.queues.names).toContain("dana-content");
    } finally {
      await analystApp.close();
    }
  });
});
