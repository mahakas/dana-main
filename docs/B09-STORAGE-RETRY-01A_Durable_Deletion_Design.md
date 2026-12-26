# B09-STORAGE-RETRY-01-A — Durable Deletion Design

- **نسخه:** `1.0.0` (2026-12-24)
- **وضعیت:** **طراحی پیشنهادی (Read-Only؛ پیاده‌سازی انجام نشده و منتظر تأیید Owner است)**
- **یافته مرتبط:** `RACE-02-STORAGE-01`

---

## ۱. اصل معماری: بدون سامانه موازی

به‌جای ساخت جدول صف جدید یا وابسته‌کردن اتمی بودن `DELETE /v1/me` به Redis/BullMQ، مستقیماً از **جدول موجود `outbox`** (`0001_init.sql:338-345`) و **پروسه موجود `worker.ts`** استفاده می‌شود:

- **تولید (Atomic Producer):** داخل همان `runInOwnerTx` در `DELETE /v1/me`، برای هر کلید `s3_key` (یا یک رکورد به ازای هر کلید با `idempotency_key` پایدار)، یک ردیف با `topic = 'storage.delete'` در `outbox` درج می‌شود.
- **حذف متد پرریسک حلقه حافظه:** حلقه `for (const file of filesToDelete) await deps.storage.delete(file.s3_key)` پس از `COMMIT` از `DELETE /v1/me` حذف می‌شود؛ API بلافاصله پس از `COMMIT` پاسخ `204` برمی‌گرداند.
- **مصرف پایدار (Worker Sweep):** یک sweep دوره‌ای سبک (مثلاً هر ۱۵ ثانیه، بدون تداخل با Redis) در `worker.ts` ردیف‌های آماده را با `FOR UPDATE SKIP LOCKED` claim می‌کند و `deps.storage.deleteStrict(payload.key)` را اجرا می‌کند.

---

## ۲. تغییرات افزایشی پیشنهادی روی جدول `outbox`

تمام ستون‌های فعلی (`id`, `topic`, `payload`, `processed_at`, `created_at`) **دست‌نخورده** می‌مانند تا `ops.ts:95` بدون تغییر کار کند:

```sql
ALTER TABLE outbox
  ADD COLUMN IF NOT EXISTS status          text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS attempts        int  NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_attempts    int  NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS next_retry_at   timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_at       timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by       text,
  ADD COLUMN IF NOT EXISTS last_error      text,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS updated_at      timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS outbox_idempotency_key_uniq
  ON outbox(idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS outbox_claim_idx
  ON outbox(status, next_retry_at)
  WHERE status IN ('PENDING', 'RETRY_WAIT', 'PROCESSING');
```

**ساختار `payload` پیشنهادی:**
```json
{
  "key": "<userId>/<uuid>.<ext>",
  "ownerUserId": "<userId>",
  "source": "me.delete",
  "sourceTable": "materials",
  "requestedAt": "2026-12-24T10:00:00.000Z"
}
```
**`idempotency_key`:** `storage.delete:${ownerUserId}:${key}`

---

## ۳. State Machine پیشنهادی

| وضعیت | رویداد ورودی | مالک تغییر وضعیت | شرط خروج / انتقال | بازیابی دستی |
|---|---|---|---|---|
| **`PENDING`** | درج اتمیک در تراکنش `DELETE /v1/me` | API (`me.ts`) | Claim توسط Worker → `PROCESSING` | نیازی نیست |
| **`PROCESSING`** | Claim با `FOR UPDATE SKIP LOCKED` و ثبت `locked_at`, `locked_by` | Worker (`worker.ts`) | موفقیت `deleteStrict` → `COMPLETED` (و ست‌کردن `processed_at = now()`)؛ خطای موقت → `RETRY_WAIT`؛ خطای دائمی یا `attempts >= max_attempts` → `FAILED_PERMANENT`؛ lease منقضی‌شده (> ۵ دقیقه) → reclaim مجدد | ممکن (بازنشانی lock کهنه) |
| **`RETRY_WAIT`** | خطای موقت Storage (timeout, `5xx`, شبکه) با `attempts < max_attempts` | Worker (`worker.ts`) | رسیدن `now() >= next_retry_at` → `PROCESSING` | ممکن (فراخوانی فوری) |
| **`COMPLETED`** | موفقیت `deleteStrict` (یا `404`/`NoSuchKey`/`ENOENT`) | Worker (`worker.ts`) | وضعیت پایانی (مشمول پاک‌سازی نگه‌داری دوره‌ای پس از مثلاً ۹۰ روز) | خیر |
| **`FAILED_PERMANENT`** | خطای دائمی (مانند کلید خارج از محدوده مالک یا `AccessDenied`) یا اتمام `max_attempts` | Worker (`worker.ts`) | نیازمند بررسی ادمین/DevOps | **بله** (تغییر به `PENDING` + reset `attempts` پس از رفع علت) |

**سیاست Backoff پیشنهادی:** نمایی با سقف مشخص + jitter تصادفی: `min(60m, 30s * 2^(attempts-1)) + jitter(0..15s)`، `max_attempts = 8`.

---

## ۴. الزام فنی حیاتی: `storage.deleteStrict(key)`

افزودن متد `deleteStrict(key: string): Promise<"deleted" | "not_found">` به `StorageOps` در `storage.ts`:
- در S3: اگر خطا `NotFound`/`NoSuchKey`/`404` بود → `"not_found"`؛ در غیر این صورت **خطا را `throw` کن**.
- در دیسک محلی: اگر `ENOENT` بود → `"not_found"`؛ در غیر این صورت **خطا را `throw` کن**.
- متد قدیمی `delete(key)` برای سازگاری سایر مسیرها در این WP دست‌نخورده می‌ماند.

---

## ۵. تحلیل امنیتی و جلوگیری از حذف اشتباه

- **اعتبارسنجی مالکیت کلید:** مطابق `newStoredKey` (`storage.ts:46-50`)، کلیدهای فایل کاربران قالب `<userId>/<uuid>.<ext>` دارند. Worker **پیش از فراخوانی `deleteStrict`** باید بررسی کند:
  1. کلید دارای `..` یا مسیر مطلق نباشد.
  2. `key.startsWith(`${payload.ownerUserId}/`)` برقرار باشد.
  3. اگر کلید متعلق به پیشوند کاربر دیگری بود → **به‌هیچ‌وجه حذف نشود**، مستقیماً `FAILED_PERMANENT` و لاگ امنیتی ثبت شود.
- **جلوگیری از IDOR:** کاربر هیچ‌گاه کلید S3 را از ورودی HTTP ارسال نمی‌کند؛ کلید فقط سمت سرور از `SELECT s3_key FROM materials WHERE user_id = $1` در تراکنش خوانده می‌شود.
- **اجرای هم‌زمان چند Worker:** `FOR UPDATE SKIP LOCKED` از اجرای هم‌زمان یک ردیف توسط دو Worker جلوگیری می‌کند.
- **اثر بر حذف حساب `B09-01`:** این طراحی صرفاً فاز پاک‌سازی فیزیکی فایل‌های `materials` را در ادامه نرم‌حذف/ناشناس‌سازی کاربر تکمیل می‌کند و **هیچ تغییری در Retention policy، Consent evidence، Audit preservation، وضعیت حساب، دسترسی والد/معلم یا سیاست مالی/Refund ایجاد نمی‌کند.**
