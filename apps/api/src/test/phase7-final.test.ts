import { describe, expect, it } from "vitest";
import type { ChildProgress, GamificationStatus } from "../lib/gamification.js";
import { tehranDayKey } from "../lib/gamification.js";
import type { Mailer, WeeklyDigestEmailInput } from "../lib/mailer.js";
import {
  buildWeeklyDigestText,
  processDueWeeklyDigests,
  type WeeklyDigestOverview,
} from "../lib/weeklyDigest.js";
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
 * تست‌های دور نهایی فاز ۷: خلاصه هفتگی والد (تنظیم اعلان، کارگر سررسید، ایمیل
 * اختیاری)، دقایق مطالعه در کارت فرزند، آزمون طرح درس معلم و فهرست/لغو
 * لینک‌های خانواده در پنل ادمین با کنترل دسترسی و audit.
 */

const PARENT_ID = "67676767-6767-4676-8676-676767676767";
const TEACHER_ID = "78787878-7878-4787-8787-787878787878";
const ADMIN_ID = "90909090-9090-4909-8909-909090909090";
const LINK_ID = "efefefef-efef-4efe-8efe-efefefefefef";
const LESSON_ID = "34343434-3434-4343-8343-343434343434";
const NOTIFICATION_ID = "abababab-abab-4aba-8aba-abababababab";
const ISO_NOW = "2026-12-15T10:00:00.000Z";

const usersHandler: FakeHandler = (sql, params) =>
  sql.includes("FROM users WHERE id = $1")
    ? {
        rows: [
          userRow({
            id: params[0] as string,
            role:
              params[0] === PARENT_ID
                ? "parent"
                : params[0] === TEACHER_ID
                  ? "teacher"
                  : params[0] === ADMIN_ID
                    ? "admin"
                    : "student",
          }),
        ],
      }
    : undefined;

const adminHandler =
  (role: string): FakeHandler =>
  (sql) =>
    sql.includes("FROM admin_members") ? { rows: [{ role }] } : undefined;

const auditHandler: FakeHandler = (sql) =>
  sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined;

const catchAllHandler: FakeHandler = () => ({ rows: [] });

const settingHandler =
  (key: string, value: boolean | number): FakeHandler =>
  (sql, params) =>
    sql.includes("FROM app_settings") && params[0] === key
      ? { rows: [{ value, updated_by: null, updated_at: ISO_NOW }] }
      : undefined;

function linkedChildRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: TARGET_USER_ID,
    name: "سارا",
    email: null,
    role: "student",
    grade_level: "نهم",
    birth_year: 2012,
    birth_date: null,
    birth_date_text: "2012-01-01",
    parent_email: null,
    parent_consent_at: null,
    ...overrides,
  };
}

const linkedChildHandler =
  (overrides: Record<string, unknown> = {}): FakeHandler =>
  (sql) =>
    sql.includes("l.parent_user_id = $1 AND l.child_user_id = $2") && sql.includes("l.status = 'active'")
      ? { rows: [linkedChildRow(overrides)] }
      : undefined;

const studyTimeHandler: FakeHandler = (sql) =>
  sql.includes("FROM study_time_daily")
    ? { rows: [{ day: tehranDayKey(), seconds: 900 }] }
    : undefined;

const parentSetting = settingHandler("parent_enabled", true);

function childProgress(overrides: Partial<ChildProgress> = {}): ChildProgress {
  return {
    totalPreps: 2,
    totalTopics: 10,
    masteredCount: 3,
    learningCount: 4,
    averageMasteryScore: 72,
    topics: [{ title: "کسرها", prepTitle: "ریاضی", mastery: "mastered", masteryScore: 90 }],
    recentQuizzes: [{ title: "کوییز ریاضی", score: 80, finishedAt: ISO_NOW }],
    activityLast7Days: [{ day: "2026-12-15", events: 3 }],
    studyTimeLast7Days: [{ day: "2026-12-15", minutes: 85 }],
    totalStudyMinutesLast7Days: 85,
    usageLast30Days: { events: 5, tokensIn: 100, tokensOut: 200 },
    plan: "plus",
    planEndsAt: null,
    ...overrides,
  };
}

function gamification(overrides: Partial<GamificationStatus> = {}): GamificationStatus {
  return {
    streakDays: 4,
    longestStreak: 6,
    lastStudyDay: "2026-12-15",
    xp: 120,
    badges: [],
    earnedBadges: [],
    ...overrides,
  };
}

function captureMailer(): Mailer & { digestEmails: WeeklyDigestEmailInput[] } {
  const digestEmails: WeeklyDigestEmailInput[] = [];
  return {
    configured: true,
    digestEmails,
    async sendConsentEmail() {
      return true;
    },
    async sendSafetyAlertEmail() {
      return true;
    },
    async sendWeeklyDigestEmail(input) {
      digestEmails.push(input);
      return true;
    },
  };
}

describe("کارت فرزند والد: دقایق هفته، تنظیم اعلان و آخرین خلاصه", () => {
  it("فهرست فرزندان دقایق مطالعه ۷ روز، وضعیت اعلان هفتگی و زمان آخرین خلاصه را برمی‌گرداند", async () => {
    const db = fakeDb(
      parentSetting,
      usersHandler,
      (sql) =>
        sql.includes("FROM parent_links l JOIN users u ON u.id = l.child_user_id")
          ? {
              rows: [
                {
                  link_id: LINK_ID,
                  linked_at: ISO_NOW,
                  weekly_digest_enabled: true,
                  last_digest_at: "2026-12-10T08:00:00.000Z",
                  ...linkedChildRow(),
                },
              ],
            }
          : undefined,
      studyTimeHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/family/children",
      headers: bearer(app, PARENT_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{
        weeklyDigestEnabled: boolean;
        lastDigestAt: string | null;
        studyMinutesLast7Days: number;
      }>;
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.weeklyDigestEnabled).toBe(true);
    expect(body.items[0]?.lastDigestAt).toBe("2026-12-10T08:00:00.000Z");
    expect(body.items[0]?.studyMinutesLast7Days).toBe(15);
    await app.close();
  });

  it("والد اعلان هفتگی را روشن/خاموش می‌کند و audit ثبت می‌شود", async () => {
    const db = fakeDb(
      parentSetting,
      settingHandler("parent_weekly_digest_enabled", true),
      usersHandler,
      linkedChildHandler(),
      (sql, params) =>
        sql.includes("UPDATE parent_links SET weekly_digest_enabled = $3")
          ? {
              rows: [
                {
                  id: LINK_ID,
                  weekly_digest_enabled: params[2],
                  last_digest_at: null,
                },
              ],
            }
          : undefined,
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/family/children/${TARGET_USER_ID}/notifications`,
      headers: bearer(app, PARENT_ID),
      payload: { weeklyDigest: true },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      childId: TARGET_USER_ID,
      weeklyDigestEnabled: true,
      lastDigestAt: null,
    });
    const update = db.queries.find((q) => q.sql.includes("UPDATE parent_links SET weekly_digest_enabled = $3"));
    expect(update?.params).toEqual([PARENT_ID, TARGET_USER_ID, true]);
    const audit = db.queries.find((q) => q.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("family.notification.update");
    expect(String(audit?.params[4])).toContain('"weeklyDigest":true');
    await app.close();
  });

  it("اگر مدیریت اعلان هفتگی را خاموش کرده باشد PATCH روشن‌کردن 503 می‌دهد", async () => {
    const db = fakeDb(
      parentSetting,
      settingHandler("parent_weekly_digest_enabled", false),
      usersHandler,
      linkedChildHandler(),
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/family/children/${TARGET_USER_ID}/notifications`,
      headers: bearer(app, PARENT_ID),
      payload: { weeklyDigest: true },
    });
    expect(response.statusCode).toBe(503);
    expect(db.queries.some((q) => q.sql.includes("UPDATE parent_links SET weekly_digest_enabled"))).toBe(false);
    await app.close();
  });

  it("برای فرزند لینک‌نشده PATCH با 404 بسته می‌شود (BOLA)", async () => {
    const db = fakeDb(
      parentSetting,
      settingHandler("parent_weekly_digest_enabled", true),
      usersHandler,
      (sql) =>
        sql.includes("l.parent_user_id = $1 AND l.child_user_id = $2") && sql.includes("l.status = 'active'")
          ? { rows: [] }
          : undefined,
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/family/children/${TARGET_USER_ID}/notifications`,
      headers: bearer(app, PARENT_ID),
      payload: { weeklyDigest: false },
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("والد موضوع‌های مسدود و هشدار ایمنی فرزند را ذخیره می‌کند", async () => {
    const db = fakeDb(
      parentSetting,
      usersHandler,
      linkedChildHandler(),
      (sql) =>
        sql.includes("FROM parental_controls WHERE child_user_id = $1")
          ? { rows: [{ blocked_topics: ["بازی"], crisis_alerts_enabled: true }] }
          : undefined,
      (sql, params) =>
        sql.includes("INSERT INTO parental_controls")
          ? {
              rows: [
                {
                  blocked_topics: params[2],
                  crisis_alerts_enabled: params[3],
                  updated_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/family/children/${TARGET_USER_ID}/controls`,
      headers: bearer(app, PARENT_ID),
      payload: { blockedTopics: ["بازی", "خشونت", "بازی"], crisisAlertsEnabled: false },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      childId: TARGET_USER_ID,
      blockedTopics: ["بازی", "خشونت"],
      crisisAlertsEnabled: false,
    });
    const audit = db.queries.find((q) => q.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("family.controls.update");
    await app.close();
  });

  it("کنترل والدین برای فرزند لینک‌نشده 404 است", async () => {
    const db = fakeDb(
      parentSetting,
      usersHandler,
      (sql) =>
        sql.includes("l.parent_user_id = $1 AND l.child_user_id = $2") && sql.includes("l.status = 'active'")
          ? { rows: [] }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: `/v1/family/children/${TARGET_USER_ID}/controls`,
      headers: bearer(app, PARENT_ID),
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("جزئیات فرزند آخرین خلاصه هفتگی ذخیره‌شده را برمی‌گرداند", async () => {
    const db = fakeDb(
      parentSetting,
      usersHandler,
      (sql) =>
        sql.includes("FROM parent_links l JOIN users u ON u.id = l.child_user_id")
          ? { rows: [linkedChildRow()] }
          : undefined,
      (sql) =>
        sql.includes("FROM parent_links") && sql.includes("weekly_digest_enabled") && sql.includes("LIMIT 1")
          ? {
              rows: [
                {
                  id: LINK_ID,
                  created_at: ISO_NOW,
                  weekly_digest_enabled: false,
                  last_digest_at: "2026-12-09T08:00:00.000Z",
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM notifications") && sql.includes("weekly_digest")
          ? {
              rows: [
                {
                  title: "خلاصه هفتگی سارا",
                  body: "زنجیره مطالعه: ۴ روز پیاپی",
                  created_at: "2026-12-09T08:00:00.000Z",
                },
              ],
            }
          : undefined,
      studyTimeHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: `/v1/family/children/${TARGET_USER_ID}`,
      headers: bearer(app, PARENT_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      weeklyDigestEnabled: boolean;
      lastDigestAt: string | null;
      studyMinutesLast7Days: number;
      lastDigest: { title: string; body: string | null; createdAt: string | null } | null;
    };
    expect(body.weeklyDigestEnabled).toBe(false);
    expect(body.lastDigestAt).toBe("2026-12-09T08:00:00.000Z");
    expect(body.studyMinutesLast7Days).toBe(15);
    expect(body.lastDigest).toEqual({
      title: "خلاصه هفتگی سارا",
      body: "زنجیره مطالعه: ۴ روز پیاپی",
      createdAt: "2026-12-09T08:00:00.000Z",
    });
    await app.close();
  });
});

describe("کارگر خلاصه هفتگی والد", () => {
  const dueLink = {
    id: LINK_ID,
    parent_user_id: PARENT_ID,
    child_user_id: TARGET_USER_ID,
    last_digest_at: null,
    parent_name: "والد نمونه",
    parent_email: "parent@example.com",
    child_name: "سارا",
  };

  function digestDb(options: { claim?: boolean; insertFails?: boolean } = {}) {
    return fakeDb(
      settingHandler("parent_weekly_digest_enabled", true),
      settingHandler("parent_weekly_digest_interval_days", 7),
      settingHandler("parent_weekly_digest_email_enabled", true),
      (sql) =>
        sql.includes("FROM parent_links l") && sql.includes("JOIN users pu")
          ? { rows: [dueLink] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE parent_links SET last_digest_at = now()")
          ? { rows: options.claim === false ? [] : [{ id: LINK_ID }] }
          : undefined,
      (sql) => {
        if (sql.includes("INSERT INTO notifications")) {
          if (options.insertFails) throw new Error("insert failed");
          return { rows: [{ id: NOTIFICATION_ID }] };
        }
        return undefined;
      },
      (sql) => (sql.includes("UPDATE parent_links SET last_digest_at = $2") ? { rows: [] } : undefined),
      catchAllHandler,
    );
  }

  const loadOverview = async (): Promise<WeeklyDigestOverview> => ({
    gamification: gamification(),
    progress: childProgress(),
  });

  it("متن خلاصه شامل زنجیره، دقایق مطالعه، موضوع‌های مسلط و پلن است", () => {
    const text = buildWeeklyDigestText({
      childName: "سارا",
      gamification: gamification(),
      progress: childProgress(),
    });
    expect(text).toContain("سارا");
    expect(text).toContain("4 روز پیاپی");
    expect(text).toContain("85 دقیقه");
    expect(text).toContain("3 از 10");
    expect(text).toContain("plus");
  });

  it("با خاموش‌بودن تنظیم مدیریتی هیچ کاری انجام نمی‌شود", async () => {
    const db = fakeDb(settingHandler("parent_weekly_digest_enabled", false));
    const mailer = captureMailer();
    const summary = await processDueWeeklyDigests({
      db,
      mailer,
      env: { WEB_ORIGIN: "http://localhost:3000" },
      loadOverview,
    });
    expect(summary).toMatchObject({ enabled: false, checked: 0, sent: 0 });
    expect(mailer.digestEmails).toHaveLength(0);
  });

  it("لینک سررسیدشده را claim می‌کند، اعلان می‌سازد و ایمیل می‌فرستد", async () => {
    const db = digestDb();
    const mailer = captureMailer();
    const summary = await processDueWeeklyDigests({
      db,
      mailer,
      env: { WEB_ORIGIN: "https://dana.example" },
      loadOverview,
    });
    expect(summary).toEqual({
      enabled: true,
      checked: 1,
      sent: 1,
      notifications: 1,
      emailsSent: 1,
      skipped: 0,
      failed: 0,
    });
    const insert = db.queries.find((q) => q.sql.includes("INSERT INTO notifications"));
    expect(insert?.sql).toContain("'weekly_digest'");
    expect(insert?.params[0]).toBe(PARENT_ID);
    expect(String(insert?.params[2])).toContain("85 دقیقه");
    expect(JSON.parse(String(insert?.params[3]))).toMatchObject({
      childId: TARGET_USER_ID,
      linkId: LINK_ID,
      streakDays: 4,
      studyMinutesLast7Days: 85,
    });
    expect(mailer.digestEmails).toHaveLength(1);
    expect(mailer.digestEmails[0]).toMatchObject({
      to: "parent@example.com",
      childName: "سارا",
      dashboardUrl: "https://dana.example/a/parent",
    });
    const dueQuery = db.queries.find((q) => q.sql.includes("FROM parent_links l") && q.sql.includes("JOIN users pu"));
    expect(dueQuery?.params).toEqual([7]);
    await expect(
      processDueWeeklyDigests({
        db: digestDb({ claim: false }),
        mailer: captureMailer(),
        env: { WEB_ORIGIN: "http://localhost:3000" },
        loadOverview,
      }),
    ).resolves.toMatchObject({ sent: 0, skipped: 1, notifications: 0, emailsSent: 0 });
  });

  it("اگر ثبت اعلان شکست بخورد، مهر آخرین ارسال برمی‌گردد و در اجرای بعدی دوباره تلاش می‌شود", async () => {
    const db = digestDb({ insertFails: true });
    const summary = await processDueWeeklyDigests({
      db,
      mailer: captureMailer(),
      env: { WEB_ORIGIN: "http://localhost:3000" },
      loadOverview,
    });
    expect(summary).toMatchObject({ sent: 0, failed: 1, notifications: 0, emailsSent: 0 });
    const rollback = db.queries.find((q) => q.sql.includes("UPDATE parent_links SET last_digest_at = $2"));
    expect(rollback?.params).toEqual([LINK_ID, null]);
  });

  it("با خاموش‌بودن ایمیل خلاصه، اعلان درون‌برنامه‌ای ثبت می‌شود ولی ایمیلی نمی‌رود", async () => {
    const db = fakeDb(
      settingHandler("parent_weekly_digest_enabled", true),
      settingHandler("parent_weekly_digest_interval_days", 7),
      settingHandler("parent_weekly_digest_email_enabled", false),
      (sql) =>
        sql.includes("FROM parent_links l") && sql.includes("JOIN users pu") ? { rows: [dueLink] } : undefined,
      (sql) =>
        sql.includes("UPDATE parent_links SET last_digest_at = now()") ? { rows: [{ id: LINK_ID }] } : undefined,
      (sql) => (sql.includes("INSERT INTO notifications") ? { rows: [{ id: NOTIFICATION_ID }] } : undefined),
      catchAllHandler,
    );
    const mailer = captureMailer();
    const summary = await processDueWeeklyDigests({
      db,
      mailer,
      env: { WEB_ORIGIN: "http://localhost:3000" },
      loadOverview,
    });
    expect(summary).toMatchObject({ notifications: 1, emailsSent: 0, sent: 1 });
    expect(mailer.digestEmails).toHaveLength(0);
  });
});

describe("طرح درس معلم: تعداد سؤال آزمون از تنظیم ادمین در پرامپت", () => {
  it("تنظیم teacher_lesson_quiz_questions در پرامپت و خروجی اعمال می‌شود", async () => {
    const prompts: string[] = [];
    const payload = {
      objectives: ["کسر را بشناسد"],
      outline: ["تعریف کسر", "مثال"],
      worksheet: [
        { prompt: "نصف ۸ چند است؟", answer: "۴" },
        { prompt: "نصف ۱۰ چند است؟", answer: "۵" },
        { prompt: "نصف ۶ چند است؟", answer: "۳" },
      ],
      quiz: [
        { question: "س۱", options: ["۱", "۲", "۳", "۴"], correctIndex: 0, explanation: "توضیح" },
        { question: "س۲", options: ["۱", "۲", "۳", "۴"], correctIndex: 1, explanation: "توضیح" },
        { question: "س۳", options: ["۱", "۲", "۳", "۴"], correctIndex: 2, explanation: "توضیح" },
      ],
    };
    const providers = fakeProviders({
      chat: {
        chat: async function* (...args: unknown[]) {
          prompts.push(JSON.stringify(args));
          yield JSON.stringify(payload);
        },
      },
    });
    const db = fakeDb(
      usersHandler,
      settingHandler("teacher_lessons_enabled", true),
      settingHandler("teacher_lesson_quiz_questions", 7),
      settingHandler("teacher_lesson_max_tokens", 4096),
      (sql, params) =>
        sql.includes("INSERT INTO teacher_lessons")
          ? {
              rows: [
                {
                  id: LESSON_ID,
                  teacher_user_id: params[0],
                  class_id: params[1],
                  title: params[2],
                  grade: params[3],
                  topic: params[4],
                  source_text: params[5],
                  plan: JSON.parse(String(params[6])) as unknown,
                  worksheet: JSON.parse(String(params[7])) as unknown,
                  quiz: JSON.parse(String(params[8])) as unknown,
                  created_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: "/v1/teacher/lessons",
      headers: bearer(app, TEACHER_ID),
      payload: {
        title: "کسرها",
        topic: "مفهوم کسر",
        sourceText: "کسر یعنی قسمت‌های برابر یک چیز کامل.",
      },
    });
    expect(response.statusCode).toBe(201);
    expect(prompts.join(" ")).toContain("دقیقاً 7 سؤال");
    const body = response.json() as { topic: string | null; quiz: unknown[] };
    expect(body.topic).toBe("مفهوم کسر");
    expect(body.quiz).toHaveLength(3);
    await app.close();
  });
});

describe("پنل ادمین: فهرست و لغو لینک‌های خانواده و اجرای خلاصه هفتگی", () => {
  const familyLinkRow = {
    id: LINK_ID,
    parent_user_id: PARENT_ID,
    child_user_id: TARGET_USER_ID,
    status: "active",
    created_at: ISO_NOW,
    revoked_at: null,
    weekly_digest_enabled: true,
    last_digest_at: null,
    parent_name: "والد نمونه",
    parent_phone: "09121234567",
    parent_email: "parent@example.com",
    child_name: "سارا",
    child_phone: "09351112233",
    child_email: "child@example.com",
  };

  it("فهرست لینک‌ها با تلفن/ایمیل کامل و فیلتر وضعیت برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("support"),
      (sql) =>
        sql.includes("FROM parent_links l") && sql.includes("JOIN users pu")
          ? { rows: [familyLinkRow] }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/family/links?status=active&limit=20",
      headers: bearer(app, ADMIN_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{
        id: string;
        weeklyDigestEnabled: boolean;
        parent: { phone: string; email: string };
        child: { phone: string; email: string };
      }>;
      nextCursor: string | null;
      counts: { active: number; revoked: number };
    };
    expect(body.items).toHaveLength(1);
    expect(body.counts).toEqual({ active: 0, revoked: 0 });
    expect(body.items[0]?.weeklyDigestEnabled).toBe(true);
    expect(body.items[0]?.parent.phone).toBe("09121234567");
    expect(body.items[0]?.parent.email).toBe("parent@example.com");
    expect(body.items[0]?.child.phone).toBe("09351112233");
    expect(body.items[0]?.child.email).toBe("child@example.com");
    const listQuery = db.queries.find((q) => q.sql.includes("FROM parent_links l") && q.sql.includes("JOIN users pu"));
    expect(listQuery?.params).toEqual(["active", null, null, null, 20]);
    await app.close();
  });

  it("ادمین خلاصه هفتگی لینک را با دلیل خاموش می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("support"),
      (sql) =>
        sql.includes("UPDATE parent_links SET weekly_digest_enabled")
          ? {
              rows: [
                {
                  id: LINK_ID,
                  parent_user_id: PARENT_ID,
                  child_user_id: TARGET_USER_ID,
                  weekly_digest_enabled: false,
                },
              ],
            }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/family/links/${LINK_ID}`,
      headers: { ...bearer(app, ADMIN_ID), "x-admin-reason": "خاموش کردن خلاصه هفتگی" },
      payload: { weeklyDigestEnabled: false, reason: "والد درخواست کرده است" },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { weeklyDigestEnabled: boolean }).weeklyDigestEnabled).toBe(false);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.family.link_update");
    await app.close();
  });

  it("کاربر عادی به فهرست لینک‌ها 403 می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM admin_members") ? { rows: [] } : undefined),
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/family/links",
      headers: bearer(app, USER_ID),
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("اجرای دستی خلاصه هفتگی بدون دلیل 422 و با دلیل 200 و audit می‌شود", async () => {
    const baseHandlers: FakeHandler[] = [
      usersHandler,
      adminHandler("support"),
      settingHandler("parent_weekly_digest_enabled", true),
      settingHandler("parent_weekly_digest_interval_days", 7),
      settingHandler("parent_weekly_digest_email_enabled", true),
      (sql) =>
        sql.includes("FROM parent_links l") && sql.includes("JOIN users pu") ? { rows: [] } : undefined,
      auditHandler,
      catchAllHandler,
    ];
    const missingReasonDb = fakeDb(...baseHandlers);
    const missingReasonApp = await makeTestApp({ db: missingReasonDb });
    const noReason = await missingReasonApp.inject({
      method: "POST",
      url: "/v1/admin/family/weekly-digest/run",
      headers: bearer(missingReasonApp, ADMIN_ID),
      payload: {},
    });
    expect(noReason.statusCode).toBe(422);
    await missingReasonApp.close();

    const db = fakeDb(...baseHandlers);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/family/weekly-digest/run",
      headers: { ...bearer(app, ADMIN_ID), "x-admin-reason": "اجرای آزمایشی خلاصه هفتگی" },
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ enabled: true, checked: 0, sent: 0 });
    const audit = db.queries.find((q) => q.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.family.weekly_digest_run");
    expect(String(audit?.params[4])).toContain("اجرای آزمایشی خلاصه هفتگی");
    await app.close();
  });

  it("لغو لینک توسط ادمین بدون دلیل 422 و با دلیل 204 و audit است", async () => {
    const baseHandlers: FakeHandler[] = [
      usersHandler,
      adminHandler("support"),
      (sql) =>
        sql.includes("SET status = 'revoked'")
          ? { rows: [{ id: LINK_ID, parent_user_id: PARENT_ID, child_user_id: TARGET_USER_ID }] }
          : undefined,
      auditHandler,
      catchAllHandler,
    ];
    const noReasonDb = fakeDb(...baseHandlers);
    const noReasonApp = await makeTestApp({ db: noReasonDb });
    const denied = await noReasonApp.inject({
      method: "DELETE",
      url: `/v1/admin/family/links/${LINK_ID}`,
      headers: bearer(noReasonApp, ADMIN_ID),
    });
    expect(denied.statusCode).toBe(422);
    await noReasonApp.close();

    const db = fakeDb(...baseHandlers);
    const app = await makeTestApp({ db });
    const ok = await app.inject({
      method: "DELETE",
      url: `/v1/admin/family/links/${LINK_ID}`,
      headers: { ...bearer(app, ADMIN_ID), "x-admin-reason": "درخواست والد برای قطع دسترسی" },
    });
    expect(ok.statusCode).toBe(204);
    const audit = db.queries.find((q) => q.sql.includes("INSERT INTO audit_logs"));
    expect(String(audit?.params[4])).toContain("درخواست والد برای قطع دسترسی");
    await app.close();
  });

  it("ویژگی اعلان هفتگی در /meta/parent-teacher برای UI والد برگردانده می‌شود", async () => {
    const db = fakeDb(settingHandler("parent_weekly_digest_enabled", true), catchAllHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/meta/parent-teacher" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ weeklyDigestEnabled: true });
    await app.close();
  });
});
