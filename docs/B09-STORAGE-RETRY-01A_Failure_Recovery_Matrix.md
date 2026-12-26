# B09-STORAGE-RETRY-01-A — Failure & Recovery Matrix

- **نسخه:** `1.0.0` (2026-12-24)
- **مبنای طراحی:** `outbox` پایدار PostgreSQL + `worker.ts` (`FOR UPDATE SKIP LOCKED`) + `storage.deleteStrict(key)`

| # | سناریوی شکست | رفتار سیستم در طراحی پیشنهادی | وضعیت `outbox` | ریسک باقی‌مانده / بازیابی |
|---:|---|---|---|---|
| **1** | **شکست DB transaction در `DELETE /v1/me`** | `ROLLBACK` کامل؛ نه حساب حذف می‌شود و نه رکوردی در `outbox` می‌ماند. هیچ فایلی حذف نمی‌شود. | هیچ ردیفی ایجاد نمی‌شود | ندارد. |
| **2** | **Commit موفق، اما Worker خاموش است** | API پاسخ `204` می‌دهد؛ رکورد در `outbox` با وضعیت `PENDING` پایدار می‌ماند. به محض روشن‌شدن Worker، sweep آن را پردازش می‌کند. | `PENDING` → `COMPLETED` | تاخیر موقت در پاک‌سازی تا راه‌اندازی Worker؛ در `ops.ts` دیده می‌شود. |
| **3** | **Crash Worker قبل از فراخوانی S3 (حین `PROCESSING`)** | `locked_at` قدیمی‌تر از lease (مثلاً ۵ دقیقه) در sweep بعدی به‌صورت خودکار reclaim و دوباره `PROCESSING` می‌شود. | `PROCESSING` (stale) → `PENDING`/`RETRY_WAIT` → `COMPLETED` | ندارد. |
| **4** | **حذف S3 موفق، ولی ثبت `COMPLETED` در DB شکست می‌خورد** | Job دوباره اجرا می‌شود. چون S3 `DeleteObject` ذاتاً idempotent است و `deleteStrict` پاسخ `404`/`NoSuchKey`/`ENOENT` را موفق محسوب می‌کند، در اجرای بعدی `COMPLETED` می‌شود. | `PROCESSING` → `RETRY_WAIT` → `COMPLETED` | ندارد. |
| **5** | **Timeout / خطای شبکه / `5xx` از Storage** | `deleteStrict` خطا را پرتاب می‌کند؛ `attempts` افزایش می‌یابد، `last_error` ثبت می‌شود و `next_retry_at` با backoff نمایی (+ jitter) تنظیم می‌شود. | `PROCESSING` → `RETRY_WAIT` | اگر پس از `max_attempts` رفع نشود به `FAILED_PERMANENT` می‌رود. |
| **6** | **خطای دائمی Storage (مثل `AccessDenied` / کلید نامعتبر)** | به‌عنوان خطای غیرقابل retry (یا پس از رسیدن به `max_attempts`) ثبت و در `FAILED_PERMANENT` نگه داشته می‌شود و آلارم در `ops` افزایش می‌یابد. | `PROCESSING` → `FAILED_PERMANENT` | نیازمند بررسی دستی ادمین/DevOps و requeue پس از رفع دسترسی. |
| **7** | **اجرای تکراری یک Job (Duplicate delivery)** | `idempotency_key` یکتا از ثبت ردیف تکراری جلوگیری می‌کند؛ اجرای دوباره حذف شیء به‌دلیل `deleteStrict` کاملاً بی‌خطر است. | `COMPLETED` (بدون اثر جانبی) | ندارد. |
| **8** | **دو Worker هم‌زمان روی یک Job** | Claim با `SELECT ... FOR UPDATE SKIP LOCKED` روی ردیف `outbox` انجام می‌شود؛ هر ردیف در هر لحظه فقط به یک Worker داده می‌شود. | انحصاری برای یک Worker | ندارد. |
| **9** | **بازیابی سیستم از Backup (Restore)** | اگر Backup DB قدیمی‌تر از وضعیت S3 باشد، فایل ممکن است قبلاً حذف شده باشد (idempotent `404` -> `COMPLETED`). اگر Backup DB جدیدتر و دارای `PENDING` باشد، Worker حذف را تکرار می‌کند. | بازپخش امن و idempotent | برای جلوگیری از حذف ناخواسته پس از Restore کامل روی محیط جدید، محیط Staging نباید به Bucket Production متصل باشد. |
| **10** | **حساب حذف شده ولی فایل در S3 باقی مانده (Orphan Object)** | ابزار Reconciliation دوره‌ای (فاز ۲ پس از پیاده‌سازی) کلیدهای دارای پیشوند `<deletedUserId>/` بدون ردیف `materials` را شناسایی و گزارش (ابتدا dry-run) می‌کند. | خارج از ردیف فعال / گزارش Reconciliation | فقط با تأیید مالک و پس از دوره dry-run پاک‌سازی شود. |
