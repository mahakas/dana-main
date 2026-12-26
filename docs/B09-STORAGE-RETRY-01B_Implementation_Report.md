# B09-STORAGE-RETRY-01-B — Implementation Report

- **نسخه:** `1.0.0` (2026-12-24)
- **وضعیت نهایی:** **`IMPLEMENTED_STATIC_REVIEWED_FINAL_INTEGRATION_TEST_PENDING`** *(تأیید نهایی Production نیست)*
- **وضعیت Git:** `NO_GIT_REPO` (پوشه `dana/` فاقد `.git`؛ هیچ Commit یا Push انجام نشده است).

---

## ۱. فازهای تکمیل‌شده (Phases 1–7)

| Phase | شرح | فایل(های) مرتبط | وضعیت |
|---|---|---|---:|
| **Phase 1** | افزودن `deleteStrict(key)`، `StorageDeleteError`، `classifyStorageDeleteError` و `validateStorageKeyForOwner` با حفظ کامل `delete(key)` قبلی | `dana/apps/api/src/lib/storage.ts` | **`IMPLEMENTED` / `UNIT_TESTED`** |
| **Phase 2** | Migration افزایشی و idempotent روی جدول موجود `outbox` بدون دستکاری ستون‌ها یا ایندکس‌های قبلی | `dana/db/migrations/0025_outbox_durable_retry.sql` | **`IMPLEMENTED` / `STATIC_REVIEWED`** |
| **Phase 3** | سرویس `outboxStorageCleanup.ts` (enqueue اتمیک، claim با `FOR UPDATE SKIP LOCKED`، lease recovery، backoff نمایی با jitter، تفکیک خطای موقت/دائمی، متریک‌های امن) | `dana/apps/api/src/lib/outboxStorageCleanup.ts` | **`IMPLEMENTED` / `UNIT_TESTED`** |
| **Phase 4** | اتصال اتمیک `DELETE /v1/me` به `enqueueStorageDeleteOutbox(tx, ...)` برای `materials.s3_key` و حذف حلقه S3 درون‌حافظه‌ای پس از `COMMIT` | `dana/apps/api/src/modules/me.ts` | **`IMPLEMENTED` / `UNIT_TESTED`** |
| **Phase 5** | افزودن sweep دوره‌ای `runOutboxStorageCleanup` (هر ۱۵ ثانیه با guard عدم هم‌پوشانی و shutdown امن) | `dana/apps/api/src/worker.ts` | **`IMPLEMENTED` / `STATIC_REVIEWED`** |
| **Phase 6** | افزودن فیلد تجمعی `storageCleanup` (عاری از کلید فایل/PII) کنار `notifications.outboxPending` قبلی | `dana/apps/api/src/modules/ops.ts` | **`IMPLEMENTED` / `STATIC_REVIEWED`** |
| **Phase 7** | به‌روزرسانی mockهای `StorageOps` و افزودن تست‌های واحد جامع `outbox-storage-cleanup.test.ts` | `outbox-storage-cleanup.test.ts`, `owner-race.test.ts`, `material-processing.test.ts` | **`UNIT_TESTED`** |

## ۲. Development Checks اجراشده (نتایج واقعی)
- `@dana/shared build`: **PASS**
- `@dana/ai build`: **PASS**
- `@dana/api typecheck`: **PASS** (`API_TYPECHECK=PASS`)
- `@dana/api build`: **PASS** (`API_BUILD=PASS`)
- `src/test/outbox-storage-cleanup.test.ts`: **11/11 PASS** (`5ms`)
- `src/test/owner-race.test.ts`: **6/6 PASS** (`700ms` پس از به‌روزرسانی assertion برای بررسی `committedOutboxKeys` به‌جای `deletedStorageKeys`)
- `src/test/me.test.ts`: **8/8 PASS** (`276ms`)
- `src/test/materials.test.ts`: **12/12 PASS** (`2611ms`)
- `src/test/material-processing.test.ts`: **8/8 PASS** (`257ms`)

> **تست‌های یکپارچه نهایی (PostgreSQL 16 واقعی، `FOR UPDATE SKIP LOCKED` هم‌زمان، crash/lease recovery، S3 واقعی و کل regression API):** طبق دستور، به مرحله **Final Integrated Verification** موکول شده‌اند (**`INTEGRATION_TEST_PENDING`**).
