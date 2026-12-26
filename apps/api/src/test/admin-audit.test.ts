import { describe, expect, it } from "vitest";
import { bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (role = "owner") => (sql: string) =>
  sql.includes("FROM admin_members") && sql.includes("SELECT role") ? { rows: [{ role }] } : undefined;

const AUDIT_ROW = {
  id: "42",
  actor_id: "11111111-1111-4111-8111-111111111111",
  actor_name: "سارا",
  actor_avatar: null,
  action: "admin.user.suspend",
  entity: "user",
  entity_id: "33333333-3333-4333-8333-333333333333",
  diff: { reason: "تخلف", kind: "temporary" },
  ip: "127.0.0.1",
  created_at: "2026-12-20T10:00:00.000Z",
};

describe("گزارش ممیزی ادمین: فیلتر، جزئیات و گزینه‌ها", () => {
  it("جست‌وجو و فیلترهای اقدام/رکورد را به کوئری می‌فرستد و نام عملگر را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler(),
      (sql) => (sql.includes("FROM audit_logs al") ? { rows: [AUDIT_ROW] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/audit?q=سارا&entity=user&action=admin.user.suspend",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{ actorName: string; action: string; entity: string }>;
      nextCursor: string | null;
    };
    expect(body.items[0]?.actorName).toBe("سارا");
    expect(body.items[0]?.action).toBe("admin.user.suspend");
    expect(body.items[0]?.entity).toBe("user");
    expect(body.nextCursor).toBeNull();
    const list = db.queries.find((query) => query.sql.includes("FROM audit_logs al"));
    expect(list?.params.slice(0, 4)).toEqual([null, "admin.user.suspend", "user", "سارا"]);
    await app.close();
  });

  it("گزینه‌های فیلتر شامل اقدام‌ها و رکوردها با شمارشان است", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler(),
      (sql) =>
        sql.includes("GROUP BY action")
          ? { rows: [{ action: "admin.user.suspend", count: 3 }] }
          : undefined,
      (sql) =>
        sql.includes("GROUP BY entity") ? { rows: [{ entity: "user", count: 3 }] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/audit/filters",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      actions: [{ action: "admin.user.suspend", count: 3 }],
      entities: [{ entity: "user", count: 3 }],
    });
    await app.close();
  });
});
