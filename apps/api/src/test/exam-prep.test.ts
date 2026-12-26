import { describe, expect, it } from "vitest";
import { distributeStudyDates, todayTehran } from "../modules/examPrep.js";
import {
  EXAM_PREP_ID,
  MATERIAL_ID,
  TOPIC_ID,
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

function futureExamDate(): string {
  return new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
}

function prepRow(examDate: string): Record<string, unknown> {
  return {
    id: EXAM_PREP_ID,
    user_id: USER_ID,
    title: "برنامه ریاضی",
    subject_id: null,
    exam_date: examDate,
    created_at: "2026-01-01T00:00:00.000Z",
  };
}

function topicRow(order: number, examDate: string): Record<string, unknown> {
  return {
    id: `10000000-0000-4000-8000-00000000000${order}`,
    exam_prep_id: EXAM_PREP_ID,
    title: `موضوع ${order + 1}`,
    summary: "خلاصه",
    weight: 3,
    est_minutes: 30,
    order_idx: order,
    mastery: "new",
    mastery_score: 0,
    study_date: examDate,
  };
}

describe("distributeStudyDates", () => {
  it("موضوع‌ها را از امروز تا روز امتحان پخش می‌کند", () => {
    const dates = distributeStudyDates(8, "2026-01-09", "2026-01-01");
    expect(dates[0]).toBe("2026-01-01");
    expect(dates[7]).toBe("2026-01-08");
    expect(dates.every((date, index) => index === 0 || date >= dates[index - 1]!)).toBe(true);
  });

  it("امتحان امروز همه موضوع‌ها را امروز می‌نشاند", () => {
    expect(distributeStudyDates(3, "2026-01-01", "2026-01-01")).toEqual([
      "2026-01-01",
      "2026-01-01",
      "2026-01-01",
    ]);
  });
});

describe("برنامه امتحان", () => {
  it("از ماده آماده ۸ موضوع استخراج و روی روزهای تا امتحان پخش می‌کند", async () => {
    const examDate = futureExamDate();
    const topics = Array.from({ length: 8 }, (_, index) => ({
      title: `موضوع ${index + 1}`,
      summary: "خلاصه",
      weight: 3,
      estMinutes: 30,
    }));
    const handlers: FakeHandler[] = [
      usersHandler,
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY") ? { rows: [{ id: MATERIAL_ID }] } : undefined,
      (sql) =>
        sql.includes("FROM material_chunks")
          ? { rows: [{ content: "متن درس ریاضی درباره کسرها و اعداد" }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
      (sql) =>
        sql.includes("INSERT INTO exam_preps") ? { rows: [prepRow(examDate)] } : undefined,
      (sql) =>
        sql.includes("INSERT INTO exam_materials") ? { rows: [], rowCount: 1 } : undefined,
      (sql, params) =>
        sql.includes("INSERT INTO exam_topics")
          ? { rows: [topicRow(Number(params[5]), examDate)] }
          : undefined,
      (sql) =>
        sql.includes("SELECT material_id FROM exam_materials")
          ? { rows: [{ material_id: MATERIAL_ID }] }
          : undefined,
    ];
    const db = fakeDb(...handlers);
    let seenMaxTokens: number | undefined;
    const providers = fakeProviders({
      chat: {
        chat: async function* (
          _messages: unknown,
          opts?: { maxTokens?: number; onUsage?: (u: object) => void },
        ): AsyncGenerator<string> {
          seenMaxTokens = opts?.maxTokens;
          opts?.onUsage?.({ promptTokens: 100, completionTokens: 200 });
          yield JSON.stringify({ topics });
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/exam-preps",
      headers: bearer(app),
      payload: { title: "برنامه ریاضی", examDate, materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      id: string;
      topics: Array<{ title: string }>;
      progress: { totalTopics: number };
    };
    expect(body.id).toBe(EXAM_PREP_ID);
    expect(body.topics).toHaveLength(8);
    expect(body.progress.totalTopics).toBe(8);
    expect(seenMaxTokens).toBe(2500);
    const topicInserts = db.queries.filter((query) => query.sql.includes("INSERT INTO exam_topics"));
    expect(topicInserts).toHaveLength(8);
    const firstStudyDate = String(topicInserts[0]?.params[6]);
    expect(firstStudyDate).toBe(todayTehran());
    const lastStudyDate = String(topicInserts[7]?.params[6]);
    expect(lastStudyDate <= examDate).toBe(true);
    await app.close();
  });

  it("با خاموش‌بودن exam_prep در تنظیمات، برنامه تازه ساخته نمی‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql, params) =>
        sql.includes("FROM app_settings") && params[0] === "exam_prep_enabled"
          ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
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
      url: "/v1/exam-preps",
      headers: bearer(app),
      payload: { examDate: futureExamDate(), materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(503);
    expect(calls).toBe(0);
    await app.close();
  });

  it("تاریخ امتحان گذشته رد می‌شود", async () => {
    const db = fakeDb(usersHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/exam-preps",
      headers: bearer(app),
      payload: { examDate: "2020-01-01", materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });

  it("موضوع قابل ویرایش است و وضعیت تسلط دستی ذخیره می‌شود", async () => {
    const examDate = futureExamDate();
    const topic = {
      ...topicRow(0, examDate),
      id: TOPIC_ID,
    };
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM exam_preps WHERE id = $1")
          ? { rows: [prepRow(examDate)] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE exam_topics SET") && sql.includes("RETURNING *")
          ? { rows: [{ ...topic, title: "کسرهای بزرگ‌تر", mastery: "learning" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/exam-preps/${EXAM_PREP_ID}/topics/${TOPIC_ID}`,
      headers: bearer(app),
      payload: { title: "کسرهای بزرگ‌تر", mastery: "learning" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { title: string; mastery: string };
    expect(body.title).toBe("کسرهای بزرگ‌تر");
    expect(body.mastery).toBe("learning");
    await app.close();
  });

  it("ترتیب ناهماهنگ در reorder رد می‌شود", async () => {
    const examDate = futureExamDate();
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM exam_preps WHERE id = $1")
          ? { rows: [prepRow(examDate)] }
          : undefined,
      (sql) =>
        sql.includes("SELECT * FROM exam_topics WHERE exam_prep_id = $1")
          ? { rows: [topicRow(0, examDate), topicRow(1, examDate)] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/exam-preps/${EXAM_PREP_ID}/topics/reorder`,
      headers: bearer(app),
      payload: { topicIds: [TOPIC_ID] },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });
});
