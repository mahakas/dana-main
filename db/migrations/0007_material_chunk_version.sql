-- نسخه روش تکه‌بندی ماده: ۱ یعنی تکه‌های نویسه‌ای قدیمی (قبل از تکمیل فاز ۳)،
-- ۲ یعنی تکه‌های توکنی فعلی (سند ۰۸: حداکثر ۸۰۰ توکن با همپوشانی ۱۵۰).
-- ماده‌های موجودی که تکه‌ای بلندتر از سقف نویسه‌ای قدیمی (۸۰۰) دارند حتماً با
-- روش توکنی ساخته شده‌اند و نسخه ۲ می‌گیرند؛ بقیه نسخه ۱ می‌مانند تا ادمین
-- بتواند آن‌ها را با «تکه‌بندی دوباره» به روش توکنی برگرداند.
ALTER TABLE materials ADD COLUMN IF NOT EXISTS chunk_version int NOT NULL DEFAULT 1;

UPDATE materials m
SET chunk_version = 2
WHERE EXISTS (
  SELECT 1 FROM material_chunks c
  WHERE c.material_id = m.id AND length(c.content) > 1000
);
