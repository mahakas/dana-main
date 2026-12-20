-- فاز ۵ (پرداخت ایرانی): دنباله شماره فاکتور (سند ۰۹ §۱۰: مثل 1405-000123).
-- بخش سال جلالی در کد ساخته می‌شود و بخش عددی از این دنباله می‌آید تا دو فاکتور هم‌زمان شماره تکراری نگیرند.
CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1;

-- فهرست کدهای تخفیف در پنل ادمین بر اساس زمان ساخت مرتب می‌شود؛ ستون در مدل اولیه نبود.
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
