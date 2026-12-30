import { describe, expect, it } from "vitest";
import { buildDocx } from "../lib/docx.js";
import {
  isUnder13For,
  tehranDayKey,
  type ChildProgress,
  type GamificationStatus,
} from "../lib/gamification.js";
import { classJoinCodeLookup, hashOtp } from "../lib/otp.js";
const OTP_HASH_ABC234 = await hashOtp("ABC234");
import { buildProgressReportLines, buildReportHtml } from "../lib/report.js";
import { RUNTIME_SETTINGS } from "../lib/settings.js";
import type { Mailer } from "../lib/mailer.js";
import {
  TARGET_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  userRow,
  type FakeHandler,
} from "./helpers.js";

/**
 * تست‌های تکمیل باقی‌مانده‌های فاز ۷: سن دقیق با تاریخ تولد کامل، ایمیل رضایت
 * والد، جست‌وجوی ایندکس‌دار کد کلاس (HMAC)، چالش روزانه idempotent، زمان مطالعه
 * با heartbeat و سقف سروری، طرح درس معلم و جدول‌های گزارش PDF/DOCX.
 */

const PARENT_ID = "67676767-6767-4676-8676-676767676767";
const TEACHER_ID = "78787878-7878-4787-8787-787878787878";
const CLASS_ID = "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd";
const LESSON_ID = "34343434-3434-4343-8343-343434343434";
const CHALLENGE_ID = "56565656-5656-4565-8565-565656565656";
const ISO_NOW = "2026-12-15T10:00:00.000Z";

const ROLE_BY_ID: Record<string, string> = {
  [PARENT_ID]: "parent",
  [TEACHER_ID]: "teacher",
};

const usersHandler: FakeHandler = (sql, params) =>
  sql.includes("FROM users WHERE id = $1")
    ? { rows: [userRow({ id: params[0] as string, role: ROLE_BY_ID[params[0] as string] ?? "student" })] }
    : undefined;

const auditHandler: FakeHandler = (sql) =>
  sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined;

const catchAllHandler: FakeHandler = () => ({ rows: [] });

const settingHandler =
  (key: string, value: boolean): FakeHandler =>
  (sql, params) =>
    sql.includes("FROM app_settings") && params[0] === key
      ? { rows: [{ value, updated_by: null, updated_at: ISO_NOW }] }
      : undefined;

function linkedChildRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: TARGET_USER_ID,
    name: "فرزند نمونه",
    email: null,
    role: "student",
    grade_level: "نهم",
    birth_year: 2016,
    birth_date: null,
    birth_date_text: "2016-01-01",
    parent_email: null,
    parent_consent_at: null,
    ...overrides,
  };
}

const linkedChildHandler =
  (overrides: Record<string, unknown> = {}): FakeHandler =>
  (sql) =>
    sql.includes("l.parent_user_id = $1 AND l.child_user_id = $2")
      ? { rows: [linkedChildRow(overrides)] }
      : undefined;

describe("سن دقیق زیر ۱۳ سال با تاریخ تولد کامل", () => {
  it("مرز تولد ۱۳سالگی، روز قبل/بعد آن و ۲۹ فوریه درست است", () => {
    expect(isUnder13For({ birthDate: "2013-12-15" }, "2026-12-15T10:00:00Z")).toBe(false);
    expect(isUnder13For({ birthDate: "2013-12-16" }, "2026-12-15T10:00:00Z")).toBe(true);
    // ۲۹ فوریه در سال غیرکبیسه روی اول مارس ۱۳ساله می‌شود.
    expect(isUnder13For({ birthDate: "2016-02-29" }, "2029-02-28T10:00:00Z")).toBe(true);
    expect(isUnder13For({ birthDate: "2016-02-29" }, "2029-03-01T10:00:00Z")).toBe(false);
    // بدون تاریخ کامل، تقریب سال تولد قبلی می‌ماند (حساب‌های قدیمی).
    expect(isUnder13For({ birthYear: 2016 }, "2026-12-15T10:00:00Z")).toBe(true);
    expect(isUnder13For({ birthDate: null, birthYear: 2000 }, "2026-12-15T10:00:00Z")).toBe(false);
  });
});

describe("کلید جست‌وجوی کد کلاس (HMAC)", () => {
  it("قطعی، مستقل از کوچکی/بزرگی حروف و وابسته به راز سرور است", () => {
    const a = classJoinCodeLookup("ABC234", "secret-one-123456");
    expect(a).toBe(classJoinCodeLookup("abc234", "secret-one-123456"));
    expect(a).not.toBe(classJoinCodeLookup("ABC234", "secret-two-123456"));
    expect(a).not.toBe(classJoinCodeLookup("ABC235", "secret-one-123456"));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("جدول‌های گزارش PDF/DOCX و زمان مطالعه", () => {
  const progress: ChildProgress = {
    totalPreps: 1,
    totalTopics: 2,
    masteredCount: 1,
    learningCount: 1,
    averageMasteryScore: 60,
    topics: [{ title: "کسرها", prepTitle: "ریاضی", mastery: "mastered", masteryScore: 90 }],
    recentQuizzes: [{ title: "کوییز ریاضی", score: 80, finishedAt: ISO_NOW }],
    activityLast7Days: [{ day: "2026-12-15", events: 3 }],
    studyTimeLast7Days: [{ day: "2026-12-15", minutes: 42 }],
    totalStudyMinutesLast7Days: 42,
    usageLast30Days: { events: 5, tokensIn: 100, tokensOut: 200 },
    plan: null,
    planEndsAt: null,
  };
  const gamification: GamificationStatus = {
    streakDays: 2,
    longestStreak: 3,
    lastStudyDay: "2026-12-15",
    xp: 40,
    badges: [],
    earnedBadges: [],
  };

  it("موضوع، کوییز و فعالیت در PDF جدول‌اند و DOCX هم w:tbl دارد", () => {
    const lines = buildProgressReportLines({ title: "گزارش", subjectName: "سارا", gamification, progress });
    const html = buildReportHtml(lines);
    expect(html).toContain("<table>");
    expect(html).toContain("کسرها");
    expect(html).toContain("42");
    const docx = buildDocx(lines).toString("utf8");
    expect(docx).toContain("<w:tbl>");
    expect(docx).toContain("دقیقه مطالعه");
  });

  it("تنظیم‌های تازه فاز ۷ در رجیستری ادمین هستند", () => {
    for (const key of [
      "daily_challenge_enabled",
      "daily_challenge_xp",
      "daily_challenge_max_tokens",
      "study_time_enabled",
      "study_heartbeat_max_seconds",
      "teacher_lessons_enabled",
      "teacher_lesson_max_tokens",
      "teacher_lesson_quiz_questions",
      "parent_weekly_digest_enabled",
      "parent_weekly_digest_email_enabled",
      "parent_weekly_digest_interval_days",
      "parent_consent_email_enabled",
    ] as const) {
      expect(RUNTIME_SETTINGS[key]).toBeDefined();
    }
  });
});

describe("چالش روزانه", () => {
  const pendingRow = {
    id: CHALLENGE_ID,
    user_id: USER_ID,
    day: tehranDayKey(),
    title: "چالش امروز",
    prompt: "۲+۲ چند است؟",
    choices: JSON.stringify(["۳", "۴", "۵", "۶"]),
    correct_index: 1,
    explanation: "جمع ساده",
    xp_reward: 30,
    status: "pending",
    chosen_index: null,
    xp_awarded: null,
    completed_at: null,
    created_at: ISO_NOW,
  };

  it("چالش در انتظار پاسخ، کلید درست را لو نمی‌دهد و اولین پاسخ XP می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      settingHandler("gamification_enabled", true),
      settingHandler("daily_challenge_enabled", true),
      (sql) =>
        sql.includes("FROM daily_challenges WHERE user_id = $1 AND day = $2::date")
          ? { rows: [pendingRow] }
          : undefined,
      (sql, params) =>
        sql.includes("UPDATE daily_challenges")
          ? {
              rows: [
                {
                  ...pendingRow,
                  status: "completed",
                  chosen_index: params[1],
                  xp_awarded: params[2],
                  completed_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const today = await app.inject({
      method: "GET",
      url: "/v1/gamification/daily-challenge/today",
      headers: bearer(app, USER_ID),
    });
    expect(today.statusCode).toBe(200);
    const todayBody = today.json() as { challenge: Record<string, unknown> };
    expect(todayBody.challenge["status"]).toBe("pending");
    expect(todayBody.challenge).not.toHaveProperty("correctIndex");

    const answered = await app.inject({
      method: "POST",
      url: "/v1/gamification/daily-challenge/answer",
      headers: bearer(app, USER_ID),
      payload: { choice: 1 },
    });
    expect(answered.statusCode).toBe(200);
    const body = answered.json() as { correct: boolean; xpAwarded: number; alreadyCompleted: boolean };
    expect(body.correct).toBe(true);
    expect(body.xpAwarded).toBe(30);
    expect(body.alreadyCompleted).toBe(false);
    await app.close();
  });

  it("پاسخ تکراری نتیجه ذخیره‌شده را برمی‌گرداند و UPDATE دوم ندارد", async () => {
    const completedRow = {
      ...pendingRow,
      status: "completed",
      chosen_index: 0,
      xp_awarded: 30,
      completed_at: ISO_NOW,
    };
    const db = fakeDb(
      usersHandler,
      settingHandler("gamification_enabled", true),
      settingHandler("daily_challenge_enabled", true),
      (sql) =>
        sql.includes("FROM daily_challenges WHERE user_id = $1 AND day = $2::date")
          ? { rows: [completedRow] }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/gamification/daily-challenge/answer",
      headers: bearer(app, USER_ID),
      payload: { choice: 1 },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { alreadyCompleted: boolean }).alreadyCompleted).toBe(true);
    expect(db.queries.some((q) => q.sql.includes("UPDATE daily_challenges"))).toBe(false);
    await app.close();
  });

  it("بدون چالش امروز، یکی از مواد/پایه کاربر می‌سازد و پاسخ درست را پنهان نگه می‌دارد", async () => {
    const payload = {
      title: "چالش کسر",
      prompt: "نصف ۸ چند است؟",
      choices: ["۲", "۳", "۴", "۵"],
      correctIndex: 2,
      explanation: "۸ تقسیم بر ۲",
    };
    const providers = fakeProviders({
      chat: {
        chat: async function* () {
          yield JSON.stringify(payload);
        },
      },
    });
    const db = fakeDb(
      usersHandler,
      settingHandler("gamification_enabled", true),
      settingHandler("daily_challenge_enabled", true),
      (sql) =>
        sql.includes("SELECT grade_level FROM users") ? { rows: [{ grade_level: "ششم" }] } : undefined,
      (sql, params) =>
        sql.includes("INSERT INTO daily_challenges")
          ? {
              rows: [
                {
                  id: CHALLENGE_ID,
                  user_id: USER_ID,
                  day: params[1],
                  title: params[2],
                  prompt: params[3],
                  choices: params[4],
                  correct_index: params[5],
                  explanation: params[6],
                  xp_reward: params[7],
                  status: "pending",
                  chosen_index: null,
                  xp_awarded: null,
                  completed_at: null,
                  created_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM daily_challenges WHERE user_id") ? { rows: [] } : undefined),
      catchAllHandler,
    );
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "GET",
      url: "/v1/gamification/daily-challenge/today",
      headers: bearer(app, USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { challenge: Record<string, unknown> };
    expect(body.challenge["prompt"]).toBe("نصف ۸ چند است؟");
    expect(body.challenge).not.toHaveProperty("correctIndex");
    await app.close();
  });

  it("دو درخواست هم‌زمان چالش امروز فقط یک بار مدل را صدا می‌زنند", async () => {
    const payload = {
      title: "چالش کسر",
      prompt: "نصف ۸ چند است؟",
      choices: ["۲", "۳", "۴", "۵"],
      correctIndex: 2,
      explanation: "۸ تقسیم بر ۲",
    };
    let modelCalls = 0;
    const gateControl: { release: (() => void) | null } = { release: null };
    const gate = new Promise<void>((resolve) => {
      gateControl.release = resolve;
    });
    const providers = fakeProviders({
      chat: {
        chat: async function* () {
          modelCalls += 1;
          await gate;
          yield JSON.stringify(payload);
        },
      },
    });
    const db = fakeDb(
      usersHandler,
      settingHandler("gamification_enabled", true),
      settingHandler("daily_challenge_enabled", true),
      (sql) =>
        sql.includes("SELECT grade_level FROM users") ? { rows: [{ grade_level: "ششم" }] } : undefined,
      (sql, params) =>
        sql.includes("INSERT INTO daily_challenges")
          ? {
              rows: [
                {
                  id: CHALLENGE_ID,
                  user_id: USER_ID,
                  day: params[1],
                  title: params[2],
                  prompt: params[3],
                  choices: params[4],
                  correct_index: params[5],
                  explanation: params[6],
                  xp_reward: params[7],
                  status: "pending",
                  chosen_index: null,
                  xp_awarded: null,
                  completed_at: null,
                  created_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM daily_challenges WHERE user_id") ? { rows: [] } : undefined),
      catchAllHandler,
    );
    const app = await makeTestApp({ db, providers });
    const first = app.inject({
      method: "GET",
      url: "/v1/gamification/daily-challenge/today",
      headers: bearer(app, USER_ID),
    });
    const second = app.inject({
      method: "GET",
      url: "/v1/gamification/daily-challenge/today",
      headers: bearer(app, USER_ID),
    });
    // صبر کوتاه تا هر دو درخواست به نقطه انتظار مشترک برسند، سپس آزادسازی مدل.
    await new Promise((resolve) => setTimeout(resolve, 20));
    gateControl.release?.();
    const [firstResponse, secondResponse] = await Promise.all([first, second]);
    expect(firstResponse.statusCode).toBe(200);
    expect(secondResponse.statusCode).toBe(200);
    expect(modelCalls).toBe(1);
    expect(db.queries.filter((query) => query.sql.includes("INSERT INTO daily_challenges"))).toHaveLength(1);
    const firstBody = firstResponse.json() as { challenge: Record<string, unknown> };
    const secondBody = secondResponse.json() as { challenge: Record<string, unknown> };
    expect(firstBody.challenge["id"]).toBe(CHALLENGE_ID);
    expect(secondBody.challenge["id"]).toBe(CHALLENGE_ID);
    await app.close();
  });
});

describe("زمان مطالعه heartbeat", () => {
  it("مقدار بزرگ‌تر از سقف سرور به همان سقف بریده می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      settingHandler("study_time_enabled", true),
      (sql, params) =>
        sql.includes("INSERT INTO study_time_daily")
          ? { rows: [{ day: params[1], seconds: Number(params[2]) + 60 }] }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/study/heartbeat",
      headers: bearer(app, USER_ID),
      payload: { seconds: 600 },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { addedSeconds: number; totalSeconds: number };
    expect(body.addedSeconds).toBe(60);
    expect(body.totalSeconds).toBe(120);
    const insert = db.queries.find((q) => q.sql.includes("INSERT INTO study_time_daily"));
    expect(insert?.params[2]).toBe(60);
    await app.close();
  });

  it("با خاموش‌بودن تنظیم، heartbeat با 503 رد می‌شود", async () => {
    const db = fakeDb(usersHandler, settingHandler("study_time_enabled", false), catchAllHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/study/heartbeat",
      headers: bearer(app, USER_ID),
      payload: { seconds: 30 },
    });
    expect(response.statusCode).toBe(503);
    await app.close();
  });

  it("خلاصه زمان مطالعه روزهای اخیر را فقط‌خواندنی برمی‌گرداند", async () => {
    const today = tehranDayKey();
    const db = fakeDb(
      usersHandler,
      settingHandler("study_time_enabled", true),
      (sql) =>
        sql.includes("FROM study_time_daily")
          ? { rows: [{ day: today, seconds: 1800 }] }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/study/summary?days=7",
      headers: bearer(app, USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      enabled: boolean;
      days: Array<{ day: string; seconds: number; minutes: number }>;
      totalSeconds: number;
      totalMinutes: number;
      todaySeconds: number;
    };
    expect(body.enabled).toBe(true);
    expect(body.days).toHaveLength(7);
    expect(body.days[6]?.day).toBe(today);
    expect(body.days[6]?.seconds).toBe(1800);
    expect(body.totalSeconds).toBe(1800);
    expect(body.totalMinutes).toBe(30);
    expect(body.todaySeconds).toBe(1800);
    await app.close();
  });

  it("خلاصه زمان مطالعه با تنظیم خاموش، صفر و enabled=false برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      settingHandler("study_time_enabled", false),
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/study/summary",
      headers: bearer(app, USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { enabled: boolean; totalSeconds: number; days: unknown[] };
    expect(body.enabled).toBe(false);
    expect(body.totalSeconds).toBe(0);
    expect(body.days).toHaveLength(7);
    await app.close();
  });
});

describe("ایمیل رضایت والد و سن دقیق", () => {
  function consentDb(overrides: Record<string, unknown>): ReturnType<typeof fakeDb> {
    return fakeDb(
      linkedChildHandler(overrides),
      (sql) => (sql.includes("SELECT email FROM users") ? { rows: [{ email: "parent@example.com" }] } : undefined),
      (sql) =>
        sql.includes("parent_consent_at = now()")
          ? { rows: [{ parent_email: "parent@example.com", parent_consent_at: ISO_NOW }] }
          : undefined,
      usersHandler,
      auditHandler,
      catchAllHandler,
    );
  }

  it("با SMTP تنظیم‌شده ایمیل رضایت فرستاده می‌شود و emailSent=true است", async () => {
    const sent: Array<{ to: string }> = [];
    const mailer: Mailer = {
      configured: true,
      async sendConsentEmail(input) {
        sent.push({ to: input.to });
        return true;
      },
      async sendSafetyAlertEmail() {
        return true;
      },
      async sendWeeklyDigestEmail() {
        return true;
      },
    };
    const db = consentDb({ birth_date_text: "2016-01-01", birth_year: 2016 });
    const app = await makeTestApp({ db, mailer });
    const response = await app.inject({
      method: "POST",
      url: `/v1/family/children/${TARGET_USER_ID}/consent`,
      headers: bearer(app, PARENT_ID),
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { emailSent: boolean }).emailSent).toBe(true);
    expect(sent).toEqual([{ to: "parent@example.com" }]);
    await app.close();
  });

  it("دانش‌آموزی که فقط یک روز تا ۱۳سالگی دقیق مانده، رضایت می‌گیرد (تقریب سالی رد می‌کرد)", async () => {
    const today = new Date(`${tehranDayKey()}T00:00:00Z`);
    const thirteenthMinusOne = new Date(
      Date.UTC(today.getUTCFullYear() - 13, today.getUTCMonth(), today.getUTCDate() + 1),
    );
    const birthDate = thirteenthMinusOne.toISOString().slice(0, 10);
    const db = consentDb({
      birth_date_text: birthDate,
      birth_year: Number(birthDate.slice(0, 4)),
    });
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/family/children/${TARGET_USER_ID}/consent`,
      headers: bearer(app, PARENT_ID),
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { emailSent: boolean }).emailSent).toBe(false);
    await app.close();
  });
});

describe("پروفایل با تاریخ تولد کامل", () => {
  it("birthDate ذخیره و در پاسخ برمی‌گردد؛ تاریخ آینده رد می‌شود", async () => {
    const db = fakeDb(
      (sql, params) =>
        sql.includes("UPDATE users SET")
          ? {
              rows: [
                userRow({
                  id: TARGET_USER_ID,
                  birth_date_text: params[5],
                  birth_year: params[4],
                }),
              ],
            }
          : undefined,
      usersHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const ok = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app, TARGET_USER_ID),
      payload: { birthDate: "2010-05-01" },
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.json() as { birthDate: string; birthYear: number };
    expect(body.birthDate).toBe("2010-05-01");
    expect(body.birthYear).toBe(2010);

    const future = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app, TARGET_USER_ID),
      payload: { birthDate: "2999-01-01" },
    });
    expect(future.statusCode).toBe(422);
    await app.close();
  });
});

describe("عضویت کلاس با جست‌وجوی ایندکس‌دار و طرح درس معلم", () => {
  const classRow = {
    id: CLASS_ID,
    teacher_user_id: TEACHER_ID,
    name: "ریاضی نهم",
    join_code_hash: OTP_HASH_ABC234,
    join_code_lookup: "lookup-hash",
    created_at: ISO_NOW,
  };

  it("عضویت فقط با lookup است و اسکن قدیمی scrypt اجرا نمی‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("SELECT name FROM users WHERE id = $1") ? { rows: [{ name: "معلم ریاضی" }] } : undefined),
      (sql) =>
        sql.includes("SELECT * FROM teacher_classes WHERE join_code_lookup = $1") ? { rows: [classRow] } : undefined,
      (sql) => (sql.includes("FROM class_members") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO class_members") ? { rows: [{ id: CLASS_ID, joined_at: ISO_NOW }] } : undefined,
      usersHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/classes/join",
      headers: bearer(app, TARGET_USER_ID),
      payload: { code: "abc234" },
    });
    expect(response.statusCode).toBe(201);
    expect(db.queries.some((q) => q.sql.includes("WHERE join_code_lookup IS NULL"))).toBe(false);
    await app.close();
  });

  const lessonPayload = {
    objectives: ["کسر را بشناسد"],
    outline: ["تعریف کسر", "مثال"],
    activities: ["کار گروهی"],
    assessment: "تمرین پایانی",
    worksheet: [
      { prompt: "نصف ۸ چند است؟", answer: "۴" },
      { prompt: "نصف ۱۰ چند است؟", answer: "۵" },
      { prompt: "نصف ۶ چند است؟", answer: "۳" },
      { prompt: "نصف ۱۲ چند است؟", answer: "۶" },
      { prompt: "نصف ۴ چند است؟", answer: "۲" },
    ],
    quiz: [
      {
        question: "نصف ۸ چند است؟",
        options: ["۲", "۴", "۶", "۸"],
        correctIndex: 1,
        explanation: "۸ تقسیم بر ۲ برابر ۴ است.",
      },
      {
        question: "نصف ۱۰ چند است؟",
        options: ["۳", "۴", "۵", "۶"],
        correctIndex: 2,
        explanation: "۱۰ تقسیم بر ۲ برابر ۵ است.",
      },
      {
        question: "نصف ۶ چند است؟",
        options: ["۲", "۳", "۴", "۵"],
        correctIndex: 1,
        explanation: "۶ تقسیم بر ۲ برابر ۳ است.",
      },
    ],
  };

  function lessonRowFromParams(
    sql: string,
    params: unknown[],
  ): { rows: Record<string, unknown>[] } | undefined {
    if (!sql.includes("INSERT INTO teacher_lessons")) return undefined;
    return {
      rows: [
        {
          id: LESSON_ID,
          teacher_user_id: params[0],
          class_id: params[1],
          title: params[2],
          grade: params[3],
          topic: params[4],
          source_text: params[5],
          plan: JSON.parse(params[6] as string) as unknown,
          worksheet: JSON.parse(params[7] as string) as unknown,
          quiz: JSON.parse(params[8] as string) as unknown,
          created_at: ISO_NOW,
          updated_at: ISO_NOW,
        },
      ],
    };
  }

  it("معلم از متن درس طرح و برگه می‌سازد؛ دانش‌آموز 403 می‌گیرد", async () => {
    const providers = fakeProviders({
      chat: {
        chat: async function* () {
          yield JSON.stringify(lessonPayload);
        },
      },
    });
    const db = fakeDb(usersHandler, lessonRowFromParams, auditHandler, catchAllHandler);
    const app = await makeTestApp({ db, providers });
    const created = await app.inject({
      method: "POST",
      url: "/v1/teacher/lessons",
      headers: bearer(app, TEACHER_ID),
      payload: {
        title: "کسرها",
        grade: "ششم",
        topic: "مفهوم کسر",
        sourceText: "کسر یعنی قسمت‌های برابر یک چیز کامل.",
      },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json() as {
      title: string;
      topic: string | null;
      worksheet: unknown[];
      quiz: Array<{ options: string[]; correctIndex: number }>;
    };
    expect(body.title).toBe("کسرها");
    expect(body.topic).toBe("مفهوم کسر");
    expect(body.worksheet).toHaveLength(5);
    expect(body.quiz).toHaveLength(3);
    expect(body.quiz[0]?.correctIndex).toBe(1);

    const denied = await app.inject({
      method: "POST",
      url: "/v1/teacher/lessons",
      headers: bearer(app, TARGET_USER_ID),
      payload: { title: "کسرها", sourceText: "متن درس" },
    });
    expect(denied.statusCode).toBe(403);
    await app.close();
  });

  it("خروجی DOCX طرح درس جدول تمرین و پاسخ‌نامه دارد و مالک دیگر 404 می‌گیرد", async () => {
    const lessonRow = {
      id: LESSON_ID,
      teacher_user_id: TEACHER_ID,
      class_id: null,
      title: "کسرها",
      grade: "ششم",
      topic: "مفهوم کسر",
      source_text: "متن",
      plan: {
        objectives: lessonPayload.objectives,
        outline: lessonPayload.outline,
        activities: lessonPayload.activities,
        assessment: lessonPayload.assessment,
      },
      worksheet: lessonPayload.worksheet,
      quiz: lessonPayload.quiz,
      created_at: ISO_NOW,
      updated_at: ISO_NOW,
    };
    const db = fakeDb(
      usersHandler,
      (sql, params) =>
        sql.includes("FROM teacher_lessons WHERE id = $1 AND teacher_user_id = $2")
          ? params[1] === TEACHER_ID
            ? { rows: [lessonRow] }
            : { rows: [] }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const docx = await app.inject({
      method: "GET",
      url: `/v1/teacher/lessons/${LESSON_ID}/export?format=docx`,
      headers: bearer(app, TEACHER_ID),
    });
    expect(docx.statusCode).toBe(200);
    expect(docx.rawPayload.subarray(0, 2).toString("latin1")).toBe("PK");
    const docxXml = docx.rawPayload.toString("utf8");
    expect(docxXml).toContain("<w:tbl>");
    expect(docxXml).toContain("موضوع: مفهوم کسر");
    expect(docxXml).toContain("آزمون چندگزینه‌ای");
    expect(docxXml).toContain("۸ تقسیم بر ۲ برابر ۴ است.");

    const other = await app.inject({
      method: "GET",
      url: `/v1/teacher/lessons/${LESSON_ID}`,
      headers: bearer(app, "56565656-5656-4565-8565-565656565656"),
    });
    // کاربر ناشناخته در این دیتابیس جعلی نقش معلم ندارد و مسیر مالکیت هم خالی است؛ هر دو یعنی دسترسی بسته است.
    expect([403, 404]).toContain(other.statusCode);
    await app.close();
  });
});
