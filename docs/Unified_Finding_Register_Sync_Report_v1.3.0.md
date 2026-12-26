# Unified Finding Register Sync Report (`v1.3.0`)

- **نسخه:** `v1.3.0` (2026-12-24)
- **اسنپ‌شات تاریخی دست‌نخورده:** `handoff/docs/DANA_Unified_Finding_Register_v4.4.md` (بازنویسی نشده است).
- **مراجع قبلی حفظ‌شده:** `dana/docs/UNIFIED_FINDING_REGISTER_SYNC_FA.md` (`v1.2.0`) دست‌نخورده باقی مانده است.

## تاریخچه نسخه‌ها
| نسخه | تاریخ | خلاصه تغییرات |
|---|---|---|
| `v1.0.0` | 2026-12-24 | ثبت اولیه یافته‌های P1، `RBAC-01` (فاز ۱–۴)، `RBAC-DIFF-01..04`، `B17D-AUDIT-01` و `CI-PG16-PENDING`. |
| `v1.1.0` | 2026-12-24 | افزودن ۴ یافته مستقل `me.ts` (`B09-OWNER-RACE-01`, `B09-CONSENT-DELETE-01`, `B09-AUDIT-NULL-01`, `B09-ORPHAN-TABLES-01`). |
| `v1.2.0` | 2026-12-24 | پیاده‌سازی و تست واحد `WP-B09-OWNER-RACE-01` روی ۵ مسیر با قفل مشترک `72006001`. |
| **`v1.3.0`** | **2026-12-24** | بازبینی مستقل **`WP-B09-OWNER-RACE-02`**؛ تعیین وضعیت نهایی `B09-OWNER-RACE-01` به **`CODE_FIXED_PG16_PENDING`** و افزودن ۵ یافته/یادداشت دقیق (`RACE-02-F1`, `RACE-02-F2`, `RACE-02-STORAGE-01`, `RACE-02-TEST-01`, `RACE-02-CASCADE-01`). |

---

## وضعیت به‌روز‌شده یافته‌های محور `B09-OWNER-RACE`

| Finding ID | شدت | وضعیت | شاهد / مرجع |
|---|---|---|---|
| `B09-OWNER-RACE-01` | P1 | **`CODE_FIXED_PG16_PENDING`** | هر ۵ مسیر از `admin-owner-guard.ts` (`72006001` + `FOR UPDATE` + `JOIN users`) استفاده می‌کنند؛ Regression تازه `87 passed \| 8 skipped`. گیت باز: PostgreSQL 16 واقعی (`p1-integration.pg.test.ts`). |
| `RACE-02-F1` | متوسط | **OPEN** | fallback بدون تراکنش در `runInOwnerTx` (`admin-owner-guard.ts:18-20`) در نبود `db.transaction` (در Production `createDb()` همیشه `transaction` دارد). |
| `RACE-02-F2` | پایین | **OPEN** | عدم پشتیبانی از nested `SAVEPOINT` در `db.ts:46`. |
| `RACE-02-STORAGE-01` | متوسط | **OPEN (نیازمند تأیید مالک)** | حذف S3 پس از `COMMIT` در `me.ts:453-456` درون‌حافظه‌ای و فاقد `outbox`/retry پایدار است (`B09-OWNER-RACE-02_Storage_Retry_Audit.md`). |
| `RACE-02-TEST-01` | متوسط | **OPEN (`PG16_VERIFICATION_PENDING`)** | تست PG16 از SQL بازنویسی‌شده استفاده می‌کند و هنوز در GitHub Actions اجرا نشده است (`B09-OWNER-RACE-02_Concurrency_Test_Audit.md`). |
| `RACE-02-CASCADE-01` | پایین | **OPEN (Info)** | `admin_members.user_id` دارای `ON DELETE CASCADE` (`0002_admin.sql:16`)؛ هر Worker آینده حذف سخت `B09-01` باید قفل `72006001` بگیرد. |

> **سایر یافته‌های باز بدون تغییر:** `RBAC-DIFF-01..04`، `B17D-AUDIT-01`، `CI-PG16-PENDING`، `B09-01` (`ADR-B09-01..10`)، `B09-CONSENT-DELETE-01`، `B09-AUDIT-NULL-01` و `B09-ORPHAN-TABLES-01`.
