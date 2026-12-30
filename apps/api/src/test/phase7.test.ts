import { describe, expect, it } from "vitest";
import { computeStreak, loadGamification, tehranDayKey, tehranYearNow } from "../lib/gamification.js";
import { hashOtp } from "../lib/otp.js";
const OTP_HASH_123456 = await hashOtp("123456");
const OTP_HASH_ABC234 = await hashOtp("ABC234");
import {
  TARGET_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeTestApp,
  userRow,
  type FakeHandler,
} from "./helpers.js";

/**
 * تست‌های فاز ۷ (خانواده، معلم، گیمیفیکیشن): دسترسی رابطه‌محور والد/معلم با
 * مرز منفی (BOLA)، کد یک‌بارمصرف لینک، انتقال اشتراک، رضایت زیر ۱۳ سال،
 * درخواست/تأیید نقش و مرز روز تهران برای streak. همه با دیتابیس ساختگی که
 * کوئری‌ها را بر اساس قطعه‌های متمایز SQL جواب می‌دهد.
 */

const PARENT_ID = "67676767-6767-4676-8676-676767676767";
const TEACHER_ID = "78787878-7878-4787-8787-787878787878";
const OTHER_TEACHER_ID = "56565656-5656-4565-8565-565656565656";
const ADMIN_ID = "90909090-9090-4909-8909-909090909090";
const ROLE_REQUEST_ID = "abababab-abab-4aba-8aba-abababababab";
const CLASS_ID = "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd";
const LINK_ID = "efefefef-efef-4efe-8efe-efefefefefef";
const LINK_CODE_ID = "12121212-1212-4121-8121-121212121212";
const ISO_NOW = "2026-12-15T10:00:00.000Z";

const ROLE_BY_ID: Record<string, string> = {
  [PARENT_ID]: "parent",
  [TEACHER_ID]: "teacher",
  [OTHER_TEACHER_ID]: "teacher",
  [ADMIN_ID]: "admin",
};

const usersHandler: FakeHandler = (sql, params) =>
  sql.includes("FROM users WHERE id = $1")
    ? {
        rows: [
          userRow({
            id: params[0] as string,
            role: ROLE_BY_ID[params[0] as string] ?? "student",
          }),
        ],
      }
    : undefined;

const phoneLookupHandler: FakeHandler = (sql) =>
  sql.includes("FROM users WHERE phone = $1")
    ? { rows: [userRow({ id: TARGET_USER_ID, phone: "09999000002" })] }
    : undefined;

const adminHandler =
  (role: string): FakeHandler =>
  (sql) =>
    sql.includes("FROM admin_members") ? { rows: [{ role }] } : undefined;

const settingHandler =
  (key: string, value: boolean): FakeHandler =>
  (sql, params) =>
    sql.includes("FROM app_settings") && params[0] === key
      ? { rows: [{ value, updated_by: null, updated_at: ISO_NOW }] }
      : undefined;

const auditHandler: FakeHandler = (sql) =>
  sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined;

const catchAllHandler: FakeHandler = () => ({ rows: [] });

interface GamificationFakeOptions {
  days?: string[];
  chat?: number;
  quiz?: number;
  mock?: number;
  reps?: number;
}

function gamificationHandlers(options: GamificationFakeOptions = {}): FakeHandler[] {
  const days = options.days ?? [tehranDayKey()];
  return [
    (sql) => (sql.includes("WITH study_days") ? { rows: days.map((day) => ({ day })) } : undefined),
    (sql) =>
      sql.includes("chat_count")
        ? {
            rows: [
              {
                chat_count: options.chat ?? 0,
                quiz_count: options.quiz ?? 0,
                mock_count: options.mock ?? 0,
                flashcard_reps: options.reps ?? 0,
              },
            ],
          }
        : undefined,
    (sql) => (sql.includes("INSERT INTO streaks") ? { rows: [] } : undefined),
    (sql) =>
      sql.includes("INSERT INTO user_badges") ? { rows: [], rowCount: 1 } : undefined,
    (sql) =>
      sql.includes("FROM user_badges")
        ? {
            rows: [
              { code: "streak_7", title_fa: "۷ روز پیاپی", icon: "flame", earned_at: ISO_NOW },
              { code: "first_quiz_complete", title_fa: "اولین کوییز کامل", icon: "quiz", earned_at: ISO_NOW },
            ],
          }
        : undefined,
  ];
}

function progressHandlers(): FakeHandler[] {
  return [
    (sql) =>
      sql.includes("prep_count")
        ? {
            rows: [
              { prep_count: 1, topic_count: 4, mastered_count: 2, learning_count: 1, average_score: 55 },
            ],
          }
        : undefined,
    (sql) =>
      sql.includes("FROM exam_topics t JOIN exam_preps")
        ? {
            rows: [
              { title: "عددهای صحیح", prep_title: "ریاضی", mastery: "mastered", mastery_score: 90 },
              { title: "کسرها", prep_title: "ریاضی", mastery: "learning", mastery_score: 50 },
            ],
          }
        : undefined,
    (sql) =>
      sql.includes("FROM quiz_attempts qa JOIN quizzes")
        ? { rows: [{ title: "کوییز ریاضی", score: 80, finished_at: ISO_NOW }] }
        : undefined,
    (sql) => (sql.includes("event_ts") ? { rows: [{ day: tehranDayKey(), events: 3 }] } : undefined),
    (sql) =>
      sql.includes("sum(tokens_in)")
        ? { rows: [{ events: 5, tokens_in: 100, tokens_out: 200 }] }
        : undefined,
    (sql) =>
      sql.includes("FROM subscriptions s JOIN plans")
        ? { rows: [{ code: "plus", ends_at: "2027-01-15T00:00:00.000Z" }] }
        : undefined,
  ];
}

function linkedChildRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: TARGET_USER_ID,
    name: "فرزند نمونه",
    email: null,
    role: "student",
    grade_level: "نهم",
    birth_year: 2010,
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

const unlinkedChildHandler: FakeHandler = (sql) =>
  sql.includes("l.parent_user_id = $1 AND l.child_user_id = $2") ? { rows: [] } : undefined;

const linkLookupHandler: FakeHandler = (sql) =>
  sql.includes("SELECT id, created_at") && sql.includes("FROM parent_links")
    ? { rows: [{ id: LINK_ID, created_at: ISO_NOW, weekly_digest_enabled: false, last_digest_at: null }] }
    : undefined;

describe("گیمیفیکیشن و مرز روز تهران", () => {
  it("streak روز تهران را با نیمه‌شب ۲۰:۳۰ UTC می‌شمرد و زنجیره‌ها درست‌اند", () => {
    // تهران UTC+3:30 است: ۲۰:۲۹:۵۹ UTC هنوز روز قبل تهران و ۲۰:۳۰ روز بعد است.
    expect(tehranDayKey("2026-01-01T20:29:59Z")).toBe("2026-01-01");
    expect(tehranDayKey("2026-01-01T20:30:00Z")).toBe("2026-01-02");
    expect(computeStreak(["2026-01-01", "2026-01-02", "2026-01-03"], "2026-01-03")).toEqual({
      current: 3,
      longest: 3,
      lastDay: "2026-01-03",
    });
    // دیروزِ جاافتاده زنجیره امروز را نمی‌شکند (هنوز یک روز کامل رد نشده).
    expect(computeStreak(["2026-01-01", "2026-01-03"], "2026-01-03").current).toBe(1);
    expect(computeStreak(["2025-12-30", "2025-12-31"], "2026-01-03")).toEqual({
      current: 0,
      longest: 2,
      lastDay: "2025-12-31",
    });
    expect(computeStreak(["2026-01-02", "2026-01-02", "2026-01-03"], "2026-01-03").current).toBe(2);
    expect(computeStreak([], "2026-01-03")).toEqual({ current: 0, longest: 0, lastDay: null });
  });

  it("GET streak از رویدادهای فعالیت XP و نشان می‌سازد و کش را ثبت می‌کند", async () => {
    const today = tehranDayKey();
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(`${today}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - (6 - index));
      return date.toISOString().slice(0, 10);
    });
    const db = fakeDb(
      usersHandler,
      ...gamificationHandlers({ days, chat: 2, quiz: 1, reps: 3 }),
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/gamification/streak",
      headers: bearer(app, USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { streakDays: number; xp: number; badges: string[] };
    expect(body.streakDays).toBe(7);
    expect(body.xp).toBe(2 * 10 + 20 + 3 * 5);
    expect(body.badges).toContain("streak_7");
    expect(body.badges).toContain("first_quiz_complete");
    const streakInsert = db.queries.find((query) => query.sql.includes("INSERT INTO streaks"));
    expect(streakInsert?.params[1]).toBe(7);
    expect(streakInsert?.params[4]).toBe(55);
    await app.close();
  });

  it("رگرسیون: Date ستون date در pg (نیمه‌شب تهران = ۲۰:۳۰ UTC روز قبل) همان روز تقویمی می‌ماند", async () => {
    const tehranMidnight = (day: number) => new Date(Date.UTC(2026, 11, day - 1, 20, 30));
    const db = fakeDb(
      (sql) =>
        sql.includes("WITH study_days")
          ? { rows: [{ day: tehranMidnight(13) }, { day: tehranMidnight(14) }, { day: tehranMidnight(15) }] }
          : undefined,
      (sql) =>
        sql.includes("chat_count")
          ? { rows: [{ chat_count: 3, quiz_count: 0, mock_count: 0, flashcard_reps: 0 }] }
          : undefined,
      catchAllHandler,
    );
    const status = await loadGamification(db, USER_ID, { todayKey: "2026-12-15" });
    expect(status.streakDays).toBe(3);
    expect(status.lastStudyDay).toBe("2026-12-15");
  });

  it("با خاموش‌بودن گیمیفیکیشن پاسخ صفر و خالی است", async () => {
    const db = fakeDb(usersHandler, settingHandler("gamification_enabled", false), catchAllHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/gamification/streak",
      headers: bearer(app, USER_ID),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      streakDays: 0,
      longestStreak: 0,
      lastStudyDay: null,
      xp: 0,
      badges: [],
      earnedBadges: [],
    });
    await app.close();
  });
});

describe("لینک والد و داشبورد", () => {
  it("دانش‌آموز کد ۶ رقمی می‌سازد و با تنظیم خاموش ساخت بسته می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("INSERT INTO family_link_codes")
          ? { rows: [{ id: LINK_CODE_ID, expires_at: ISO_NOW }] }
          : undefined,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/family/link-codes",
      headers: bearer(app, TARGET_USER_ID),
      payload: {},
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { code: string }).code).toMatch(/^\d{6}$/);
    await app.close();

    const dbOff = fakeDb(usersHandler, settingHandler("parent_enabled", false), catchAllHandler);
    const appOff = await makeTestApp({ db: dbOff });
    const offResponse = await appOff.inject({
      method: "POST",
      url: "/v1/family/link-codes",
      headers: bearer(appOff, TARGET_USER_ID),
      payload: {},
    });
    expect(offResponse.statusCode).toBe(503);
    await appOff.close();
  });

  const codeRow = {
    id: LINK_CODE_ID,
    child_user_id: TARGET_USER_ID,
    code_hash: OTP_HASH_123456,
    attempts: 0,
    expires_at: "2027-01-01T00:00:00.000Z",
  };

  it("والد با کد درست لینک می‌شود، کد مصرف می‌شود و نقش مصرف‌کننده والد می‌شود", async () => {
    const db = fakeDb(
      phoneLookupHandler,
      (sql) =>
        sql.includes("child_user_id = $1 AND consumed_at IS NULL AND expires_at > now()")
          ? { rows: [codeRow] }
          : undefined,
      (sql) =>
        sql.includes("SELECT id FROM parent_links WHERE parent_user_id")
          ? { rows: [] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE family_link_codes SET consumed_at = now(), consumed_by = $2")
          ? { rows: [{ id: LINK_CODE_ID }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO parent_links")
          ? {
              rows: [
                {
                  id: LINK_ID,
                  parent_user_id: PARENT_ID,
                  child_user_id: TARGET_USER_ID,
                  status: "active",
                  created_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      usersHandler,
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/family/link-codes/redeem",
      headers: bearer(app, PARENT_ID),
      payload: { phone: "09999000002", code: "123456" },
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { childId: string }).childId).toBe(TARGET_USER_ID);
    expect(db.queries.some((q) => q.sql.includes("consumed_by = $2"))).toBe(true);
    expect(db.queries.some((q) => q.sql.includes("role = 'parent'"))).toBe(true);
    await app.close();
  });

  it("کد غلط تلاش را زیاد می‌کند و 409 فارسی می‌دهد؛ مصرف دوباره کد هم ممکن نیست", async () => {
    const wrongDb = fakeDb(
      phoneLookupHandler,
      (sql) =>
        sql.includes("child_user_id = $1 AND consumed_at IS NULL AND expires_at > now()")
          ? { rows: [codeRow] }
          : undefined,
      (sql) =>
        sql.includes("attempts = attempts + 1") ? { rows: [{ attempts: 1 }] } : undefined,
      usersHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db: wrongDb });
    const response = await app.inject({
      method: "POST",
      url: "/v1/family/link-codes/redeem",
      headers: bearer(app, PARENT_ID),
      payload: { phone: "09999000002", code: "999999" },
    });
    expect(response.statusCode).toBe(409);
    expect((response.json() as { detail: string }).detail).toContain("کد لینک نامعتبر");
    expect(wrongDb.queries.some((q) => q.sql.includes("attempts = attempts + 1"))).toBe(true);
    await app.close();

    const reusedDb = fakeDb(phoneLookupHandler, usersHandler, catchAllHandler);
    const reusedApp = await makeTestApp({ db: reusedDb });
    const reused = await reusedApp.inject({
      method: "POST",
      url: "/v1/family/link-codes/redeem",
      headers: bearer(reusedApp, PARENT_ID),
      payload: { phone: "09999000002", code: "123456" },
    });
    expect(reused.statusCode).toBe(409);
    await reusedApp.close();
  });

  it("جزئیات فرزند لینک‌شده می‌آید ولی فرزند غیرلینک‌شده 404 است و محتوای چت نیست", async () => {
    const db = fakeDb(
      linkedChildHandler({ birth_year: tehranYearNow() - 10 }),
      linkLookupHandler,
      usersHandler,
      ...gamificationHandlers(),
      ...progressHandlers(),
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: `/v1/family/children/${TARGET_USER_ID}`,
      headers: bearer(app, PARENT_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { child: { id: string }; topics: unknown[]; consent: { needsConsent: boolean } };
    expect(body.child.id).toBe(TARGET_USER_ID);
    expect(body.topics).toHaveLength(2);
    expect(body.consent.needsConsent).toBe(true);
    expect(body).not.toHaveProperty("messages");
    await app.close();

    const dbOff = fakeDb(unlinkedChildHandler, usersHandler, catchAllHandler);
    const appOff = await makeTestApp({ db: dbOff });
    const offResponse = await appOff.inject({
      method: "GET",
      url: `/v1/family/children/${TARGET_USER_ID}`,
      headers: bearer(appOff, PARENT_ID),
    });
    expect(offResponse.statusCode).toBe(404);
    await appOff.close();
  });

  it("لغو لینک توسط والد، دانش‌آموز و ادمین هر سه کار می‌کند", async () => {
    const revokeHandler: FakeHandler = (sql) =>
      sql.includes("SET status = 'revoked'")
        ? { rows: [{ id: LINK_ID, parent_user_id: PARENT_ID, child_user_id: TARGET_USER_ID }] }
        : undefined;

    const parentDb = fakeDb(usersHandler, revokeHandler, auditHandler, catchAllHandler);
    const parentApp = await makeTestApp({ db: parentDb });
    const byParent = await parentApp.inject({
      method: "DELETE",
      url: `/v1/family/children/${TARGET_USER_ID}`,
      headers: bearer(parentApp, PARENT_ID),
    });
    expect(byParent.statusCode).toBe(204);
    await parentApp.close();

    const studentDb = fakeDb(usersHandler, revokeHandler, auditHandler, catchAllHandler);
    const studentApp = await makeTestApp({ db: studentDb });
    const byStudent = await studentApp.inject({
      method: "DELETE",
      url: `/v1/family/parents/${PARENT_ID}`,
      headers: bearer(studentApp, TARGET_USER_ID),
    });
    expect(byStudent.statusCode).toBe(204);
    await studentApp.close();

    const adminDb = fakeDb(usersHandler, adminHandler("support"), revokeHandler, auditHandler, catchAllHandler);
    const adminApp = await makeTestApp({ db: adminDb });
    const byAdmin = await adminApp.inject({
      method: "DELETE",
      url: `/v1/admin/family/links/${LINK_ID}`,
      headers: { ...bearer(adminApp, ADMIN_ID), "x-admin-reason": "لغو لینک به دستور والد" },
    });
    expect(byAdmin.statusCode).toBe(204);
    await adminApp.close();
  });

  it("انتقال اشتراک فقط با لینک فعال و اشتراک فعال انجام می‌شود", async () => {
    const makeTransferHandler =
      (rows: Array<Record<string, unknown>>): FakeHandler =>
      (sql) =>
        sql.includes("UPDATE subscriptions SET user_id = $1") ? { rows } : undefined;
    const planCodeHandler: FakeHandler = (sql) =>
      sql.includes("SELECT code FROM plans WHERE id = $1") ? { rows: [{ code: "plus" }] } : undefined;

    const db = fakeDb(
      linkedChildHandler(),
      makeTransferHandler([{ id: LINK_CODE_ID, plan_id: CLASS_ID, ends_at: "2027-01-15T00:00:00.000Z" }]),
      planCodeHandler,
      usersHandler,
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/family/children/${TARGET_USER_ID}/transfer-subscription`,
      headers: bearer(app, PARENT_ID),
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ transferredCount: 1, plan: "plus" });
    await app.close();

    const emptyDb = fakeDb(linkedChildHandler(), makeTransferHandler([]), usersHandler, catchAllHandler);
    const emptyApp = await makeTestApp({ db: emptyDb });
    const emptyResponse = await emptyApp.inject({
      method: "POST",
      url: `/v1/family/children/${TARGET_USER_ID}/transfer-subscription`,
      headers: bearer(emptyApp, PARENT_ID),
      payload: {},
    });
    expect(emptyResponse.statusCode).toBe(409);
    await emptyApp.close();
  });

  it("رضایت والد برای زیر ۱۳ سال ثبت می‌شود و برای بالای ۱۳ سال 409 است", async () => {
    const emailHandler: FakeHandler = (sql) =>
      sql.includes("SELECT email FROM users") ? { rows: [{ email: "parent@example.com" }] } : undefined;
    const consentUpdateHandler: FakeHandler = (sql) =>
      sql.includes("parent_consent_at = now()")
        ? { rows: [{ parent_email: "parent@example.com", parent_consent_at: ISO_NOW }] }
        : undefined;

    const db = fakeDb(
      linkedChildHandler({ birth_year: tehranYearNow() - 10 }),
      emailHandler,
      consentUpdateHandler,
      usersHandler,
      auditHandler,
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/family/children/${TARGET_USER_ID}/consent`,
      headers: bearer(app, PARENT_ID),
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ needsConsent: false, parentEmail: "parent@example.com" });
    await app.close();

    const adultDb = fakeDb(linkedChildHandler({ birth_year: 2010 }), usersHandler, catchAllHandler);
    const adultApp = await makeTestApp({ db: adultDb });
    const adultResponse = await adultApp.inject({
      method: "POST",
      url: `/v1/family/children/${TARGET_USER_ID}/consent`,
      headers: bearer(adultApp, PARENT_ID),
      payload: {},
    });
    expect(adultResponse.statusCode).toBe(409);
    await adultApp.close();
  });

  it("گزارش والد PDF و DOCX می‌دهد و برای فرزند غیرلینک‌شده 404 است", async () => {
    const reportPdf = async () => Buffer.from("%PDF-fake-report");
    const db = fakeDb(
      linkedChildHandler(),
      usersHandler,
      ...gamificationHandlers(),
      ...progressHandlers(),
      catchAllHandler,
    );
    const app = await makeTestApp({ db, reportPdf });
    const pdf = await app.inject({
      method: "GET",
      url: `/v1/family/children/${TARGET_USER_ID}/report?format=pdf`,
      headers: bearer(app, PARENT_ID),
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(pdf.payload.startsWith("%PDF")).toBe(true);

    const docx = await app.inject({
      method: "GET",
      url: `/v1/family/children/${TARGET_USER_ID}/report?format=docx`,
      headers: bearer(app, PARENT_ID),
    });
    expect(docx.statusCode).toBe(200);
    expect(docx.rawPayload.subarray(0, 2).toString("latin1")).toBe("PK");
    await app.close();

    const offDb = fakeDb(unlinkedChildHandler, usersHandler, catchAllHandler);
    const offApp = await makeTestApp({ db: offDb });
    const off = await offApp.inject({
      method: "GET",
      url: `/v1/family/children/${TARGET_USER_ID}/report?format=pdf`,
      headers: bearer(offApp, PARENT_ID),
    });
    expect(off.statusCode).toBe(404);
    await offApp.close();
  });
});

describe("نقش معلم و کلاس", () => {
  it("دست‌کاری پروفایل برای معلم شدن رد می‌شود و سال تولد زیر ۱۳ به ایمیل والد نیاز دارد", async () => {
    const db = fakeDb(usersHandler, catchAllHandler);
    const app = await makeTestApp({ db });
    const rolePatch = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app, TARGET_USER_ID),
      payload: { role: "teacher" },
    });
    expect(rolePatch.statusCode).toBe(422);

    const under13 = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app, TARGET_USER_ID),
      payload: { birthYear: tehranYearNow() - 10 },
    });
    expect(under13.statusCode).toBe(422);
    await app.close();

    const okDb = fakeDb(
      (sql) =>
        sql.includes("UPDATE users SET")
          ? {
              rows: [
                userRow({
                  id: TARGET_USER_ID,
                  birth_year: tehranYearNow() - 10,
                  parent_email: "parent@example.com",
                }),
              ],
            }
          : undefined,
      usersHandler,
      catchAllHandler,
    );
    const okApp = await makeTestApp({ db: okDb });
    const ok = await okApp.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(okApp, TARGET_USER_ID),
      payload: { birthYear: tehranYearNow() - 10, parentEmail: "parent@example.com" },
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { birthYear: number }).birthYear).toBe(tehranYearNow() - 10);
    await okApp.close();
  });

  it("درخواست نقش ثبت می‌شود، ادمین دیگر تأیید می‌کند و درخواست خودت را نمی‌توانی تأیید کنی", async () => {
    const createDb = fakeDb(
      (sql) =>
        sql.includes("INSERT INTO role_requests")
          ? {
              rows: [
                {
                  id: ROLE_REQUEST_ID,
                  role: "teacher",
                  note: null,
                  status: "pending",
                  created_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      usersHandler,
      catchAllHandler,
    );
    const createApp = await makeTestApp({ db: createDb });
    const created = await createApp.inject({
      method: "POST",
      url: "/v1/me/role-requests",
      headers: bearer(createApp, TARGET_USER_ID),
      payload: { role: "teacher" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ status: "pending", role: "teacher" });
    await createApp.close();

    const reviewHandlers: FakeHandler[] = [
      (sql) =>
        sql.includes("SELECT user_id, role, status FROM role_requests")
          ? { rows: [{ user_id: TARGET_USER_ID, role: "teacher", status: "pending" }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL")
          ? { rows: [{ id: TARGET_USER_ID }] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE role_requests SET status")
          ? {
              rows: [
                {
                  id: ROLE_REQUEST_ID,
                  user_id: TARGET_USER_ID,
                  role: "teacher",
                  status: "approved",
                  review_note: "تأیید معلم",
                  reviewed_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("UPDATE users SET role = $2") ? { rows: [] } : undefined),
    ];

    const approveDb = fakeDb(...reviewHandlers, usersHandler, adminHandler("owner"), auditHandler, catchAllHandler);
    const approveApp = await makeTestApp({ db: approveDb });
    const approved = await approveApp.inject({
      method: "POST",
      url: `/v1/admin/role-requests/${ROLE_REQUEST_ID}/approve`,
      headers: { ...bearer(approveApp, ADMIN_ID), "x-admin-reason": "تأیید نقش معلم مدرسه" },
      payload: { reason: "تأیید معلم مدرسه" },
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toMatchObject({ status: "approved", userId: TARGET_USER_ID });
    await approveApp.close();

    const selfDb = fakeDb(...reviewHandlers, usersHandler, adminHandler("owner"), catchAllHandler);
    const selfApp = await makeTestApp({ db: selfDb });
    const selfReview = await selfApp.inject({
      method: "POST",
      url: `/v1/admin/role-requests/${ROLE_REQUEST_ID}/approve`,
      headers: { ...bearer(selfApp, TARGET_USER_ID), "x-admin-reason": "تلاش برای تأیید خود" },
      payload: { reason: "تلاش برای تأیید خود" },
    });
    expect(selfReview.statusCode).toBe(403);
    await selfApp.close();
  });

  it("تعیین مستقیم نقش فقط با مجوز users.role است؛ support رد می‌شود و owner با audit انجام می‌دهد", async () => {
    const supportDb = fakeDb(usersHandler, adminHandler("support"), catchAllHandler);
    const supportApp = await makeTestApp({ db: supportDb });
    const denied = await supportApp.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/role`,
      headers: { ...bearer(supportApp, ADMIN_ID), "x-admin-reason": "تغییر نقش آزمایشی" },
      payload: { role: "teacher", reason: "تغییر نقش آزمایشی" },
    });
    expect(denied.statusCode).toBe(403);
    await supportApp.close();

    const ownerDb = fakeDb(
      (sql) =>
        sql.includes("SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL")
          ? { rows: [{ role: "student" }] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE users SET role = $2")
          ? { rows: [userRow({ id: TARGET_USER_ID, role: "teacher" })] }
          : undefined,
      usersHandler,
      adminHandler("owner"),
      auditHandler,
      catchAllHandler,
    );
    const ownerApp = await makeTestApp({ db: ownerDb });
    const done = await ownerApp.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/role`,
      headers: { ...bearer(ownerApp, ADMIN_ID), "x-admin-reason": "تأیید معلم مدرسه" },
      payload: { role: "teacher", reason: "تأیید معلم مدرسه" },
    });
    expect(done.statusCode).toBe(200);
    expect((done.json() as { role: string }).role).toBe("teacher");
    const audit = ownerDb.queries.find((q) => q.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.user.role_change");
    await ownerApp.close();
  });

  it("دانش‌آموز کلاس نمی‌سازد؛ معلم تأییدشده کلاس و کد عضویت می‌سازد", async () => {
    const studentDb = fakeDb(usersHandler, catchAllHandler);
    const studentApp = await makeTestApp({ db: studentDb });
    const denied = await studentApp.inject({
      method: "POST",
      url: "/v1/teacher/classes",
      headers: bearer(studentApp, TARGET_USER_ID),
      payload: { name: "ریاضی نهم" },
    });
    expect(denied.statusCode).toBe(403);
    await studentApp.close();

    const teacherDb = fakeDb(
      (sql) => (sql.includes("SELECT join_code_hash FROM teacher_classes") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO teacher_classes")
          ? {
              rows: [
                {
                  id: CLASS_ID,
                  teacher_user_id: TEACHER_ID,
                  name: "ریاضی نهم",
                  join_code_hash: "hash",
                  created_at: ISO_NOW,
                },
              ],
            }
          : undefined,
      usersHandler,
      catchAllHandler,
    );
    const teacherApp = await makeTestApp({ db: teacherDb });
    const created = await teacherApp.inject({
      method: "POST",
      url: "/v1/teacher/classes",
      headers: bearer(teacherApp, TEACHER_ID),
      payload: { name: "ریاضی نهم" },
    });
    expect(created.statusCode).toBe(201);
    expect((created.json() as { joinCode: string }).joinCode).toMatch(/^[A-Z2-9]{6}$/);
    await teacherApp.close();
  });

  it("دانش‌آموز با کد کلاس عضو می‌شود؛ معلم دیگر جزئیات کلاس را نمی‌بیند و صاحب کلاس اعضا را می‌بیند", async () => {
    const classRow = {
      id: CLASS_ID,
      teacher_user_id: TEACHER_ID,
      name: "ریاضی نهم",
      join_code_hash: OTP_HASH_ABC234,
      created_at: ISO_NOW,
    };
    const joinDb = fakeDb(
      (sql) => (sql.includes("SELECT name FROM users WHERE id = $1") ? { rows: [{ name: "معلم ریاضی" }] } : undefined),
      (sql) => (sql.includes("SELECT * FROM teacher_classes") ? { rows: [classRow] } : undefined),
      (sql) => (sql.includes("FROM class_members") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO class_members")
          ? { rows: [{ id: LINK_ID, joined_at: ISO_NOW }] }
          : undefined,
      usersHandler,
      catchAllHandler,
    );
    const joinApp = await makeTestApp({ db: joinDb });
    const joined = await joinApp.inject({
      method: "POST",
      url: "/v1/classes/join",
      headers: bearer(joinApp, TARGET_USER_ID),
      payload: { code: "abc234" },
    });
    expect(joined.statusCode).toBe(201);
    expect(joined.json()).toMatchObject({ classId: CLASS_ID, teacherName: "معلم ریاضی" });
    await joinApp.close();

    const ownedHandler: FakeHandler = (sql, params) =>
      sql.includes("SELECT * FROM teacher_classes WHERE id = $1 AND teacher_user_id = $2")
        ? params[1] === TEACHER_ID
          ? { rows: [classRow] }
          : { rows: [] }
        : undefined;
    const membersHandler: FakeHandler = (sql) =>
      sql.includes("FROM class_members cm JOIN users")
        ? {
            rows: [
              {
                student_user_id: TARGET_USER_ID,
                joined_at: ISO_NOW,
                name: "دانش‌آموز",
                grade_level: "نهم",
                role: "student",
              },
            ],
          }
        : undefined;

    const otherDb = fakeDb(ownedHandler, usersHandler, catchAllHandler);
    const otherApp = await makeTestApp({ db: otherDb });
    const other = await otherApp.inject({
      method: "GET",
      url: `/v1/teacher/classes/${CLASS_ID}`,
      headers: bearer(otherApp, OTHER_TEACHER_ID),
    });
    expect(other.statusCode).toBe(404);
    await otherApp.close();

    const ownerDb = fakeDb(
      ownedHandler,
      membersHandler,
      usersHandler,
      ...gamificationHandlers(),
      ...progressHandlers(),
      catchAllHandler,
    );
    const ownerApp = await makeTestApp({ db: ownerDb });
    const owned = await ownerApp.inject({
      method: "GET",
      url: `/v1/teacher/classes/${CLASS_ID}`,
      headers: bearer(ownerApp, TEACHER_ID),
    });
    expect(owned.statusCode).toBe(200);
    const body = owned.json() as {
      members: Array<{ student: { id: string }; lastQuizScore: number | null }>;
      weakPoints: { available: boolean; minStudents: number; items: unknown[] };
    };
    expect(body.members[0]?.student.id).toBe(TARGET_USER_ID);
    expect(body.members[0]?.lastQuizScore).toBe(80);
    // با یک عضو، گزارش نقاط ضعف کلاس به‌دلیل حداقل ۵ دانش‌آموز نمایش داده نمی‌شود.
    expect(body.weakPoints).toEqual({ available: false, minStudents: 5, items: [] });
    await ownerApp.close();
  });

  it("نقاط ضعف کلاس فقط برای کلاس با حداقل ۵ عضو به‌صورت تجمیعی برمی‌گردد", async () => {
    const classRow = {
      id: CLASS_ID,
      teacher_user_id: TEACHER_ID,
      name: "ریاضی نهم",
      join_code_hash: OTP_HASH_ABC234,
      created_at: ISO_NOW,
    };
    const ownedHandler: FakeHandler = (sql) =>
      sql.includes("SELECT * FROM teacher_classes WHERE id = $1 AND teacher_user_id = $2")
        ? { rows: [classRow] }
        : undefined;
    const member = {
      student_user_id: TARGET_USER_ID,
      joined_at: ISO_NOW,
      name: "دانش‌آموز",
      grade_level: "نهم",
      role: "student",
    };
    const membersHandler: FakeHandler = (sql) =>
      sql.includes("FROM class_members cm JOIN users") ? { rows: [member, member, member, member, member] } : undefined;
    const weakPointsHandler: FakeHandler = (sql, params) =>
      sql.includes("FROM mistake_entries me") &&
      sql.includes("HAVING count(DISTINCT me.user_id) >= 2") &&
      params[0] === CLASS_ID
        ? { rows: [{ prompt: "حل معادلهٔ درجه دو", students: 3, wrong_total: 7 }] }
        : undefined;
    const db = fakeDb(
      ownedHandler,
      membersHandler,
      weakPointsHandler,
      usersHandler,
      ...gamificationHandlers(),
      ...progressHandlers(),
      catchAllHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: `/v1/teacher/classes/${CLASS_ID}`,
      headers: bearer(app, TEACHER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      weakPoints: {
        available: boolean;
        minStudents: number;
        items: Array<{ prompt: string; studentsCount: number; wrongTotal: number }>;
      };
    };
    expect(body.weakPoints).toEqual({
      available: true,
      minStudents: 5,
      items: [{ prompt: "حل معادلهٔ درجه دو", studentsCount: 3, wrongTotal: 7 }],
    });
    const aggregate = db.queries.find((query) => query.sql.includes("FROM mistake_entries me"));
    expect(aggregate?.params).toEqual([CLASS_ID]);
    await app.close();
  });
});
