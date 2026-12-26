# B09-STORAGE-RETRY-01-B — Architecture and Data Flow

- **نسخه:** `1.0.0` (2026-12-24)

## جریان جدید پس از پیاده‌سازی (To-Be Flow)

```text
DELETE /v1/me (me.ts)
  └─ runInOwnerTx (BEGIN + pg_advisory_xact_lock(72006001))
       ├─ assertNotLastActiveOwner
       ├─ SELECT s3_key FROM materials WHERE user_id = $1
       ├─ enqueueStorageDeleteOutbox(tx, { key, ownerUserId, source: 'me.delete', sourceTable: 'materials' })
       │     └─ INSERT INTO outbox (..., status='PENDING', idempotency_key=...) ON CONFLICT DO NOTHING
       ├─ DELETE FROM materials WHERE user_id = $1
       ├─ writeAudit(tx, ...) + anonymize users
       └─ COMMIT (atomic!)  ──► پاسخ HTTP 204 (بدون وابستگی به حافظه یا S3 لحظه‌ای)

worker.ts (هر ۱۵ ثانیه، بدون نیاز به Redis)
  └─ runOutboxStorageCleanup (با in-flight guard)
       ├─ claimStorageDeleteJobs: CTE + FOR UPDATE SKIP LOCKED
       │     ├─ status IN ('PENDING', 'RETRY_WAIT') AND next_retry_at <= now()
       │     └─ OR status = 'PROCESSING' AND locked_at < now() - leaseMs (بازیابی Crash)
       ├─ validateStorageKeyForOwner(key, ownerUserId)
       │     └─ اگر نامعتبر یا متعلق به کاربر دیگر بود ──► FAILED_PERMANENT (بدون تماس با S3)
       └─ storage.deleteStrict(key)
             ├─ deleted / 404 / NoSuchKey / ENOENT ──► COMPLETED (processed_at = now())
             ├─ transient error & attempts < max_attempts ──► RETRY_WAIT (backoff نمایی + jitter)
             └─ permanent error یا اتمام max_attempts ──► FAILED_PERMANENT
```

## محافظت هم‌زمانی و Crash Recovery
- **عدم تداخل دو Worker:** `FOR UPDATE SKIP LOCKED` تضمین می‌کند هر ردیف در یک لحظه فقط به یک Worker واگذار شود.
- **عدم بازنویسی وضعیت (Clobber Prevention):** تمام `UPDATE`های پایانی دارای شرط `WHERE id = $1::bigint AND status = 'PROCESSING' AND locked_by = $2` هستند.
- **سازگاری با مسیرهای قبلی:** `storage.delete(key)` دست‌نخورده حفظ شده است؛ `ops.ts` همچنان `notifications.outboxPending` را برمی‌گرداند.
