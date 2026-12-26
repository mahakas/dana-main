# B09-STORAGE-RETRY-01-A — Existing Outbox Architecture Audit

- **نسخه:** `1.0.0` (2026-12-24)
- **نوع کار:** Read-Only Architecture Audit (بدون تغییر سورس، Migration یا Worker)
- **یافته مرتبط:** `RACE-02-STORAGE-01`
- **وضعیت Git:** `NO_GIT_REPO` (پوشه `dana/` فاقد `.git`)

---

## ۱. موجودی واقعی زیرساخت موجود در سورس

| جزء | محل دقیق | وضعیت واقعی | شواهد |
|---|---|---|---|
| جدول `outbox` | `dana/db/migrations/0001_init.sql:338-345` | **موجود اما مینیمال** | ستون‌ها: `id (bigserial PK)`, `topic (text)`, `payload (jsonb)`, `processed_at (timestamptz)`, `created_at (timestamptz)` + ایندکس جزئی `outbox_unprocessed_idx` روی `(created_at) WHERE processed_at IS NULL`. |
| مانیتورینگ `outbox` | `dana/apps/api/src/modules/ops.ts:85,95,116` | **موجود (فقط شمارش)** | `SELECT count(*)::int AS count FROM outbox WHERE processed_at IS NULL` در پاسخ `notifications: { outboxPending }`. |
| تولیدکننده (Producer) | کل `dana/apps/api/src/` | **وجود ندارد** | هیچ `INSERT INTO outbox` در کل سورس یافت نشد. |
| توزیع‌کننده / مصرف‌کننده | کل `dana/apps/api/src/` | **وجود ندارد** | هیچ `SELECT/UPDATE ... FROM outbox` در `worker.ts` یا هیچ ماژول دیگری وجود ندارد. |
| پروسه Worker | `dana/apps/api/src/worker.ts` | **موجود و فعال** | ۳ صف BullMQ (`dana-materials`, `dana-media`, `dana-content`) + ۴ حلقه زمان‌بندی‌شده مبتنی بر DB (`runMediaSweep`, `runReconciliation`, `runWeeklyDigest`, `runMaintenance`) با shutdown امن `SIGINT`/`SIGTERM`. *(پوشه `dana/apps/worker/` وجود ندارد؛ Worker داخل `apps/api/src/worker.ts` است.)* |
| صف‌ها و Retry Policy | `dana/apps/api/src/lib/queue.ts` | **موجود (BullMQ/Redis)** | `attempts: 3` یا `2`، `backoff: exponential` (`3s`/`5s`)، `jobId` یکتا، `removeOnFail: { count: 50 }`. **نکته:** Redis جایگزین تراکنش اتمیک PostgreSQL نیست؛ اگر Commit DB موفق شود ولی اتصال Redis قطع باشد، Job از دست می‌رود. |
| Abstraction ذخیره‌سازی | `dana/apps/api/src/lib/storage.ts:57-70,90-226` | **موجود (با نقص مهم!)** | از `S3Client` (`@aws-sdk/client-s3`) + fallback دیسک محلی (`STORAGE_DIR`) استفاده می‌کند. **نقص کلیدی:** `delete(key)` در خطوط `214-224` تمام خطاهای S3 را در `catch {}` می‌بلعد و خطاهای دیسک را با `.catch(() => undefined)` نادیده می‌گیرد! |
| الگوی حذف Batch | کل `dana/apps/api/src/` | **وجود ندارد** | فقط `DeleteObjectCommand` تک‌کلیدی استفاده می‌شود. |
| Dead-letter / Failed-job | `queue.ts` / `0001_init.sql` | **محدود** | فقط `removeOnFail: { count: 50 }` در BullMQ؛ جدول `outbox` ستون‌های `status`, `attempts`, `max_attempts`, `next_retry_at`, `locked_at`, `locked_by`, `last_error`, `idempotency_key` ندارد. |
| Sweep / Reconciliation | `worker.ts:107-198` | **الگوی موجود** | `sweepExpiredMedia` (`mediaProcessing.ts:328-369`)، `reconcilePendingPayments` (`worker.ts:126-140`)، `processDueWeeklyDigests` (`worker.ts:145-158`). |

---

## ۲. یافته جانبی مهم از ممیزی سورس

- **`storage.ts:214-224` خطاها را بی‌صدا می‌بلعد:** حتی در `sweepExpiredMedia` (`mediaProcessing.ts:341-347`) که داخل `try/catch` نوشته شده تا در شکست حذف `audio_key` حفظ شود، به‌دلیل بلعیده‌شدن خطا در `storage.delete()`، شکست شبکه/S3/دسترسی هرگز پرتاب نمی‌شود!
- **نتیجه:** پیاده‌سازی Retry پایدار **بدون افزودن متد سخت‌گیرانه `deleteStrict(key)`** (که `404`/`NoSuchKey`/`ENOENT` را موفق idempotent و سایر خطاها را `throw` کند) بی‌اثر خواهد بود.

---

## ۳. جمع‌بندی قابلیت استفاده مجدد

1. **آیا جدول `outbox` موجود قابل استفاده است؟** **بله** — با یک **Migration کاملاً افزایشی و غیرمخرب** روی همین جدول (بدون ساخت جدول موازی و بدون شکستن کوئری `ops.ts:95`).
2. **آیا `worker.ts` موجود قابل استفاده است؟** **بله** — به‌عنوان میزبان یک sweep دوره‌ای مبتنی بر PostgreSQL (`FOR UPDATE SKIP LOCKED`)، دقیقاً هم‌الگو با `runWeeklyDigest` و `runReconciliation`.
