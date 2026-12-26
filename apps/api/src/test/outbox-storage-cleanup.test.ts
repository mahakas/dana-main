import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db.js";
import {
  buildStorageDeleteIdempotencyKey,
  computeRetryBackoffMs,
  enqueueStorageDeleteOutbox,
  getOutboxStorageMetrics,
  OUTBOX_TOPIC_STORAGE_DELETE,
  parseStorageDeletePayload,
  processOutboxStorageCleanup,
  processOutboxStorageJob,
} from "../lib/outboxStorageCleanup.js";
import {
  classifyStorageDeleteError,
  StorageDeleteError,
  validateStorageKeyForOwner,
  type StorageOps,
} from "../lib/storage.js";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

function makeStorage(overrides: Partial<StorageOps> = {}): StorageOps {
  return {
    presignedConfigured: false,
    signPresignedPut: vi.fn(async () => "https://example.invalid"),
    put: vi.fn(async () => undefined),
    head: vi.fn(async () => null),
    read: vi.fn(async () => null),
    delete: vi.fn(async () => undefined),
    deleteStrict: vi.fn(async () => "deleted" as const),
    ...overrides,
  };
}

function makeRecordingDb(handler?: (sql: string, values: unknown[]) => unknown) {
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const db: Db = {
    async query<R = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      queries.push({ sql, values });
      const res = handler?.(sql, values);
      if (res) return res as { rows: R[]; rowCount: number | null };
      return { rows: [] as R[], rowCount: 1 };
    },
  };
  return { db, queries };
}

describe("WP-B09-STORAGE-RETRY-01-B — اعتبارسنجی کلید و طبقه‌بندی خطاها", () => {
  it("validateStorageKeyForOwner فقط کلید داخل محدوده مالک را می‌پذیرد", () => {
    expect(validateStorageKeyForOwner(`${OWNER_ID}/abc.pdf`, OWNER_ID)).toEqual({ ok: true });
    expect(validateStorageKeyForOwner(`${OTHER_ID}/abc.pdf`, OWNER_ID).ok).toBe(false);
    expect(validateStorageKeyForOwner(`${OWNER_ID}/../${OTHER_ID}/abc.pdf`, OWNER_ID).ok).toBe(false);
    expect(validateStorageKeyForOwner(`/${OWNER_ID}/abc.pdf`, OWNER_ID).ok).toBe(false);
    expect(validateStorageKeyForOwner(`${OWNER_ID}\\abc.pdf`, OWNER_ID).ok).toBe(false);
    expect(validateStorageKeyForOwner(`${OWNER_ID}/abc.pdf\0`, OWNER_ID).ok).toBe(false);
    expect(validateStorageKeyForOwner("", OWNER_ID).ok).toBe(false);
  });

  it("classifyStorageDeleteError خطاهای موقت و دائمی را درست تفکیک می‌کند", () => {
    expect(classifyStorageDeleteError({ name: "AccessDenied", message: "denied" }).retryable).toBe(false);
    expect(classifyStorageDeleteError({ $metadata: { httpStatusCode: 403 } }).retryable).toBe(false);
    expect(classifyStorageDeleteError({ code: "EACCES" }).retryable).toBe(false);
    expect(
      classifyStorageDeleteError(new StorageDeleteError("bad key", { retryable: false, code: "INVALID_KEY" }))
        .retryable,
    ).toBe(false);

    expect(classifyStorageDeleteError({ name: "TimeoutError", message: "timeout" }).retryable).toBe(true);
    expect(classifyStorageDeleteError({ $metadata: { httpStatusCode: 503 } }).retryable).toBe(true);
    expect(classifyStorageDeleteError({ $metadata: { httpStatusCode: 429 } }).retryable).toBe(true);
    expect(classifyStorageDeleteError({ code: "ECONNRESET" }).retryable).toBe(true);
  });

  it("computeRetryBackoffMs رشد نمایی محدود با سقف ۶۰ دقیقه دارد", () => {
    expect(computeRetryBackoffMs(1, 0)).toBe(30_000);
    expect(computeRetryBackoffMs(2, 0)).toBe(60_000);
    expect(computeRetryBackoffMs(3, 0)).toBe(120_000);
    expect(computeRetryBackoffMs(20, 0)).toBe(60 * 60 * 1000);
    expect(computeRetryBackoffMs(1, 5_000)).toBe(35_000);
  });

  it("parseStorageDeletePayload ساختار نامعتبر را رد می‌کند", () => {
    expect(parseStorageDeletePayload(null).ok).toBe(false);
    expect(parseStorageDeletePayload({ key: "a/b.pdf" }).ok).toBe(false);
    expect(
      parseStorageDeletePayload({
        key: `${OWNER_ID}/b.pdf`,
        ownerUserId: OWNER_ID,
        source: "me.delete",
        sourceTable: "materials",
        requestedAt: "2026-12-24T00:00:00.000Z",
      }).ok,
    ).toBe(true);
  });
});

describe("WP-B09-STORAGE-RETRY-01-B — outboxStorageCleanup", () => {
  it("enqueueStorageDeleteOutbox رکورد را با topic و idempotency_key در outbox ثبت می‌کند", async () => {
    const { db, queries } = makeRecordingDb();
    await enqueueStorageDeleteOutbox(db, {
      key: `${OWNER_ID}/file.pdf`,
      ownerUserId: OWNER_ID,
      source: "me.delete",
      sourceTable: "materials",
    });

    expect(queries).toHaveLength(1);
    expect(queries[0]?.sql).toContain("INSERT INTO outbox");
    expect(queries[0]?.sql).toContain("ON CONFLICT (idempotency_key)");
    expect(queries[0]?.values[0]).toBe(OUTBOX_TOPIC_STORAGE_DELETE);
    expect(queries[0]?.values[3]).toBe(buildStorageDeleteIdempotencyKey(OWNER_ID, `${OWNER_ID}/file.pdf`));
  });

  it("حذف موفق deleteStrict وضعیت Job را COMPLETED می‌کند", async () => {
    const { db, queries } = makeRecordingDb();
    const deleteStrict = vi.fn(async () => "not_found" as const);
    const storage = makeStorage({ deleteStrict });

    const outcome = await processOutboxStorageJob(
      db,
      storage,
      {
        id: "10",
        attempts: 1,
        max_attempts: 8,
        payload: {
          key: `${OWNER_ID}/file.pdf`,
          ownerUserId: OWNER_ID,
          source: "me.delete",
          sourceTable: "materials",
          requestedAt: "2026-12-24T00:00:00.000Z",
        },
      },
      "worker-1",
    );

    expect(outcome).toBe("completed");
    expect(deleteStrict).toHaveBeenCalledWith(`${OWNER_ID}/file.pdf`);
    expect(queries[0]?.sql).toContain("SET status = 'COMPLETED'");
    expect(queries[0]?.sql).toContain("locked_by = $2");
  });

  it("کلید متعلق به کاربر دیگر هرگز حذف نمی‌شود و FAILED_PERMANENT ثبت می‌شود", async () => {
    const { db, queries } = makeRecordingDb();
    const deleteStrict = vi.fn(async () => "deleted" as const);
    const storage = makeStorage({ deleteStrict });

    const outcome = await processOutboxStorageJob(
      db,
      storage,
      {
        id: "11",
        attempts: 1,
        max_attempts: 8,
        payload: {
          key: `${OTHER_ID}/secret.pdf`,
          ownerUserId: OWNER_ID,
          source: "me.delete",
          sourceTable: "materials",
          requestedAt: "2026-12-24T00:00:00.000Z",
        },
      },
      "worker-1",
    );

    expect(outcome).toBe("failed_permanent");
    expect(deleteStrict).not.toHaveBeenCalled();
    expect(queries[0]?.sql).toContain("SET status = 'FAILED_PERMANENT'");
  });

  it("خطای موقت در تلاش اول RETRY_WAIT و در آخرین تلاش FAILED_PERMANENT می‌شود", async () => {
    const { db: db1, queries: q1 } = makeRecordingDb();
    const storage1 = makeStorage({
      deleteStrict: vi.fn(async () => {
        throw new StorageDeleteError("S3 timeout", { retryable: true, code: "TimeoutError" });
      }),
    });
    const out1 = await processOutboxStorageJob(
      db1,
      storage1,
      {
        id: "12",
        attempts: 1,
        max_attempts: 3,
        payload: { key: `${OWNER_ID}/f.pdf`, ownerUserId: OWNER_ID },
      },
      "worker-1",
    );
    expect(out1).toBe("retry_wait");
    expect(q1[0]?.sql).toContain("SET status = 'RETRY_WAIT'");

    const { db: db2, queries: q2 } = makeRecordingDb();
    const out2 = await processOutboxStorageJob(
      db2,
      storage1,
      {
        id: "12",
        attempts: 3,
        max_attempts: 3,
        payload: { key: `${OWNER_ID}/f.pdf`, ownerUserId: OWNER_ID },
      },
      "worker-1",
    );
    expect(out2).toBe("failed_permanent");
    expect(q2[0]?.sql).toContain("SET status = 'FAILED_PERMANENT'");
  });

  it("خطای دائمی (AccessDenied) بلافاصله FAILED_PERMANENT می‌شود", async () => {
    const { db, queries } = makeRecordingDb();
    const storage = makeStorage({
      deleteStrict: vi.fn(async () => {
        throw new StorageDeleteError("AccessDenied", { retryable: false, code: "AccessDenied" });
      }),
    });
    const outcome = await processOutboxStorageJob(
      db,
      storage,
      {
        id: "13",
        attempts: 1,
        max_attempts: 8,
        payload: { key: `${OWNER_ID}/f.pdf`, ownerUserId: OWNER_ID },
      },
      "worker-1",
    );
    expect(outcome).toBe("failed_permanent");
    expect(queries[0]?.sql).toContain("SET status = 'FAILED_PERMANENT'");
  });

  it("processOutboxStorageCleanup در یک دسته چندتایی آمار صحیح برمی‌گرداند", async () => {
    const storage = makeStorage({
      deleteStrict: vi.fn(async (key: string) => {
        if (key.includes("fail")) throw new StorageDeleteError("boom", { retryable: true, code: "503" });
        return "deleted" as const;
      }),
    });
    const { db } = makeRecordingDb((sql) => {
      if (sql.includes("WITH candidates AS")) {
        return {
          rows: [
            { id: "1", attempts: 1, max_attempts: 8, payload: { key: `${OWNER_ID}/ok.pdf`, ownerUserId: OWNER_ID } },
            { id: "2", attempts: 1, max_attempts: 8, payload: { key: `${OWNER_ID}/fail.pdf`, ownerUserId: OWNER_ID } },
            { id: "3", attempts: 1, max_attempts: 8, payload: { key: `${OTHER_ID}/bad.pdf`, ownerUserId: OWNER_ID } },
          ],
          rowCount: 3,
        };
      }
      return undefined;
    });

    const summary = await processOutboxStorageCleanup({ db, storage, workerId: "worker-test" });
    expect(summary).toEqual({ claimed: 3, completed: 1, retryWait: 1, failedPermanent: 1 });
  });

  it("getOutboxStorageMetrics فقط اعداد تجمعی امن برمی‌گرداند", async () => {
    const { db } = makeRecordingDb(() => ({
      rows: [
        {
          pending: 2,
          processing: 1,
          retry_wait: 3,
          completed: 10,
          failed_permanent: 1,
          stale_processing: 0,
          oldest_pending_age_seconds: 42,
        },
      ],
      rowCount: 1,
    }));
    const metrics = await getOutboxStorageMetrics(db);
    expect(metrics).toEqual({
      pending: 2,
      processing: 1,
      retryWait: 3,
      completed: 10,
      failedPermanent: 1,
      staleProcessing: 0,
      oldestPendingAgeSeconds: 42,
    });
  });
});
