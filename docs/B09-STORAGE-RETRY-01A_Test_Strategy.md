# B09-STORAGE-RETRY-01-A — Test Strategy (For Future Implementation)

- **نسخه:** `1.0.0` (2026-12-24)
- **وضعیت:** استراتژی تست برای Work Package اجرایی آینده (در این مرحله هیچ تستی نوشته/اجرا نشده است).

| سطح تست | سناریو | Assertionهای کلیدی |
|---|---|---|
| **Unit** | اعتبارسنجی مالکیت کلید (`key.startsWith(ownerUserId + "/")`) و path traversal (`../`) | کلید نامعتبر/متعلق به کاربر دیگر هرگز به `deleteStrict` نمی‌رسد و `FAILED_PERMANENT` می‌شود. |
| **Unit** | محاسبه backoff نمایی و انتقال بین وضعیت‌های State Machine | `PENDING -> PROCESSING -> RETRY_WAIT -> COMPLETED` و `attempts >= max_attempts -> FAILED_PERMANENT`. |
| **Unit** | شبیه‌سازی شکست `deleteStrict` و idempotency | خطای `500`/timeout پرتاب می‌شود؛ `404`/`NoSuchKey`/`ENOENT` موفق (`"not_found"`) برمی‌گرداند. |
| **Integration (PG16)** | Atomic insert + rollback در `DELETE /v1/me` | در خطای آخرین مالک یا خطای میانی DB، **هیچ ردیفی** در `outbox` ثبت نمی‌شود؛ در موفقیت، ردیف `PENDING` هم‌زمان با `deleted_at` ثبت می‌شود. |
| **Integration (PG16)** | اجرای هم‌زمان دو Worker روی یک `outbox` | به‌دلیل `FOR UPDATE SKIP LOCKED`، هر ردیف دقیقاً توسط یک Worker claim می‌شود (`deleteStrict` یک‌بار). |
| **Integration (PG16)** | شبیه‌سازی crash Worker (lease expiry) | ردیف مانده در `PROCESSING` با `locked_at` قدیمی‌تر از lease توسط sweep بعدی reclaim و تکمیل می‌شود. |
| **Integration (PG16)** | Idempotency با `idempotency_key` یکتا | درج تکراری همان کلید باعث ایجاد Job دوم نمی‌شود. |
| **Storage Contract** | رفتار واقعی `deleteStrict` روی S3 سازگار (MinIO/RustFS) و دیسک محلی | حذف واقعی، حذف مجدد (`404` -> `"not_found"`)، خطای دسترسی (`AccessDenied` -> `throw`). |
| **Reconciliation (Dry-Run)** | شناسایی Orphan objects و سناریوی Backup restore | گزارش دقیق کلیدهای بدون رکورد `materials` بدون حذف ناخواسته در حالت dry-run. |
