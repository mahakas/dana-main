import type { Db } from "../db.js";
import { classifyStorageDeleteError, validateStorageKeyForOwner, type StorageOps } from "./storage.js";

/**
 * WP-B09-STORAGE-RETRY-01-B — پاک‌سازی پایدار فایل‌های Storage با استفاده از جدول موجود `outbox`.
 *
 * قرارداد:
 * - بدون ساخت صف/جدول موازی؛ تولید Job داخل همان تراکنش `DELETE /v1/me` انجام می‌شود.
 * - مصرف در `worker.ts` با `FOR UPDATE SKIP LOCKED`، کنترل lease، backoff نمایی با jitter،
 *   تفکیک خطای موقت/دائمی و `storage.deleteStrict(key)` اجرا می‌شود.
 */

export const OUTBOX_TOPIC_STORAGE_DELETE = "storage.delete";
export const DEFAULT_MAX_ATTEMPTS = 8;
export const DEFAULT_LEASE_MS = 5 * 60 * 1000;
export const DEFAULT_BATCH_SIZE = 20;

export interface StorageDeletePayload {
  key: string;
  ownerUserId: string;
  source: string;
  sourceTable: string;
  requestedAt: string;
}

export interface OutboxStorageJob {
  id: string;
  payload: unknown;
  attempts: number;
  max_attempts: number;
}

export interface OutboxCleanupSummary {
  claimed: number;
  completed: number;
  retryWait: number;
  failedPermanent: number;
}

export interface OutboxStorageMetrics {
  pending: number;
  processing: number;
  retryWait: number;
  completed: number;
  failedPermanent: number;
  staleProcessing: number;
  oldestPendingAgeSeconds: number | null;
}

export function buildStorageDeleteIdempotencyKey(ownerUserId: string, key: string): string {
  return `${OUTBOX_TOPIC_STORAGE_DELETE}:${ownerUserId}:${key}`;
}

/** backoff نمایی محدود (۳۰ ثانیه تا ۶۰ دقیقه) با jitter اختیاری برای جلوگیری از thundering herd. */
export function computeRetryBackoffMs(attempts: number, jitterMs?: number): number {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  const baseMs = Math.min(60 * 60 * 1000, 30 * 1000 * 2 ** (safeAttempts - 1));
  const jitter = jitterMs !== undefined ? Math.max(0, Math.min(15_000, jitterMs)) : Math.floor(Math.random() * 15_000);
  return baseMs + jitter;
}

export function parseStorageDeletePayload(
  payload: unknown,
): { ok: true; value: StorageDeletePayload } | { ok: false; reason: string } {
  if (typeof payload !== "object" || payload === null) {
    return { ok: false, reason: "payload باید یک شیء JSON باشد." };
  }
  const record = payload as Record<string, unknown>;
  const key = typeof record.key === "string" ? record.key : "";
  const ownerUserId = typeof record.ownerUserId === "string" ? record.ownerUserId : "";
  const source = typeof record.source === "string" ? record.source : "";
  const sourceTable = typeof record.sourceTable === "string" ? record.sourceTable : "";
  const requestedAt = typeof record.requestedAt === "string" ? record.requestedAt : "";
  if (!key || !ownerUserId) {
    return { ok: false, reason: "فیلدهای الزامی key یا ownerUserId در payload نیست." };
  }
  return { ok: true, value: { key, ownerUserId, source, sourceTable, requestedAt } };
}

/** ثبت اتمیک Job حذف فایل در جدول موجود outbox (باید روی `tx` تراکنش حذف حساب صدا زده شود). */
export async function enqueueStorageDeleteOutbox(
  tx: Db,
  input: { key: string; ownerUserId: string; source: string; sourceTable: string; maxAttempts?: number },
): Promise<void> {
  const payload: StorageDeletePayload = {
    key: input.key,
    ownerUserId: input.ownerUserId,
    source: input.source,
    sourceTable: input.sourceTable,
    requestedAt: new Date().toISOString(),
  };
  const idempotencyKey = buildStorageDeleteIdempotencyKey(input.ownerUserId, input.key);
  const maxAttempts = input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;

  await tx.query(
    `INSERT INTO outbox (topic, payload, status, attempts, max_attempts, next_retry_at, idempotency_key, updated_at)
     VALUES ($1, $2::jsonb, 'PENDING', 0, $3, now(), $4, now())
     ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING`,
    [OUTBOX_TOPIC_STORAGE_DELETE, JSON.stringify(payload), maxAttempts, idempotencyKey],
  );
}

/** Claim هم‌زمان‌امن با `FOR UPDATE SKIP LOCKED` شامل بازیابی leaseهای منقضی‌شده پس از Crash. */
export async function claimStorageDeleteJobs(
  db: Db,
  workerId: string,
  options: { batchSize?: number; leaseMs?: number } = {},
): Promise<OutboxStorageJob[]> {
  const batchSize = Math.max(1, Math.min(100, options.batchSize ?? DEFAULT_BATCH_SIZE));
  const leaseMs = Math.max(10_000, options.leaseMs ?? DEFAULT_LEASE_MS);

  const result = await db.query<OutboxStorageJob>(
    `WITH candidates AS (
       SELECT id
       FROM outbox
       WHERE topic = $1
         AND (
           (status IN ('PENDING', 'RETRY_WAIT') AND next_retry_at <= now())
           OR (status = 'PROCESSING' AND locked_at < now() - ($2::int * interval '1 millisecond'))
         )
       ORDER BY next_retry_at ASC, id ASC
       LIMIT $3
       FOR UPDATE SKIP LOCKED
     )
     UPDATE outbox o
     SET status = 'PROCESSING',
         attempts = o.attempts + 1,
         locked_at = now(),
         locked_by = $4,
         updated_at = now()
     FROM candidates c
     WHERE o.id = c.id
     RETURNING o.id::text AS id, o.payload, o.attempts, o.max_attempts`,
    [OUTBOX_TOPIC_STORAGE_DELETE, leaseMs, batchSize, workerId],
  );
  return result.rows;
}

async function markFailedPermanent(db: Db, jobId: string, workerId: string, errorMessage: string): Promise<void> {
  await db.query(
    `UPDATE outbox
     SET status = 'FAILED_PERMANENT',
         last_error = $3,
         locked_at = NULL,
         locked_by = NULL,
         updated_at = now()
     WHERE id = $1::bigint AND status = 'PROCESSING' AND locked_by = $2`,
    [jobId, workerId, errorMessage.slice(0, 500)],
  );
}

/** اجرای یک Job claim‌شده با اعتبارسنجی مالکیت کلید و محافظت در برابر clobber پس از انقضای lease. */
export async function processOutboxStorageJob(
  db: Db,
  storage: StorageOps,
  job: OutboxStorageJob,
  workerId: string,
): Promise<"completed" | "retry_wait" | "failed_permanent"> {
  const parsed = parseStorageDeletePayload(job.payload);
  if (!parsed.ok) {
    await markFailedPermanent(db, job.id, workerId, `INVALID_PAYLOAD: ${parsed.reason}`);
    return "failed_permanent";
  }

  const { key, ownerUserId } = parsed.value;
  const ownership = validateStorageKeyForOwner(key, ownerUserId);
  if (!ownership.ok) {
    await markFailedPermanent(db, job.id, workerId, `INVALID_OWNERSHIP: ${ownership.reason}`);
    return "failed_permanent";
  }

  try {
    await storage.deleteStrict(key);
    await db.query(
      `UPDATE outbox
       SET status = 'COMPLETED',
           processed_at = now(),
           last_error = NULL,
           locked_at = NULL,
           locked_by = NULL,
           updated_at = now()
       WHERE id = $1::bigint AND status = 'PROCESSING' AND locked_by = $2`,
      [job.id, workerId],
    );
    return "completed";
  } catch (error) {
    const classified = classifyStorageDeleteError(error);
    const errorText = `${classified.code}: ${classified.message}`;
    if (!classified.retryable || job.attempts >= job.max_attempts) {
      await markFailedPermanent(db, job.id, workerId, errorText);
      return "failed_permanent";
    }
    const backoffMs = computeRetryBackoffMs(job.attempts);
    await db.query(
      `UPDATE outbox
       SET status = 'RETRY_WAIT',
           last_error = $3,
           next_retry_at = now() + ($4::int * interval '1 millisecond'),
           locked_at = NULL,
           locked_by = NULL,
           updated_at = now()
       WHERE id = $1::bigint AND status = 'PROCESSING' AND locked_by = $2`,
      [job.id, workerId, errorText.slice(0, 500), backoffMs],
    );
    return "retry_wait";
  }
}

/** پردازش یک دسته از Jobهای حذف Storage؛ خطای یک Job کل Worker را متوقف نمی‌کند. */
export async function processOutboxStorageCleanup(deps: {
  db: Db;
  storage: StorageOps;
  workerId?: string;
  batchSize?: number;
  leaseMs?: number;
}): Promise<OutboxCleanupSummary> {
  const workerId = deps.workerId ?? `worker-${process.pid}`;
  const jobs = await claimStorageDeleteJobs(deps.db, workerId, {
    batchSize: deps.batchSize,
    leaseMs: deps.leaseMs,
  });

  const summary: OutboxCleanupSummary = {
    claimed: jobs.length,
    completed: 0,
    retryWait: 0,
    failedPermanent: 0,
  };

  for (const job of jobs) {
    try {
      const outcome = await processOutboxStorageJob(deps.db, deps.storage, job, workerId);
      if (outcome === "completed") summary.completed += 1;
      else if (outcome === "retry_wait") summary.retryWait += 1;
      else summary.failedPermanent += 1;
    } catch (error) {
      // محافظت نهایی: خطای DB در ثبت وضعیت نباید باعث توقف سایر Jobها در همین sweep شود.
      console.error(
        `پاک‌سازی outbox storage (job=${job.id}) خطا داد: ${error instanceof Error ? error.message : "خطای ناشناخته"}`,
      );
    }
  }
  return summary;
}

/** متریک‌های تجمعی و کاملاً عاری از داده شخصی یا کلید Storage برای endpoint `ops`. */
export async function getOutboxStorageMetrics(
  db: Db,
  leaseMs: number = DEFAULT_LEASE_MS,
): Promise<OutboxStorageMetrics> {
  const safeLeaseMs = Math.max(10_000, leaseMs);
  try {
    const result = await db.query<{
      pending: number;
      processing: number;
      retry_wait: number;
      completed: number;
      failed_permanent: number;
      stale_processing: number;
      oldest_pending_age_seconds: number | null;
    }>(
      `SELECT
         count(*) FILTER (WHERE status = 'PENDING')::int AS pending,
         count(*) FILTER (WHERE status = 'PROCESSING')::int AS processing,
         count(*) FILTER (WHERE status = 'RETRY_WAIT')::int AS retry_wait,
         count(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
         count(*) FILTER (WHERE status = 'FAILED_PERMANENT')::int AS failed_permanent,
         count(*) FILTER (WHERE status = 'PROCESSING' AND locked_at < now() - ($2::int * interval '1 millisecond'))::int AS stale_processing,
         CASE
           WHEN min(created_at) FILTER (WHERE status IN ('PENDING', 'RETRY_WAIT')) IS NULL THEN NULL
           ELSE floor(extract(epoch FROM now() - min(created_at) FILTER (WHERE status IN ('PENDING', 'RETRY_WAIT'))))::int
         END AS oldest_pending_age_seconds
       FROM outbox
       WHERE topic = $1`,
      [OUTBOX_TOPIC_STORAGE_DELETE, safeLeaseMs],
    );
    const row = result.rows[0];
    return {
      pending: row?.pending ?? 0,
      processing: row?.processing ?? 0,
      retryWait: row?.retry_wait ?? 0,
      completed: row?.completed ?? 0,
      failedPermanent: row?.failed_permanent ?? 0,
      staleProcessing: row?.stale_processing ?? 0,
      oldestPendingAgeSeconds: row?.oldest_pending_age_seconds ?? null,
    };
  } catch {
    return {
      pending: 0,
      processing: 0,
      retryWait: 0,
      completed: 0,
      failedPermanent: 0,
      staleProcessing: 0,
      oldestPendingAgeSeconds: null,
    };
  }
}
