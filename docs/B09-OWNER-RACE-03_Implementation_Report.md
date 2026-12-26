# B09-OWNER-RACE-03 — Implementation Report

- **نسخه:** `1.0.0` (2026-12-24)
- **نوع کار:** Real PostgreSQL 16 Concurrency Test Hardening (تست‌محور، بدون تغییر منطق Production)
- **وضعیت نهایی `B09-OWNER-RACE-01`:** **`CODE_FIXED_PG16_PENDING`** *(به‌دلیل نبود PostgreSQL 16 زنده در سندباکس)*
- **وضعیت Git:** پوشه `dana/` فاقد مخزن `.git` است (`NO_GIT_REPO`)؛ هیچ Commit یا Push انجام نشده است.

---

## ۱. خلاصه تغییرات انجام‌شده (Minimal, Test-Focused Changes)

هیچ تغییری در کد Production (`admin-owner-guard.ts`، `me.ts`، `admin.ts`، `db.ts`)، Migrationها، RBAC، Consent، Audit یا سیاست Retention اعمال نشد. تنها دو فایل تست/CI به‌روزرسانی شدند:

1. **ایجاد فایل [`dana/apps/api/src/test/owner-race.pg.test.ts`](../apps/api/src/test/owner-race.pg.test.ts):**
   - دارای **۸ سناریوی واقعی (`A` تا `H`)** برای اجرا روی PostgreSQL 16 زنده.
   - استفاده از دو اتصال کاملاً مستقل واقعی (`createDb(DATABASE_URL)` = دو `pg.Pool` مجزا) به‌علاوه `observerPool` مستقل برای بررسی وضعیت DB پیش و پس از رقابت.
   - فراخوانی مستقیم **Helper واقعی** (`runInOwnerTx`, `lockAdminOwnerState`, `countActiveOwners`, `assertNotLastActiveOwner` از `admin-owner-guard.ts`) و **Routeهای واقعی Fastify** از طریق `makeTestApp({ db })`.
   - هماهنگ‌سازی قطعی رقابت با `createBarrier(2)` و `wrapDbWithLockBarrier(..., "pg_advisory_xact_lock", barrier)` بدون اتکا به `sleep` ثابت.
   - ایزوله‌سازی کامل از `owner`های `db/seed.sql` با ذخیره و غیرفعال‌سازی موقت در `beforeEach` و بازگردانی در `afterEach` تا مرز واقعی `2 -> 1` و `1 -> 0` دقیق سنجیده شود.
   - تعریف یکسان مالک فعال مطابق قرارداد واقعی پروژه:
     `am.role = 'owner' AND am.revoked_at IS NULL AND u.deleted_at IS NULL AND u.is_suspended = false`

2. **به‌روزرسانی [`dana/.github/workflows/ci.yml`](../.github/workflows/ci.yml) (Job: `api-integration-pg16`):**
   - ثبت نسخه سرور با `SHOW server_version; SHOW server_version_num;` پیش از اجرای تست‌ها.
   - اجرای هر دو فایل `src/test/p1-integration.pg.test.ts` و `src/test/owner-race.pg.test.ts` روی PostgreSQL 16 واقعی.

---

## ۲. حفظ تست‌های قبلی و عدم تغییر خارج از محدوده

- تست واحد `owner-race.test.ts` (۶ تست Mock/سریالی‌شده) دست‌نخورده حفظ شد.
- تست `p1-integration.pg.test.ts` (۸ تست SQL دستی قبلی) دست‌نخورده حفظ شد تا به‌عنوان بررسی مستقل قرارداد دیتابیس باقی بماند و به‌عنوان اثبات اجرای Route یا Helper معرفی نمی‌شود.
- هیچ‌یک از موارد خارج از محدوده دستکاری نشدند: `RACE-02-STORAGE-01` (Outbox برای حذف S3)، `RACE-02-F1` (fallback در `runInOwnerTx`)، `RACE-02-F2` (nested `SAVEPOINT`)، سیاست Retention، حذف سخت، RBAC Enforcement و Deploy.
