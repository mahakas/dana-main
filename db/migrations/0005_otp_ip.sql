-- 0005_otp_ip.sql - ثبت IP در کدهای یک‌بارمصرف برای سقف درخواست هر IP (سند ۱۱)
-- پیش‌نیاز: 0001_init.sql

BEGIN;

ALTER TABLE otp_codes ADD COLUMN ip inet;

CREATE INDEX otp_codes_ip_expires_idx ON otp_codes (ip, expires_at);

COMMIT;
