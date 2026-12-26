# B09-STORAGE-RETRY-01-A — Implementation Work Packages

- **نسخه:** `1.0.0` (2026-12-24)
- **وضعیت:** پیشنهادی — **منتظر تأیید Owner پیش از هرگونه پیاده‌سازی.**

## کوچک‌ترین Work Package قابل اجرا (`WP-B09-STORAGE-RETRY-01-B`)

| آیتم | جزئیات |
|---|---|
| **هدف** | حذف کامل خطر یتیم‌ماندن فایل‌های `materials` پس از `COMMIT` در `DELETE /v1/me` بدون سامانه موازی. |
| **Migration لازم؟** | **بله — ۱ Migration افزایشی غیرمخرب** روی جدول موجود `outbox` (`status`, `attempts`, `max_attempts`, `next_retry_at`, `locked_at`, `locked_by`, `last_error`, `idempotency_key`, `updated_at` + ۲ ایندکس). |
| **فایل‌های کد قابل تغییر** | ۱. `dana/db/migrations/0025_outbox_durable_retry.sql` (جدید)<br>۲. `dana/apps/api/src/lib/storage.ts` (افزودن `deleteStrict`)<br>۳. `dana/apps/api/src/lib/outboxStorageCleanup.ts` (ماژول جدید producer/consumer سبک)<br>۴. `dana/apps/api/src/modules/me.ts` (درج اتمیک `outbox` داخل `runInOwnerTx` و حذف حلقه S3 بعد از `COMMIT`)<br>۵. `dana/apps/api/src/worker.ts` (افزودن `runOutboxStorageCleanup` دوره‌ای با shutdown امن)<br>۶. `dana/apps/api/src/modules/ops.ts` (افزودن شمارش اختیاری `failedPermanent`) |
| **تست‌ها** | Unit + PG16 Integration مطابق `B09-STORAGE-RETRY-01A_Test_Strategy.md`. |
| **ریسک‌های باقی‌مانده** | تا زمان تأیید و اجرا در `B09-01`، سایر کلیدهای فایل (`oral_exams.audio_key`, `podcasts.audio_key`, `whiteboards.png_key`) همچنان خارج از `DELETE /v1/me` هستند. |

## فاز بعدی اختیاری (`WP-B09-STORAGE-RETRY-01-C` — پس از تأیید `B09-01`)
- ابزار Dry-Run Reconciliation برای شناسایی فایل‌های یتیم گذشته در S3 و تصمیم‌گیری درباره `oral_exams.audio_key`، `podcasts.audio_key` و `whiteboards.png_key`.
- مستندسازی runbook ادمین برای بررسی و requeue ردیف‌های `FAILED_PERMANENT`.
