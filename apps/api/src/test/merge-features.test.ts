import { describe, expect, it } from "vitest";
import { TARGET_USER_ID, USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (role = "owner") => (sql: string) =>
  sql.includes("FROM admin_members") && sql.includes("SELECT role") ? { rows: [{ role }] } : undefined;

const NOTIFICATION_ID = "44444444-4444-4444-8444-000000000010";

function notificationRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: NOTIFICATION_ID,
    kind: "broadcast",
    title: "پلن زمستان",
    body: "پلن ویژه فعال شد.",
    data: { link: "/a/billing" },
    read_at: null,
    created_at: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
}

describe("اعلان‌ها: فهرست کاربر و ارسال گروهی ادمین", () => {
  it("کاربر فقط اعلان‌های خودش را با شمار نخوانده‌ها می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM notifications") && sql.includes("ORDER BY created_at DESC")
          ? { rows: [notificationRow()] }
          : undefined,
      (sql) => (sql.includes("count(*)::int AS count FROM notifications") ? { rows: [{ count: 1 }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/notifications", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ link: string | null }>; unread: number };
    expect(body.unread).toBe(1);
    expect(body.items[0]?.link).toBe("/a/billing");
    const list = db.queries.find((query) => query.sql.includes("FROM notifications"));
    expect(list?.params[0]).toBe(USER_ID);
    await app.close();
  });

  it("علامت‌زدن اعلان کاربر دیگر ۴۰۴ می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("UPDATE notifications") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/notifications/${NOTIFICATION_ID}/read`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("ادمین اعلان گروهی می‌فرستد و کمپین و audit ثبت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler(),
      (sql) =>
        sql.includes("INSERT INTO notifications")
          ? { rows: [{ id: "1" }, { id: "2" }, { id: "3" }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO notification_campaigns")
          ? { rows: [{ id: "55555555-5555-4555-8555-555555555555" }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/notifications/broadcast",
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "اطلاع‌رسانی پلن زمستان" },
      payload: { title: "پلن زمستان", body: "از امروز فعال شد.", link: "/a/billing", role: "student" },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { recipients: number };
    expect(body.recipients).toBe(3);
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO notifications"));
    expect(insert?.params[0]).toBe("پلن زمستان");
    expect(insert?.params[3]).toBe("student");
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("notification.broadcast");
    await app.close();
  });

  it("بدون دلیل ادمین ارسال گروهی ۴۲۲ می‌گیرد", async () => {
    const db = fakeDb(usersHandler, adminHandler());
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/notifications/broadcast",
      headers: bearer(app, TARGET_USER_ID),
      payload: { title: "پلن زمستان" },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO notifications"))).toBe(false);
    await app.close();
  });

  it("نقش بدون مجوز تنظیمات ۴۰۳ می‌گیرد", async () => {
    const db = fakeDb(usersHandler, adminHandler("moderator"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/notifications/broadcast",
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "اطلاع‌رسانی آزمایشی" },
      payload: { title: "اعلان" },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });
});

describe("گیمیفیکیشن و حریم خصوصی", () => {
  it("جدول امتیاز نام و رتبهٔ من را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM streaks s JOIN users u") && sql.includes("ORDER BY s.xp DESC")
          ? {
              rows: [
                { user_id: USER_ID, name: "سارا", avatar: "female", xp: 120, current_streak: 4 },
                { user_id: TARGET_USER_ID, name: "مهدی", avatar: null, xp: 80, current_streak: 2 },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("coalesce(s.xp, 0)::int AS xp")
          ? { rows: [{ xp: 120, current_streak: 4, rank: 1 }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/gamification/leaderboard",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{ isMe: boolean; rank: number }>;
      me: { rank: number; xp: number };
    };
    expect(body.items[0]?.isMe).toBe(true);
    expect(body.me).toEqual({ rank: 1, xp: 120, streakDays: 4, inTop: true });
    await app.close();
  });

  it("رضایت‌نامه‌های ثبت‌شده فهرست می‌شوند", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM user_consents")
          ? {
              rows: [
                {
                  document: "terms",
                  version: "1",
                  method: "checkbox",
                  accepted_at: "2026-12-01T09:00:00.000Z",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/me/consents", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ document: string; acceptedAt: string }> };
    expect(body.items[0]?.document).toBe("terms");
    expect(body.items[0]?.acceptedAt).toBe("2026-12-01T09:00:00.000Z");
    await app.close();
  });

  it("نمای کلی ادمین اعداد و سری روزانه را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler(),
      (sql) =>
        sql.includes("AS open_support")
          ? {
              rows: [
                {
                  users: 120,
                  new_users_7d: 9,
                  teachers: 4,
                  parents: 7,
                  materials: 30,
                  messages: 500,
                  ai_events_24h: 12,
                  tokens_in_24h: 1000,
                  tokens_out_24h: 2000,
                  open_support: 2,
                  pending_role_requests: 1,
                  pending_refunds: 0,
                  pending_orders: 3,
                  failed_materials: 1,
                  revenue_30d: 500000,
                  revenue_24h: 10000,
                  revenue_all: 900000,
                  paid_orders: 6,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("generate_series")
          ? { rows: [{ day: "2026-12-20", signups: 3, revenue: 1000, messages: 40 }] }
          : undefined,
      (sql) =>
        sql.includes("FROM audit_logs al")
          ? {
              rows: [
                {
                  id: 7,
                  action: "user.suspend",
                  entity: "user",
                  entity_id: USER_ID,
                  created_at: "2026-12-20T10:00:00.000Z",
                  actor_name: "مهدی",
                  actor_phone: "09999000000",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/overview",
      headers: bearer(app, TARGET_USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      totals: { users: number };
      tasks: { openSupport: number };
      series: Array<{ messages: number }>;
      recentAudit: Array<{ actorPhone: string }>;
    };
    expect(body.totals.users).toBe(120);
    expect(body.tasks.openSupport).toBe(2);
    expect(body.series[0]?.messages).toBe(40);
    expect(body.recentAudit[0]?.actorPhone).toBe("0999***0000");
    await app.close();
  });
});
