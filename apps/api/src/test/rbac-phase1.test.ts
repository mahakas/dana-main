import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { AdminRole } from "@dana/shared";
import type { Db } from "../db.js";
import {
  ADMIN_PERMISSIONS,
  ADMIN_PERMISSION_CATALOG,
  OWNER_ONLY_PERMISSIONS,
  ROLE_PERMISSIONS,
  resolveEffectivePermissions,
} from "../lib/admin-permissions.js";
import { OTHER_USER_ID, TARGET_USER_ID, USER_ID, bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

const MIGRATION_PATH = resolve(import.meta.dirname, "../../../../db/migrations/0024_rbac_catalog.sql");

describe("RBAC-01 Phase 1 — کاتالوگ، مایگریشن افزایشی و سازگاری عقب‌رو", () => {
  it("ADMIN_PERMISSION_CATALOG با همه ۳۳ مجوز و قوانین owner-only منطبق است", () => {
    expect(ADMIN_PERMISSIONS).toHaveLength(33);
    expect(ADMIN_PERMISSION_CATALOG).toHaveLength(33);
    const catalogKeys = ADMIN_PERMISSION_CATALOG.map((entry) => entry.key);
    expect(new Set(catalogKeys).size).toBe(33);
    for (const perm of ADMIN_PERMISSIONS) {
      expect(catalogKeys).toContain(perm);
    }
    const ownerOnlyInCatalog = ADMIN_PERMISSION_CATALOG.filter((e) => e.isOwnerOnly).map((e) => e.key);
    expect(ownerOnlyInCatalog.sort()).toEqual([...OWNER_ONLY_PERMISSIONS].sort());
  });

  it("مایگریشن 0024_rbac_catalog.sql افزایشی، idempotent و شامل ۲۹ مجوز پایه و ۷ نقش است؛ School در 0026 افزوده می‌شود", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS admin_permission_catalog");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS admin_role_permissions");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS admin_member_permission_overrides");
    expect(sql).toContain("ON CONFLICT (key) DO NOTHING");
    expect(sql).toContain("ON CONFLICT (role, permission_key) DO NOTHING");
    // بدون دستور مخرب
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    for (const perm of ADMIN_PERMISSIONS.filter((key) => !key.startsWith('school.'))) {
      expect(sql).toContain(`'${perm}'`);
    }
    const schoolMigration = readFileSync(
      resolve(import.meta.dirname, '../../../../db/migrations/0026_school_learning.sql'),
      'utf8',
    );
    for (const perm of ADMIN_PERMISSIONS.filter((key) => key.startsWith('school.'))) {
      expect(schoolMigration).toContain(`'${perm}'`);
    }
    const roles: AdminRole[] = ["owner", "admin", "support", "finance", "content", "moderator", "analyst"];
    for (const role of roles) {
      expect(sql).toContain(`'${role}'`);
    }
  });
});

describe("RBAC-01 Phase 1 — resolveEffectivePermissions", () => {
  it("وقتی dbCatalogEnabled خاموش است دقیقاً ROLE_PERMISSIONS فعلی برمی‌گردد", () => {
    const roles: AdminRole[] = ["owner", "admin", "support", "finance", "content", "moderator", "analyst"];
    for (const role of roles) {
      expect(
        resolveEffectivePermissions(role, {
          dbCatalogEnabled: false,
          rolePermissions: [],
          overrides: [{ permissionKey: "users.read", effect: "deny" }],
        }),
      ).toEqual(ROLE_PERMISSIONS[role]);
    }
  });

  it("owner حتی با deny و rolePermissions خالی همچنان Super Admin غیرقابل‌محدود است", () => {
    expect(
      resolveEffectivePermissions("owner", {
        dbCatalogEnabled: true,
        rolePermissions: [],
        overrides: [{ permissionKey: "admins.write", effect: "deny" }],
      }),
    ).toEqual(ADMIN_PERMISSIONS);
  });

  it("مجوزهای isOwnerOnly هرگز به نقش غیر-owner داده نمی‌شوند", () => {
    const resolved = resolveEffectivePermissions("admin", {
      dbCatalogEnabled: true,
      rolePermissions: ["users.read", "admins.read", "admins.write"],
      overrides: [
        { permissionKey: "admins.read", effect: "allow" },
        { permissionKey: "admins.write", effect: "allow" },
      ],
    });
    expect(resolved).toContain("users.read");
    expect(resolved).not.toContain("admins.read");
    expect(resolved).not.toContain("admins.write");
  });

  it("در تداخل allow/deny، deny اولویت دارد و override منقضی نادیده گرفته می‌شود", () => {
    const now = new Date("2026-12-24T12:00:00.000Z");
    const resolved = resolveEffectivePermissions("support", {
      dbCatalogEnabled: true,
      rolePermissions: ["users.read", "support.read"],
      overrides: [
        { permissionKey: "users.read", effect: "deny" },
        { permissionKey: "users.read", effect: "allow" },
        { permissionKey: "payments.read", effect: "allow", expiresAt: "2026-12-25T12:00:00.000Z" },
        { permissionKey: "plans.read", effect: "allow", expiresAt: "2026-12-23T12:00:00.000Z" },
      ],
      now,
    });
    expect(resolved).not.toContain("users.read");
    expect(resolved).toContain("support.read");
    expect(resolved).toContain("payments.read");
    expect(resolved).not.toContain("plans.read");
  });
});

describe("RBAC-01 Phase 1 — GET /v1/admin/me و محافظ‌های B06-01 / Self-Escalation", () => {
  it("GET /v1/admin/me آرایه permissions[] منطبق با نقش را برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql, params) =>
        sql.includes("FROM admin_members") && String(params[0]) === USER_ID
          ? { rows: [{ role: "finance" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/me",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { role: string; permissions: string[] };
    expect(body.role).toBe("finance");
    expect(body.permissions).toEqual(ROLE_PERMISSIONS.finance);
    await app.close();
  });

  it("B06-01: دو لغو هم‌زمان متقابل بین دو owner با قفل تراکنشی باعث صفر شدن owner نمی‌شود", async () => {
    const owners = new Map<string, { role: string; revoked: boolean }>([
      [USER_ID, { role: "owner", revoked: false }],
      [TARGET_USER_ID, { role: "owner", revoked: false }],
    ]);
    let lock = Promise.resolve();
    const runSerialized = async <T>(work: (tx: Db) => Promise<T>): Promise<T> => {
      let release!: () => void;
      const next = new Promise<void>((r) => {
        release = r;
      });
      const prev = lock;
      lock = next;
      await prev;
      try {
        return await work(tx);
      } finally {
        release();
      }
    };

    const queryImpl: Db["query"] = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [] as R[], rowCount: 1 };
      }
      if (sql.includes("FROM admin_members") && sql.includes("role = 'owner'") && sql.includes("revoked_at IS NULL") && sql.includes("count(*)")) {
        const activeOwners = [...owners.values()].filter((m) => m.role === "owner" && !m.revoked).length;
        return { rows: [{ count: activeOwners, total: activeOwners }] as R[], rowCount: 1 };
      }
      if (sql.includes("SELECT role, revoked_at FROM admin_members")) {
        const member = owners.get(String(params[0]));
        return {
          rows: (member ? [{ role: member.role, revoked_at: member.revoked ? "2026-12-24T00:00:00.000Z" : null }] : []) as R[],
          rowCount: member ? 1 : 0,
        };
      }
      if (sql.includes("FROM admin_members")) {
        const member = owners.get(String(params[0]));
        return {
          rows: (member && !member.revoked ? [{ role: member.role }] : []) as R[],
          rowCount: member && !member.revoked ? 1 : 0,
        };
      }
      if (sql.includes("UPDATE admin_members SET revoked_at = now()")) {
        const id = String(params[0]);
        const member = owners.get(id);
        if (!member || member.revoked) return { rows: [] as R[], rowCount: 0 };
        member.revoked = true;
        return { rows: [{ user_id: id }] as R[], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO audit_logs")) {
        return { rows: [] as R[], rowCount: 1 };
      }
      return { rows: [userRow()] as R[], rowCount: 1 };
    };

    const tx: Db = { query: queryImpl };
    const db: Db = { query: queryImpl, transaction: runSerialized };

    const app = await makeTestApp({ db });
    const headers = { "x-admin-reason": "تست هم‌زمانی لغو متقابل مالک" };
    const [r1, r2] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/v1/admin/team/${TARGET_USER_ID}/revoke`,
        headers: { ...bearer(app, USER_ID), ...headers },
      }),
      app.inject({
        method: "POST",
        url: `/v1/admin/team/${USER_ID}/revoke`,
        headers: { ...bearer(app, TARGET_USER_ID), ...headers },
      }),
    ]);

    const statuses = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
    expect(statuses).toEqual([204, 409]);
    const remainingOwners = [...owners.values()].filter((m) => m.role === "owner" && !m.revoked).length;
    expect(remainingOwners).toBe(1);
    await app.close();
  });

  it("لغو عضویت خود owner (Self-Escalation / Self-Revoke) با ۴۰۹ مسدود می‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow({ id: OTHER_USER_ID })] } : undefined),
      (sql, params) =>
        sql.includes("FROM admin_members") && String(params[0]) === OTHER_USER_ID
          ? { rows: [{ role: "owner" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/team/${OTHER_USER_ID}/revoke`,
      headers: { ...bearer(app, OTHER_USER_ID), "x-admin-reason": "تلاش لغو خود" },
    });
    expect(res.statusCode).toBe(409);
    await app.close();
  });
});
