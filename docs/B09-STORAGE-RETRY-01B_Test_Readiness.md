# B09-STORAGE-RETRY-01-B — Test Readiness

- **Development Checks (اجراشده و PASS):**
  - `@dana/shared build` / `@dana/ai build`: **PASS**
  - `@dana/api typecheck` / `@dana/api build`: **PASS**
  - `src/test/outbox-storage-cleanup.test.ts`: **11/11 PASS**
  - `src/test/owner-race.test.ts`: **6/6 PASS**
  - `src/test/me.test.ts`: **8/8 PASS**
  - `src/test/materials.test.ts`: **12/12 PASS**
  - `src/test/material-processing.test.ts`: **8/8 PASS**

- **Final Integrated Verification (موکول‌شده به پایان همه فازها — `INTEGRATION_TEST_PENDING`):**
  1. اجرای `0025_outbox_durable_retry.sql` روی PostgreSQL 16 واقعی (و بررسی idempotency).
  2. Atomicity و Rollback در `DELETE /v1/me` (هیچ ردیف `outbox` در خطای آخرین مالک یا خطای میانی DB).
  3. رقابت دو Worker هم‌زمان روی `FOR UPDATE SKIP LOCKED`.
  4. Lease expiration و بازیابی پس از crash شبیه‌سازی‌شده.
  5. Retry/Backoff و انتقال به `FAILED_PERMANENT`.
  6. قرارداد واقعی `deleteStrict` روی S3 سازگار (MinIO/RustFS) و دیسک محلی.
  7. بررسی endpoint `ops` برای عدم افشای کلید Storage یا PII.
  8. Full API Regression و Shutdown امن Worker.
