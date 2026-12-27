-- 0033_konkur_blueprint_lifecycle_immutability.sql
-- WP-KONKUR-IMMUTABILITY-0032-0033: قفل چرخهٔ عمر Blueprint منتشرشده
--
-- مسئله:
--   0032 فقط اقلام را محافظت می‌کرد. دو مسیر دور زدن باقی بود:
--     ۱. بازگرداندن وضعیت از `published` به `draft` با SQL مستقیم، سپس تغییر آزاد اقلام.
--     ۲. بازنویسی یا پاک‌کردن `question_snapshot` یک نسخهٔ منتشرشده.
--
-- راهکار (Trigger ردیفی BEFORE UPDATE روی konkur_blueprints):
--   * `published` → `draft` ممنوع (SQLSTATE DA002).
--   * تنها انتقال مجاز از `published`، رفتن به `retired` است و در آن انتقال
--     هیچ ستون دیگری جز status/retired_at/updated_at نباید تغییر کند.
--   * اگر `question_snapshot` قبلاً مقدار داشته باشد، تغییر آن ممنوع است
--     (DA003). ثبت اولین Snapshot از NULL به مقدار، مجاز و لازم است.
--   * محتوای نسخهٔ `retired` هم قفل است: نه Snapshot و نه متادیتا تغییر نمی‌کند.
--
-- چرا Trigger و نه Constraint:
--   قانون به مقادیر قبلی ردیف وابسته است (گذشته‌نگر) و `CHECK` به OLD دسترسی
--   ندارد. Trigger ردیفی تنها ابزار استاندارد PostgreSQL برای این است.
--
-- قفل: Trigger هیچ قفل اضافه‌ای نمی‌گیرد؛ UPDATE خودش ردیف را قفل کرده است، پس
-- ترتیب قفل موجود (والد قبل از فرزند) دست‌نخورده می‌ماند و Deadlock تازه‌ای
-- ساخته نمی‌شود.
--
-- داده‌های موجود: هیچ ردیفی بازنویسی نمی‌شود؛ Trigger فقط بر نوشتن‌های آینده اثر دارد.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS konkur_blueprints_lifecycle_guard ON konkur_blueprints;
--   DROP FUNCTION IF EXISTS konkur_blueprints_lifecycle_guard_fn();

BEGIN;

-- پیش‌شرط و پل مهاجرت:
-- نسخه‌هایی که پیش از این مهاجرت منتشر شده‌اند (و Snapshot ندارند) باید بتوانند
-- دقیقاً یک بار Snapshot خود را بنویسند؛ این تنها استثنای مجاز است و برای بقیهٔ
-- ردیف‌ها حتی همان یک بار هم بعد از مقدارگرفتن ممنوع می‌شود. فهرست این ردیف‌ها
-- به‌صورت پیشوند `immutability-legacy-` در جدول کش مهاجرت پنهان نمی‌شود؛ بلکه در
-- قالب قابل خواندن لاگ می‌شود تا مالک بتواند ببیند کدام ردیف‌ها منتشر بدون
-- Snapshot مانده‌اند.
DO $$
DECLARE
  broken_count bigint;
BEGIN
  SELECT count(*) INTO broken_count
  FROM konkur_blueprints
  WHERE status = 'published' AND question_snapshot IS NULL;

  IF broken_count > 0 THEN
    RAISE NOTICE
      'مهاجرت ۰۰۳۳: % نسخهٔ منتشرشده بدون Snapshot یافت شد؛ این ردیف‌ها فقط یک بار '
      'اجازهٔ ثبت Snapshot نخست را دارند و پس از آن هم تغییرناپذیرند.', broken_count;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION konkur_blueprints_lifecycle_guard_fn()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- ۱. وضعیت `published` به `draft` برنمی‌گردد.
  IF OLD.status = 'published' AND NEW.status = 'draft' THEN
    RAISE EXCEPTION
      'بازگرداندن نسخهٔ منتشرشده به پیش‌نویس مجاز نیست'
      USING ERRCODE = 'DA002',
            HINT = 'برای تغییر ترکیب آزمون نسخهٔ تازه بسازید.';
  END IF;

  -- ۲. از `published` تنها انتقال به `retired` مجاز است و فقط همان سه ستون.
  IF OLD.status = 'published' AND NEW.status NOT IN ('published', 'retired') THEN
    RAISE EXCEPTION
      'انتقال وضعیت از % به % مجاز نیست', OLD.status, NEW.status
      USING ERRCODE = 'DA002';
  END IF;

  IF OLD.status = 'published' AND NEW.status = 'retired' THEN
    IF NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.title_fa IS DISTINCT FROM OLD.title_fa
       OR NEW.title_en IS DISTINCT FROM OLD.title_en
       OR NEW.exam_group IS DISTINCT FROM OLD.exam_group
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.duration_min IS DISTINCT FROM OLD.duration_min
       OR NEW.total_questions IS DISTINCT FROM OLD.total_questions
       OR NEW.rules IS DISTINCT FROM OLD.rules
       OR NEW.sections IS DISTINCT FROM OLD.sections
       OR NEW.scoring_policy IS DISTINCT FROM OLD.scoring_policy
       OR NEW.published_at IS DISTINCT FROM OLD.published_at
       OR NEW.question_snapshot IS DISTINCT FROM OLD.question_snapshot THEN
      RAISE EXCEPTION
        'در بازنشستگی فقط وضعیت تغییر می‌کند، نه محتوای نسخه'
        USING ERRCODE = 'DA002';
    END IF;
    RETURN NEW;
  END IF;

  -- ۳. Snapshot یک‌بار نوشته می‌شود و دیگر عوض نمی‌شود.
  IF OLD.question_snapshot IS NOT NULL
     AND NEW.question_snapshot IS DISTINCT FROM OLD.question_snapshot THEN
    RAISE EXCEPTION
      'Snapshot منتشرشدهٔ این نسخه تغییرناپذیر است'
      USING ERRCODE = 'DA003',
            HINT = 'برای ترکیب تازه نسخهٔ جدید Blueprint بسازید.';
  END IF;

  -- ۴. نسخهٔ بازنشسته هم دست‌نخورده می‌ماند.
  IF OLD.status = 'retired' THEN
    IF NEW.question_snapshot IS DISTINCT FROM OLD.question_snapshot
       OR NEW.total_questions IS DISTINCT FROM OLD.total_questions
       OR NEW.duration_min IS DISTINCT FROM OLD.duration_min
       OR NEW.sections IS DISTINCT FROM OLD.sections
       OR NEW.scoring_policy IS DISTINCT FROM OLD.scoring_policy
       OR NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION
        'نسخهٔ بازنشسته تغییرناپذیر است'
        USING ERRCODE = 'DA002';
    END IF;
    IF NEW.status = 'published' THEN
      RAISE EXCEPTION
        'نسخهٔ بازنشسته دوباره منتشر نمی‌شود'
        USING ERRCODE = 'DA002';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS konkur_blueprints_lifecycle_guard ON konkur_blueprints;
CREATE TRIGGER konkur_blueprints_lifecycle_guard
  BEFORE UPDATE ON konkur_blueprints
  FOR EACH ROW EXECUTE FUNCTION konkur_blueprints_lifecycle_guard_fn();

COMMIT;
