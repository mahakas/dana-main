-- مایگریشن افزایشی و غیرمخرب برای Retry پایدار جدول موجود outbox (WP-B09-STORAGE-RETRY-01-B).
-- تمام ستون‌های قبلی (id, topic, payload, processed_at, created_at) و ایندکس outbox_unprocessed_idx دست‌نخورده می‌مانند.
-- قابل تکرار (idempotent) و سازگار با scripts/migrate.sh.

BEGIN;

ALTER TABLE outbox
  ADD COLUMN IF NOT EXISTS status          text        NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS attempts        int         NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_attempts    int         NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS next_retry_at   timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_at       timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by       text,
  ADD COLUMN IF NOT EXISTS last_error      text,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS updated_at      timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'outbox_status_check'
      AND conrelid = 'outbox'::regclass
  ) THEN
    ALTER TABLE outbox
      ADD CONSTRAINT outbox_status_check
      CHECK (status IN ('PENDING', 'PROCESSING', 'RETRY_WAIT', 'COMPLETED', 'FAILED_PERMANENT'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'outbox_attempts_non_negative_check'
      AND conrelid = 'outbox'::regclass
  ) THEN
    ALTER TABLE outbox
      ADD CONSTRAINT outbox_attempts_non_negative_check
      CHECK (attempts >= 0 AND max_attempts >= 1);
  END IF;
END $$;

-- جلوگیری از ثبت تکراری Job با کلید idempotency یکتا
CREATE UNIQUE INDEX IF NOT EXISTS outbox_idempotency_key_uniq
  ON outbox(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- انتخاب سریع Jobهای آماده برای پردازش/Retry
CREATE INDEX IF NOT EXISTS outbox_claim_idx
  ON outbox(topic, status, next_retry_at)
  WHERE status IN ('PENDING', 'RETRY_WAIT');

-- بازیابی سریع Jobهای رهاشده پس از Crash (Lease منقضی‌شده)
CREATE INDEX IF NOT EXISTS outbox_stale_processing_idx
  ON outbox(topic, locked_at)
  WHERE status = 'PROCESSING';

COMMIT;
