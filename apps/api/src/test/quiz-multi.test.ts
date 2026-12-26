import { describe, expect, it } from "vitest";
import { normalizeShortAnswer } from "../modules/quizzes.js";
import {
  ATTEMPT_ID,
  QUESTION_ID,
  QUIZ_ID,
  TOPIC_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  userRow,
} from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const Q2 = "22222222-2222-4222-8222-222222222222";
const Q3 = "33333333-3333-4333-8333-333333333333";
const Q4 = "44444444-4444-4444-8444-444444444444";

describe("normalizeShortAnswer", () => {
  it("ارقام فارسی/عربی، ی و ک عربی و فاصله‌ها را یکی می‌کند", () => {
    expect(normalizeShortAnswer("  ٤ ")).toBe("4");
    expect(normalizeShortAnswer("كتابخانه")).toBe("کتابخانه");
    expect(normalizeShortAnswer("دو  عدد!")).toBe("دو عدد");
  });
});

describe("تصحیح کوییز چندنوعی", () => {
  it("تک‌گزینه، چندگزینه، جواب کوتاه و تشریحی را نمره می‌دهد و تسلط موضوع را به‌روز می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM quiz_attempts WHERE id = $1")
          ? { rows: [{ id: ATTEMPT_ID, quiz_id: QUIZ_ID, user_id: USER_ID, finished_at: null, score: null }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT topic_id FROM quizzes") ? { rows: [{ topic_id: TOPIC_ID }] } : undefined,
      (sql) =>
        sql.includes("SELECT id, type, prompt, options, answer, rubric, explanation FROM quiz_questions")
          ? {
              rows: [
                {
                  id: QUESTION_ID,
                  type: "single",
                  prompt: "۲+۲؟",
                  options: ["۳", "۴"],
                  answer: { correctIndex: 1 },
                  rubric: null,
                  explanation: "چون ۴ است.",
                },
                {
                  id: Q2,
                  type: "multi",
                  prompt: "کدام‌ها زوج‌اند؟",
                  options: ["۲", "۳", "۴"],
                  answer: { correctIndices: [0, 2] },
                  rubric: null,
                  explanation: "۲ و ۴ زوج‌اند.",
                },
                {
                  id: Q3,
                  type: "short",
                  prompt: "جمع چند است؟",
                  options: null,
                  answer: { answers: ["۴", "چهار"] },
                  rubric: null,
                  explanation: null,
                },
                {
                  id: Q4,
                  type: "essay",
                  prompt: "توضیح بده چرا آسمان آبی است.",
                  options: null,
                  answer: { rubric: "توضیح علمی (۱۰ نمره)" },
                  rubric: "توضیح علمی (۱۰ نمره)",
                  explanation: null,
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
      (sql) =>
        sql.includes("avg(a.score)") ? { rows: [{ avg: "50" }] } : undefined,
      (sql) =>
        sql.includes("SELECT avg(score) AS avg") ? { rows: [{ avg: null }] } : undefined,
      (sql) =>
        sql.includes("UPDATE quiz_attempts")
          ? { rows: [{ id: ATTEMPT_ID }], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("UPDATE exam_topics") ? { rows: [], rowCount: 1 } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield JSON.stringify({
            score: 8,
            perCriterion: [{ criterion: "توضیح علمی", max: 10, given: 8, why: "بخش اصلی را گفته است." }],
            feedback: "آفرین، ایده اصلی درست است. رنگ را دقیق‌تر توضیح بده.",
          });
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/quizzes/${QUIZ_ID}/answers`,
      headers: bearer(app),
      payload: {
        attemptId: ATTEMPT_ID,
        answers: [
          { questionId: QUESTION_ID, choice: 1 },
          { questionId: Q2, choices: [2, 0] },
          { questionId: Q3, text: "٤" },
          { questionId: Q4, text: "نور خورشید در جو پخش می‌شود و بخش آبی بیشتر دیده می‌شود." },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      score: number;
      correct: number;
      total: number;
      topicMastery?: { topicId: string; score: number; level: string };
      explanations: Array<{ questionId: string; correct: boolean | null; earned?: number }>;
    };
    expect(body.score).toBe(95);
    expect(body.total).toBe(4);
    expect(body.explanations).toHaveLength(4);
    expect(body.explanations[3]?.correct).toBe(true);
    expect(body.topicMastery).toEqual({ topicId: TOPIC_ID, score: 77, level: "learning" });
    const topicUpdate = db.queries.find((query) => query.sql.includes("UPDATE exam_topics"));
    expect(topicUpdate?.params[1]).toBe(77);
    expect(topicUpdate?.params[2]).toBe("learning");
    await app.close();
  });

  it("تشریحی خالی صفر می‌گیرد و بدون فراخوانی مدل حساب می‌شود", async () => {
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
                  id: Q4,
                  type: "essay",
                  prompt: "توضیح بده.",
                  options: null,
                  answer: { rubric: "معیار (۱۰ نمره)" },
                  rubric: "معیار (۱۰ نمره)",
                  explanation: null,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("SELECT avg(score) AS avg") ? { rows: [{ avg: null }] } : undefined,
      (sql) =>
        sql.includes("UPDATE quiz_attempts")
          ? { rows: [{ id: ATTEMPT_ID }], rowCount: 1 }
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
      url: `/v1/quizzes/${QUIZ_ID}/answers`,
      headers: bearer(app),
      payload: { attemptId: ATTEMPT_ID, answers: [{ questionId: Q4, text: "   " }] },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { score: number; explanations: Array<{ correct: boolean | null }> };
    expect(body.score).toBe(0);
    expect(body.explanations[0]?.correct).toBe(false);
    expect(calls).toBe(0);
    await app.close();
  });
});
