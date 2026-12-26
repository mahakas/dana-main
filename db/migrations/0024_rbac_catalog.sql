-- RBAC-01 Phase 1 (Additive only — no destructive changes, no DB enforcement enabled)
-- Creates:
--   1. admin_permission_catalog
--   2. admin_role_permissions
--   3. admin_member_permission_overrides
-- Idempotently seeds/backfills all 29 permissions and 7 role mappings to match
-- apps/api/src/lib/admin-permissions.ts (ROLE_PERMISSIONS) exactly.

BEGIN;

CREATE TABLE IF NOT EXISTS admin_permission_catalog (
  key            text PRIMARY KEY,
  domain         text NOT NULL CHECK (domain IN ('users', 'payments', 'plans', 'coupons', 'ai', 'content', 'system', 'team', 'audit', 'ops', 'support')),
  risk_level     text NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  title_fa       text NOT NULL,
  description_fa text NOT NULL,
  is_owner_only  boolean NOT NULL DEFAULT false,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_role_permissions (
  role           admin_role NOT NULL,
  permission_key text NOT NULL REFERENCES admin_permission_catalog(key) ON DELETE RESTRICT,
  enabled        boolean NOT NULL DEFAULT true,
  updated_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, permission_key)
);

CREATE TABLE IF NOT EXISTS admin_member_permission_overrides (
  user_id        uuid NOT NULL REFERENCES admin_members(user_id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES admin_permission_catalog(key) ON DELETE RESTRICT,
  effect         text NOT NULL CHECK (effect IN ('allow', 'deny')),
  reason         text NOT NULL CHECK (char_length(trim(reason)) >= 5),
  expires_at     timestamptz,
  granted_by     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_key)
);

CREATE INDEX IF NOT EXISTS admin_role_permissions_perm_idx
  ON admin_role_permissions (permission_key);

CREATE INDEX IF NOT EXISTS admin_member_overrides_expires_idx
  ON admin_member_permission_overrides (expires_at)
  WHERE expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS admin_member_overrides_perm_idx
  ON admin_member_permission_overrides (permission_key);

-- Seed all 29 permissions (idempotent)
INSERT INTO admin_permission_catalog (key, domain, risk_level, title_fa, description_fa, is_owner_only)
VALUES
  ('users.read',              'users',    'low',      'مشاهده کاربران',                 'مشاهده فهرست و جزئیات کاربران، لینک‌های خانواده و نمای کلی.', false),
  ('users.act',               'users',    'high',     'عملیات روی کاربران',             'تعلیق، رفع تعلیق، ویرایش، حذف، بازیابی، لغو نشست و مدیریت لینک خانواده.', false),
  ('users.role',              'users',    'critical', 'مدیریت نقش کاربران',             'تغییر نقش کاربر و تأیید/رد درخواست‌های نقش.', false),
  ('payments.read',           'payments', 'low',      'مشاهده پرداخت‌ها و سفارش‌ها',    'مشاهده فهرست پرداخت‌ها، سفارش‌ها و بازپرداخت‌ها.', false),
  ('payments.inquiry',        'payments', 'medium',   'استعلام پرداخت از درگاه',        'اجرای استعلام وضعیت تراکنش بدون تغییر نهایی حسابداری.', false),
  ('payments.verify',         'payments', 'critical', 'تأیید دستی و آشتی مالی',         'تأیید دستی پرداخت و اجرای آشتی تراکنش‌ها.', false),
  ('payments.refund',         'payments', 'high',     'ثبت درخواست بازپرداخت',          'ایجاد درخواست بازپرداخت برای تراکنش پرداخت‌شده.', false),
  ('payments.refund.approve', 'payments', 'critical', 'تأیید/رد بازپرداخت',             'اجرای کنترل چهارچشم و ارسال بازپرداخت به درگاه.', false),
  ('plans.read',              'plans',    'low',      'مشاهده پلن‌ها',                  'مشاهده لیست پلن‌های اشتراک.', false),
  ('plans.write',             'plans',    'high',     'ویرایش پلن‌ها',                  'ایجاد و ویرایش پلن‌ها و قیمت‌گذاری.', false),
  ('ai.read',                 'ai',       'medium',   'مشاهده وضعیت AI',                'مشاهده مدل‌ها، سلامت، مصرف و متادیتای کلیدهای درگاه AI.', false),
  ('ai.write',                'ai',       'critical', 'مدیریت درگاه و کلیدهای AI',      'ایجاد/ویرایش/حذف مدل‌ها و کلیدهای AI و پاک‌سازی کش.', false),
  ('coupons.read',            'coupons',  'low',      'مشاهده کوپن‌ها',                 'مشاهده فهرست کدهای تخفیف.', false),
  ('coupons.write',           'coupons',  'high',     'ایجاد/ویرایش کوپن‌ها',           'تعریف و تغییر کدهای تخفیف.', false),
  ('flags.read',              'system',   'low',      'مشاهده Feature Flagها',          'خواندن وضعیت پرچم‌های قابلیت.', false),
  ('flags.write',             'system',   'high',     'تغییر Feature Flagها',           'فعال/غیرفعال‌سازی قابلیت‌ها در زمان اجرا.', false),
  ('settings.read',           'system',   'medium',   'مشاهده تنظیمات زمان اجرا',       'خواندن تنظیمات سیستمی قابل پیکربندی.', false),
  ('settings.write',          'system',   'critical', 'ویرایش تنظیمات و broadcast',     'تغییر تنظیمات زمان اجرا و ارسال اعلان همگانی.', false),
  ('materials.backfill',      'ai',       'high',     'بازسازی embedding و chunking',   'اجرای عملیات دسته‌ای backfill روی منابع آموزشی.', false),
  ('admins.read',             'team',     'medium',   'مشاهده تیم ادمین',               'مشاهده فهرست اعضای پنل مدیریت.', true),
  ('admins.write',            'team',     'critical', 'مدیریت تیم ادمین',               'افزودن، تغییر نقش و لغو عضویت ادمین‌ها.', true),
  ('audit.read',              'audit',    'medium',   'مشاهده لاگ ممیزی',               'مشاهده تاریخچه تغییرات و فیلترهای audit.', false),
  ('content.read',            'content',  'low',      'مشاهده محتوا و آزمون‌ها',        'مشاهده آزمون‌ها، نسخه‌ها و گزارش‌های ورود محتوا.', false),
  ('content.write',           'content',  'medium',   'ویرایش و ورود محتوا',            'ویرایش آزمون‌ها، بازیابی نسخه و پیش‌نمایش/تأیید ورود.', false),
  ('content.publish',         'content',  'high',     'انتشار محتوا',                   'مجوز رزروشده برای انتشار محتوا (فعلاً بدون route متصل).', false),
  ('content.archive',         'content',  'high',     'بایگانی و بازیابی محتوا',        'ثبت/تصمیم درخواست بایگانی و بازیابی آزمون.', false),
  ('ops.read',                'ops',      'low',      'مشاهده سلامت سیستم',            'مشاهده گزارش سلامت سرویس‌های عملیاتی.', false),
  ('support.read',            'support',  'low',      'مشاهده درخواست‌های پشتیبانی',    'مشاهده تیکت‌های پشتیبانی کاربران.', false),
  ('support.write',           'support',  'medium',   'پاسخ و تغییر وضعیت پشتیبانی',    'به‌روزرسانی وضعیت و یادداشت تیکت‌های پشتیبانی.', false)
ON CONFLICT (key) DO NOTHING;

-- Backfill role permissions matching ROLE_PERMISSIONS exactly (idempotent)
-- owner: all 29
INSERT INTO admin_role_permissions (role, permission_key, enabled)
SELECT 'owner'::admin_role, key, true
FROM admin_permission_catalog
ON CONFLICT (role, permission_key) DO NOTHING;

-- admin: all except owner-only (27/29)
INSERT INTO admin_role_permissions (role, permission_key, enabled)
SELECT 'admin'::admin_role, key, true
FROM admin_permission_catalog
WHERE is_owner_only = false
ON CONFLICT (role, permission_key) DO NOTHING;

-- support (6)
INSERT INTO admin_role_permissions (role, permission_key, enabled)
VALUES
  ('support', 'users.read', true),
  ('support', 'users.act', true),
  ('support', 'payments.read', true),
  ('support', 'payments.inquiry', true),
  ('support', 'support.read', true),
  ('support', 'support.write', true)
ON CONFLICT (role, permission_key) DO NOTHING;

-- finance (8)
INSERT INTO admin_role_permissions (role, permission_key, enabled)
VALUES
  ('finance', 'payments.read', true),
  ('finance', 'payments.inquiry', true),
  ('finance', 'payments.verify', true),
  ('finance', 'payments.refund', true),
  ('finance', 'plans.read', true),
  ('finance', 'coupons.read', true),
  ('finance', 'coupons.write', true),
  ('finance', 'audit.read', true)
ON CONFLICT (role, permission_key) DO NOTHING;

-- content (5)
INSERT INTO admin_role_permissions (role, permission_key, enabled)
VALUES
  ('content', 'content.read', true),
  ('content', 'content.write', true),
  ('content', 'content.publish', true),
  ('content', 'content.archive', true),
  ('content', 'audit.read', true)
ON CONFLICT (role, permission_key) DO NOTHING;

-- moderator (3)
INSERT INTO admin_role_permissions (role, permission_key, enabled)
VALUES
  ('moderator', 'users.read', true),
  ('moderator', 'users.act', true),
  ('moderator', 'audit.read', true)
ON CONFLICT (role, permission_key) DO NOTHING;

-- analyst (7)
INSERT INTO admin_role_permissions (role, permission_key, enabled)
VALUES
  ('analyst', 'users.read', true),
  ('analyst', 'payments.read', true),
  ('analyst', 'plans.read', true),
  ('analyst', 'ai.read', true),
  ('analyst', 'audit.read', true),
  ('analyst', 'content.read', true),
  ('analyst', 'ops.read', true)
ON CONFLICT (role, permission_key) DO NOTHING;

COMMIT;
