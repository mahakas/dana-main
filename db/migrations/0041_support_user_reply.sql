-- DANA-SUPPORT-25 — پاسخ کاربر به درخواست پشتیبانی
-- کاربر می‌تواند به درخواست خودش (تا وقتی بسته نشده) پیام تکمیلی بفرستد؛
-- وضعیت درخواست به «open» برمی‌گردد تا دوباره در صف بررسی ادمین قرار بگیرد.
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS user_reply text;
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS user_replied_at timestamptz;

-- Rollback (فقط مستند؛ اجرا با تأیید مالک روی دیتابیس هدف):
--   ALTER TABLE support_requests DROP COLUMN IF EXISTS user_replied_at;
--   ALTER TABLE support_requests DROP COLUMN IF EXISTS user_reply;
