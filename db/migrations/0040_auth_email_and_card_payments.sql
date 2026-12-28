-- DANA-AUTH-CARD-24 — ورود با ایمیل و رمز + پرداخت کارت‌به‌کارت با چند کارت
-- (۱) ورود با ایمیل و رمز عبور: ستون‌های password_hash و email از قبل در users
--     هستند؛ دو ستون قفل موقت تلاش ناموفق اضافه می‌شود (OWASP: محدودسازی تلاش).
-- (۲) کارت‌به‌کارت دستی: جدول payment_cards برای چند کارت با فعال/غیرفعال و ترتیب
--     نمایش؛ enum درگاه مقدار 'card' می‌گیرد؛ payments ارجاع کارت و مشخصات
--     واریز اعلامی مشتری (شماره پیگیری، ۴ رقم آخر کارت مبدأ، یادداشت) را نگه می‌دارد.
--     تأیید نهایی فقط با بررسی گردش حساب توسط ادمین انجام می‌شود.

ALTER TYPE payment_provider ADD VALUE IF NOT EXISTS 'card';

CREATE TABLE IF NOT EXISTS payment_cards (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_number  text NOT NULL CHECK (card_number ~ '^[0-9]{16}$'),
  holder_name  text NOT NULL CHECK (length(btrim(holder_name)) >= 2),
  bank_name    text,
  iban         text,
  active       boolean NOT NULL DEFAULT true,
  sort_order   int NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (card_number)
);

CREATE INDEX IF NOT EXISTS payment_cards_active_idx
  ON payment_cards(active, sort_order, created_at);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_id uuid REFERENCES payment_cards(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_ref text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_card_last4 text
  CHECK (payer_card_last4 IS NULL OR payer_card_last4 ~ '^[0-9]{4}$');
ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_note text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_submitted_at timestamptz;

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_failed_attempts int NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_locked_until timestamptz;

-- Rollback (فقط مستند؛ اجرا با تأیید مالک روی دیتابیس هدف):
--   ALTER TABLE users DROP COLUMN IF EXISTS password_locked_until;
--   ALTER TABLE users DROP COLUMN IF EXISTS password_failed_attempts;
--   ALTER TABLE payments DROP COLUMN IF EXISTS receipt_submitted_at;
--   ALTER TABLE payments DROP COLUMN IF EXISTS receipt_note;
--   ALTER TABLE payments DROP COLUMN IF EXISTS payer_card_last4;
--   ALTER TABLE payments DROP COLUMN IF EXISTS receipt_ref;
--   ALTER TABLE payments DROP COLUMN IF EXISTS card_id;
--   DROP TABLE IF EXISTS payment_cards;
--   (مقدار enum 'card' در PostgreSQL حذف نمی‌شود؛ بی‌اثر و بی‌خطر می‌ماند.)
