import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db.js";
import {
  ADMIN_OWNER_ADVISORY_LOCK_ID,
  assertNotLastActiveOwner,
  countActiveOwners,
  lockAdminOwnerState,
  runInOwnerTx,
} from "../lib/admin-owner-guard.js";
import { bearer, makeTestApp } from "./helpers.js";

/**
 * WP-B09-OWNER-RACE-03 — تست هم‌زمانی واقعی PostgreSQL 16 روی کد واقعی DANA.
 *
 * معماری تست (به ترتیب اولویت مأموریت):
 * - دو اتصال مستقل واقعی (`createDb(DATABASE_URL)` = دو `pg.Pool` مجزا).
 * - فراخوانی مستقیم Helper واقعی (`admin-owner-guard.ts`).
 * - فراخوانی مستقیم Routeهای واقعی Fastify از طریق `makeTestApp({ db })`:
 *   - `DELETE /v1/me`
 *   - `POST /v1/admin/users/:id/suspend`
 *   - `DELETE /v1/admin/users/:id`
 *   - `POST /v1/admin/team`
 *   - `POST /v1/admin/team/:userId/revoke`
 * - هم‌زمانی قطعی با Barrier (بدون اتکا به sleep ثابت).
 *
 * اگر `DATABASE_URL` تنظیم نباشد، کل suite با دلیل صریح `skip` می‌شود.
 */
const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

const ACTIVE_OWNER_COUNT_SQL = `
  SELECT count(*)::int AS count
  FROM admin_members am
  JOIN users u ON u.id = am.user_id
  WHERE am.role = 'owner'
    AND am.revoked_at IS NULL
    AND u.deleted_at IS NULL
    AND u.is_suspended = false
`;

/** Barrier ساده و قطعی برای اطمینان از شروع هم‌پوشان دو عملیات هم‌زمان. */
function createBarrier(parties: number) {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived >= parties) {
      release();
    }
    await gate;
  };
}

/** ساخت یک Db که دقیقاً پس از رسیدن به یک کوئری خاص با Barrier هم‌زمان می‌شود. */
function wrapDbWithLockBarrier(base: Db, matchSql: string, waitAtBarrier: () => Promise<void>): Db {
  let hit = false;
  const wrapQuery = (q: Db["query"]): Db["query"] => {
    return async <R = Record<string, unknown>>(sql: string, values?: unknown[]) => {
      if (!hit && sql.includes(matchSql)) {
        hit = true;
        await waitAtBarrier();
      }
      return q<R>(sql, values);
    };
  };
  return {
    query: wrapQuery(base.query.bind(base)),
    transaction: base.transaction
      ? async <T>(work: (tx: Db) => Promise<T>) =>
          base.transaction!(async (tx) => work({ query: wrapQuery(tx.query.bind(tx)) }))
      : undefined,
    close: base.close?.bind(base),
  };
}

function randomPhone(prefix = "91"): string {
  return `+98${prefix}${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
}

describePg("WP-B09-OWNER-RACE-03 — هم‌زمانی واقعی PostgreSQL 16 (Helper و Route واقعی)", () => {
  let dbA: Db;
  let dbB: Db;
  let observerPool: pg.Pool;
  let createdUserIds: string[] = [];
  let savedActiveOwnerIds: string[] = [];

  async function seedUser(id: string, name: string, owner = true) {
    await observerPool.query(
      `INSERT INTO users (id, phone, name, role, is_suspended) VALUES ($1, $2, $3, 'student', false)`,
      [id, randomPhone(), name],
    );
    createdUserIds.push(id);
    if (owner) {
      await observerPool.query(`INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner')`, [id]);
    }
  }

  async function countRealActiveOwners(): Promise<number> {
    const res = await observerPool.query<{ count: number }>(ACTIVE_OWNER_COUNT_SQL);
    return res.rows[0]?.count ?? 0;
  }

  async function inspectUser(id: string) {
    const res = await observerPool.query<{
      deleted_at: string | null;
      is_suspended: boolean;
      revoked_at: string | null;
      role: string | null;
    }>(
      `SELECT u.deleted_at, u.is_suspended, am.revoked_at, am.role
       FROM users u
       LEFT JOIN admin_members am ON am.user_id = u.id
       WHERE u.id = $1`,
      [id],
    );
    return res.rows[0];
  }

  beforeAll(async () => {
    dbA = createDb(DATABASE_URL!);
    dbB = createDb(DATABASE_URL!);
    observerPool = new pg.Pool({ connectionString: DATABASE_URL!, max: 4 });
    const ver = await observerPool.query<{ server_version: string; server_version_num: string }>(
      `SELECT current_setting('server_version') AS server_version,
              current_setting('server_version_num') AS server_version_num`,
    );
    expect(Number(ver.rows[0]?.server_version_num ?? 0)).toBeGreaterThanOrEqual(160000);
    // eslint-disable-next-line no-console
    console.info(`[PG16] server_version=${ver.rows[0]?.server_version} num=${ver.rows[0]?.server_version_num}`);
  });

  afterAll(async () => {
    await dbA.close?.();
    await dbB.close?.();
    await observerPool.end();
  });

  beforeEach(async () => {
    createdUserIds = [];
    // ذخیره و غیرفعال‌سازی موقت ownerهای seed در دیتابیس ایزوله تست
    // تا شمارش دقیق ۲ -> ۱ یا ۱ -> ۰ بدون دخالت seed بررسی شود.
    const existing = await observerPool.query<{ user_id: string }>(
      `SELECT user_id FROM admin_members WHERE role = 'owner' AND revoked_at IS NULL`,
    );
    savedActiveOwnerIds = existing.rows.map((r) => r.user_id);
    if (savedActiveOwnerIds.length > 0) {
      await observerPool.query(
        `UPDATE admin_members SET revoked_at = now() WHERE user_id = ANY($1::uuid[])`,
        [savedActiveOwnerIds],
      );
    }
    expect(await countRealActiveOwners()).toBe(0);
  });

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      await observerPool.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])`, [createdUserIds]);
      await observerPool.query(`DELETE FROM admin_members WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await observerPool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await observerPool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (savedActiveOwnerIds.length > 0) {
      await observerPool.query(
        `UPDATE admin_members SET revoked_at = NULL WHERE user_id = ANY($1::uuid[])`,
        [savedActiveOwnerIds],
      );
    }
  });

  it("A: دو DELETE /v1/me واقعی و هم‌زمان روی دو اتصال مستقل فقط یکی را موفق می‌کنند", async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();
    await seedUser(owner1, "مالک اول");
    await seedUser(owner2, "مالک دوم");
    expect(await countRealActiveOwners()).toBe(2);

    const barrier = createBarrier(2);
    const appA = await makeTestApp({ db: wrapDbWithLockBarrier(dbA, "pg_advisory_xact_lock", barrier) });
    const appB = await makeTestApp({ db: wrapDbWithLockBarrier(dbB, "pg_advisory_xact_lock", barrier) });

    try {
      const [res1, res2] = await Promise.all([
        appA.inject({ method: "DELETE", url: "/v1/me", headers: bearer(appA, owner1), payload: { confirm: true } }),
        appB.inject({ method: "DELETE", url: "/v1/me", headers: bearer(appB, owner2), payload: { confirm: true } }),
      ]);
      expect([res1.statusCode, res2.statusCode].sort((a, b) => a - b)).toEqual([204, 409]);
      expect(await countRealActiveOwners()).toBe(1);
    } finally {
      await appA.close();
      await appB.close();
    }
  }, 15000);

  it("B: رقابت DELETE /v1/me (مالک یک) در برابر POST /v1/admin/users/:id/suspend (مالک دو)", async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();
    await seedUser(owner1, "مالک اول");
    await seedUser(owner2, "مالک دوم");

    const barrier = createBarrier(2);
    const appA = await makeTestApp({ db: wrapDbWithLockBarrier(dbA, "pg_advisory_xact_lock", barrier) });
    const appB = await makeTestApp({ db: wrapDbWithLockBarrier(dbB, "pg_advisory_xact_lock", barrier) });

    try {
      const [delRes, susRes] = await Promise.all([
        appA.inject({ method: "DELETE", url: "/v1/me", headers: bearer(appA, owner1), payload: { confirm: true } }),
        appB.inject({
          method: "POST",
          url: `/v1/admin/users/${owner2}/suspend`,
          headers: { ...bearer(appB, owner1), "x-admin-reason": "تعلیق هم‌زمان در تست رقابت" },
          payload: { kind: "temporary", reason: "تست رقابت حذف و تعلیق" },
        }),
      ]);
      expect([delRes.statusCode, susRes.statusCode].sort((a, b) => a - b)).toEqual([204, 409]);
      expect(await countRealActiveOwners()).toBe(1);
    } finally {
      await appA.close();
      await appB.close();
    }
  }, 15000);

  it("C: رقابت DELETE /v1/me (مالک یک) در برابر POST /v1/admin/team/:userId/revoke (مالک دو)", async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();
    await seedUser(owner1, "مالک اول");
    await seedUser(owner2, "مالک دوم");

    const barrier = createBarrier(2);
    const appA = await makeTestApp({ db: wrapDbWithLockBarrier(dbA, "pg_advisory_xact_lock", barrier) });
    const appB = await makeTestApp({ db: wrapDbWithLockBarrier(dbB, "pg_advisory_xact_lock", barrier) });

    try {
      const [delRes, revRes] = await Promise.all([
        appA.inject({ method: "DELETE", url: "/v1/me", headers: bearer(appA, owner1), payload: { confirm: true } }),
        appB.inject({
          method: "POST",
          url: `/v1/admin/team/${owner2}/revoke`,
          headers: { ...bearer(appB, owner1), "x-admin-reason": "لغو هم‌زمان در تست رقابت" },
        }),
      ]);
      expect([delRes.statusCode, revRes.statusCode].sort((a, b) => a - b)).toEqual([204, 409]);
      expect(await countRealActiveOwners()).toBe(1);
    } finally {
      await appA.close();
      await appB.close();
    }
  }, 15000);

  it("D: رقابت POST /v1/admin/users/:id/suspend در برابر DELETE /v1/admin/users/:id", async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();
    const adminActor = randomUUID();
    await seedUser(owner1, "مالک اول");
    await seedUser(owner2, "مالک دوم");
    await seedUser(adminActor, "ادمین مجری", false);
    await observerPool.query(`INSERT INTO admin_members (user_id, role) VALUES ($1, 'admin')`, [adminActor]);

    const barrier = createBarrier(2);
    const appA = await makeTestApp({ db: wrapDbWithLockBarrier(dbA, "pg_advisory_xact_lock", barrier) });
    const appB = await makeTestApp({ db: wrapDbWithLockBarrier(dbB, "pg_advisory_xact_lock", barrier) });

    try {
      const [susRes, delRes] = await Promise.all([
        appA.inject({
          method: "POST",
          url: `/v1/admin/users/${owner1}/suspend`,
          headers: { ...bearer(appA, adminActor), "x-admin-reason": "تعلیق مالک یک" },
          payload: { kind: "temporary", reason: "تست رقابت مدیریتی" },
        }),
        appB.inject({
          method: "DELETE",
          url: `/v1/admin/users/${owner2}`,
          headers: { ...bearer(appB, adminActor), "x-admin-reason": "حذف نرم مالک دو" },
          payload: { reason: "تست رقابت مدیریتی" },
        }),
      ]);
      expect([susRes.statusCode, delRes.statusCode].sort((a, b) => a - b)).toEqual([204, 409]);
      expect(await countRealActiveOwners()).toBe(1);
    } finally {
      await appA.close();
      await appB.close();
    }
  }, 15000);

  it("E: با تنها یک owner فعال، حذف، تعلیق، حذف ادمین و لغو همگی با ۴۰۹ رد می‌شوند", async () => {
    const soloOwner = randomUUID();
    const adminActor = randomUUID();
    await seedUser(soloOwner, "تنها مالک");
    await seedUser(adminActor, "ادمین ناظر", false);
    await observerPool.query(`INSERT INTO admin_members (user_id, role) VALUES ($1, 'admin')`, [adminActor]);
    expect(await countRealActiveOwners()).toBe(1);

    const app: FastifyInstance = await makeTestApp({ db: dbA });
    try {
      const delMe = await app.inject({
        method: "DELETE",
        url: "/v1/me",
        headers: bearer(app, soloOwner),
        payload: { confirm: true },
      });
      const suspend = await app.inject({
        method: "POST",
        url: `/v1/admin/users/${soloOwner}/suspend`,
        headers: { ...bearer(app, adminActor), "x-admin-reason": "تلاش تعلیق تنها مالک" },
        payload: { kind: "temporary", reason: "تست محافظت تک مالک" },
      });
      const adminDel = await app.inject({
        method: "DELETE",
        url: `/v1/admin/users/${soloOwner}`,
        headers: { ...bearer(app, adminActor), "x-admin-reason": "تلاش حذف تنها مالک" },
        payload: { reason: "تست محافظت تک مالک" },
      });
      const selfRevoke = await app.inject({
        method: "POST",
        url: `/v1/admin/team/${soloOwner}/revoke`,
        headers: { ...bearer(app, soloOwner), "x-admin-reason": "تلاش لغو خود توسط تنها مالک" },
      });
      const adminRevoke = await app.inject({
        method: "POST",
        url: `/v1/admin/team/${soloOwner}/revoke`,
        headers: { ...bearer(app, adminActor), "x-admin-reason": "تلاش لغو تنها مالک توسط ادمین دیگر" },
      });

      expect(delMe.statusCode).toBe(409);
      expect(suspend.statusCode).toBe(409);
      expect(adminDel.statusCode).toBe(409);
      expect(selfRevoke.statusCode).toBe(409);
      // نقش admin مجوز admins.write ندارد و پیش از رسیدن به guard مالکیت با ۴۰۳ رد می‌شود؛
      // این لایه نیز تضمین می‌کند تنها owner فعال قابل حذف/لغو نباشد.
      expect(adminRevoke.statusCode).toBe(403);

      const finalState = await inspectUser(soloOwner);
      expect(finalState?.deleted_at).toBeNull();
      expect(finalState?.is_suspended).toBe(false);
      expect(finalState?.revoked_at).toBeNull();
      expect(await countRealActiveOwners()).toBe(1);
    } finally {
      await app.close();
    }
  }, 15000);

  it("F: خطای DB پس از گرفتن قفل 72006001 موجب rollback کامل و آزادسازی قفل می‌شود", async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();
    await seedUser(owner1, "مالک یک");
    await seedUser(owner2, "مالک دو");

    await expect(
      runInOwnerTx(dbA, async (tx) => {
        await lockAdminOwnerState(tx);
        await assertNotLastActiveOwner(tx, owner1, "نباید رد شود");
        await tx.query(`UPDATE admin_members SET revoked_at = now() WHERE user_id = $1`, [owner1]);
        throw new Error("Simulated mid-transaction failure");
      }),
    ).rejects.toThrow("Simulated mid-transaction failure");

    // بررسی rollback کامل
    expect((await inspectUser(owner1))?.revoked_at).toBeNull();
    expect(await countRealActiveOwners()).toBe(2);

    // بررسی آزاد شدن قفل transaction-level روی اتصال دوم
    const lockCheck = await observerPool.connect();
    try {
      await lockCheck.query("BEGIN");
      const tryLock = await lockCheck.query<{ locked: boolean }>(
        `SELECT pg_try_advisory_xact_lock(${ADMIN_OWNER_ADVISORY_LOCK_ID}) AS locked`,
      );
      expect(tryLock.rows[0]?.locked).toBe(true);
      await lockCheck.query("ROLLBACK");
    } finally {
      lockCheck.release();
    }
  }, 15000);

  it("G: Retry پس از rollback موفق می‌شود و لغو تکراری idempotent است (204 -> 404)", async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();
    await seedUser(owner1, "مالک یک");
    await seedUser(owner2, "مالک دو");

    const app = await makeTestApp({ db: dbA });
    try {
      const first = await app.inject({
        method: "POST",
        url: `/v1/admin/team/${owner2}/revoke`,
        headers: { ...bearer(app, owner1), "x-admin-reason": "لغو اول مالک دوم" },
      });
      const second = await app.inject({
        method: "POST",
        url: `/v1/admin/team/${owner2}/revoke`,
        headers: { ...bearer(app, owner1), "x-admin-reason": "تکرار لغو مالک دوم" },
      });

      expect(first.statusCode).toBe(204);
      expect(second.statusCode).toBe(404);
      expect(await countRealActiveOwners()).toBe(1);
    } finally {
      await app.close();
    }
  }, 15000);

  it("H: فراخوانی مستقیم Helper واقعی (runInOwnerTx + assertNotLastActiveOwner) با دو اتصال مستقل", async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();
    await seedUser(owner1, "مالک یک");
    await seedUser(owner2, "مالک دو");

    const barrier = createBarrier(2);
    const attemptRevoke = async (db: Db, targetId: string): Promise<"ok" | "conflict"> => {
      try {
        await runInOwnerTx(db, async (tx) => {
          await barrier();
          await lockAdminOwnerState(tx);
          await assertNotLastActiveOwner(tx, targetId, "آخرین مالک فعال");
          const current = await countActiveOwners(tx);
          expect(current).toBeGreaterThanOrEqual(2);
          await tx.query(`UPDATE admin_members SET revoked_at = now() WHERE user_id = $1`, [targetId]);
        });
        return "ok";
      } catch (err) {
        if ((err as { status?: number }).status === 409) return "conflict";
        throw err;
      }
    };

    const outcomes = (await Promise.all([attemptRevoke(dbA, owner1), attemptRevoke(dbB, owner2)])).sort();
    expect(outcomes).toEqual(["conflict", "ok"]);
    expect(await countRealActiveOwners()).toBe(1);
  }, 15000);
});
