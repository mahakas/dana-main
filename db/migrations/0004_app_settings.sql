-- 0004_app_settings.sql - تنظیم‌های زمان‌اجرای قابل‌کنترل از پنل ادمین
-- مرجع: Astra_REA/docs/20-admin-panel.md (کنترل کامل مدیر بر flagها و تنظیم‌ها)
-- پیش‌نیاز: 0001_init.sql
-- فقط کلیدهای allowlist در apps/api/src/lib/settings.ts از API قابل تغییرند؛
-- نبود ردیف یعنی مقدار پیش‌فرض کد. راز (کلید API و مشابه) هرگز اینجا ذخیره نمی‌شود.

BEGIN;

CREATE TABLE app_settings (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE app_settings IS 'تنظیم‌های runtime پنل ادمین؛ ردیف غایب = پیش‌فرض رجیستری کد';

COMMIT;
