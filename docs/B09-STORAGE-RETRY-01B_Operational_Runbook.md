# B09-STORAGE-RETRY-01-B — Operational Runbook

- **مانیتورینگ (`ops`):** فیلد `storageCleanup` در خروجی endpoint عملیاتی: `pending`, `processing`, `retryWait`, `completed`, `failedPermanent`, `staleProcessing`, `oldestPendingAgeSeconds`. هیچ کلید فایل یا اطلاعات کاربری در خروجی نیست.
- **نشانه‌های هشدار:**
  - `failedPermanent > 0`: خطای دائمی (مثل `AccessDenied` یا کلید نامعتبر/خارج از محدوده مالک).
  - `staleProcessing > 0` برای مدت طولانی: احتمال توقف Worker یا کندی شدید S3 (پس از ۵ دقیقه lease به‌صورت خودکار reclaim می‌شود).
  - رشد مداوم `oldestPendingAgeSeconds`: خاموش بودن پروسه `worker.ts` یا اختلال پایدار S3.
- **بازیابی دستی ردیف‌های `FAILED_PERMANENT` (پس از رفع علت ریشه‌ای و تأیید ادمین):**
  ```sql
  UPDATE outbox
  SET status = 'PENDING', attempts = 0, next_retry_at = now(), last_error = NULL, updated_at = now()
  WHERE id = <JOB_ID> AND topic = 'storage.delete' AND status = 'FAILED_PERMANENT';
  ```
- **نکته امنیتی:** پیش از requeue، دلیل ثبت‌شده در `last_error` بررسی شود؛ اگر `INVALID_OWNERSHIP` باشد، **نباید** requeue شود و باید به‌عنوان رخداد امنیتی بررسی گردد.
