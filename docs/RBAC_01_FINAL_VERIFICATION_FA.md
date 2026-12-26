# گزارش اعتبارسنجی فنی نهایی: RBAC-01

- **تاریخ:** 2026-12-24
- **وضعیت Production:** دست‌نخورده. `RBAC_SHADOW_MODE` و `RBAC_DB_CATALOG_ENABLED` هر دو به‌صورت پیش‌فرض `false` هستند و در Production فعال نشده‌اند.
- **وضعیت Git:** پوشه `dana/` فاقد مخزن `.git` است (`NO_GIT_REPO`)؛ هیچ Commit یا Push انجام نشده است.

---

## ۱. خلاصه وضعیت اجرایی

| محور بررسی | وضعیت | شاهد واقعی |
|---|---|---|
| مایگریشن `0024_rbac_catalog.sql` (افزایشی + Idempotent) | ✅ آماده و در CI پیکربندی شد | تست ایستا (`rbac-phase1.test.ts`) سبز؛ اجرای مجدد در `ci.yml` (`api-integration-pg16`) افزوده شد |
| اجرای واقعی روی PostgreSQL 16 | ⏳ **منتظر اجرای CI / GitHub** | این سندباکس فاقد `docker`/`postgres`/`psql` است؛ `p1-integration.pg.test.ts` به‌صورت صادقانه **`7 skipped`** |
| تطبیق ۲۹ مجوز × ۷ نقش (`ROLE_PERMISSIONS` در برابر `0024_rbac_catalog.sql`) | ✅ ۱۰۰٪ منطبق | `owner=29`, `admin=27`, `support=6`, `finance=8`, `content=5`, `moderator=3`, `analyst=7` (جمع ۸۵ ردیف فعال) |
| تطبیق مسیرهای مدیریتی `requireAdmin(...)` | ✅ شمارش واقعی تأیید شد | **۷۷ مسیر اصلی + ۵ مسیر فاز ۳ = ۸۲ مسیر** (`admin.ts`: ۵۰، `adminAiGateway.ts`: ۱۳، `adminContent.ts`: ۱۵، `notifications.ts`: ۱، `ops.ts`: ۱، `support.ts`: ۲) |
| تست‌های `B06-01` (آخرین `owner`) و Self-Escalation | ✅ سبز در واحد/هم‌زمانی | `pg_advisory_xact_lock(72006001)` + `FOR UPDATE`؛ لغو متقابل دو `owner` → `[204, 409]` و `remaining=1` |
| تست‌های `allow`/`deny`/منقضی و `isOwnerOnly` | ✅ سبز | `rbac-phase1`, `rbac-shadow`, `rbac-phase3`, `rbac-phase4` |
| رفتار `RBAC_DB_CATALOG_ENABLED=true/false` و Rollback با حفظ داده | ✅ سبز در واحد + آماده در PG16 | خاموش شدن flag فوری به `ROLE_PERMISSIONS` برمی‌گردد و ردیف‌های کاتالوگ/override دست‌نخورده می‌مانند |
| سازگاری Migration با نسخه فعلی و قبلی سورس | ✅ ۱۰۰٪ سازگار با عقب | فقط ۳ جدول جدید با `CREATE TABLE IF NOT EXISTS` و `ON CONFLICT DO NOTHING`؛ نسخه قبلی کد همچنان فقط `admin_members` و `ROLE_PERMISSIONS` را می‌خواند |

---

## ۲. نتایج واقعی اجرای Build، Typecheck و Vitest

محیط اجرا: Linux `compute` (بدون PostgreSQL/Redis زنده؛ نصب ایزوله `--filter @dana/api... --ignore-scripts`).

| بررسی | نتیجه | جزئیات |
|---|---|---|
| `pnpm --filter @dana/shared --filter @dana/ai build` | ✅ **PASS** | `Done` |
| `pnpm --filter @dana/api typecheck` | ✅ **PASS** | `API_TYPECHECK=PASS` (صفر خطا) |
| `pnpm --filter @dana/api build` | ✅ **PASS** | `API_BUILD=PASS` (صفر خطا) |
| `vitest run rbac-phase1 rbac-shadow rbac-phase3 rbac-phase4 admin-management p1-validation p1-integration.pg` | ✅ **6 passed / 1 skipped** | **`73 passed | 7 skipped (80)`** |

تفکیک فایل‌ها:
- `src/test/admin-management.test.ts`: **41 passed**
- `src/test/p1-validation.test.ts`: **10 passed**
- `src/test/rbac-phase1.test.ts`: **9 passed**
- `src/test/rbac-phase3.test.ts`: **5 passed**
- `src/test/rbac-phase4.test.ts`: **4 passed**
- `src/test/rbac-shadow.test.ts`: **4 passed**
- `src/test/p1-integration.pg.test.ts`: **7 skipped** (نیازمند `DATABASE_URL` متصل به PostgreSQL 16 در CI)

> **نکته محدودیت:** `pnpm --filter @dana/web typecheck` به‌دلیل سقف زمانی ۹۰ ثانیه `compute` در این سندباکس اجرا نشده است و باید در CI (`quality`) تأیید شود.

---

## ۳. پوشش تکمیل‌شده `api-integration-pg16` در `dana/.github/workflows/ci.yml`

Job مستقل **`api-integration-pg16`** با تصویر `mirror.gcr.io/pgvector/pgvector:pg16` و دیتابیس ایزوله `dana_test` تکمیل شد تا:
1. `bash scripts/migrate.sh` و `db/seed.sql` را اجرا کند.
2. **`0024_rbac_catalog.sql` را بار دوم اجرا کند** (اثبات واقعی idempotency).
3. هر **۷ تست** `src/test/p1-integration.pg.test.ts` را با **دو اتصال واقعی و مستقل `pg.Pool`** اجرا کند:
   - تطبیق شمارش `admin_permission_catalog` (۲۹) و `admin_role_permissions` (۷ نقش).
   - `B09-03`: rollback واقعی `fulfillOrder` در خطای FK.
   - `B17D-REFUND-01`: رقابت هم‌زمان دو اتصال روی `SELECT ... FOR UPDATE`.
   - `B17D-REFUND-02`: رقابت هم‌زمان دو اتصال روی claim اتمیک `UPDATE refunds SET status = 'sent'`.
   - `B06-01`: لغو هم‌زمان متقابل دو `owner` با `pg_advisory_xact_lock(72006001)`.
   - idempotency اجرای مجدد `0024_rbac_catalog.sql` (مجموع ۸۵ ردیف نقش فعال).
   - `allow`/`deny`/منقضی/`isOwnerOnly` + سوئیچ `RBAC_DB_CATALOG_ENABLED=true -> false` و باقی‌ماندن دست‌نخورده ۴ رکورد override در DB.

---

## ۴. دسته‌بندی اختلاف‌های شناخته‌شده بین Legacy و DB Catalog / معماری

| شناسه | نوع اختلاف / یافته | شدت | وضعیت فعلی | اقدام پیشنهادی |
|---|---|---|---|---|
| `RBAC-DIFF-01` | نقش `admin` در Legacy و backfill فعلی ۲۷/۲۹ مجوز دارد (`ALL`) | بالا | عمداً در فاز ۱–۴ حفظ شده تا شکست سازگاری رخ ندهد | پس از فعال‌سازی Shadow و تأیید مالک، کاهش تدریجی از طریق `PUT /v1/admin/permissions/roles/admin` |
| `RBAC-DIFF-02` | مجوز `content.publish` در کاتالوگ و نقش‌ها وجود دارد اما به هیچ endpointای متصل نیست | پایین | بدون اثر runtime | اتصال به endpoint انتشار یا علامت‌گذاری `is_active = false` |
| `RBAC-DIFF-03` | `POST /v1/admin/notifications/broadcast` زیر `settings.write` قرار گرفته است | متوسط | بدون اختلاف با DB فعلی | تعریف مجوز مستقل `notifications.broadcast` در فاز بهینه‌سازی بعد |
| `RBAC-DIFF-04` | `users.act` هم ویرایش پروفایل، هم حذف کاربر، هم لغو نشست و هم `weekly-digest/run` را پوشش می‌دهد | متوسط | بدون اختلاف با DB فعلی | تفکیک به `users.edit`، `users.delete` و `users.sessions.revoke` |
| `B17D-AUDIT-01` | `audit.read` بدون scope است (نقش‌های تخصصی کل لاگ ممیزی را می‌بینند) | متوسط | بدون تغییر در فاز ۱–۴ | افزودن فیلتر دامنه بر اساس نقش در `GET /v1/admin/audit` |
| `CI-PG16-PENDING` | اجرای واقعی `api-integration-pg16` روی PostgreSQL 16 در GitHub Actions | بالا (گیت انتشار) | در این سندباکس بدون Postgres `7 skipped` | پس از قرار گرفتن فایل‌ها در GitHub، اولین اجرای سبز CI پیش‌نیاز روشن کردن `RBAC_DB_CATALOG_ENABLED=true` است |

---

## ۵. شرط خروج برای فعال‌سازی Production
1. اجرای سبز `api-integration-pg16` و `quality` (شامل `@dana/web typecheck`) روی PostgreSQL 16 واقعی در GitHub Actions.
2. اجرای دوره پایش با `RBAC_SHADOW_MODE=true` در Staging/Production و صفر شدن `rbac.shadow.mismatch` غیرمنتظره.
3. تأیید نهایی مالک پروژه برای فعال کردن `RBAC_DB_CATALOG_ENABLED=true`.
