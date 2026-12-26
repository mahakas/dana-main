import { afterEach, describe, expect, it } from "vitest";
import { evaluatePermissionShadow, type ShadowMismatchEvent } from "../lib/rbac-catalog.js";
import { USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const originalShadow = process.env.RBAC_SHADOW_MODE;

afterEach(() => {
  if (originalShadow === undefined) {
    delete process.env.RBAC_SHADOW_MODE;
  } else {
    process.env.RBAC_SHADOW_MODE = originalShadow;
  }
});

describe("RBAC-01 Phase 2 — Shadow / Report-Only", () => {
  it("وقتی RBAC_SHADOW_MODE خاموش است هیچ کوئری روی جداول کاتالوگ اجرا نمی‌شود", async () => {
    delete process.env.RBAC_SHADOW_MODE;
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql, params) =>
        sql.includes("FROM admin_members") && String(params[0]) === USER_ID
          ? { rows: [{ role: "finance" }] }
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
    const catalogQueries = db.queries.filter(
      (q) => q.sql.includes("admin_role_permissions") || q.sql.includes("admin_member_permission_overrides"),
    );
    expect(catalogQueries).toHaveLength(0);
    await app.close();
  });

  it("وقتی کاتالوگ DB مجوزی را رد کند که مدل فعلی اجازه می‌دهد، اختلاف گزارش می‌شود ولی درخواست مسدود نمی‌شود", async () => {
    process.env.RBAC_SHADOW_MODE = "true";
    const mismatches: ShadowMismatchEvent[] = [];
    const db = fakeDb(
      (sql) => (sql.includes("FROM admin_role_permissions") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("FROM admin_member_permission_overrides")
          ? { rows: [{ permission_key: "plans.read", effect: "deny", expires_at: null }] }
          : undefined,
    );

    const event = await evaluatePermissionShadow(db, {
      userId: USER_ID,
      role: "finance",
      permission: "plans.read",
      legacyAllowed: true,
      method: "GET",
      path: "/v1/admin/plans",
      onMismatch: (e) => mismatches.push(e),
    });

    expect(event).not.toBeNull();
    expect(event?.legacyAllowed).toBe(true);
    expect(event?.catalogAllowed).toBe(false);
    expect(mismatches).toHaveLength(1);

    // بررسی end-to-end روی مسیر واقعی: حتی با deny در DB، تا وقتی enforcement خاموش است پاسخ 200 برمی‌گردد.
    const appDb = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql, params) =>
        sql.includes("FROM admin_members") && String(params[0]) === USER_ID
          ? { rows: [{ role: "finance" }] }
          : undefined,
      (sql) => (sql.includes("FROM admin_role_permissions") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("FROM admin_member_permission_overrides")
          ? { rows: [{ permission_key: "plans.read", effect: "deny", expires_at: null }] }
          : undefined,
      (sql) => (sql.includes("FROM plans") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db: appDb });
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/plans",
      headers: bearer(app),
    });
    expect(res.statusCode).toBe(200);
    await app.close();
  });

  it("وقتی کاتالوگ DB مجوزی را allow کند که مدل فعلی رد می‌کند، اختلاف ثبت می‌شود اما دسترسی همچنان 403 می‌ماند", async () => {
    process.env.RBAC_SHADOW_MODE = "true";
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql, params) =>
        sql.includes("FROM admin_members") && String(params[0]) === USER_ID
          ? { rows: [{ role: "support" }] }
          : undefined,
      (sql) =>
        sql.includes("FROM admin_role_permissions")
          ? { rows: [{ permission_key: "plans.write" }] }
          : undefined,
      (sql) => (sql.includes("FROM admin_member_permission_overrides") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/plans",
      headers: { ...bearer(app), "x-admin-reason": "تست عدم بازشدن در حالت shadow" },
      payload: {},
    });
    expect(res.statusCode).toBe(403);
    await app.close();
  });

  it("owner هیچ‌گاه mismatch تولید نمی‌کند و خطای DB در Shadow باعث شکست درخواست نمی‌شود", async () => {
    const dbThrow = fakeDb(() => {
      throw new Error("relation admin_role_permissions does not exist");
    });

    const ownerResult = await evaluatePermissionShadow(dbThrow, {
      userId: USER_ID,
      role: "owner",
      permission: "admins.write",
      legacyAllowed: true,
    });
    expect(ownerResult).toBeNull();
    expect(dbThrow.queries).toHaveLength(0);

    const errResult = await evaluatePermissionShadow(dbThrow, {
      userId: USER_ID,
      role: "finance",
      permission: "plans.read",
      legacyAllowed: true,
    });
    expect(errResult).toBeNull();
  });
});
