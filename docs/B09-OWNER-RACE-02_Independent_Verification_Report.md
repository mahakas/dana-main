# B09-OWNER-RACE-02 — Independent Verification Report

- **نسخه:** `1.0.0` (2026-12-24)
- **نوع کار:** Independent Security Code Review + Concurrency Audit + Evidence Audit (Read-Only؛ بدون تغییر کد در این مرحله)
- **وضعیت نهایی `B09-OWNER-RACE-01`:** **`CODE_FIXED_PG16_PENDING`** *(صرفاً سبز شدن build و تست‌های mock مجوز `CLOSED_VERIFIED` نیست)*
- **وضعیت Git:** پوشه `dana/` فاقد مخزن `.git` است (`NO_GIT_REPO`)؛ هیچ Commit یا Push انجام نشده است.

---

## ۱. خلاصه اجرایی (Executive Summary)

اصلاح `WP-B09-OWNER-RACE-01` به‌صورت مستقل روی سورس واقعی، اسکیمای `0002_admin.sql`، پیاده‌سازی `db.ts` و تست‌ها بررسی شد. نتیجه اصلی: **invariant آخرین `owner` فعال در سطح منطق کد و قرارداد قفل مشترک `pg_advisory_xact_lock(72006001)` به‌درستی در هر ۵ مسیر تغییر وضعیت Owner یکپارچه شده است** و تمام تست‌های واحد/شبیه‌سازی و `typecheck`/`build` تازه **PASS** هستند. با این حال، به‌دلیل نبود PostgreSQL 16 زنده در این سندباکس (`8 skipped`) و وجود ۳ یافته محدود پیگیری‌شده (بدون ریسک فوری از دست رفتن آخرین مالک در Production)، وضعیت نهایی **`CODE_FIXED_PG16_PENDING`** تعیین می‌شود.

---

## ۲. حقایق تأییدشده مستقیم از سورس (Verified Facts)

- **`admin_members` (`dana/db/migrations/0002_admin.sql:15-24`):** `user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE`, `role admin_role NOT NULL` (`'owner'`, `'admin'`, `'support'`, `'finance'`, `'content'`, `'moderator'`, `'analyst'`), `revoked_at timestamptz`. عضویت تکراری برای یک کاربر از نظر ساختاری غیرممکن است.
- **`createDb().transaction` (`dana/apps/api/src/db.ts:42-60`):** همیشه یک `pg.PoolClient` اختصاصی می‌گیرد، `BEGIN` اجرا می‌کند، `tx` را با همان `client` می‌سازد، در موفقیت `COMMIT` و در خطا `ROLLBACK` می‌زند و در `finally` اتصال را آزاد می‌کند.
- **قرارداد قفل مشترک (`dana/apps/api/src/lib/admin-owner-guard.ts:8,25-27`):** دقیقاً از `pg_advisory_xact_lock(72006001)` استفاده می‌کند.
- **ترتیب یکسان قفل‌گذاری:** در هر ۵ مسیر، ابتدا `lockAdminOwnerState(tx)` (قفل advisory `72006001`)، سپس `SELECT role, revoked_at FROM admin_members WHERE user_id = $1 FOR UPDATE`، سپس شمارش `countActiveOwners(tx)` با شرط `am.role = 'owner' AND am.revoked_at IS NULL AND u.deleted_at IS NULL AND u.is_suspended = false` و در نهایت عملیات نوشتن و `writeAudit(tx)` در همان تراکنش انجام می‌شود. به‌دلیل ترتیب ثابت قفل، احتمال **Lock Inversion / Deadlock** میان این ۵ مسیر وجود ندارد.

---

## ۳. یافته‌های جدید ممیزی مستقل (Findings)

| Finding ID | شدت | جزء | فایل و خط | شواهد | اثر / بازتولید | اصلاح پیشنهادی | نیاز به تأیید | وضعیت |
|---|---|---|---|---|---|---|---|---|
| `RACE-02-F1` | متوسط (دفاع در عمق) | `runInOwnerTx` | `dana/apps/api/src/lib/admin-owner-guard.ts:18-20` | `db.transaction ? db.transaction(work) : work(db)` | اگر caller آینده‌ای یک wrapper `Db` بدون `transaction` پاس دهد، `pg_advisory_xact_lock(72006001)` در حالت autocommit بی‌اثر می‌شود (در Production `createDb()` همیشه `transaction` دارد). | در `production` یا به‌صورت پیش‌فرض در نبود `db.transaction` خطای صریح throw شود (به‌جز mock تست). | خیر (اصلاح کوچک محدود در فاز بعد) | **OPEN** |
| `RACE-02-F2` | پایین (معماری) | Nested TX | `dana/apps/api/src/db.ts:46` و `admin-owner-guard.ts:18` | `tx` فاقد `transaction` است؛ فراخوانی تودرتوی `runInOwnerTx(tx, ...)` بدون `SAVEPOINT` روی همان تراکنش بیرونی اجرا می‌شود. | خطای داخلی کل تراکنش بیرونی را rollback می‌کند (که امن است اما savepoint ندارد). | مستندسازی قرارداد عدم استفاده از nested rollback یا افزودن `SAVEPOINT` در صورت نیاز. | بله (در صورت تغییر `db.ts`) | **OPEN** |
| `RACE-02-STORAGE-01` | متوسط (پایداری پاک‌سازی) | حذف Storage پس از Commit | `dana/apps/api/src/modules/me.ts:453-456` | `for (const file of filesToDelete) { await deps.storage.delete(file.s3_key); }` درون‌حافظه‌ای و بدون ثبت در `outbox` | اگر پس از `COMMIT` خطای شبکه یا crash رخ دهد، رکوردهای `materials` حذف شده‌اند، API خطای `500` می‌دهد و فایل S3 برای همیشه یتیم می‌ماند (Retry بعدی کاربر `materials` را خالی می‌بیند). | ثبت کلیدهای حذف‌شده در `outbox` (مکانیزم موجود، بدون سامانه موازی) داخل همان تراکنش `DELETE /v1/me` و پردازش پایدار با Retry. | **بله** (تغییر جریان حذف و Worker) | **OPEN** |
| `RACE-02-TEST-01` | متوسط (کیفیت تست CI) | PG16 integration test | `dana/apps/api/src/test/p1-integration.pg.test.ts:207-259, 333-415` | کوئری‌های هم‌زمانی با SQL دستی بازنویسی شده‌اند؛ علاوه بر آن این سندباکس فاقد PG16 زنده است (`8 skipped`). | اگر کد واقعی route/helper تغییر کند، تست PG16 دستی ممکن است واگرایی را نگیرد. | افزودن تست واقعی با فراخوانی مستقیم `runInOwnerTx` / `assertNotLastActiveOwner` یا `app.inject` روی PG16 زنده + اجرای `api-integration-pg16` در GitHub Actions. | خیر (فقط تست) | **OPEN (`PG16_VERIFICATION_PENDING`)** |
| `RACE-02-CASCADE-01` | پایین (یادداشت معماری) | `admin_members` FK | `dana/db/migrations/0002_admin.sql:16` | `ON DELETE CASCADE` روی `user_id` | هر `DELETE FROM users` مستقیم (خارج از مسیرهای API یا در Worker آینده حذف سخت `B09-01`) عضویت ادمین را خودکار پاک می‌کند. | الزام نگه‌داری قفل `72006001` در هر Worker آینده حذف سخت کاربر (`ADR-B09-01`). | بله (بخشی از `B09-01`) | **OPEN (Info)** |

---

## ۴. رعایت محدودیت‌های قطعی
- هیچ تغییر کد، Migration، داده واقعی، RBAC، Feature Flag، Retention، Consent، Audit، تنظیمات مالی، Commit یا Push انجام نشده است.
- تمام اسناد قبلی دست‌نخورده حفظ شده‌اند.
