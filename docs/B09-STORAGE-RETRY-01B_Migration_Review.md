# B09-STORAGE-RETRY-01-B — Migration Review

- **فایل:** `dana/db/migrations/0025_outbox_durable_retry.sql`
- **نوع:** افزایشی، غیرمخرب، Idempotent، سازگار با `dana/scripts/migrate.sh` (`BEGIN; ... COMMIT;`)

## بررسی ساختاری
- **ستون‌های قبلی حفظ‌شده:** `id`, `topic`, `payload`, `processed_at`, `created_at` و ایندکس `outbox_unprocessed_idx` (دست‌نخورده).
- **ستون‌های اضافه‌شده (`ADD COLUMN IF NOT EXISTS`):** `status` (پیش‌فرض `'PENDING'`)، `attempts` (`0`)، `max_attempts` (`8`)، `next_retry_at` (`now()`)، `locked_at`، `locked_by`، `last_error`، `idempotency_key`، `updated_at` (`now()`).
- **محدودیت‌ها (`DO $$ ... END $$`):** `outbox_status_check` (مقادیر ۵ وضعیت State Machine) و `outbox_attempts_non_negative_check`.
- **ایندکس‌ها (`CREATE INDEX IF NOT EXISTS`):** `outbox_idempotency_key_uniq` (جزئی و یکتا)، `outbox_claim_idx` و `outbox_stale_processing_idx`.
- **اثر بر داده‌های موجود:** صفر حذف داده؛ ردیف‌های قبلی با مقدار پیش‌فرض امن مقداردهی می‌شوند.
- **وضعیت اجرای واقعی روی PG16:** **`INTEGRATION_TEST_PENDING`** (اجرای مایگریشن روی PG16 واقعی در Final Integrated Verification انجام می‌شود).
