# B09-STORAGE-RETRY-01-B — Independent Review Checklist

- [x] هیچ جدول صف موازی ساخته نشده است (استفاده مجدد از `outbox` موجود و `worker.ts`).
- [x] `storage.delete(key)` قبلی دست‌نخورده حفظ شده است.
- [x] `storage.deleteStrict(key)` خطاهای غیر `404`/`NoSuchKey`/`ENOENT` را throw می‌کند و کلید نامعتبر را رد می‌کند.
- [x] `validateStorageKeyForOwner` پیش از هر حذف روی `outbox` اجرا می‌شود (جلوگیری از IDOR / حذف بین کاربری).
- [x] `0025_outbox_durable_retry.sql` افزایشی، غیرمخرب و idempotent است.
- [x] ثبت Job در `DELETE /v1/me` داخل همان `runInOwnerTx` انجام می‌شود (فقط `materials.s3_key`).
- [x] `worker.ts` دارای in-flight guard و `clearInterval` در shutdown امن است.
- [x] `ops.ts` هیچ کلید Storage یا PII افشا نمی‌کند و کنترل دسترسی قبلی حفظ شده است.
- [x] موارد خارج از محدوده (`oral_exams.audio_key`, `podcasts.audio_key`, `whiteboards.png_key`, Retention, Consent, Audit, RBAC) دست‌نخورده مانده‌اند.
- [ ] اجرای واقعی `0025_outbox_durable_retry.sql` و تست‌های هم‌زمان روی PostgreSQL 16 زنده (`INTEGRATION_TEST_PENDING`).
- [ ] بررسی قرارداد واقعی `deleteStrict` روی S3 سازگار (`INTEGRATION_TEST_PENDING`).
