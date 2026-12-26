# B09-OWNER-RACE-03 — Real Concurrency Test Evidence

- **نسخه:** `1.0.0` (2026-12-24)
- **وضعیت اجرای PostgreSQL 16:** **`PG16_VERIFICATION_PENDING`**
- **دلیل عدم اجرا:** محیط فعلی فاقد Docker، `postgres`، `psql`، `DATABASE_URL` متصل به PostgreSQL 16 زنده و GitHub Actions runner است.

---

## ۱. لایه‌های واقعی استفاده‌شده در `owner-race.pg.test.ts`

برخلاف `p1-integration.pg.test.ts` که کوئری‌های هم‌زمانی را با SQL دستی بازنویسی کرده بود، فایل جدید `dana/apps/api/src/test/owner-race.pg.test.ts` مستقیماً لایه‌های واقعی کد DANA را صدا می‌زند:

- **لایه اتصال:** دو `Db` مستقل ساخته شده با `createDb(DATABASE_URL)` واقعی (دو `pg.Pool` مجزا) + یک `observerPool` جداگانه برای Assertionهای مستقل.
- **لایه Helper واقعی:** `ADMIN_OWNER_ADVISORY_LOCK_ID`، `runInOwnerTx`، `lockAdminOwnerState`، `countActiveOwners` و `assertNotLastActiveOwner` از `dana/apps/api/src/lib/admin-owner-guard.ts`.
- **لایه Route واقعی (Fastify via `makeTestApp({ db })`):**
  - `DELETE /v1/me`
  - `POST /v1/admin/users/:id/suspend`
  - `DELETE /v1/admin/users/:id`
  - `POST /v1/admin/team/:userId/revoke`
- **مکانیزم هم‌زمانی قطعی:** `createBarrier(2)` روی نقطه رسیدن به `pg_advisory_xact_lock` (بدون `sleep` ثابت) تا هم‌پوشانی واقعی دو تراکنش تضمین شود.

---

## ۲. نتیجه اجرای فعلی در سندباکس

| فایل تست | تعداد تست | وضعیت | توضیح |
|---|:---:|:---:|---|
| `src/test/owner-race.pg.test.ts` | 8 | **`SKIPPED`** | بدون `DATABASE_URL` / PG16 زنده (`8 skipped`) |
| `src/test/p1-integration.pg.test.ts` | 8 | **`SKIPPED`** | بدون `DATABASE_URL` / PG16 زنده (`8 skipped`) |
| `src/test/owner-race.test.ts` | 6 | **`PASS`** | تست واحد/Mock (`270ms`) — اثبات PG16 واقعی نیست |

---

## ۳. شواهد مورد نیاز برای خروج از `PG16_VERIFICATION_PENDING`

1. اجرای Job `api-integration-pg16` روی PostgreSQL 16 واقعی در GitHub Actions.
2. ثبت خروجی `SHOW server_version;` و `SHOW server_version_num;` (`>= 160000`).
3. ثبت نتیجه `PASS` واقعی برای تمام ۸ تست `owner-race.pg.test.ts` و تمام ۸ تست `p1-integration.pg.test.ts` (`0 skipped`, `0 failed`).
4. پیوست کردن لاگ اجرای واقعی به گزارش CI.
