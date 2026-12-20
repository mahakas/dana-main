-- درخواست‌های پشتیبانی کاربران: کاربر از صفحهٔ پشتیبانی می‌فرستد و ادمین‌ها
-- در تب «پشتیبانی» پنل ادمین می‌بینند و پاسخ ثبت می‌کنند.
CREATE TABLE support_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category      text NOT NULL DEFAULT 'other'
                CHECK (category IN ('account', 'billing', 'learning', 'technical', 'privacy', 'other')),
  subject       text NOT NULL,
  message       text NOT NULL,
  contact_email citext,
  status        text NOT NULL DEFAULT 'open'
                CHECK (status IN ('open', 'answered', 'closed')),
  admin_note    text,
  handled_by    uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_requests_user_idx ON support_requests(user_id, created_at DESC);
CREATE INDEX support_requests_status_idx ON support_requests(status, created_at DESC);
