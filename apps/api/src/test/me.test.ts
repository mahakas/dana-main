import { describe, expect, it } from "vitest";
import { bearer, fakeDb, makeTestApp, materialRow, userRow } from "./helpers.js";

describe("me: پروفایل و حذف حساب", () => {
  it("PATCH /me نام، پایه و ایمیل را به‌روز و پروفایل را برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE users SET")
          ? {
              rows: [
                userRow({ name: "سارا محمدی", grade_level: "یازدهم", email: "sara@example.com" }),
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM subscriptions") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app),
      payload: { name: "سارا محمدی", grade: "یازدهم", email: "sara@example.com" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { name: string; grade: string; email: string };
    expect(body.name).toBe("سارا محمدی");
    expect(body.grade).toBe("یازدهم");
    expect(body.email).toBe("sara@example.com");
    await app.close();
  });

  it("PATCH /me با ایمیل نامعتبر ۴۲۲ می‌دهد و آپدیت نمی‌کند", async () => {
    const db = fakeDb((sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app),
      payload: { email: "not-an-email" },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("UPDATE users SET"))).toBe(false);
    await app.close();
  });

  it("PATCH /me با ایمیل تکراری ۴۰۹ می‌دهد", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => {
        if (sql.includes("UPDATE users SET")) {
          throw Object.assign(new Error("duplicate key"), { code: "23505" });
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app),
      payload: { email: "taken@example.com" },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("PATCH /me آواتار انتخابی را ذخیره و برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE users SET")
          ? { rows: [userRow({ avatar: "female" })] }
          : undefined,
      (sql) => (sql.includes("FROM subscriptions") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app),
      payload: { avatar: "female" },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { avatar: string }).avatar).toBe("female");
    const update = db.queries.find((query) => query.sql.includes("UPDATE users SET"));
    expect(update?.sql).toContain("avatar = CASE WHEN $10 THEN NULL ELSE COALESCE($9, avatar) END");
    expect(update?.params[8]).toBe("female");
    await app.close();
  });

  it("PATCH /me آواتار نامعتبر را ۴۲۲ رد می‌کند", async () => {
    const db = fakeDb((sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: bearer(app),
      payload: { avatar: "robot" },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("UPDATE users SET"))).toBe(false);
    await app.close();
  });

  it("DELETE /me بدون تأیید صریح ۴۲۲ می‌دهد", async () => {
    const db = fakeDb((sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: "/v1/me",
      headers: bearer(app),
      payload: {},
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("DELETE FROM materials"))).toBe(false);
    await app.close();
  });

  it("DELETE /me محتوا و فایل را پاک و حساب را ناشناس می‌کند؛ audit پیش از ناشناس‌سازی ثبت می‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("SELECT s3_key FROM materials") ? { rows: [materialRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [] } : undefined),
      () => ({ rows: [], rowCount: 1 }),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: "/v1/me",
      headers: bearer(app),
      payload: { confirm: true },
    });
    expect(response.statusCode).toBe(204);
    expect(String(response.headers["set-cookie"])).toContain("dana_refresh=");
    const sqls = db.queries.map((query) => query.sql);
    expect(sqls.some((sql) => sql.includes("DELETE FROM materials"))).toBe(true);
    expect(sqls.some((sql) => sql.includes("DELETE FROM chat_threads"))).toBe(true);
    expect(sqls.some((sql) => sql.includes("DELETE FROM sessions"))).toBe(true);
    expect(sqls.some((sql) => sql.includes("UPDATE ai_usage SET user_id = NULL"))).toBe(true);
    expect(sqls.some((sql) => sql.includes("UPDATE audit_logs SET actor_id = NULL"))).toBe(true);
    const anonymize = sqls.findIndex((sql) => sql.includes("deleted_at = now()"));
    expect(anonymize).toBeGreaterThan(-1);
    expect(sqls[anonymize]).toContain("phone = NULL");
    expect(sqls[anonymize]).toContain("email = NULL");
    const auditInsert = sqls.findIndex((sql) => sql.includes("INSERT INTO audit_logs"));
    expect(auditInsert).toBeGreaterThan(-1);
    expect(auditInsert).toBeLessThan(anonymize);
    await app.close();
  });

  it("DELETE /me برای آخرین مالک ادمین ۴۰۹ می‌دهد و چیزی پاک نمی‌کند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("count(*)::int AS count FROM admin_members") ? { rows: [{ count: 1 }] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "owner" }] } : undefined),
      () => ({ rows: [], rowCount: 1 }),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: "/v1/me",
      headers: bearer(app),
      payload: { confirm: true },
    });
    expect(response.statusCode).toBe(409);
    expect(db.queries.some((query) => query.sql.includes("DELETE FROM materials"))).toBe(false);
    await app.close();
  });
});
