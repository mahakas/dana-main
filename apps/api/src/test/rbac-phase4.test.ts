import { afterEach, describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS } from "../lib/admin-permissions.js";
import { USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const originalFlag = process.env.RBAC_DB_CATALOG_ENABLED;

afterEach(() => {
  if (originalFlag === undefined) {
    delete process.env.RBAC_DB_CATALOG_ENABLED;
  } else {
    process.env.RBAC_DB_CATALOG_ENABLED = originalFlag;
  }
});

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (role: string) => (sql: string, params: unknown[]) =>
  sql.includes("FROM admin_members") && String(params[0]) === USER_ID ? { rows: [{ role }] } : undefined;

describe("RBAC-01 Phase 4 — Enforce مبتنی بر DB با Feature Flag و Rollback آنی", () => {
  it("با RBAC_DB_CATALOG_ENABLED=true، override نوع deny دسترسی قبلاً مجاز را 403 می‌کند", async () => {
    process.env.RBAC_DB_CATALOG_ENABLED = "true";
    const db = fakeDb(
      usersHandler,
      adminHandler("finance"),
      (sql) =>
        sql.includes("FROM admin_role_permissions")
          ? { rows: [{ permission_key: "plans.read" }] }
          : undefined,
      (sql) =>
        sql.includes("FROM admin_member_permission_overrides")
          ? { rows: [{ permission_key: "plans.read", effect: "deny", expires_at: null }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/plans",
      headers: bearer(app),
    });
    expect(res.statusCode).toBe(403);
    await app.close();
  });

  it("با RBAC_DB_CATALOG_ENABLED=true، override نوع allow مجوز غیر-owner-only را باز می‌کند", async () => {
    process.env.RBAC_DB_CATALOG_ENABLED = "true";
    const db = fakeDb(
      usersHandler,
      adminHandler("support"),
      (sql) => (sql.includes("FROM admin_role_permissions") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("FROM admin_member_permission_overrides")
          ? { rows: [{ permission_key: "plans.read", effect: "allow", expires_at: null }] }
          : undefined,
      (sql) => (sql.includes("FROM plans") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/plans",
      headers: bearer(app),
    });
    expect(res.statusCode).toBe(200);
    await app.close();
  });

  it("حتی در حالت Enforce، مجوز isOwnerOnly برای غیر-owner رد می‌شود (403) و owner محدود نمی‌شود", async () => {
    process.env.RBAC_DB_CATALOG_ENABLED = "true";
    const adminDb = fakeDb(
      usersHandler,
      adminHandler("admin"),
      (sql) =>
        sql.includes("FROM admin_role_permissions")
          ? { rows: [{ permission_key: "admins.read" }] }
          : undefined,
      (sql) =>
        sql.includes("FROM admin_member_permission_overrides")
          ? { rows: [{ permission_key: "admins.read", effect: "allow", expires_at: null }] }
          : undefined,
    );
    const adminApp = await makeTestApp({ db: adminDb });
    const denied = await adminApp.inject({
      method: "GET",
      url: "/v1/admin/team",
      headers: bearer(adminApp),
    });
    expect(denied.statusCode).toBe(403);
    await adminApp.close();

    const ownerDb = fakeDb(
      usersHandler,
      adminHandler("owner"),
      () => {
        throw new Error("should not query catalog for owner");
      },
    );
    const ownerApp = await makeTestApp({ db: ownerDb });
    const me = await ownerApp.inject({
      method: "GET",
      url: "/v1/admin/me",
      headers: bearer(ownerApp),
    });
    expect(me.statusCode).toBe(200);
    await ownerApp.close();
  });

  it("Rollback آنی: با خاموش شدن flag، GET /v1/admin/me و مسیرها فوراً به ROLE_PERMISSIONS برمی‌گردند", async () => {
    process.env.RBAC_DB_CATALOG_ENABLED = "false";
    const db = fakeDb(
      usersHandler,
      adminHandler("finance"),
      (sql) => (sql.includes("FROM plans") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const me = await app.inject({
      method: "GET",
      url: "/v1/admin/me",
      headers: bearer(app),
    });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { permissions: string[] }).permissions).toEqual(ROLE_PERMISSIONS.finance);

    const plans = await app.inject({
      method: "GET",
      url: "/v1/admin/plans",
      headers: bearer(app),
    });
    expect(plans.statusCode).toBe(200);
    await app.close();
  });
});
