import { describe, expect, it } from "vitest";
import { TARGET_USER_ID, USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const REQUEST_ID = "44444444-4444-4444-8444-000000000001";

function supportRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: REQUEST_ID,
    user_id: USER_ID,
    category: "technical",
    subject: "خطای آپلود",
    message: "فایل من آپلود نمی‌شود و پیام خطا می‌دهد.",
    contact_email: null,
    status: "open",
    admin_note: null,
    user_reply: null,
    user_replied_at: null,
    created_at: "2026-12-20T10:00:00.000Z",
    updated_at: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
}

describe("پشتیبانی: درخواست کاربر و صندوق ادمین", () => {
  it("کاربر درخواست می‌فرستد و پاسخ ۲۰۱ با وضعیت open می‌گیرد", async () => {
    const db = fakeDb(usersHandler, (sql) =>
      sql.includes("INSERT INTO support_requests") ? { rows: [supportRow()] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/support/requests",
      headers: bearer(app),
      payload: {
        category: "technical",
        subject: "خطای آپلود",
        message: "فایل من آپلود نمی‌شود و پیام خطا می‌دهد.",
      },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { status: string; subject: string };
    expect(body.status).toBe("open");
    expect(body.subject).toBe("خطای آپلود");
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO support_requests"));
    expect(insert?.params[0]).toBe(USER_ID);
    expect(insert?.params[2]).toBe("خطای آپلود");
    await app.close();
  });

  it("پیام کوتاه ۴۲۲ می‌گیرد و چیزی ثبت نمی‌شود", async () => {
    const db = fakeDb(usersHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/support/requests",
      headers: bearer(app),
      payload: { category: "other", subject: "کمک", message: "کم" },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO support_requests"))).toBe(false);
    await app.close();
  });

  it("کاربر فقط درخواست‌های خودش را می‌بیند", async () => {
    const db = fakeDb(usersHandler, (sql) =>
      sql.includes("FROM support_requests WHERE user_id = $1")
        ? { rows: [supportRow(), supportRow({ id: "44444444-4444-4444-8444-000000000002" })] }
        : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/support/requests",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { items: unknown[] }).items).toHaveLength(2);
    const list = db.queries.find((query) => query.sql.includes("FROM support_requests WHERE user_id = $1"));
    expect(list?.params[0]).toBe(USER_ID);
    await app.close();
  });

  it("ادمین با مجوز فهرست را می‌بیند و شماره/ایمیل کاربر ماسک است", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
      (sql) =>
        sql.includes("FROM support_requests s JOIN users u") && sql.includes("count(*)::int AS total")
          ? { rows: [{ total: 1, open: 1, answered: 0, closed: 0 }] }
          : undefined,
      (sql) =>
        sql.includes("FROM support_requests s") && sql.includes("ORDER BY s.created_at")
          ? {
              rows: [
                {
                  ...supportRow(),
                  user_name: "سارا",
                  user_phone: "09999000001",
                  user_email: "sara@example.com",
                  handled_by_name: null,
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/support-requests?status=open",
      headers: bearer(app, TARGET_USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const item = (response.json() as { items: Array<{ userPhone: string; userEmail: string }> }).items[0];
    expect(item?.userPhone).toBe("09999000001");
    expect(item?.userEmail).toBe("sara@example.com");
    await app.close();
  });

  it("کاربر به درخواست خودش پاسخ می‌دهد و وضعیت به open برمی‌گردد", async () => {
    const db = fakeDb(usersHandler, (sql) =>
      sql.includes("UPDATE support_requests") && sql.includes("user_reply")
        ? {
            rows: [
              supportRow({
                status: "open",
                user_reply: "لینک صفحه و ساعت خطا: /a/materials ساعت ۱۰",
                user_replied_at: "2026-12-21T08:00:00.000Z",
              }),
            ],
          }
        : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/support/requests/${REQUEST_ID}/reply`,
      headers: bearer(app),
      payload: { message: "لینک صفحه و ساعت خطا: /a/materials ساعت ۱۰" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; userReply: string | null };
    expect(body.status).toBe("open");
    expect(body.userReply).toContain("/a/materials");
    const update = db.queries.find(
      (query) => query.sql.includes("UPDATE support_requests") && query.sql.includes("user_reply"),
    );
    expect(update?.params[0]).toBe(REQUEST_ID);
    expect(update?.params[1]).toBe(USER_ID);
    expect(update?.sql).toContain("status <> 'closed'");
    await app.close();
  });

  it("پاسخ کوتاه کاربر ۴۲۲ می‌گیرد", async () => {
    const db = fakeDb(usersHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/support/requests/${REQUEST_ID}/reply`,
      headers: bearer(app),
      payload: { message: "کم" },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("user_reply"))).toBe(false);
    await app.close();
  });

  it("نقش بدون مجوز پشتیبانی ۴۰۳ می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "finance" }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/support-requests",
      headers: bearer(app, TARGET_USER_ID),
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("ادمین پاسخ را ثبت می‌کند و audit نوشته می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
      (sql) =>
        sql.includes("UPDATE support_requests")
          ? { rows: [supportRow({ status: "answered", admin_note: "راه‌حل ارسال شد." })] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO notifications") ? { rows: [{ id: "n1" }] } : undefined),
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/support-requests/${REQUEST_ID}`,
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "پاسخ به درخواست کاربر" },
      payload: { status: "answered", note: "راه‌حل ارسال شد." },
    });
    expect(response.statusCode).toBe(200);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("support.request.update");
    expect(String(audit?.params[4])).toContain("پاسخ به درخواست کاربر");
    const notified = db.queries.find((query) => query.sql.includes("INSERT INTO notifications"));
    expect(notified?.params[0]).toBe(USER_ID);
    expect(notified?.params[2]).toBe("راه‌حل ارسال شد.");
    await app.close();
  });

  it("ادمین شمارش وضعیت‌ها، فیلترها و صفحه‌بندی را می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
      (sql) =>
        sql.includes("count(*)::int AS total")
          ? { rows: [{ total: 5, open: 2, answered: 2, closed: 1 }] }
          : undefined,
      (sql) => (sql.includes("ORDER BY s.created_at") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/support-requests?status=open&category=technical&q=upload&limit=5&offset=5&sort=oldest",
      headers: bearer(app, TARGET_USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { total: number; counts: Record<string, number> };
    expect(body.total).toBe(2);
    expect(body.counts).toEqual({ open: 2, answered: 2, closed: 1 });
    const list = db.queries.find((query) => query.sql.includes("ORDER BY s.created_at"));
    expect(list?.params).toEqual(["open", "technical", "upload", 5, 5]);
    expect(list?.sql).toContain("ORDER BY s.created_at ASC");
    await app.close();
  });

  it("تغییر وضعیت بدون دلیل ادمین ۴۲۲ می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/support-requests/${REQUEST_ID}`,
      headers: bearer(app, TARGET_USER_ID),
      payload: { status: "closed" },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("UPDATE support_requests"))).toBe(false);
    await app.close();
  });
});
