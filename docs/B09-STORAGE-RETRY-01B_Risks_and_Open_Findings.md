# B09-STORAGE-RETRY-01-B — Risks and Open Findings

| Finding / Risk | شدت | وضعیت | توضیح |
|---|---|---|---|
| `STORAGE-01A-KEYS-01` | متوسط | **OPEN (نیازمند تصمیم Owner / `B09-01`)** | کلیدهای `oral_exams.audio_key`، `podcasts.audio_key` و `whiteboards.png_key` عمداً خارج از این WP نگه داشته شدند و در `DELETE /v1/me` حذف نمی‌شوند. |
| Orphan Objects قدیمی | متوسط | **OPEN (فاز بعدی)** | فایل‌های یتیم‌شده قبل از استقرار این تغییر نیازمند اجرای ابزار Reconciliation (ابتدا dry-run) با تأیید مالک هستند. |
| `sweepExpiredMedia` از `delete()` قدیمی استفاده می‌کند | پایین/متوسط | **OPEN (خارج از محدوده)** | `mediaProcessing.ts:342,360` هنوز از `delete()` استفاده می‌کند که خطا را می‌بلعد؛ تغییر آن برای جلوگیری از اثر جانبی بدون تست S3 واقعی به فاز بعد موکول شد. |
| نبود PG16 زنده در سندباکس | P1 (گیت) | **`INTEGRATION_TEST_PENDING`** | رفتار واقعی `0025_outbox_durable_retry.sql`، `FOR UPDATE SKIP LOCKED` و `deleteStrict` روی S3 واقعی باید در Final Integrated Verification تأیید شود. |
| `NO_GIT_REPO` | اطلاعاتی | **OPEN** | پوشه `dana/` فاقد `.git` است؛ هیچ Commit یا Push انجام نشده است. |
