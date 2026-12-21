-- کنترل والدین روی حساب فرزند: موضوع‌های مسدود (فیلتر ورودی چت) و
-- فعال‌بودن هشدار ایمنی. یک ردیف برای هر فرزند؛ آخرین والد لینک‌شده آن را
-- به‌روز می‌کند و تغییرش در audit ثبت می‌شود.

CREATE TABLE parental_controls (
  child_user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  updated_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  blocked_topics       text[] NOT NULL DEFAULT '{}',
  crisis_alerts_enabled boolean NOT NULL DEFAULT true,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(blocked_topics) <= 20)
);

CREATE INDEX parental_controls_updated_by_idx ON parental_controls(updated_by);
CREATE INDEX parental_controls_safety_alert_idx ON notifications(user_id, kind, created_at DESC);
