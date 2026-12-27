-- 0032_konkur_blueprint_items_immutability.sql
-- WP-KONKUR-BLUEPRINT-IMMUTABILITY-01: تغییرناپذیری اقلام Blueprint منتشرشده
--
-- مسئله (Root Cause):
--   `konkur_blueprint_items` هیچ محافظی در برابر نوشتن پس از انتشار نداشت. درج یک
--   قلم روی نسخهٔ منتشرشده موفق می‌شد و چون Snapshot از پیش ساخته شده بود، بین
--   «ترکیب واقعی» و «Snapshot منتشرشده» واگرایی بی‌صدا ایجاد می‌شد.
--
-- راهکار:
--   Trigger ردیفی BEFORE INSERT/UPDATE/DELETE که پیش از هر نوشتن، ردیف والد را با
--   `FOR UPDATE` قفل می‌کند و سپس وضعیت را می‌خواند.
--
--   چرا `FOR UPDATE` و نه `FOR KEY SHARE`:
--   طبق جدول Lock Compatibility در مستندات رسمی PostgreSQL (بخش Row-Level Locks)،
--   `FOR NO KEY UPDATE` (قفلی که یک UPDATE معمولی روی ردیف والد می‌گیرد) با
--   `FOR KEY SHARE` و `FOR SHARE` سازگار است و فقط با `FOR NO KEY UPDATE` و
--   `FOR UPDATE` تعارض دارد. پس تنها `FOR UPDATE` نوشتن قلم را با انتشار
--   واقعاً سریالی می‌کند.
--
-- ترتیب قفل: همیشه والد (konkur_blueprints) پیش از فرزند، مطابق قرارداد موجود؛
-- بنابراین Deadlock تازه‌ای ساخته نمی‌شود.
--
-- داده‌های موجود: این مهاجرت هیچ ردیفی را تغییر نمی‌دهد و روی دیتابیس تست اجرا شد.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS konkur_blueprint_items_immutable ON konkur_blueprint_items;
--   DROP FUNCTION IF EXISTS konkur_blueprint_items_guard();

BEGIN;

CREATE OR REPLACE FUNCTION konkur_blueprint_items_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  target_blueprint uuid;
  parent_status text;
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

  IF parent_status <> 'draft' THEN
    RAISE EXCEPTION
      'blueprint % در وضعیت % است و اقلامش تغییرناپذیرند', target_blueprint, parent_status
      USING ERRCODE = 'DA001',
            HINT = 'برای تغییر ترکیب آزمون نسخهٔ جدید Blueprint بسازید.';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS konkur_blueprint_items_immutable ON konkur_blueprint_items;
CREATE TRIGGER konkur_blueprint_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON konkur_blueprint_items
  FOR EACH ROW EXECUTE FUNCTION konkur_blueprint_items_guard();

COMMIT;
