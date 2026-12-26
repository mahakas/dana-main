-- 0002_admin.sql - افزوده‌های پنل ادمین
-- مرجع: Astra_REA/docs/20-admin-panel.md (بند ۱۷: افزوده‌های مدل داده + بند ۲۱: ایندکس‌ها)
-- پیش‌نیاز: 0001_init.sql

BEGIN;

-- ===== ۱) نشست ادمین: علامت ادمین و MFA =====
ALTER TABLE sessions
  ADD COLUMN is_admin boolean NOT NULL DEFAULT false,
  ADD COLUMN mfa_verified_at timestamptz;

-- ===== ۲) نقش‌ها و اعضای تیم ادمین =====
CREATE TYPE admin_role AS ENUM ('owner', 'admin', 'support', 'finance', 'content', 'moderator', 'analyst');

CREATE TABLE admin_members (
  user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role            admin_role NOT NULL,
  totp_secret_enc text,                     -- رمز‌شده با KMS؛ هرگز خام
  totp_enabled    boolean NOT NULL DEFAULT false,
  ip_allowlist    cidr[],
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  revoked_at      timestamptz
);

-- قانون چهار چشم: درخواست‌کننده هرگز تأییدکننده نیست (مرز در DB).
CREATE TABLE admin_approvals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action       text NOT NULL,              -- 'refund' | 'role_change' | 'price_change' | 'flag_critical'
  entity       text NOT NULL,
  entity_id    text NOT NULL,
  payload      jsonb NOT NULL,
  reason       text NOT NULL,
  requested_by uuid NOT NULL REFERENCES users(id),
  approved_by  uuid REFERENCES users(id),
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz,
  executed_at  timestamptz,
  CHECK (approved_by IS NULL OR approved_by <> requested_by)
);

-- بازپرداخت: تأیید دوم اجباری؛ مبلغ کامل یا جزئی (سقف با اپ و درگاه کنترل می‌شود).
CREATE TABLE refunds (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id   uuid NOT NULL REFERENCES payments(id),
  amount_rial  bigint NOT NULL CHECK (amount_rial > 0),
  reason       text NOT NULL,
  status       text NOT NULL DEFAULT 'requested'
               CHECK (status IN ('requested', 'approved', 'sent', 'done', 'failed', 'rejected')),
  gateway_ref  text,
  requested_by uuid NOT NULL REFERENCES users(id),
  approved_by  uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> requested_by)
);

CREATE TABLE content_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES users(id),
  target_type text NOT NULL CHECK (target_type IN ('chat_message', 'material', 'user', 'quiz_question')),
  target_id   uuid NOT NULL,
  reason      text NOT NULL,
  details     text,
  status      text NOT NULL DEFAULT 'open'
              CHECK (status IN ('open', 'reviewing', 'actioned', 'dismissed')),
  handled_by  uuid REFERENCES users(id),
  resolution  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE feature_flags (
  key         text PRIMARY KEY,
  description text NOT NULL DEFAULT '',
  enabled     boolean NOT NULL DEFAULT false,
  rollout     jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {"percent":10,"plans":["plus"]}
  updated_by  uuid REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_campaigns (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL,
  body         text NOT NULL,
  channel      text NOT NULL CHECK (channel IN ('inapp', 'push', 'sms')),
  audience     jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'canceled')),
  scheduled_at timestamptz,
  created_by   uuid NOT NULL REFERENCES users(id),
  approved_by  uuid REFERENCES users(id),
  stats        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ===== ۳) ایندکس‌ها (سند ۲۰، بند ۱۷ و ۲۱) =====
CREATE INDEX refunds_status_created_idx ON refunds(status, created_at);
CREATE INDEX content_reports_status_created_idx ON content_reports(status, created_at);
CREATE INDEX admin_approvals_status_created_idx ON admin_approvals(status, created_at);
CREATE INDEX admin_members_role_idx ON admin_members(role);

-- جستجوی کاربر در پنل ادمین: موبایل ایندکس دقیق دارد (UNIQUE در 0001)؛ نام و ایمیل با pg_trgm.
CREATE INDEX users_name_trgm_idx ON users USING gin (name gin_trgm_ops);
CREATE INDEX users_email_trgm_idx ON users USING gin ((email::text) gin_trgm_ops);

-- ===== ۴) audit فقط append =====
-- نقش app_role در همه محیط‌ها وجود ندارد (مثلاً dev با کاربر dana)؛ فقط اگر بود اعمال شود.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_role') THEN
    REVOKE UPDATE, DELETE ON audit_logs FROM app_role;
    GRANT INSERT, SELECT ON audit_logs TO app_role;
    GRANT USAGE, SELECT ON SEQUENCE audit_logs_id_seq TO app_role;
  END IF;
END
$$;

COMMIT;
