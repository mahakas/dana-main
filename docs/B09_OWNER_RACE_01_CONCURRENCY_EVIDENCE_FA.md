# شواهد تست هم‌زمانی: `WP-B09-OWNER-RACE-01`

- **تاریخ:** 2026-12-24
- **محیط اجرا:** Linux `compute` (بدون Docker، بدون PostgreSQL 16 زنده، بدون GitHub Actions runner)
- **وضعیت PostgreSQL 16 Verification:** **`PENDING` (اجرا نشده)**

> **هشدار صریح محدودیت Mock:** تست‌های `owner-race.test.ts` با DB ساختگی (Mock) و قفل زنجیره‌ای درون‌حافظه‌ای اجرا شده‌اند. این تست‌ها صحت منطق کنترل خطا، ترتیب فراخوانی قفل `72006001`، رفتار rollback و عدم حذف S3 قبل از commit را تأیید می‌کنند، اما **اثبات هم‌زمانی واقعی PostgreSQL 16 نیستند**.

---

## ۱. نتایج واقعی اجراشده

| بررسی | نتیجه | جزئیات |
|---|---|---|
| `pnpm --filter @dana/shared --filter @dana/ai build` | ✅ **PASS** | `Done` |
| `pnpm --filter @dana/api typecheck` | ✅ **PASS** | `API_TYPECHECK=PASS` |
| `pnpm --filter @dana/api build` | ✅ **PASS** | `API_BUILD=PASS` |
| `src/test/owner-race.test.ts` | ✅ **6 passed (6)** | تست نهایی پس از اصلاح تایپ `StorageOps` و سناریوی رقابت |
| `src/test/admin-management.test.ts` | ✅ **41 passed (41)** | Pass در اجرای قبلی (پیش از تغییر تنها روی `owner-race.test.ts`) |
| `src/test/p1-validation.test.ts` | ✅ **10 passed (10)** | Pass |
| `src/test/rbac-phase1.test.ts` | ✅ **9 passed (9)** | Pass |
| `src/test/me.test.ts` | ✅ **8 passed (8)** | Pass |
| `src/test/rbac-phase3.test.ts` | ✅ **5 passed (5)** | Pass |
| `src/test/rbac-phase4.test.ts` | ✅ **4 passed (4)** | Pass |
| `src/test/rbac-shadow.test.ts` | ✅ **4 passed (4)** | Pass |
| `src/test/p1-integration.pg.test.ts` | ⏳ **8 skipped (8)** | نیازمند `DATABASE_URL` متصل به PostgreSQL 16 واقعی در CI |

**جمع کل مرتبط:** **8 passed | 1 skipped (9 فایل)** — **87 passed | 8 skipped (95 تست)**

---

## ۲. سناریوهای پوشش‌داده‌شده در `owner-race.test.ts`
1. حذف هم‌زمان دو owner از `DELETE /v1/me` → `[204, 409]`، باقی‌ماندن `1` owner فعال، فقط `1` حذف S3 و استفاده از `72006001`.
2. رقابت `DELETE /v1/me` در برابر `POST /v1/admin/team/:userId/revoke` → `[204, 409]`، باقی‌ماندن `1` owner فعال.
3. رقابت `DELETE /v1/me` روی یک owner در برابر تنزل owner دیگر در `POST /v1/admin/team` → هر دو موفق نمی‌شوند (`409`/`403`/`401`)، باقی‌ماندن `1` owner فعال.
4. تعلیق (`POST /v1/admin/users/:id/suspend`) و حذف نرم (`DELETE /v1/admin/users/:id`) آخرین owner فعال → هر دو `409 Conflict` و وضعیت کاربر دست‌نخورده.
5. خطای تزریقی DB پس از گرفتن قفل در `DELETE /v1/me` → `500`، **`rollbackCount=1`**، **`commitCount=0`**، **۰ فایل Storage حذف‌شده** و owner همچنان فعال.
6. تکرار `POST /v1/admin/team/:userId/revoke` (idempotency) → اولی `204`، دومی `404`، باقی‌ماندن `1` owner فعال.

---

## ۳. گیت باز برای بسته‌شدن کامل یافته
اجرای job **`api-integration-pg16`** در GitHub Actions روی PostgreSQL 16 واقعی و مشاهده **`8 passed (8)`** در `src/test/p1-integration.pg.test.ts` (شامل تست جدید `WP-B09-OWNER-RACE-01` با دو اتصال مستقل `pg.Pool`).
