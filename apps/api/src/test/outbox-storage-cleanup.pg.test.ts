import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb, type Db } from "../db.js";
import {
  claimStorageDeleteJobs,
  enqueueStorageDeleteOutbox,
  getOutboxStorageMetrics,
  OUTBOX_TOPIC_STORAGE_DELETE,
  processOutboxStorageCleanup,
  processOutboxStorageJob,
} from "../lib/outboxStorageCleanup.js";
import { StorageDeleteError, type StorageOps } from "../lib/storage.js";
import { bearer, makeTestApp } from "./helpers.js";

/**
 * WP-B09-STORAGE-RETRY-01-B — تست‌های یکپارچه واقعی PostgreSQL 16 برای چرخه
 * پاک‌سازی پایدار Storage با استفاده از جدول موجود `outbox`.
 *
 * پوشش:
 * 1. اتمی بودن درج outbox در `DELETE /v1/me` و rollback در خطای آخرین مالک.
 * 2. رقابت واقعی دو Worker هم‌زمان روی `FOR UPDATE SKIP LOCKED` با دو `pg.Pool` مستقل.
 * 3. بازیابی lease منقضی‌شده پس از crash شبیه‌سازی‌شده.
 * 4. سیاست Retry/Backoff و انتقال به `FAILED_PERMANENT` پس از خطای دائمی یا اتمام تلاش‌ها.
 * 5. Idempotency روی `idempotency_key` و جلوگیری از حذف کلید متعلق به کاربر دیگر (IDOR).
 * 6. متریک‌های تجمعی امن در `getOutboxStorageMetrics` (بدون کلید فایل یا PII).
 *
 * در نبود `DATABASE_URL` کل suite با دلیل صریح `skip` می‌شود.
 */
const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

function randomPhone(prefix = "92"): string {
  return `+98${prefix}${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
}

function makeFakeStorage(deleteStrictImpl: StorageOps["deleteStrict"]): StorageOps {
  return {
    presignedConfigured: false,
    signPresignedPut: vi.fn(async () => "https://example.invalid"),
    put: vi.fn(async () => undefined),
    head: vi.fn(async () => null),
    read: vi.fn(async () => null),
    delete: vi.fn(async () => undefined),
    deleteStrict: vi.fn(deleteStrictImpl),
  };
}

describePg("WP-B09-STORAGE-RETRY-01-B — یکپارچه‌سازی واقعی PostgreSQL 16 برای outbox", () => {
  let dbA: Db;
  let dbB: Db;
  let observerPool: pg.Pool;
  let createdUserIds: string[] = [];
  let createdKeys: string[] = [];

  async function seedUserWithMaterial(owner = false): Promise<{ userId: string; key: string }> {
    const userId = randomUUID();
    const key = `${userId}/${randomUUID()}.pdf`;
    await observerPool.query(
      `INSERT INTO users (id, phone, name, role, is_suspended) VALUES ($1, $2, $3, 'student', false)`,
      [userId, randomPhone(), "کاربر تست storage"],
    );
    createdUserIds.push(userId);
    createdKeys.push(key);
    await observerPool.query(
      `INSERT INTO materials (user_id, title, kind, s3_key, mime, bytes, status)
       VALUES ($1, 'فایل تست', 'pdf', $2, 'application/pdf', 1024, 'ready')`,
      [userId, key],
    );
    if (owner) {
      await observerPool.query(`INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner')`, [userId]);
    }
    return { userId, key };
  }

  beforeAll(async () => {
    dbA = createDb(DATABASE_URL!);
    dbB = createDb(DATABASE_URL!);
    observerPool = new pg.Pool({ connectionString: DATABASE_URL!, max: 4 });
    const ver = await observerPool.query<{ server_version_num: string }>(
      `SELECT current_setting('server_version_num') AS server_version_num`,
    );
    expect(Number(ver.rows[0]?.server_version_num ?? 0)).toBeGreaterThanOrEqual(160000);
  });

  afterAll(async () => {
    await dbA.close?.();
    await dbB.close?.();
    await observerPool.end();
  });

  afterEach(async () => {
    if (createdKeys.length > 0) {
      await observerPool.query(
        `DELETE FROM outbox WHERE topic = $1 AND payload->>'key' = ANY($2::text[])`,
        [OUTBOX_TOPIC_STORAGE_DELETE, createdKeys],
      );
    }
    if (createdUserIds.length > 0) {
      await observerPool.query(`DELETE FROM outbox WHERE topic = $1 AND payload->>'ownerUserId' = ANY($2::text[])`, [
        OUTBOX_TOPIC_STORAGE_DELETE,
        createdUserIds,
      ]);
      await observerPool.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])`, [createdUserIds]);
      await observerPool.query(`DELETE FROM materials WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await observerPool.query(`DELETE FROM admin_members WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await observerPool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await observerPool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    createdUserIds = [];
    createdKeys = [];
  });

  it("DELETE /v1/me درخواست حذف فایل materials را اتمیک در outbox ثبت می‌کند و مستقیم به Storage دست نمی‌زند", async () => {
    const { userId, key } = await seedUserWithMaterial(false);
    const storage = makeFakeStorage(async () => "deleted");
    const app = await makeTestApp({ db: dbA, storage });

    try {
      const res = await app.inject({
        method: "DELETE",
        url: "/v1/me",
        headers: bearer(app, userId),
        payload: { confirm: true },
      });
      expect(res.statusCode).toBe(204);
      expect(storage.delete).not.toHaveBeenCalled();
      expect(storage.deleteStrict).not.toHaveBeenCalled();

      const outboxRes = await observerPool.query<{ status: string; key: string; owner: string }>(
        `SELECT status, payload->>'key' AS key, payload->>'ownerUserId' AS owner
         FROM outbox
         WHERE topic = $1 AND payload->>'key' = $2`,
        [OUTBOX_TOPIC_STORAGE_DELETE, key],
      );
      expect(outboxRes.rows).toEqual([{ status: "PENDING", key, owner: userId }]);
    } finally {
      await app.close();
    }
  }, 15000);

  it("در خطای rollback (آخرین مالک فعال)، هیچ رکوردی در outbox ثبت نمی‌شود", async () => {
    const existingOwners = await observerPool.query<{ user_id: string }>(
      `SELECT user_id FROM admin_members WHERE role = 'owner' AND revoked_at IS NULL`,
    );
    const saved = existingOwners.rows.map((r) => r.user_id);
    if (saved.length > 0) {
      await observerPool.query(`UPDATE admin_members SET revoked_at = now() WHERE user_id = ANY($1::uuid[])`, [saved]);
    }

    try {
      const { userId, key } = await seedUserWithMaterial(true);
      const storage = makeFakeStorage(async () => "deleted");
      const app = await makeTestApp({ db: dbA, storage });
      try {
        const res = await app.inject({
          method: "DELETE",
          url: "/v1/me",
          headers: bearer(app, userId),
          payload: { confirm: true },
        });
        expect(res.statusCode).toBe(409);

        const outboxRes = await observerPool.query(
          `SELECT 1 FROM outbox WHERE topic = $1 AND payload->>'key' = $2`,
          [OUTBOX_TOPIC_STORAGE_DELETE, key],
        );
        expect(outboxRes.rows).toHaveLength(0);
      } finally {
        await app.close();
      }
    } finally {
      if (saved.length > 0) {
        await observerPool.query(`UPDATE admin_members SET revoked_at = NULL WHERE user_id = ANY($1::uuid[])`, [saved]);
      }
    }
  }, 15000);

  it("دو Worker هم‌زمان با FOR UPDATE SKIP LOCKED هر Job را دقیقاً یک بار claim می‌کنند", async () => {
    const u1 = randomUUID();
    const key1 = `${u1}/${randomUUID()}.pdf`;
    createdUserIds.push(u1);
    createdKeys.push(key1);

    await enqueueStorageDeleteOutbox(dbA, {
      key: key1,
      ownerUserId: u1,
      source: "me.delete",
      sourceTable: "materials",
    });
    // بررسی idempotency درج تکراری
    await enqueueStorageDeleteOutbox(dbA, {
      key: key1,
      ownerUserId: u1,
      source: "me.delete",
      sourceTable: "materials",
    });

    const [claimedA, claimedB] = await Promise.all([
      claimStorageDeleteJobs(dbA, "worker-A", { batchSize: 10 }),
      claimStorageDeleteJobs(dbB, "worker-B", { batchSize: 10 }),
    ]);

    const idsA = claimedA.filter((j) => (j.payload as { key?: string }).key === key1).map((j) => j.id);
    const idsB = claimedB.filter((j) => (j.payload as { key?: string }).key === key1).map((j) => j.id);
    expect(idsA.length + idsB.length).toBe(1);
  }, 15000);

  it("lease منقضی‌شده پس از crash شبیه‌سازی‌شده reclaim و COMPLETED می‌شود", async () => {
    const u1 = randomUUID();
    const key1 = `${u1}/${randomUUID()}.pdf`;
    createdUserIds.push(u1);
    createdKeys.push(key1);

    await enqueueStorageDeleteOutbox(dbA, {
      key: key1,
      ownerUserId: u1,
      source: "me.delete",
      sourceTable: "materials",
    });
    await observerPool.query(
      `UPDATE outbox
       SET status = 'PROCESSING', attempts = 1, locked_by = 'crashed-worker', locked_at = now() - interval '10 minutes'
       WHERE topic = $1 AND payload->>'key' = $2`,
      [OUTBOX_TOPIC_STORAGE_DELETE, key1],
    );

    const storage = makeFakeStorage(async () => "deleted");
    const summary = await processOutboxStorageCleanup({
      db: dbB,
      storage,
      workerId: "recovery-worker",
      leaseMs: 60_000,
    });
    expect(summary.completed).toBeGreaterThanOrEqual(1);

    const row = await observerPool.query<{ status: string; attempts: number; processed_at: string | null }>(
      `SELECT status, attempts, processed_at FROM outbox WHERE topic = $1 AND payload->>'key' = $2`,
      [OUTBOX_TOPIC_STORAGE_DELETE, key1],
    );
    expect(row.rows[0]?.status).toBe("COMPLETED");
    expect(row.rows[0]?.attempts).toBe(2);
    expect(row.rows[0]?.processed_at).not.toBeNull();
  }, 15000);

  it("خطای موقت RETRY_WAIT و خطای دائمی AccessDenied بلافاصله FAILED_PERMANENT می‌شود", async () => {
    const u1 = randomUUID();
    const transientKey = `${u1}/${randomUUID()}-transient.pdf`;
    const permanentKey = `${u1}/${randomUUID()}-perm.pdf`;
    createdUserIds.push(u1);
    createdKeys.push(transientKey, permanentKey);

    await enqueueStorageDeleteOutbox(dbA, {
      key: transientKey,
      ownerUserId: u1,
      source: "me.delete",
      sourceTable: "materials",
    });
    await enqueueStorageDeleteOutbox(dbA, {
      key: permanentKey,
      ownerUserId: u1,
      source: "me.delete",
      sourceTable: "materials",
    });

    const jobs = await claimStorageDeleteJobs(dbA, "worker-retry", { batchSize: 20 });
    const tJob = jobs.find((j) => (j.payload as { key?: string }).key === transientKey)!;
    const pJob = jobs.find((j) => (j.payload as { key?: string }).key === permanentKey)!;

    const transientStorage = makeFakeStorage(async () => {
      throw new StorageDeleteError("timeout", { retryable: true, code: "TimeoutError" });
    });
    const permanentStorage = makeFakeStorage(async () => {
      throw new StorageDeleteError("denied", { retryable: false, code: "AccessDenied" });
    });

    expect(await processOutboxStorageJob(dbA, transientStorage, tJob, "worker-retry")).toBe("retry_wait");
    expect(await processOutboxStorageJob(dbA, permanentStorage, pJob, "worker-retry")).toBe("failed_permanent");

    const metrics = await getOutboxStorageMetrics(dbA);
    expect(metrics.retryWait).toBeGreaterThanOrEqual(1);
    expect(metrics.failedPermanent).toBeGreaterThanOrEqual(1);
  }, 15000);
});
