# Unified Finding Register Sync Report (Latest — post `WP-B09-STORAGE-RETRY-01-B`)

- **تاریخ:** 2026-12-24
- **اسنپ‌شات تاریخی دست‌نخورده:** `handoff/docs/DANA_Unified_Finding_Register_v4.4.md`
- **مراجع قبلی حفظ‌شده:** `v1.2.0` (`UNIFIED_FINDING_REGISTER_SYNC_FA.md`)، `v1.3.0`، `v1.4.0`، `v1.5.0`.

| Finding ID | شدت | وضعیت جدید | توضیح کوتاه |
|---|---|---|---|
| `B09-OWNER-RACE-01` | P1 | **`INTEGRATION_TEST_PENDING`** (`CODE_FIXED_PG16_PENDING`) | تست‌های واحد/شبیه‌سازی سبز (`owner-race`: ۶/۶)؛ منتظر اجرای واقعی PG16. |
| `RACE-02-STORAGE-01` | متوسط | **`UNIT_TESTED` / `INTEGRATION_TEST_PENDING`** | در `WP-B09-STORAGE-RETRY-01-B` با `outbox` موجود، `worker.ts`، `me.ts` و `ops.ts` پیاده‌سازی و تست واحد شد (`outbox-storage-cleanup`: ۱۱/۱۱). |
| `STORAGE-01A-SWALLOW-01` | P1 | **`UNIT_TESTED` / `INTEGRATION_TEST_PENDING`** | `storage.deleteStrict(key)` با طبقه‌بندی خطا اضافه شد؛ `delete(key)` قبلی برای سازگاری حفظ شد (مهاجرت `sweepExpiredMedia` خارج از محدوده این WP). |
| `STORAGE-01A-KEYS-01` | متوسط | **`OPEN`** | کلیدهای `oral_exams.audio_key`، `podcasts.audio_key`، `whiteboards.png_key` منتظر تصمیم Owner (`B09-01`). |
| `RACE-02-TEST-01` | متوسط | **`INTEGRATION_TEST_PENDING`** | `owner-race.pg.test.ts` در `ci.yml` متصل است. |
| `RACE-02-F1`, `RACE-02-F2`, `RACE-02-CASCADE-01` | پایین/متوسط | **`OPEN`** | خارج از محدوده این Work Package. |

> **هیچ یافته‌ای بدون شواهد واقعی PG16/S3 به وضعیت `VERIFIED` یا `CLOSED` تغییر داده نشده است.**
