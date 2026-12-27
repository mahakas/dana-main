-- 0035_konkur_legacy_items_import.sql
-- WP-KONKUR-LEGACY-IMPORT-01: مسیر محدود بازسازی نسخهٔ میراثی منتشرشده
--
-- مسئله (یافتهٔ ممیزی DANA-KONKUR-18، پس از مهاجرت ۰۰۳۴):
--   محافظ چرخهٔ عمر (۰۰۳۴) درج ردیف `published` را عمداً آزاد گذاشته تا ردیف‌های
--   میراثی «منتشرشده بدون Snapshot» قابل بازسازی باشند، چون مسیر Backfill
--   کنترل‌شده (D-024) برای ترمیم همان‌ها ساخته شده است. اما محافظ اقلام (۰۰۳۲)
--   درج قلم برای هر والد غیر‌`draft` را رد می‌کند. نتیجه: بازسازی یک نسخهٔ
--   میراثی کامل (هم ردیف، هم اقلامش) با SQL معمولی ممکن نیست و این هم بازگردانی
--   بکاپ پیش از ۰۰۳۲ را می‌شکند و هم ساخت دادهٔ تست وفادار را غیرممکن می‌کند.
--
-- راهکار (جایگزینی تابع، بدون حذف یا غیرفعال‌سازی محافظ در هیچ لحظه):
--   همان قراردادی که برای Snapshot وجود دارد، برای اقلام هم اعمال می‌شود: پرچم
--   نشست `dana.konkur_legacy_import` که فقط با set_config(..., true) در همان
--   تراکنش روشن می‌شود و با پایان تراکنش خودبه‌خود پاک می‌شود.
--     * UPDATE و DELETE همچنان در وضعیت غیر‌draft ممنوع‌اند؛ پرچم فقط INSERT
--       را باز می‌کند، چون اقلام یک ردیف منتشرشدهٔ میراثی هرگز تغییر نمی‌کنند.
--     * API هیچ‌جا این پرچم را روشن نمی‌کند (بررسی با grep در CI انجام می‌شود)،
--       پس سطح حملهٔ HTTP تغییر نمی‌کند.
--     * ورود واقعی به این وضعیت فقط از مسیر بازگردانی بکاپ یا ساخت دادهٔ
--       تست انجام می‌شود و در هر دو حالت بیرون از چرخهٔ عمر عادی است.
--
-- داده‌های موجود: هیچ ردیفی تغییر نمی‌کند.
--
-- Rollback:
--   تابع را به بدنهٔ ۰۰۳۲ برگردانید (بدون DROP، تا محافظ هیچ لحظه‌ای خالی نماند):
--   رجوع به db/migrations/0032_konkur_blueprint_items_immutability.sql

BEGIN;

CREATE OR REPLACE FUNCTION konkur_blueprint_items_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  target_blueprint uuid;
  parent_status text;
  legacy_import_on boolean := coalesce(current_setting('dana.konkur_legacy_import', true), '') = 'on';
BEGIN
  target_blueprint := CASE WHEN TG_OP = 'DELETE' THEN OLD.blueprint_id ELSE NEW.blueprint_id END;

  -- قفل والد با شدتی که با UPDATE انتشار تعارض دارد.
  SELECT status INTO parent_status
  FROM konkur_blueprints
  WHERE id = target_blueprint
  FOR UPDATE;

  IF parent_status IS NULL THEN
    -- والد وجود ندارد؛ کلید خارجی خودش خطای مناسب می‌دهد.
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- تنها استثنا: بازسازی نسخهٔ میراثی با پرچم تراکنشی. تغییر و حذف هرگز.
  IF TG_OP = 'INSERT' AND legacy_import_on THEN
    RETURN NEW;
  END IF;

  IF parent_status <> 'draft' THEN
    RAISE EXCEPTION
      'blueprint % در وضعیت % است و اقلامش تغییرناپذیرند', target_blueprint, parent_status
      USING ERRCODE = 'DA001',
            HINT = 'برای تغییر ترکیب آزمون نسخهٔ جدید Blueprint بسازید.';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

-- Trigger موجود دوباره ساخته می‌شود تا همیشه به بدنهٔ تازه اشاره کند.
DROP TRIGGER IF EXISTS konkur_blueprint_items_immutable ON konkur_blueprint_items;
CREATE TRIGGER konkur_blueprint_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON konkur_blueprint_items
  FOR EACH ROW EXECUTE FUNCTION konkur_blueprint_items_guard();

COMMIT;
