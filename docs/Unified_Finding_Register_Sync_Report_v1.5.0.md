# Unified Finding Register Sync Report (`v1.5.0`)

- **نسخه:** `v1.5.0` (2026-12-24)
- **اسنپ‌شات تاریخی دست‌نخورده:** `handoff/docs/DANA_Unified_Finding_Register_v4.4.md`
- **مراجع قبلی حفظ‌شده:** `v1.2.0` (`UNIFIED_FINDING_REGISTER_SYNC_FA.md`)، `v1.3.0`، `v1.4.0`.

## تاریخچه نسخه‌ها
| نسخه | تاریخ | خلاصه تغییرات |
|---|---|---|
| `v1.3.0` | 2026-12-24 | ممیزی مستقل `WP-B09-OWNER-RACE-02`؛ ثبت `RACE-02-F1/F2`, `RACE-02-STORAGE-01`, `RACE-02-TEST-01`, `RACE-02-CASCADE-01`. |
| `v1.4.0` | 2026-12-24 | سخت‌سازی تست PG16 واقعی (`WP-B09-OWNER-RACE-03`) در `owner-race.pg.test.ts` و `ci.yml`. |
| **`v1.5.0`** | **2026-12-24** | ممیزی Read-Only و طراحی بازیابی پایدار Storage (**`WP-B09-STORAGE-RETRY-01-A`**): تأیید قابلیت استفاده مجدد از `outbox` موجود و `worker.ts`؛ ثبت ۲ یافته فنی جدید **`STORAGE-01A-SWALLOW-01`** و **`STORAGE-01A-KEYS-01`**. |

---

## وضعیت یافته‌های محور `RACE-02-STORAGE` و `B09-OWNER-RACE`

| Finding ID | شدت | وضعیت | شاهد / مرجع |
|---|---|---|---:|
| `B09-OWNER-RACE-01` | P1 | **`CODE_FIXED_PG16_PENDING`** | بدون تغییر؛ منتظر اجرای زنده PG16 در CI (`api-integration-pg16`). |
| `RACE-02-STORAGE-01` | متوسط | **`DESIGN_READY_AWAITING_APPROVAL`** | طراحی کامل در `B09-STORAGE-RETRY-01A_Durable_Deletion_Design.md` با استفاده از `outbox` موجود و `worker.ts` (بدون سامانه موازی). |
| **`STORAGE-01A-SWALLOW-01`** *(جدید)* | **P1 (مهم)** | **OPEN (نیازمند اصلاح در WP-01-B)** | `storage.ts:214-224` تمام خطاهای S3 را بی‌صدا در `catch {}` می‌بلعد؛ حتی `sweepExpiredMedia` (`mediaProcessing.ts:341-347`) نیز خطا دریافت نمی‌کند. نیازمند متد `deleteStrict(key)`. |
| **`STORAGE-01A-KEYS-01`** *(جدید)* | **متوسط (مرتبط با `B09-01`)** | **OPEN (نیازمند تصمیم Owner)** | `DELETE /v1/me` فقط `materials.s3_key` را می‌خواند؛ ستون‌های `oral_exams.audio_key` (`0009_mock_oral_exams.sql:48`)، `podcasts.audio_key` (`0011_media.sql:20`) و `whiteboards.png_key` (`0011_media.sql:35`) جمع‌آوری نمی‌شوند. |
| `RACE-02-TEST-01` | متوسط | **`READY_FOR_CI_PG16`** | تست واقعی `owner-race.pg.test.ts` در `ci.yml` متصل است (`PG16_VERIFICATION_PENDING`). |
| `RACE-02-F1`, `RACE-02-F2`, `RACE-02-CASCADE-01` | پایین/متوسط | **OPEN** | بدون تغییر در این WP Read-Only. |
