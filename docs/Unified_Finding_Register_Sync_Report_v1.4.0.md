# Unified Finding Register Sync Report (`v1.4.0`)

- **نسخه:** `v1.4.0` (2026-12-24)
- **اسنپ‌شات تاریخی دست‌نخورده:** `handoff/docs/DANA_Unified_Finding_Register_v4.4.md` (بازنویسی نشده است).
- **مراجع قبلی حفظ‌شده:** `UNIFIED_FINDING_REGISTER_SYNC_FA.md` (`v1.2.0`) و `Unified_Finding_Register_Sync_Report_v1.3.0.md` (`v1.3.0`) دست‌نخورده باقی مانده‌اند.

## تاریخچه نسخه‌ها
| نسخه | تاریخ | خلاصه تغییرات |
|---|---|---|
| `v1.0.0` | 2026-12-24 | ثبت اولیه یافته‌های P1، `RBAC-01` (فاز ۱–۴)، `RBAC-DIFF-01..04`، `B17D-AUDIT-01` و `CI-PG16-PENDING`. |
| `v1.1.0` | 2026-12-24 | افزودن ۴ یافته مستقل `me.ts` (`B09-OWNER-RACE-01`, `B09-CONSENT-DELETE-01`, `B09-AUDIT-NULL-01`, `B09-ORPHAN-TABLES-01`). |
| `v1.2.0` | 2026-12-24 | پیاده‌سازی و تست واحد `WP-B09-OWNER-RACE-01` روی ۵ مسیر با قفل مشترک `72006001`. |
| `v1.3.0` | 2026-12-24 | بازبینی مستقل `WP-B09-OWNER-RACE-02`؛ ثبت ۵ یافته دقیق (`RACE-02-F1`, `RACE-02-F2`, `RACE-02-STORAGE-01`, `RACE-02-TEST-01`, `RACE-02-CASCADE-01`). |
| **`v1.4.0`** | **2026-12-24** | سخت‌سازی تست هم‌زمانی واقعی PostgreSQL 16 (**`WP-B09-OWNER-RACE-03`**): افزودن `owner-race.pg.test.ts` (۸ تست روی Helper و Route واقعی با دو `pg.Pool` و `barrier`) و اتصال آن به `ci.yml` (`api-integration-pg16`). وضعیت `B09-OWNER-RACE-01` همچنان **`CODE_FIXED_PG16_PENDING`**. |

---

## وضعیت به‌روز‌شده یافته‌های محور `B09-OWNER-RACE`

| Finding ID | شدت | وضعیت | شاهد / مرجع |
|---|---|---|---:|
| `B09-OWNER-RACE-01` | P1 | **`CODE_FIXED_PG16_PENDING`** | کد هر ۵ مسیر با قفل `72006001` یکپارچه است؛ تست واقعی `owner-race.pg.test.ts` آماده و در `ci.yml` متصل شده؛ Regression تازه: `87 passed \| 16 skipped (103)`. گیت باز: اجرای واقعی PG16. |
| `RACE-02-TEST-01` | متوسط | **`READY_FOR_CI_PG16` (`PG16_VERIFICATION_PENDING`)** | `owner-race.pg.test.ts` مستقیم به `admin-owner-guard.ts` و Routeهای Fastify متصل شد؛ فقط اجرای زنده PG16 در GitHub Actions باقی است. |
| `RACE-02-F1` | متوسط | **OPEN** *(خارج از محدوده WP-03)* | fallback بدون تراکنش در `runInOwnerTx` (`admin-owner-guard.ts:18-20`) در نبود `db.transaction`. |
| `RACE-02-F2` | پایین | **OPEN** *(خارج از محدوده WP-03)* | عدم پشتیبانی از nested `SAVEPOINT` در `db.ts:46`. |
| `RACE-02-STORAGE-01` | متوسط | **OPEN (نیازمند تأیید مالک)** *(خارج از محدوده WP-03)* | حذف S3 پس از `COMMIT` در `me.ts:453-456` بدون `outbox`/retry پایدار. |
| `RACE-02-CASCADE-01` | پایین | **OPEN (Info)** *(خارج از محدوده WP-03)* | `admin_members.user_id` دارای `ON DELETE CASCADE` (`0002_admin.sql:16`). |

> **سایر یافته‌های باز بدون تغییر:** `RBAC-DIFF-01..04`، `B17D-AUDIT-01`، `CI-PG16-PENDING`، `B09-01` (`ADR-B09-01..10`)، `B09-CONSENT-DELETE-01`، `B09-AUDIT-NULL-01` و `B09-ORPHAN-TABLES-01`.
