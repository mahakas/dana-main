import { describe, expect, it } from "vitest";
import { can } from "../lib/admin-permissions.js";
import { TARGET_USER_ID, USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

describe("RBAC ادمین", () => {
  it("ماتریس مجوز نقش‌ها مطابق سند ۲۰ است", () => {
    expect(can("owner", "flags.write")).toBe(true);
    expect(can("admin", "users.act")).toBe(true);
    expect(can("support", "users.act")).toBe(true);
    expect(can("support", "flags.write")).toBe(false);
    expect(can("finance", "payments.inquiry")).toBe(true);
    expect(can("finance", "users.act")).toBe(false);
    expect(can("content", "users.read")).toBe(false);
    expect(can("moderator", "users.act")).toBe(true);
    expect(can("analyst", "payments.read")).toBe(true);
    expect(can("analyst", "users.act")).toBe(false);
    expect(can("owner", "settings.write")).toBe(true);
    expect(can("support", "settings.write")).toBe(false);
    expect(can("support", "support.read")).toBe(true);
    expect(can("support", "support.write")).toBe(true);
    expect(can("finance", "support.read")).toBe(false);
    expect(can("analyst", "settings.read")).toBe(false);
  });

  it("نقش از DB خوانده می‌شود، نه از توکن", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    // توکن ادعای نقش admin دارد ولی عضویت ادمین در DB وجود ندارد.
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/me",
      headers: bearer(app, USER_ID, "admin"),
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("analyst اجازه تعلیق کاربر را ندارد", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "analyst" }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/suspend`,
      headers: { ...bearer(app), "x-admin-reason": "بررسی گزارش تخلف" },
      payload: { reason: "تخلف از قوانین", kind: "temporary" },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("نوشتن ادمین بدون هدر X-Admin-Reason رد می‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/suspend`,
      headers: bearer(app),
      payload: { reason: "تخلف از قوانین", kind: "temporary" },
    });
    expect(response.statusCode).toBe(422);
    const body = response.json() as { title: string };
    expect(body.title).toBe("درخواست نامعتبر");
    await app.close();
  });

  it("رگرسیون: دلیل فارسی کدگذاری‌شده (encodeURIComponent) پیش از audit رمزگشایی و طولش روی متن خوانا سنجیده می‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
      (sql) =>
        sql.includes("UPDATE users SET is_suspended = true")
          ? { rows: [{ id: TARGET_USER_ID }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const reason = "بررسی گزارش تخلف";
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/suspend`,
      headers: { ...bearer(app), "x-admin-reason": encodeURIComponent(reason) },
      payload: { reason: "تخلف از قوانین", kind: "temporary" },
    });
    expect(response.statusCode).toBe(204);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    const stored = String(audit?.params[4]);
    expect(stored).toContain(reason);
    expect(stored).not.toContain("%D8");

    // «کم» فقط ۲ نویسه است حتی اگر شکل کدشده‌اش بلندتر از ۵ باشد.
    const tooShort = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/suspend`,
      headers: { ...bearer(app), "x-admin-reason": encodeURIComponent("کم") },
      payload: { reason: "تخلف از قوانین", kind: "temporary" },
    });
    expect(tooShort.statusCode).toBe(422);
    await app.close();
  });

  it("support با دلیل، کاربر را تعلیق می‌کند و audit ثبت می‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
      (sql) =>
        sql.includes("UPDATE users SET is_suspended = true")
          ? { rows: [{ id: TARGET_USER_ID }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/suspend`,
      headers: { ...bearer(app), "x-admin-reason": "بررسی گزارش تخلف" },
      payload: { reason: "تخلف از قوانین", kind: "temporary" },
    });
    expect(response.statusCode).toBe(204);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit).toBeDefined();
    expect(audit?.params[1]).toBe("admin.user.suspend");
    expect(String(audit?.params[4])).toContain("بررسی گزارش تخلف");
    await app.close();
  });
});
