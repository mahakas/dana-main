-- DANA-CARD-REF-UNIQUE — جلوگیری از ثبت تکراری شماره پیگیری کارت‌به‌کارت
-- (در این نقطه از تاریخ، یکتایی شماره پیگیری در دیتابیس اعمال نمی‌شد.)
--
-- (۱) ستون receipt_ref_norm برای شکل نرمال‌شدهٔ شماره پیگیری (ارقام لاتین، بدون
--     فاصله/خط‌تیره، حروف بزرگ).
-- (۲) پرکردن مقدار برای ردیف‌های قبلی. اگر یک شماره پیگیری قبلاً چند بار ثبت شده،
--     فقط قدیمی‌ترین پرداخت آن را نگه می‌دارد و بقیه NULL می‌شوند تا ایندکس یکتا
--     ساخته شود؛ ردیف‌ها و دادهٔ خام receipt_ref حذف یا بازنویسی نمی‌شوند.
-- (۳) ایندکس یکتای سراسری روی receipt_ref_norm (در همهٔ حساب‌ها و همهٔ وضعیت‌ها)
--     تا یک شماره پیگیری فقط برای یک پرداخت قابل ثبت باشد.

ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_ref_norm text;

UPDATE payments
SET receipt_ref_norm = NULLIF(
  upper(regexp_replace(
    translate(receipt_ref, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'),
    '[^A-Za-z0-9]', '', 'g'
  )),
  ''
)
WHERE receipt_ref IS NOT NULL AND receipt_ref_norm IS NULL;

WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY receipt_ref_norm
           ORDER BY receipt_submitted_at NULLS LAST, created_at, id
         ) AS rn
  FROM payments
  WHERE receipt_ref_norm IS NOT NULL
)
UPDATE payments p
SET receipt_ref_norm = NULL
FROM ranked r
WHERE p.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS payments_receipt_ref_norm_key
  ON payments(receipt_ref_norm)
  WHERE receipt_ref_norm IS NOT NULL;

-- Rollback (فقط مستند؛ اجرا با تأیید مالک روی دیتابیس هدف):
--   DROP INDEX IF EXISTS payments_receipt_ref_norm_key;
--   ALTER TABLE payments DROP COLUMN IF EXISTS receipt_ref_norm;
