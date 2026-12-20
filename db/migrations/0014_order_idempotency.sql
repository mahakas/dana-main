-- 0014_order_idempotency.sql - یکتایی کلید تکرار سفارش در سطح دیتابیس
-- بدون این ایندکس، دو درخواست هم‌زمان با یک Idempotency-Key دو سفارش می‌ساختند.
-- ایندکس جزئی فقط سفارش‌هایی را پوشش می‌دهد که کلید تکرار دارند.
CREATE UNIQUE INDEX IF NOT EXISTS orders_user_idempotency_idx
  ON orders (user_id, (meta->>'idempotencyKey'))
  WHERE meta ? 'idempotencyKey';
