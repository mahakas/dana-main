import { describe, expect, it } from "vitest";
import {
  QUIZ_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeTestApp,
  userRow,
} from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const QUESTION_ID = "22222222-2222-4222-8222-222222222222";
const NEW_QUIZ_ID = "33333333-3333-4333-8333-333333333333";

const mistakeRow = {
  id: "44444444-4444-4444-8444-444444444444",
  quiz_id: QUIZ_ID,
  question_id: QUESTION_ID,
  topic_id: null,
  question_type: "single",
  prompt: "۲+۲ چند است؟",
  options: ["۳", "۴"],
  answer: { correctIndex: 1 },
  explanation: "۴ درست است.",
  wrong_count: 2,
  correct_streak: 1,
  resolved_at: null,
  last_wrong_at: "2026-12-28T00:00:00.000Z",
};

describe("دفترچهٔ اشتباهات و تمرین هدفمند", () => {
  it("فهرست اشتباه‌های باز فقط با شناسهٔ کاربر خودش و شکل camelCase برمی‌گردد", async () => {
    let listSql = "";
    const db = fakeDb(
      usersHandler,
      (sql) => {
        if (sql.includes("FROM mistake_entries") && sql.includes("ORDER BY (resolved_at IS NULL)")) {
          listSql = sql;
          return { rows: [mistakeRow] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/mistakes",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ id: string; wrongCount: number; resolvedAt: string | null }> };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.id).toBe(mistakeRow.id);
    expect(body.items[0]?.wrongCount).toBe(2);
    expect(body.items[0]?.resolvedAt).toBeNull();
    expect(listSql).toContain("user_id = $1");
    const listQuery = db.queries.find((query) => query.sql === listSql);
    expect(listQuery?.params[0]).toBe(USER_ID);
    expect(listQuery?.params[1]).toBe("open");
    await app.close();
  });

  it("آمار فقط شمارش تجمیعی کاربر خودش را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM mistake_entries") && sql.includes("total_wrong")
          ? { rows: [{ open: 3, resolved: 1, total_wrong: 7, careless: 2, concept: 1, misread: 0 }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/mistakes/stats",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      open: 3,
      resolved: 1,
      totalWrong: 7,
      byErrorType: { careless: 2, concept: 1, misread: 0 },
    });
    const statQuery = db.queries.find((query) => query.sql.includes("total_wrong"));
    expect(statQuery?.params).toEqual([USER_ID]);
    await app.close();
  });

  it("با خاموش‌بودن تنظیم از پنل ادمین، ساخت تمرین ۵۰۳ می‌دهد و کوییزی ساخته نمی‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql, params) =>
        sql.includes("FROM app_settings") && params[0] === "mistakes_enabled"
          ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/mistakes/practice",
      headers: bearer(app),
      payload: {},
    });
    expect(response.statusCode).toBe(503);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO quizzes"))).toBe(false);
    await app.close();
  });

  it("بدون اشتباه باز، تمرین ۴۰۹ می‌دهد و کوییزی ساخته نمی‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM mistake_entries") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/mistakes/practice",
      headers: bearer(app),
      payload: {},
    });
    expect(response.statusCode).toBe(409);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO quizzes"))).toBe(false);
    await app.close();
  });

  it("تمرین هدفمند کوییز تمرینی بدون مدل و بدون مصرف سهمیه می‌سازد و سؤال‌ها را کپی می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => {
        if (sql.includes("FROM mistake_entries")) {
          return {
            rows: [
              mistakeRow,
              { ...mistakeRow, id: "55555555-5555-4555-8555-555555555555", question_id: "66666666-6666-4666-8666-666666666666", wrong_count: 1 },
            ],
          };
        }
        if (sql.includes("INSERT INTO quizzes")) return { rows: [{ id: NEW_QUIZ_ID }] };
        if (sql.includes("INSERT INTO quiz_questions")) return { rows: [], rowCount: 1 };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/mistakes/practice",
      headers: bearer(app),
      payload: {},
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ quizId: NEW_QUIZ_ID, questionCount: 2 });
    const quizInsert = db.queries.find((query) => query.sql.includes("INSERT INTO quizzes"));
    expect(quizInsert?.params[0]).toBe(USER_ID);
    expect(quizInsert?.sql).toContain("'practice'");
    const questionInserts = db.queries.filter((query) => query.sql.includes("INSERT INTO quiz_questions"));
    expect(questionInserts).toHaveLength(2);
    // idx و ارجاع به سؤال اصلی برای به‌روزرسانی اشتباه اصلی
    expect(questionInserts[0]?.params[1]).toBe(0);
    expect(questionInserts[0]?.params[7]).toBe(QUESTION_ID);
    // بدون فراخوانی مدل: هیچ ردیفی در دفتر مصرف مدل نوشته نمی‌شود.
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO ai_usage"))).toBe(false);
    // سهمیهٔ روزانه در مسیر تمرین چک نمی‌شود.
    expect(db.queries.some((query) => query.sql.includes("FROM subscriptions"))).toBe(false);
    await app.close();
  });
});

