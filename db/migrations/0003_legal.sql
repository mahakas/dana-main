-- 0003_legal.sql - پذیرش اسناد قانونی
-- مرجع: Astra_REA/docs/22-legal-compliance.md (بند ۴ - Consent)
-- پیش‌نیاز: 0001_init.sql

BEGIN;

-- نسخه سند ذخیره می‌شود، نه فقط boolean؛ با تغییر اساسی، پذیرش دوباره لازم است.
CREATE TABLE user_consents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document    text NOT NULL CHECK (document IN ('terms', 'privacy', 'child_safety', 'refund', 'cookies')),
  version     text NOT NULL,                    -- مثل '1.0'
  accepted_by uuid NOT NULL REFERENCES users(id), -- خود کاربر یا والد
  method      text NOT NULL DEFAULT 'checkbox', -- checkbox | otp | iap
  ip          inet,
  user_agent  text,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, document, version, accepted_by)
);

CREATE INDEX user_consents_user_document_idx ON user_consents(user_id, document);

COMMIT;
