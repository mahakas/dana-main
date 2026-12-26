# گزارش پیاده‌سازی: `WP-B09-OWNER-RACE-01` — اصلاح اتمیک آخرین Super Admin

- **نسخه:** `1.0.0` (2026-12-24)
- **اولویت:** P1
- **وضعیت دقیق:** **Implemented + Unit-Tested (`API_TYPECHECK=PASS`, `API_BUILD=PASS`, `87 passed | 8 skipped`) — PostgreSQL 16 Real Concurrency: `PENDING`**
- **وضعیت Git:** پوشه `dana/` فاقد مخزن `.git` است (`NO_GIT_REPO`)؛ هیچ Commit یا Push انجام نشده است.

---

## ۱. بررسی مستقل پیش از تغییر (قرارداد `B06-01`)

- قفل مشترک فعلی سیستم **`pg_advisory_xact_lock(72006001)`** است (بدون ایجاد قفل جدید یا تغییر شناسه).
- ترتیب قفل‌گذاری:
  1. شروع تراکنش (`db.transaction`)
  2. `SELECT pg_advisory_xact_lock(72006001)`
  3. `SELECT role, revoked_at FROM admin_members WHERE user_id = $1 FOR UPDATE`
  4. شمارش ownerهای فعال (لغونشده، حذف‌نشده و تعلیق‌نشده)
  5. بررسی شرط `activeOwners <= 1` و توقف با خطای `409 Conflict`
  6. اعمال تغییر وضعیت + ثبت audit در همان تراکنش (`tx`)

---

## ۲. ماتریس تمام مسیرهای مرتبط با تغییر وضعیت Owner

| مسیر | محل سورس | وضعیت قبل از اصلاح | وضعیت بعد از اصلاح | قفل و تراکنش |
|---|---|---|---|---|
| `POST /v1/admin/team` | `dana/apps/api/src/modules/admin.ts:2508` | محافظت‌شده (`B06-01`) — فقط شمارش `admin_members` بدون `JOIN users` | ✅ **محافظت‌شده (یکپارچه‌شده با helper مشترک)** | `runInOwnerTx` + `72006001` + `FOR UPDATE` + `countActiveOwners` |
| `POST /v1/admin/team/:userId/revoke` | `dana/apps/api/src/modules/admin.ts:2570` | محافظت‌شده (`B06-01`) — فقط شمارش `admin_members` بدون `JOIN users` | ✅ **محافظت‌شده (یکپارچه‌شده با helper مشترک)** | `runInOwnerTx` + `72006001` + `FOR UPDATE` + `countActiveOwners` |
| **`DELETE /v1/me`** | `dana/apps/api/src/modules/me.ts:363` | ❌ **بدون محافظت اتمیک** (خارج از تراکنش و بدون قفل `72006001`؛ حذف فایل S3 پیش از تغییر وضعیت) | ✅ **محافظت‌شده** | `runInOwnerTx` + `72006001` + `FOR UPDATE` + حذف S3 پس از `COMMIT` |
| **`POST /v1/admin/users/:id/suspend`** | `dana/apps/api/src/modules/admin.ts:715` | ❌ **یافته جدید — بدون محافظت** (بدون بررسی `admin_members` و بدون قفل) | ✅ **محافظت‌شده** | `runInOwnerTx` + `72006001` + `FOR UPDATE` + `assertNotLastActiveOwner` |
| **`DELETE /v1/admin/users/:id`** | `dana/apps/api/src/modules/admin.ts:934` | ❌ **یافته جدید — بدون محافظت** (بدون بررسی `admin_members` و بدون قفل) | ✅ **محافظت‌شده** | `runInOwnerTx` + `72006001` + `FOR UPDATE` + `assertNotLastActiveOwner` |
| `POST /v1/admin/users/:id/role` | `dana/apps/api/src/modules/admin.ts:772` | فقط `users.role` (نقش محصولی، نه `admin_members`) | بدون نیاز به تغییر (خارج از مالکیت ادمین) | N/A |
| `POST /v1/admin/role-requests/:id/approve` | `dana/apps/api/src/modules/admin.ts:1117` | فقط `users.role` (نقش محصولی) | بدون نیاز به تغییر (خارج از مالکیت ادمین) | N/A |

---

## ۳. فهرست فایل‌های تغییرکرده و علت هر تغییر

1. **[`dana/apps/api/src/lib/admin-owner-guard.ts`](../apps/api/src/lib/admin-owner-guard.ts)** *(جدید)*: تعریف واحد و مشترک `ADMIN_OWNER_ADVISORY_LOCK_ID = 72006001`، `runInOwnerTx`، `lockAdminOwnerState`، `lockAdminMember`، `countActiveOwners` (شامل `deleted_at IS NULL AND is_suspended = false`) و `assertNotLastActiveOwner`.
2. **[`dana/apps/api/src/modules/me.ts`](../apps/api/src/modules/me.ts)**: پیچیدن کل فاز DB در `DELETE /v1/me` داخل `runInOwnerTx` با قفل `72006001` و انتقال `deps.storage.delete` به **پس از commit** تا خطا/رقابت باعث حذف ناخواسته فایل نشود. هیچ کوئری Retention، Consent، Audit یا جدول یتیم تغییر نکرده است.
3. **[`dana/apps/api/src/modules/admin.ts`](../apps/api/src/modules/admin.ts)**: محافظت اتمیک `POST /v1/admin/users/:id/suspend` و `DELETE /v1/admin/users/:id` و یکپارچه‌سازی `POST /v1/admin/team` و `POST /v1/admin/team/:userId/revoke` با همان helper مشترک `72006001`.
4. **[`dana/apps/api/src/test/owner-race.test.ts`](../apps/api/src/test/owner-race.test.ts)** *(جدید)*: ۶ تست واحد و شبیه‌سازی سریالی‌شده برای `DELETE /v1/me`، `revoke`، `demote`، `suspend`، `admin delete`، rollback و idempotency.
5. **[`dana/apps/api/src/test/p1-integration.pg.test.ts`](../apps/api/src/test/p1-integration.pg.test.ts)**: افزودن تست ۸ام برای هم‌زمانی واقعی PostgreSQL 16 روی `DELETE /v1/me` در برابر `suspend`/`revoke` با دو `pg.Pool` مستقل.
6. **[`dana/apps/api/src/test/rbac-phase1.test.ts`](../apps/api/src/test/rbac-phase1.test.ts)** و **[`dana/apps/api/src/test/admin-management.test.ts`](../apps/api/src/test/admin-management.test.ts)**: به‌روزرسانی دو mock تست تا کوئری یکپارچه جدید (`JOIN users` و `SELECT role, revoked_at`) را دقیقاً پاسخ دهند.

---

## ۴. رعایت دقیق محدوده ممنوعه
- ✅ هیچ تغییری در سیاست Retention، `B09-ORPHAN-TABLES-01`، `B09-CONSENT-DELETE-01` یا `B09-AUDIT-NULL-01` انجام نشد.
- ✅ هیچ تغییری در کاتالوگ RBAC، نقش‌ها یا پرچم‌های `RBAC_SHADOW_MODE` / `RBAC_DB_CATALOG_ENABLED` انجام نشد.
- ✅ هیچ Migration مخرب، حذف داده واقعی، تغییر Production، Commit یا Push انجام نشد.
