# B09-STORAGE-RETRY-01-A — Storage Deletion Flow Map (`DELETE /v1/me`)

- **نسخه:** `1.0.0` (2026-12-24)
- **مرجع کد:** `dana/apps/api/src/modules/me.ts:368-460`

---

## ۱. جریان فعلی (As-Is Flow)

1. دریافت `DELETE /v1/me` و احراز هویت (`app.authenticate`) + اعتبارسنجی `MeDeleteSchema` (`me.ts:368-371`).
2. ورود به تراکنش `runInOwnerTx(deps.db, async (tx) => { ... })` (`me.ts:373`):
   - `lockAdminOwnerState(tx)` (قفل `72006001`) و `assertNotLastActiveOwner(...)` (`me.ts:376-381`).
   - خواندن کلیدها **قبل از حذف رکوردها**: `SELECT s3_key FROM materials WHERE user_id = $1` (`me.ts:384-387`).
   - حذف رکوردهای کاربری (شامل `DELETE FROM materials WHERE user_id = $1` در خط `389`).
   - ثبت `writeAudit(tx, ...)` (`me.ts:417-423`) و ناشناس‌سازی `audit_logs.actor_id = NULL` (`me.ts:424`).
   - لغو عضویت ادمین در صورت وجود (`me.ts:425-430`).
   - ناشناس‌سازی و نرم‌حذف کاربر در `users` (`me.ts:433-449`).
   - بازگرداندن آرایه `files.rows` (`me.ts:450`).
3. **خارج و پس از `COMMIT` (`me.ts:454-456`):**
   ```ts
   for (const file of filesToDelete) {
     await deps.storage.delete(file.s3_key);
   }
   ```
   - به‌دلیل `catch {}` در `storage.ts:218`، خطای S3 بی‌صدا بلعیده می‌شود و پاسخ `204` برمی‌گردد در حالی که فایل در S3 باقی مانده است!
   - اگر پروسه بین `COMMIT` و حلقه `for` متوقف (crash) شود، کلیدهای `s3_key` که فقط در حافظه هستند برای همیشه از بین می‌روند.

---

## ۲. پاسخ دقیق به ۷ سؤال بخش ۳ مأموریت

| # | سؤال | پاسخ تأییدشده از سورس |
|---|---|---|
| 1 | کلیدهای Storage کجا جمع‌آوری می‌شوند؟ | `me.ts:384-387`: `SELECT s3_key FROM materials WHERE user_id = $1`. |
| 2 | آیا قبل از حذف رکوردهای DB در دسترس هستند؟ | **بله** — در خط `384`، دقیقاً پیش از `DELETE FROM materials` (خط `389`). |
| 3 | کدام عملیات حذف در transaction قرار دارند؟ | فقط حذف/ناشناس‌سازی رکوردهای DB (خطوط `389-449`). حذف فایل S3 خارج از transaction است. |
| 4 | آیا Outbox موجود می‌تواند در همان transaction رکورد دریافت کند؟ | **بله** — با `INSERT INTO outbox (...)` روی همان `tx` (همان `PoolClient`). |
| 5 | آیا ثبت درخواست حذف و حذف حساب می‌توانند اتمیک باشند؟ | **بله** — `DELETE FROM materials`، ناشناس‌سازی `users` و `INSERT INTO outbox` همگی در یک `BEGIN`/`COMMIT` قرار می‌گیرند. |
| 6 | اگر transaction شکست بخورد، آیا Job ثبت‌شده rollback می‌شود؟ | **بله** — در `db.ts:50-56` روی هر خطا `ROLLBACK` اجرا می‌شود و هیچ رکورد `outbox`ی باقی نمی‌ماند. |
| 7 | اگر Commit موفق شود، آیا Job بدون وابستگی به حافظه پردازش می‌شود؟ | **بله** — کلیدها در جدول پایدار `outbox` در PostgreSQL ذخیره می‌شوند و `worker.ts` آن را بدون نیاز به حافظه پروسه API پردازش می‌کند. |

---

## ۳. شکاف جانبی کلیدهای Storage خارج از `materials`

جست‌وجو در `dana/db/migrations/` نشان داد سه ستون کلید فایل دیگر نیز در اسکیما وجود دارند که فعلاً در `DELETE /v1/me` خوانده نمی‌شوند:

- `oral_exams.audio_key` (`0009_mock_oral_exams.sql:48`)
- `podcasts.audio_key` (`0011_media.sql:20`)
- `whiteboards.png_key` (`0011_media.sql:35`)

> **توصیه:** در Work Package پیاده‌سازی اولیه `RACE-02-STORAGE-01`، تمرکز محدود روی همان `materials.s3_key` بماند تا هیچ تغییر سیاست حذف خارج از تأیید ایجاد نشود؛ بررسی و اضافه کردن سایر کلیدها با تأیید مالک در چارچوب `B09-01` (`ADR-B09-*`) تصمیم‌گیری شود.
