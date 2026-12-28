import { describe, expect, it } from "vitest";
import {
  EXAM_PREP_ID,
  MATERIAL_ID,
  QUIZ_ID,
  TARGET_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  userRow,
} from "./helpers.js";
import { buildWeeklyDigestText } from "../lib/weeklyDigest.js";
import { isQuietHour, runDueStudyReminders, tehranHour } from "../lib/reminders.js";

const MISTAKE_ID = "abababab-abab-4bab-8bab-abababababab";
const WRITING_ID = "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd";
const DIAGNOSTIC_ID = "efefefef-efef-4fef-8fef-efefefefefef";
const CLASS_ID = "12121212-1212-4121-8121-121212121212";
const TOPIC_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const usersHandler = (role = "student") => (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow({ role })] } : undefined;

const settingsHandler = (sql: string, params: unknown[]) => {
  if (!sql.includes("FROM app_settings")) return undefined;
  const key = String(params[0] ?? "");
  if (key === "concept_map_max_tokens") {
    return { rows: [{ value: 700, updated_by: null, updated_at: "2026-12-28T10:00:00.000Z" }] };
  }
  if (key === "ai_response_cache_enabled") return { rows: [{ value: false }] };
  return { rows: [{ value: true, updated_by: null, updated_at: "2026-12-28T10:00:00.000Z" }] };
};

describe("برنامهٔ مرور روزانه (DANA-LOOP-34)", () => {
  const reviewDb = () =>
    fakeDb(
      usersHandler(),
      settingsHandler,
      (sql) => (sql.includes("count(*)::int AS count FROM flashcards") ? { rows: [{ count: 2 }] } : undefined),
      (sql) => (sql.includes("SELECT front FROM flashcards") ? { rows: [{ front: "پایتخت ایران؟" }] } : undefined),
      (sql) =>
        sql.includes("count(*)::int AS count FROM mistake_entries")
          ? { rows: [{ count: 1 }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT prompt FROM mistake_entries") ? { rows: [{ prompt: "۲+۲ چند است؟" }] } : undefined,
      (sql) =>
        sql.includes("FROM diagnostic_assessments")
          ? { rows: [{ id: DIAGNOSTIC_ID, weak_topics: [{ title: "کسرها" }] }] }
          : undefined,
    );

  it("فلش‌کارت سررسید، اشتباه باز، موضوع ضعیف و تمرین نوشتار را به ترتیب اولویت برمی‌گرداند", async () => {
    const db = reviewDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/daily-review",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{ kind: string; count: number; href: string; title?: string }>;
    };
    expect(body.items.map((item) => item.kind)).toEqual(["flashcards", "mistakes", "weak_topic", "writing"]);
    expect(body.items[0]).toMatchObject({ count: 2, href: "/a/flashcards" });
    expect(body.items[2]).toMatchObject({ title: "کسرها" });
    const cardQuery = db.queries.find((query) => query.sql.includes("FROM flashcards"));
    expect(cardQuery?.params).toEqual([USER_ID]);
    await app.close();
  });

  it("با خاموش‌بودن تنظیم مدیریتی ۵۰۳ می‌دهد", async () => {
    const db = fakeDb(usersHandler(), (sql, params) =>
      sql.includes("FROM app_settings") && params[0] === "daily_review_enabled"
        ? { rows: [{ value: false }] }
        : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/daily-review", headers: bearer(app) });
    expect(response.statusCode).toBe(503);
    await app.close();
  });
});

describe("نوع خطا در دفترچهٔ اشتباهات (DANA-ERRTYPE-35)", () => {
  it("نوع خطا را فقط برای اشتباه خود کاربر ثبت می‌کند و مقدار نامعتبر را رد می‌کند", async () => {
    const db = fakeDb(
      usersHandler(),
      (sql) =>
        sql.includes("UPDATE mistake_entries SET error_type")
          ? { rows: [{ id: MISTAKE_ID, error_type: "concept" }], rowCount: 1 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const ok = await app.inject({
      method: "PATCH",
      url: `/v1/mistakes/${MISTAKE_ID}/error-type`,
      headers: bearer(app),
      payload: { errorType: "concept" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ id: MISTAKE_ID, errorType: "concept" });
    const update = db.queries.find((query) => query.sql.includes("UPDATE mistake_entries SET error_type"));
    expect(update?.params).toEqual([MISTAKE_ID, USER_ID, "concept"]);
    const bad = await app.inject({
      method: "PATCH",
      url: `/v1/mistakes/${MISTAKE_ID}/error-type`,
      headers: bearer(app),
      payload: { errorType: "unknown" },
    });
    expect(bad.statusCode).toBe(422);
    await app.close();
  });
});

describe("اشتراک نوشتار و بازبینی معلم (DANA-REVIEW-36)", () => {
  const writingRow = {
    id: WRITING_ID,
    user_id: USER_ID,
    material_id: null,
    topic: "پاییز",
    text: "پاییز فصل زیبایی است و برگ‌ها زرد می‌شوند.",
    word_count: 9,
    score: 80,
    feedback: "خوب بود.",
    per_criterion: [],
    created_at: "2026-12-28T10:00:00.000Z",
    shared_with_teacher: true,
    teacher_feedback: null,
    teacher_score: null,
    teacher_reviewed_at: null,
  };

  it("دانش‌آموز می‌تواند نوشته‌اش را با معلم کلاس به اشتراک بگذارد", async () => {
    const db = fakeDb(
      usersHandler(),
      (sql) =>
        sql.includes("UPDATE writing_submissions SET shared_with_teacher")
          ? { rows: [writingRow], rowCount: 1 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/writing/submissions/${WRITING_ID}/share`,
      headers: bearer(app),
      payload: { shared: true },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: WRITING_ID, sharedWithTeacher: true });
    const update = db.queries.find((query) => query.sql.includes("UPDATE writing_submissions SET shared_with_teacher"));
    expect(update?.params).toEqual([WRITING_ID, USER_ID, true]);
    await app.close();
  });

  it("معلم فقط نوشته‌های اشتراک‌گذاشته‌شدهٔ اعضای کلاس خودش را می‌بیند و بازبینی می‌کند", async () => {
    const db = fakeDb(
      usersHandler("teacher"),
      settingsHandler,
      (sql) =>
        sql.includes("FROM teacher_classes WHERE id = $1 AND teacher_user_id = $2")
          ? { rows: [{ id: CLASS_ID, teacher_user_id: USER_ID, name: "کلاس الف" }] }
          : undefined,
      (sql) =>
        sql.includes("WHERE w.shared_with_teacher = true") && sql.includes("ORDER BY w.created_at DESC")
          ? { rows: [{ ...writingRow, student_name: "سارا" }] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE writing_submissions w")
          ? {
              rows: [
                {
                  id: WRITING_ID,
                  user_id: TARGET_USER_ID,
                  topic: "پاییز",
                  score: 80,
                  teacher_score: 90,
                  teacher_feedback: "ساختار بهتری بنویس.",
                  teacher_reviewed_at: "2026-12-28T11:00:00.000Z",
                },
              ],
              rowCount: 1,
            }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const list = await app.inject({
      method: "GET",
      url: `/v1/teacher/classes/${CLASS_ID}/writing`,
      headers: bearer(app, USER_ID, "teacher"),
    });
    expect(list.statusCode).toBe(200);
    const body = list.json() as { items: Array<{ id: string; studentName: string; score: number }> };
    expect(body.items[0]).toMatchObject({ id: WRITING_ID, studentName: "سارا", score: 80 });

    const review = await app.inject({
      method: "POST",
      url: `/v1/teacher/writing/${WRITING_ID}/review`,
      headers: bearer(app, USER_ID, "teacher"),
      payload: { teacherScore: 90, feedback: "ساختار بهتری بنویس." },
    });
    expect(review.statusCode).toBe(200);
    expect(review.json()).toMatchObject({ id: WRITING_ID, teacherScore: 90, teacherFeedback: "ساختار بهتری بنویس." });

    const empty = await app.inject({
      method: "POST",
      url: `/v1/teacher/writing/${WRITING_ID}/review`,
      headers: bearer(app, USER_ID, "teacher"),
      payload: { feedback: "   " },
    });
    expect(empty.statusCode).toBe(422);
    await app.close();
  });
});

describe("نقشهٔ پیش‌نیاز مفاهیم (DANA-MAP-37)", () => {
  it("پیوندها را فقط بین موضوع‌های همان برنامه نگه می‌دارد و ذخیره می‌کند", async () => {
    const db = fakeDb(
      usersHandler(),
      settingsHandler,
      (sql) =>
        sql.includes("FROM exam_preps WHERE id = $1 AND user_id = $2")
          ? { rows: [{ id: EXAM_PREP_ID }] }
          : undefined,
      (sql) =>
        sql.includes("FROM exam_topics WHERE exam_prep_id = $1")
          ? {
              rows: [
                { title: "کسرها", summary: "جمع و تفریق کسر" },
                { title: "اعشار", summary: "تبدیل کسر به اعشار" },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM diagnostic_assessments")
          ? { rows: [{ id: DIAGNOSTIC_ID, weak_topics: [{ title: "اعشار" }] }] }
          : undefined,
      (sql) => (sql.includes("DELETE FROM concept_links") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO concept_links") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [] } : undefined),
    );
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          yield JSON.stringify({
            links: [
              { topic: "اعشار", prerequisite: "کسرها" },
              { topic: "اعشار", prerequisite: "اعشار" },
              { topic: "اعشار", prerequisite: "موضوع ناموجود" },
            ],
          });
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/concept-map",
      headers: bearer(app),
      payload: { examPrepId: EXAM_PREP_ID },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      weakTopics: string[];
      links: Array<{ topic: string; prerequisite: string; isWeak: boolean }>;
    };
    expect(body.links).toEqual([{ topic: "اعشار", prerequisite: "کسرها", isWeak: true }]);
    expect(body.weakTopics).toEqual(["اعشار"]);
    const inserts = db.queries.filter((query) => query.sql.includes("INSERT INTO concept_links"));
    expect(inserts).toHaveLength(1);
    await app.close();
  });
});

describe("تنظیمات یادآوری ملایم (DANA-REMIND-41)", () => {
  it("پیش‌فرض‌ها را برمی‌گرداند و ذخیرهٔ انتخاب کاربر را upsert می‌کند", async () => {
    const db = fakeDb(
      usersHandler(),
      settingsHandler,
      (sql) =>
        sql.includes("FROM reminder_preferences WHERE user_id = $1") && sql.includes("SELECT enabled")
          ? { rows: [] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO reminder_preferences")
          ? {
              rows: [
                {
                  enabled: true,
                  max_per_week: 2,
                  quiet_start: 23,
                  quiet_end: 6,
                  last_sent_at: null,
                },
              ],
              rowCount: 1,
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const initial = await app.inject({ method: "GET", url: "/v1/reminders", headers: bearer(app) });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toMatchObject({ enabled: false, maxPerWeek: 3, quietStart: 22, quietEnd: 7, available: true });

    const saved = await app.inject({
      method: "PUT",
      url: "/v1/reminders",
      headers: bearer(app),
      payload: { enabled: true, maxPerWeek: 2, quietStart: 23, quietEnd: 6 },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ enabled: true, maxPerWeek: 2, quietStart: 23, quietEnd: 6 });
    const bad = await app.inject({
      method: "PUT",
      url: "/v1/reminders",
      headers: bearer(app),
      payload: { enabled: true, maxPerWeek: 9 },
    });
    expect(bad.statusCode).toBe(422);
    await app.close();
  });

  it("ساعت سکوت و سقف هفتگی و کار سررسید را رعایت می‌کند", () => {
    expect(isQuietHour(23, 22, 7)).toBe(true);
    expect(isQuietHour(6, 22, 7)).toBe(true);
    expect(isQuietHour(12, 22, 7)).toBe(false);
    expect(isQuietHour(12, 10, 14)).toBe(true);
    expect(tehranHour(new Date("2026-12-28T20:30:00.000Z"))).toBe(0);
  });

  const reminderSetting = (sql: string, params: unknown[]) =>
    sql.includes("FROM app_settings") && params[0] === "study_reminders_enabled"
      ? { rows: [{ value: true }] }
      : undefined;

  it("در ساعت سکوت یادآوری نمی‌سازد", async () => {
    const db = fakeDb(reminderSetting, (sql) =>
      sql.includes("FROM reminder_preferences r")
        ? {
            rows: [
              {
                user_id: USER_ID,
                max_per_week: 3,
                quiet_start: 22,
                quiet_end: 7,
                last_sent_at: null,
              },
            ],
          }
        : undefined,
    );
    // ساعت ۲۳ تهران
    const summary = await runDueStudyReminders({ db, now: () => new Date("2026-12-28T19:30:00.000Z") });
    expect(summary).toMatchObject({ enabled: true, checked: 1, sent: 0, skipped: 1 });
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO notifications"))).toBe(false);
  });

  it("با کار سررسید اعلان درون‌برنامه‌ای می‌سازد و پس از سقف هفتگی رد می‌کند", async () => {
    const dueRow = {
      user_id: USER_ID,
      max_per_week: 1,
      quiet_start: 22,
      quiet_end: 7,
      last_sent_at: null,
    };
    const sendDb = fakeDb(
      reminderSetting,
      (sql) => (sql.includes("FROM reminder_preferences r") ? { rows: [dueRow] } : undefined),
      (sql) =>
        sql.includes("kind = 'study_reminder' AND created_at >=") ? { rows: [{ count: 0 }] } : undefined,
      (sql) =>
        sql.includes("AS due_cards") ? { rows: [{ due_cards: 2, open_mistakes: 1 }] } : undefined,
      (sql) =>
        sql.includes("UPDATE reminder_preferences SET last_sent_at = now()")
          ? { rows: [{ user_id: USER_ID }], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("INSERT INTO notifications") ? { rows: [], rowCount: 1 } : undefined),
    );
    // ساعت ۱۰ تهران
    const sent = await runDueStudyReminders({ db: sendDb, now: () => new Date("2026-12-28T06:30:00.000Z") });
    expect(sent).toMatchObject({ enabled: true, checked: 1, sent: 1, skipped: 0 });
    const insert = sendDb.queries.find((query) => query.sql.includes("INSERT INTO notifications"));
    expect(insert?.sql).toContain("'study_reminder'");
    expect(insert?.params[0]).toBe(USER_ID);
    expect(String(insert?.params[2])).toContain("2 فلش‌کارت سررسید");
    expect(JSON.parse(String(insert?.params[3]))).toMatchObject({ link: "/a/today", dueCards: 2, openMistakes: 1 });

    const cappedDb = fakeDb(
      reminderSetting,
      (sql) => (sql.includes("FROM reminder_preferences r") ? { rows: [dueRow] } : undefined),
      (sql) =>
        sql.includes("kind = 'study_reminder' AND created_at >=") ? { rows: [{ count: 1 }] } : undefined,
    );
    const capped = await runDueStudyReminders({ db: cappedDb, now: () => new Date("2026-12-28T06:30:00.000Z") });
    expect(capped).toMatchObject({ sent: 0, skipped: 1 });
    await Promise.resolve();
  });

  it("با خاموش‌بودن تنظیم مدیریتی کاری انجام نمی‌شود", async () => {
    const db = fakeDb((sql, params) =>
      sql.includes("FROM app_settings") && params[0] === "study_reminders_enabled"
        ? { rows: [{ value: false }] }
        : undefined,
    );
    const summary = await runDueStudyReminders({ db });
    expect(summary).toEqual({ enabled: false, checked: 0, sent: 0, skipped: 0, failed: 0 });
  });
});

describe("بستهٔ آفلاین موضوع‌های ضعیف (DANA-OFFLINE-PACK)", () => {
  it("موضوع‌های ضعیف، فلش‌کارت‌ها، اشتباه‌های باز و درس‌های ضعیف را با حجم برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler(),
      settingsHandler,
      (sql) =>
        sql.includes("FROM diagnostic_assessments")
          ? { rows: [{ id: DIAGNOSTIC_ID, weak_topics: [{ title: "کسرها" }] }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT front, back FROM flashcards")
          ? { rows: [{ front: "پایتخت ایران؟", back: "تهران" }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT prompt, explanation FROM mistake_entries")
          ? { rows: [{ prompt: "۲+۲ چند است؟", explanation: "چهار" }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT l.title, l.content FROM school_mastery")
          ? { rows: [{ title: "کسرها", content: "متن درس" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/offline-pack", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      sizeBytes: number;
      weakTopics: Array<{ title: string }>;
      flashcards: Array<{ front: string }>;
      mistakes: Array<{ prompt: string }>;
      lessons: Array<{ title: string }>;
    };
    expect(body.weakTopics).toEqual([{ title: "کسرها" }]);
    expect(body.flashcards).toHaveLength(1);
    expect(body.mistakes).toHaveLength(1);
    expect(body.lessons).toHaveLength(1);
    expect(body.sizeBytes).toBeGreaterThan(0);
    await app.close();
  });
});

describe("گزارش هفتگی والد با موضوع‌های ضعیف و کارهای باقی‌مانده (DANA-WEEK-38)", () => {
  it("موضوع ضعیف و کار سررسید را به متن خلاصه اضافه می‌کند", () => {
    const text = buildWeeklyDigestText({
      childName: "سارا",
      gamification: { streakDays: 4, xp: 120 } as never,
      progress: {
        totalStudyMinutesLast7Days: 85,
        masteredCount: 3,
        totalTopics: 10,
        plan: "پلن پایه",
      } as never,
      weakTopics: ["کسرها", "اعشار"],
      unfinished: { openMistakes: 2, dueFlashcards: 5 },
    });
    expect(text).toContain("موضوع‌های ضعیف: کسرها، اعشار");
    expect(text).toContain("کارهای باقی‌مانده: 2 اشتباه باز و 5 فلش‌کارت سررسید");
  });
});
