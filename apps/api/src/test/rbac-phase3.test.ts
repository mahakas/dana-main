import { describe, expect, it } from "vitest";
import { TARGET_USER_ID, USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (role: string) => (sql: string, params: unknown[]) =>
  sql.includes("FROM admin_members") && String(params[0]) === USER_ID ? { rows: [{ role }] } : undefined;

describe("RBAC-01 Phase 3 — مدیریت کاتالوگ و override (فقط owner)", () => {
  it("admin معمولی به کاتالوگ مجوزها دسترسی ندارد (403)", async () => {
    const db = fakeDb(usersHandler, adminHandler("admin"));
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/permissions/catalog",
      headers: bearer(app),
    });
    expect(res.statusCode).toBe(403);
    await app.close();
  });

  it("owner کاتالوگ ۳۳ مجوز و وضعیت enforcementEnabled=false را می‌بیند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("FROM admin_role_permissions")
          ? { rows: [{ role: "finance", permission_key: "payments.read" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/permissions/catalog",
      headers: bearer(app),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { enforcementEnabled: boolean; catalog: unknown[]; rolePermissions: Record<string, string[]> };
    expect(body.enforcementEnabled).toBe(false);
    expect(body.catalog).toHaveLength(33);
    expect(body.rolePermissions.finance).toEqual(["payments.read"]);
    await app.close();
  });

  it("ویرایش مجوزهای نقش owner رد می‌شود (409) و دادن admins.write به نقش غیر-owner رد می‌شود (403)", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db });
    const headers = { ...bearer(app), "x-admin-reason": "تلاش تغییر غیرمجاز نقش" };

    const ownerRes = await app.inject({
      method: "PUT",
      url: "/v1/admin/permissions/roles/owner",
      headers,
      payload: { permissions: ["users.read"] },
    });
    expect(ownerRes.statusCode).toBe(409);

    const escalRes = await app.inject({
      method: "PUT",
      url: "/v1/admin/permissions/roles/admin",
      headers,
      payload: { permissions: ["users.read", "admins.write"] },
    });
    expect(escalRes.statusCode).toBe(403);
    await app.close();
  });

  it("owner می‌تواند مجوزهای یک نقش غیر-owner را به‌همراه audit به‌روز کند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("pg_advisory_xact_lock") ? { rows: [] } : undefined),
      (sql) => (sql.includes("DELETE FROM admin_role_permissions") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO admin_role_permissions") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "PUT",
      url: "/v1/admin/permissions/roles/support",
      headers: { ...bearer(app), "x-admin-reason": "به‌روزرسانی کاتالوگ پشتیبانی" },
      payload: { permissions: ["users.read", "support.read", "support.write"] },
    });
    expect(res.statusCode).toBe(200);
    const audit = db.queries.find((q) => q.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.permissions.role.update");
    await app.close();
  });

  it("override روی خود کاربر (Self-Escalation) با 409 و روی owner با 409 مسدود می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql, params) =>
        sql.includes("SELECT role, revoked_at FROM admin_members") && String(params[0]) === TARGET_USER_ID
          ? { rows: [{ role: "owner", revoked_at: null }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const headers = { ...bearer(app), "x-admin-reason": "تلاش تغییر override غیرمجاز" };

    const selfRes = await app.inject({
      method: "PUT",
      url: `/v1/admin/team/${USER_ID}/permissions`,
      headers,
      payload: { permissionKey: "payments.verify", effect: "allow", reason: "تلاش خودافزایی" },
    });
    expect(selfRes.statusCode).toBe(409);

    const ownerTargetRes = await app.inject({
      method: "PUT",
      url: `/v1/admin/team/${TARGET_USER_ID}/permissions`,
      headers,
      payload: { permissionKey: "payments.read", effect: "deny", reason: "تلاش محدودسازی مالک" },
    });
    expect(ownerTargetRes.statusCode).toBe(409);
    await app.close();
  });
});
