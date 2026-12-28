-- DANA-FEEDBACK-26 — حلقهٔ بازخورد پاسخ‌های معلم
-- هر دانش‌آموز می‌تواند به هر پاسخ معلم (فقط پیام‌های assistant در گفتگوی
-- عمومی خودش) یک امتیاز مفید/نامفید و توضیح اختیاری بدهد. ادمین با مجوز
-- content.read نمونه‌ها را می‌بیند و با content.write وضعیت را بررسی‌شده یا
-- ردشده می‌کند. یک ردیف برای هر (پیام، کاربر) تا ارسال دوباره جایگزین شود.
CREATE TABLE IF NOT EXISTS chat_message_feedback (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id  uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating      smallint NOT NULL CHECK (rating IN (-1, 1)),
  comment     text CHECK (comment IS NULL OR length(comment) <= 500),
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'dismissed')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS chat_message_feedback_status_idx
  ON chat_message_feedback(status, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_message_feedback_rating_idx
  ON chat_message_feedback(rating, created_at DESC);

-- Rollback (فقط مستند؛ اجرا با تأیید مالک روی دیتابیس هدف):
--   DROP TABLE IF EXISTS chat_message_feedback;
