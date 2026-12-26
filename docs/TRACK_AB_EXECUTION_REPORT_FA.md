# گزارش اجرای Track A (RBAC-01 Phase 1) و Track B (PostgreSQL 16 CI Integration)

- **تاریخ:** 2026-12-24
- **وضعیت Git:** پروژه فاقد مخزن `.git` است (`NO_GIT_REPO`)؛ هیچ Commit یا Push انجام نشده است.
- **محدودیت‌های رعایت‌شده:** رفتار فعلی مجوزها تغییر نکرده، Enforcement مبتنی بر دیتابیس فعال نشده، هیچ تغییر Production یا Migration مخرب انجام نشده است.

---

## Track A — RBAC-01 Phase 1

### فایل‌های تغییرکرده / اضافه‌شده
1. **`dana/db/migrations/0024_rbac_catalog.sql`** (جدید — افزایشی و Idempotent):
   - ۳ جدول: `admin_permission_catalog`، `admin_role_permissions`، `admin_member_permission_overrides` (به‌همراه ایندکس‌ها و `CHECK`ها).
   - Seed و Backfill کامل و `ON CONFLICT DO NOTHING` برای تمام **۲۹ مجوز** و **۷ نقش** دقیقاً منطبق با `ROLE_PERMISSIONS`.
   - بدون هیچ دستور مخرب (`DROP` / `TRUNCATE` / `DELETE`).
2. **`dana/apps/api/src/lib/admin-permissions.ts`**:
   - افزودن `OWNER_ONLY_PERMISSIONS`، `ADMIN_PERMISSION_CATALOG` (متادیتای ۲۹ مجوز) و تابع خالص `resolveEffectivePermissions(role, options)`.
   - قواعد امنیتی: `owner` همیشه غیرقابل‌محدود است؛ مجوزهای `isOwnerOnly` هرگز به نقش غیر-`owner` داده نمی‌شوند؛ `deny` بر `allow` اولویت دارد؛ override منقضی نادیده گرفته می‌شود؛ تا وقتی `dbCatalogEnabled` خاموش است (پیش‌فرض فاز ۱)، دقیقاً `ROLE_PERMISSIONS` فعلی برمی‌گردد.
3. **`dana/apps/api/src/modules/admin.ts`**:
   - رفع اتمیک **`B06-01`** در هر دو مسیر `POST /v1/admin/team` و `POST /v1/admin/team/:userId/revoke` با `db.transaction` + `SELECT pg_advisory_xact_lock(72006001)` + `SELECT ... FOR UPDATE` + ثبت `writeAudit` داخل همان تراکنش.
   - `GET /v1/admin/me` از قبل `permissions: ROLE_PERMISSIONS[role]` را برمی‌گرداند؛ با تست تأیید و حفظ شد.
4. **`dana/apps/api/src/test/rbac-phase1.test.ts`** (جدید — ۹ تست):
   - تطبیق `ADMIN_PERMISSION_CATALOG` و `0024_rbac_catalog.sql` با همه ۲۹ مجوز و ۷ نقش.
   - رفتار `resolveEffectivePermissions` (fallback، `owner` غیرقابل‌محدود، منع `isOwnerOnly`، اولویت `deny`، انقضا).
   - تست `GET /v1/admin/me`، تست ضد Self-Revoke (`409`) و تست هم‌زمانی `B06-01` (۲ لغو متقابل بین ۲ `owner` → `[204, 409]` و باقی‌ماندن `1 owner`).

### نتیجه واقعی بررسی‌ها (در محیط Linux `compute`)
- `pnpm --filter @dana/shared --filter @dana/ai build`: ✅ **PASS**
- `pnpm --filter @dana/api typecheck`: ✅ **PASS** (`API_TYPECHECK=PASS`)
- `pnpm --filter @dana/api build`: ✅ **PASS** (`API_BUILD=PASS`)
- `vitest run src/test/rbac-phase1.test.ts src/test/admin-management.test.ts src/test/p1-validation.test.ts`:
  - `rbac-phase1.test.ts`: ✅ **9/9 passed**
  - `admin-management.test.ts`: ✅ **41/41 passed**
  - `p1-validation.test.ts`: ✅ **10/10 passed**

### سازگاری عقب‌رو و ریسک‌ها
- **سازگاری عقب‌رو:** ۱۰۰٪. `ROLE_PERMISSIONS` همچنان منبع حقیقت فعال است؛ هیچ endpointای محدودتر یا بازتر نشده است.
- **ریسک باقی‌مانده:** قفل `pg_advisory_xact_lock(72006001)` در `compute` روی DB شبیه‌سازی‌شده تأیید شد؛ اثبات رفتار واقعی روی PostgreSQL 16 نیازمند اجرای CI (Track B) است.

---

## Track B — PostgreSQL 16 Integration Tests

### فایل‌های تغییرکرده / اضافه‌شده
1. **`dana/.github/workflows/ci.yml`**:
   - افزودن job مستقل **`api-integration-pg16`** با تصویر **`mirror.gcr.io/pgvector/pgvector:pg16`**، دیتابیس ایزوله `dana_test`، اجرای `bash scripts/migrate.sh` و `db/seed.sql`، نصب `--filter @dana/api...`، build پکیج‌های مشترک و اجرای `src/test/p1-integration.pg.test.ts`.
2. **`dana/apps/api/src/test/p1-integration.pg.test.ts`** (جدید — ۵ تست):
   - استفاده از **دو اتصال واقعی و مستقل `pg.Pool`** (`poolA` و `poolB`) و بررسی `SHOW server_version_num >= 160000`.
   - پوشش:
     1. بررسی صحت شمارش جداول کاتالوگ `0024_rbac_catalog.sql` (`owner=29`, `admin=27`, `support=6`, `finance=8`, `content=5`, `moderator=3`, `analyst=7`).
     2. **`B09-03`**: rollback واقعی `fulfillOrder` در خطای FK روی `INSERT INTO subscriptions`.
     3. **`B17D-REFUND-01`**: رقابت هم‌زمان دو اتصال روی `SELECT ... FOR UPDATE` برای رزرو بازپرداخت (`["conflict", "created"]` و جمع `300000`).
     4. **`B17D-REFUND-02`**: رقابت هم‌زمان دو اتصال روی claim اتمیک `UPDATE refunds SET status = 'sent' ...` (جمع `rowCount = 1`).
     5. **`B06-01`**: رقابت هم‌زمان دو اتصال روی لغو متقابل دو `owner` با `pg_advisory_xact_lock(72006001)` (`["conflict", "revoked"]` و باقی‌ماندن `1 owner`).

### نتیجه واقعی اجرا و دلیل Skip
- در این سندباکس ابری، `docker`، `postgres`، `psql` و `redis-server` نصب نیستند و `DATABASE_URL` تنظیم نشده است.
- در اجرای واقعی Vitest: **`p1-integration.pg.test.ts` → `5 skipped`** (صادقانه skip شد و هیچ pass جعلی گزارش نشده است).
- فایل توسط `tsc --noEmit` (`API_TYPECHECK=PASS`) و `API_BUILD=PASS` کاملاً اعتبارسنجی تایپی شد.

### اقدامات موردنیاز برای فاز بعد
1. **Track B:** پس از Push شدن پروژه به GitHub توسط مالک، job `api-integration-pg16` به‌صورت خودکار روی PostgreSQL 16 واقعی اجرا می‌شود.
2. **Track A (RBAC-01 Phase 2 — نیازمند تأیید جداگانه مالک):** پیاده‌سازی حالت `Shadow / Report-Only` برای مقایسه خروجی `ROLE_PERMISSIONS` با جداول کاتالوگ در DB، سپس UI مدیریت کاتالوگ برای `owner` (فاز ۳) و نهایتاً Enforce با feature flag `rbac_db_catalog_enabled` (فاز ۴).
