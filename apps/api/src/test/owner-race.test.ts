import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db.js";
import { ADMIN_OWNER_ADVISORY_LOCK_ID } from "../lib/admin-owner-guard.js";
import { bearer, makeTestApp, OTHER_USER_ID, TARGET_USER_ID, USER_ID, userRow } from "./helpers.js";

/**
 * WP-B09-OWNER-RACE-01 — تست‌های واحد و شبیه‌سازی هم‌زمانی با قفل سریالی‌شده.
 *
 * هشدار صریح: این تست‌ها از DB ساختگی (Mock) استفاده می‌کنند و جایگزین
 * تست هم‌زمانی واقعی PostgreSQL 16 (در `p1-integration.pg.test.ts`) نیستند.
 */

interface MockOwnerState {
  role: string;
  revoked: boolean;
  deleted: boolean;
  suspended: boolean;
  phone: string;
}

function createOwnerMockEnv(initialUsers: Record<string, MockOwnerState>, options?: { failOnSql?: string }) {
  const state = new Map<string, MockOwnerState>(
    Object.entries(initialUsers).map(([id, value]) => [id, { ...value }]),
  );
  const deletedStorageKeys: string[] = [];
  const committedOutboxKeys: string[] = [];
  const lockCalls: string[] = [];
  let rollbackCount = 0;
  let commitCount = 0;

  let txChain = Promise.resolve();
  const activeCount = () =>
    [...state.values()].filter((u) => u.role === "owner" && !u.revoked && !u.deleted && !u.suspended).length;

  const makeQuery = (snapshot: Map<string, MockOwnerState>, pendingOutbox: string[]): Db["query"] => {
    return async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
      if (options?.failOnSql && sql.includes(options.failOnSql)) {
        throw new Error(`Injected DB failure on: ${options.failOnSql}`);
      }
      if (sql.includes("INSERT INTO outbox")) {
        pendingOutbox.push(String(params[3] ?? ""));
        return { rows: [] as R[], rowCount: 1 };
      }
      if (sql.includes("pg_advisory_xact_lock")) {
        lockCalls.push(sql);
        return { rows: [] as R[], rowCount: 1 };
      }
      if (sql.includes("FROM admin_members") && sql.includes("count(*)") && sql.includes("role = 'owner'")) {
        const count = [...snapshot.values()].filter(
          (u) => u.role === "owner" && !u.revoked && !u.deleted && !u.suspended,
        ).length;
        return { rows: [{ count, total: count }] as R[], rowCount: 1 };
      }
      if (sql.includes("SELECT role, revoked_at FROM admin_members")) {
        const member = snapshot.get(String(params[0]));
        if (!member || member.role === "none") return { rows: [] as R[], rowCount: 0 };
        return {
          rows: [{ role: member.role, revoked_at: member.revoked ? "2026-12-24T00:00:00.000Z" : null }] as R[],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM admin_members WHERE user_id = $1 AND revoked_at IS NULL")) {
        const member = snapshot.get(String(params[0]));
        if (!member || member.role === "none" || member.revoked) return { rows: [] as R[], rowCount: 0 };
        return { rows: [{ role: member.role }] as R[], rowCount: 1 };
      }
      if (sql.includes("SELECT s3_key FROM materials")) {
        return { rows: [{ s3_key: `materials/${String(params[0])}/file.pdf` }] as R[], rowCount: 1 };
      }
      if (sql.includes("FROM users WHERE id = $1")) {
        const u = snapshot.get(String(params[0]));
        if (!u) return { rows: [] as R[], rowCount: 0 };
        return {
          rows: [
            userRow({
              id: String(params[0]),
              phone: u.phone,
              is_suspended: u.suspended,
              deleted_at: u.deleted ? "2026-12-24T00:00:00.000Z" : null,
            }),
          ] as R[],
          rowCount: 1,
        };
      }
      if (sql.includes("UPDATE admin_members SET revoked_at = now()")) {
        const member = snapshot.get(String(params[0]));
        if (!member || member.revoked) return { rows: [] as R[], rowCount: 0 };
        member.revoked = true;
        return { rows: [{ user_id: String(params[0]) }] as R[], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO admin_members")) {
        const id = String(params[0]);
        const newRole = String(params[1]);
        const member = snapshot.get(id);
        if (member) {
          member.role = newRole;
          member.revoked = false;
        }
        return {
          rows: [
            {
              user_id: id,
              role: newRole,
              totp_enabled: false,
              created_at: "2026-12-24T00:00:00.000Z",
              revoked_at: null,
            },
          ] as R[],
          rowCount: 1,
        };
      }
      if (sql.includes("UPDATE users SET is_suspended = true")) {
        const member = snapshot.get(String(params[0]));
        if (!member || member.deleted) return { rows: [] as R[], rowCount: 0 };
        member.suspended = true;
        return { rows: [{ id: String(params[0]) }] as R[], rowCount: 1 };
      }
      if (sql.includes("UPDATE users SET deleted_at = now(), is_suspended = true")) {
        const member = snapshot.get(String(params[0]));
        if (!member || member.deleted) return { rows: [] as R[], rowCount: 0 };
        member.deleted = true;
        member.suspended = true;
        return { rows: [{ id: String(params[0]) }] as R[], rowCount: 1 };
      }
      if (sql.includes("deleted_at = now()")) {
        const member = snapshot.get(String(params[0]));
        if (member) {
          member.deleted = true;
        }
        return { rows: [] as R[], rowCount: 1 };
      }
      return { rows: [] as R[], rowCount: 1 };
    };
  };

  const db: Db = {
    query: makeQuery(state, committedOutboxKeys),
    transaction: async <T>(work: (tx: Db) => Promise<T>): Promise<T> => {
      let release!: () => void;
      const next = new Promise<void>((resolve) => {
        release = resolve;
      });
      const prev = txChain;
      txChain = next;
      await prev;

      const snapshot = new Map<string, MockOwnerState>(
        [...state.entries()].map(([id, value]) => [id, { ...value }]),
      );
      const pendingOutbox: string[] = [];
      try {
        const result = await work({ query: makeQuery(snapshot, pendingOutbox) });
        state.clear();
        for (const [id, value] of snapshot.entries()) {
          state.set(id, value);
        }
        committedOutboxKeys.push(...pendingOutbox);
        commitCount += 1;
        return result;
      } catch (err) {
        rollbackCount += 1;
        throw err;
      } finally {
        release();
      }
    },
  };

  const storageDelete = vi.fn(async (key: string) => {
    deletedStorageKeys.push(key);
  });
  const storage = {
    presignedConfigured: false,
    signPresignedPut: vi.fn(async () => "https://example.invalid"),
    put: vi.fn(async () => undefined),
    head: vi.fn(async () => null),
    read: vi.fn(async () => null),
    delete: storageDelete,
    deleteStrict: vi.fn(async (key: string) => {
      deletedStorageKeys.push(key);
      return "deleted" as const;
    }),
  };

  return {
    db,
    state,
    storage,
    storageDelete,
    deletedStorageKeys,
    committedOutboxKeys,
    lockCalls,
    activeCount,
    getRollbacks: () => rollbackCount,
    getCommits: () => commitCount,
  };
}

describe("WP-B09-OWNER-RACE-01 — محافظت اتمیک از آخرین owner فعال (mock سریالی‌شده)", () => {
  it("حذف هم‌زمان حساب دو owner از DELETE /v1/me با قفل مشترک 72006001: دقیقاً یکی موفق و یکی ۴۰۹ می‌شود", async () => {
    const env = createOwnerMockEnv({
      [USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000001" },
      [TARGET_USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000002" },
    });
    const app = await makeTestApp({ db: env.db, storage: env.storage });

    const [r1, r2] = await Promise.all([
      app.inject({ method: "DELETE", url: "/v1/me", headers: bearer(app, USER_ID), payload: { confirm: true } }),
      app.inject({ method: "DELETE", url: "/v1/me", headers: bearer(app, TARGET_USER_ID), payload: { confirm: true } }),
    ]);

    expect([r1.statusCode, r2.statusCode].sort((a, b) => a - b)).toEqual([204, 409]);
    expect(env.activeCount()).toBe(1);
    expect(env.deletedStorageKeys).toHaveLength(0);
    expect(env.committedOutboxKeys).toHaveLength(1);
    expect(env.lockCalls.every((sql) => sql.includes(String(ADMIN_OWNER_ADVISORY_LOCK_ID)))).toBe(true);
    await app.close();
  });

  it("رقابت هم‌زمان DELETE /v1/me با POST /v1/admin/team/:userId/revoke حداقل یک owner فعال حفظ می‌کند", async () => {
    const env = createOwnerMockEnv({
      [USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000001" },
      [TARGET_USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000002" },
    });
    const app = await makeTestApp({ db: env.db, storage: env.storage });

    const [deleteRes, revokeRes] = await Promise.all([
      app.inject({ method: "DELETE", url: "/v1/me", headers: bearer(app, USER_ID), payload: { confirm: true } }),
      app.inject({
        method: "POST",
        url: `/v1/admin/team/${TARGET_USER_ID}/revoke`,
        headers: { ...bearer(app, USER_ID), "x-admin-reason": "لغو مالک دوم در تست رقابت" },
      }),
    ]);

    expect([deleteRes.statusCode, revokeRes.statusCode].sort((a, b) => a - b)).toEqual([204, 409]);
    expect(env.activeCount()).toBe(1);
    await app.close();
  });

  it("رقابت هم‌زمان DELETE /v1/me روی یک owner با تنزل نقش owner دیگر حداقل یک owner فعال حفظ می‌کند", async () => {
    const env = createOwnerMockEnv({
      [USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000001" },
      [TARGET_USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000002" },
    });
    const app = await makeTestApp({ db: env.db, storage: env.storage });

    // هر دو درخواست هم‌زمان برای کاهش تعداد ownerها (از ۲ به ۰) رقابت می‌کنند:
    // یکی USER_ID را حذف می‌کند و دیگری TARGET_USER_ID را تنزل می‌دهد.
    const [deleteRes, demoteRes] = await Promise.all([
      app.inject({ method: "DELETE", url: "/v1/me", headers: bearer(app, USER_ID), payload: { confirm: true } }),
      app.inject({
        method: "POST",
        url: "/v1/admin/team",
        headers: { ...bearer(app, USER_ID), "x-admin-reason": "تنزل مالک دوم در تست رقابت" },
        payload: { userId: TARGET_USER_ID, role: "admin" },
      }),
    ]);

    // دقیقاً یکی موفق می‌شود و دیگری با ۴۰۹ (یا رد دسترسی پس از حذف/لغو) متوقف می‌شود.
    expect([deleteRes.statusCode, demoteRes.statusCode]).not.toEqual([204, 201]);
    expect([deleteRes.statusCode, demoteRes.statusCode].some((c) => c === 409 || c === 403 || c === 401)).toBe(true);
    expect(env.activeCount()).toBe(1);
    await app.close();
  });

  it("تعلیق یا حذف نرم آخرین owner فعال از مسیرهای admin با ۴۰۹ مسدود می‌شود", async () => {
    const env = createOwnerMockEnv({
      [USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000001" },
      [OTHER_USER_ID]: { role: "admin", revoked: false, deleted: false, suspended: false, phone: "+989120000003" },
    });
    const app = await makeTestApp({ db: env.db });

    const suspendRes = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${USER_ID}/suspend`,
      headers: { ...bearer(app, OTHER_USER_ID), "x-admin-reason": "تلاش تعلیق آخرین مالک" },
      payload: { kind: "temporary", reason: "تست محافظت از آخرین مالک فعال" },
    });
    expect(suspendRes.statusCode).toBe(409);
    expect(env.state.get(USER_ID)?.suspended).toBe(false);

    const deleteRes = await app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${USER_ID}`,
      headers: { ...bearer(app, OTHER_USER_ID), "x-admin-reason": "تلاش حذف آخرین مالک" },
      payload: { reason: "تست محافظت از آخرین مالک فعال" },
    });
    expect(deleteRes.statusCode).toBe(409);
    expect(env.state.get(USER_ID)?.deleted).toBe(false);
    expect(env.activeCount()).toBe(1);
    await app.close();
  });

  it("خطا پس از گرفتن قفل در DELETE /v1/me موجب rollback کامل می‌شود و هیچ فایل Storage حذف نمی‌شود", async () => {
    const env = createOwnerMockEnv(
      {
        [USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000001" },
        [TARGET_USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000002" },
      },
      { failOnSql: "UPDATE admin_members SET revoked_at = now()" },
    );
    const app = await makeTestApp({ db: env.db, storage: env.storage });

    const res = await app.inject({
      method: "DELETE",
      url: "/v1/me",
      headers: bearer(app, USER_ID),
      payload: { confirm: true },
    });
    expect(res.statusCode).toBe(500);
    expect(env.getRollbacks()).toBe(1);
    expect(env.getCommits()).toBe(0);
    expect(env.deletedStorageKeys).toHaveLength(0);
    expect(env.state.get(USER_ID)?.deleted).toBe(false);
    expect(env.state.get(USER_ID)?.revoked).toBe(false);
    expect(env.activeCount()).toBe(2);
    await app.close();
  });

  it("لغو تکراری (idempotency) پس از لغو موفق یک owner در حالی که مالک دیگر فعال است، ۴۰۴ برمی‌گرداند", async () => {
    const env = createOwnerMockEnv({
      [USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000001" },
      [TARGET_USER_ID]: { role: "owner", revoked: false, deleted: false, suspended: false, phone: "+989120000002" },
    });
    const app = await makeTestApp({ db: env.db });

    const first = await app.inject({
      method: "POST",
      url: `/v1/admin/team/${TARGET_USER_ID}/revoke`,
      headers: { ...bearer(app, USER_ID), "x-admin-reason": "لغو اول مالک دوم" },
    });
    const second = await app.inject({
      method: "POST",
      url: `/v1/admin/team/${TARGET_USER_ID}/revoke`,
      headers: { ...bearer(app, USER_ID), "x-admin-reason": "تکرار لغو مالک دوم" },
    });

    expect(first.statusCode).toBe(204);
    expect(second.statusCode).toBe(404);
    expect(env.activeCount()).toBe(1);
    await app.close();
  });
});
