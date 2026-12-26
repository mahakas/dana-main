# B09-OWNER-RACE-02 — Concurrency Test Audit

- **نسخه:** `1.0.0` (2026-12-24)
- **وضعیت اجرای PostgreSQL 16:** **`PG16_VERIFICATION_PENDING`** (این سندباکس فاقد Docker، `postgres`، `psql` و GitHub Actions runner است).

---

## ۱. ممیزی `owner-race.test.ts` (تست واحد / Mock سریالی‌شده)

- **نتیجه واقعی امروز:** **`6 passed (6)`**
- **نقاط قوت:** تست دقیق ترتیب قفل `72006001`، رفتار rollback در خطای میانی، عدم حذف S3 قبل از commit، مسدودسازی `suspend` و `DELETE /v1/admin/users/:id` روی آخرین مالک، و idempotency لغو تکراری (`204 -> 404`).
- **محدودیت صریح:** از `txChain = Promise.resolve()` (صف زنجیره‌ای درون‌حافظه‌ای) و DB ساختگی استفاده می‌کند. بنابراین **Concurrency Verification واقعی PostgreSQL محسوب نمی‌شود**.

---

## ۲. ممیزی `p1-integration.pg.test.ts` (تست PostgreSQL 16)

- **نتیجه واقعی امروز:** **`8 skipped (8)`** (به‌دلیل نبود `DATABASE_URL` متصل به PostgreSQL 16 زنده).
- **ممیزی دو تست هم‌زمانی Owner:**
  - `B06-01` (`lines 207-259`): دو `pg.Pool` مستقل (`poolA`, `poolB`)، `BEGIN`/`COMMIT`/`ROLLBACK` واقعی، `pg_advisory_xact_lock(72006001)`، `FOR UPDATE`، بررسی نتیجه هر دو عملیات (`["conflict", "revoked"]`) و بررسی شمارش نهایی DB (`1`).
  - `WP-B09-OWNER-RACE-01` (`lines 333-415`): دو `pg.Pool` مستقل، رقابت هم‌زمان `delete_user` در برابر `suspend_user`، شمارش با `JOIN users ... deleted_at IS NULL AND is_suspended = false`، بررسی نتیجه (`["conflict", "ok"]`) و بررسی شمارش نهایی DB (`1`).
- **شکاف‌های شناسایی‌شده (`RACE-02-TEST-01`):**
  1. SQL تست‌ها دستی بازنویسی شده و مستقیماً `admin-owner-guard.ts` یا routeهای Fastify را صدا نمی‌زند.
  2. سناریوی `delete_user` در برابر `delete_user`، خطای DB میانی + rollback پس از گرفتن lock، تلاش مجدد پس از شکست، idempotency تکراری و وضعیت اولیه «فقط ۱ owner فعال» هنوز در فایل PG16 پوشش داده نشده‌اند.

---

## ۳. شرط بسته‌شدن گیت PostgreSQL 16
اجرای واقعی `api-integration-pg16` روی PostgreSQL 16 در GitHub Actions، ثبت `SHOW server_version_num`، زمان اجرا، خروجی کامل و نتیجه **`8 passed (8)`** (یا بیشتر پس از تکمیل سناریوهای پیشنهادی).
