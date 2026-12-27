-- 0034_konkur_blueprint_lifecycle_hardening.sql
-- WP-KONKUR-LIFECYCLE-HARDENING-0034: سخت‌کردن محافظ چرخهٔ عمر Blueprint
--
-- مسئله (یافتهٔ ممیزی DANA-KONKUR-18):
--   محافظ ۰۰۳۳ فقط مسیرهای «published → draft» و «بازنویسی Snapshot» را می‌بست.
--   سه شکاف واقعی با SQL مستقیم تأیید شد:
--     ۱. ویرایش متادیتای ردیف `published` (مثلاً title_fa) بدون خطا پذیرفته می‌شد.
--     ۲. حذف ردیف `published`/`retired` (بدون Attempt) بدون خطا پذیرفته می‌شد.
--     ۳. ثبت «Snapshot نخست» از NULL به مقدار برای هر ردیفی باز بود، نه فقط
--        مسیر Backfill کنترل‌شده (D-024).
--   همچنین گذار مستقیم `draft → published` بدون Snapshot معتبر و `draft → retired`
--   در سطح دیتابیس باز بود.
--
-- راهکار (جایگزینی تابع Trigger موجود، بدون حذف/غیرفعال‌سازی محافظ):
--   * UPDATE روی ردیف `published`:
--       - تنها تغییر مجاز، انتقال به `retired` است و آن هم فقط ستون‌های
--         status/retired_at/updated_at (retired_at باید مقدار بگیرد).
--       - هر ستون دیگری قفل است (DA002).
--       - Snapshot غیر NULL هرگز عوض نمی‌شود (DA003).
--       - ثبت Snapshot نخست (NULL → مقدار) فقط وقتی مجاز است که پرچم نشست
--         `dana.konkur_backfill` برابر `on` باشد (مسیر Backfill کنترل‌شده) و
--         سند ساختار معتبر داشته باشد (JSON object، schema_version=1،
--         blueprint_id برابر همان ردیف)؛ در غیر این صورت DA003.
--   * UPDATE روی ردیف `retired`: هیچ ستونی تغییر نمی‌کند (DA002).
--   * UPDATE روی ردیف `draft`:
--       - گذار به `published` فقط با Snapshot معتبر و published_at غیر NULL (DA002).
--       - گذار به `retired` ممنوع (DA002)؛ بازنشستگی فقط از `published`.
--   * DELETE روی ردیف `published`/`retired` ممنوع (DA002)؛ DELETE پیش‌نویس مجاز است.
--   * INSERT عمداً بدون محافظ است: تنها راه مانده برای بازسازی/مهاجرت ردیف‌های
--     میراثی «منتشرشده بدون Snapshot» است و دقیقاً همان وضعیتی را می‌سازد که
--     مسیر Backfill کنترل‌شده برای ترمیمش وجود دارد. API هرگز چنین ردیفی نمی‌سازد
--     (Create همیشه draft است) و شروع آزمون برای آن ۴۰۹ SNAPSHOT_MISSING می‌دهد.
--
-- چرا پرچم نشست (GUC) و نه API تنها:
--   API به‌تنهایی کافی نیست چون SQL مستقیم هم باید تحت همان قانون باشد. پرچم
--   `dana.konkur_backfill` فقط در تراکنش Backfill (set_config(..., true)) روشن
--   می‌شود، پس هر UPDATE معمولی ــ از هر مسیری ــ بدون آن رد می‌شود. این پرچم
--   جایگزین کنترل دسترسی نمی‌شود؛ کنترل دسترسی همان نقش ادمین با مجوز
--   content.publish و دلیل اجباری است که در Audit ثبت می‌شود.
--
-- داده‌های موجود: این مهاجرت هیچ ردیفی را تغییر نمی‌دهد.
--
-- Rollback:
--   تابع و Trigger را به بدنهٔ ۰۰۳۳ برگردانید (بدون DROP، تا محافظ هیچ لحظه‌ای
--   خالی نماند):
--   CREATE OR REPLACE FUNCTION konkur_blueprints_lifecycle_guard_fn() ... بدنهٔ 0033 ...
--   (رجوع به db/migrations/0033_konkur_blueprint_lifecycle_immutability.sql)

BEGIN;

CREATE OR REPLACE FUNCTION konkur_blueprints_lifecycle_guard_fn()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  backfill_on boolean := coalesce(current_setting('dana.konkur_backfill', true), '') = 'on';
  snapshot_valid boolean;
BEGIN
  -- ۰. حذف نسخهٔ منتشرشده یا بازنشسته ممنوع؛ پیش‌نویس مجاز است.
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('published', 'retired') THEN
      RAISE EXCEPTION
        'حذف نسخهٔ % مجاز نیست', OLD.status
        USING ERRCODE = 'DA002',
              HINT = 'نسخهٔ منتشرشده یا بازنشسته حذف نمی‌شود؛ برای کنارگذاشتن آن را بازنشسته نگه دارید.';
    END IF;
    RETURN OLD;
  END IF;

  snapshot_valid := NEW.question_snapshot IS NOT NULL
    AND jsonb_typeof(NEW.question_snapshot) = 'object'
    AND NEW.question_snapshot->>'schema_version' = '1'
    AND NEW.question_snapshot->>'blueprint_id' = NEW.id::text;

  -- ۱. نسخهٔ منتشرشده.
  IF OLD.status = 'published' THEN
    -- ۱.۱ انتقال به بازنشستگی: فقط وضعیت و retired_at و updated_at.
    IF NEW.status = 'retired' THEN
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
         OR NEW.question_snapshot IS DISTINCT FROM OLD.question_snapshot
         OR NEW.created_by IS DISTINCT FROM OLD.created_by
         OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION
          'در بازنشستگی فقط وضعیت و retired_at تغییر می‌کند، نه محتوای نسخه'
          USING ERRCODE = 'DA002';
      END IF;
      IF NEW.retired_at IS NULL THEN
        RAISE EXCEPTION
          'retired_at در بازنشستگی باید مقدار بگیرد'
          USING ERRCODE = 'DA002';
      END IF;
      RETURN NEW;
    END IF;

    -- ۱.۲ هر وضعیت دیگری جز published/retired ممنوع است.
    IF NEW.status <> 'published' THEN
      RAISE EXCEPTION
        'انتقال وضعیت از % به % مجاز نیست', OLD.status, NEW.status
        USING ERRCODE = 'DA002',
              HINT = 'برای تغییر ترکیب آزمون نسخهٔ تازه بسازید.';
    END IF;

    -- ۱.۳ در وضعیت منتشرشده هیچ ستونی جز updated_at و Snapshot نخست تغییر نمی‌کند.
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
       OR NEW.retired_at IS DISTINCT FROM OLD.retired_at
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION
        'نسخهٔ منتشرشده تغییرناپذیر است؛ فقط وضعیت آن می‌تواند بازنشسته شود'
        USING ERRCODE = 'DA002',
              HINT = 'برای تغییر ترکیب آزمون نسخهٔ تازه بسازید.';
    END IF;

    -- ۱.۴ Snapshot: یک‌بار نوشته می‌شود و دیگر عوض نمی‌شود.
    IF NEW.question_snapshot IS DISTINCT FROM OLD.question_snapshot THEN
      IF OLD.question_snapshot IS NOT NULL THEN
        RAISE EXCEPTION
          'Snapshot منتشرشدهٔ این نسخه تغییرناپذیر است'
          USING ERRCODE = 'DA003',
                HINT = 'برای ترکیب تازه نسخهٔ جدید Blueprint بسازید.';
      END IF;
      IF NOT backfill_on THEN
        RAISE EXCEPTION
          'ثبت Snapshot نخست برای نسخهٔ منتشرشده فقط از مسیر Backfill کنترل‌شده مجاز است'
          USING ERRCODE = 'DA003',
                HINT = 'این نسخه Snapshot ندارد؛ آن را از مسیر Backfill دارای Audit ترمیم کنید.';
      END IF;
      IF NOT snapshot_valid THEN
        RAISE EXCEPTION
          'Snapshot نخست نامعتبر است: سند باید schema_version=1 و blueprint_id همین ردیف را داشته باشد'
          USING ERRCODE = 'DA003';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- ۲. نسخهٔ بازنشسته کاملاً دست‌نخورده می‌ماند (حتی دوباره‌انتشار ممنوع).
  IF OLD.status = 'retired' THEN
    IF NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION
        'نسخهٔ بازنشسته تغییرناپذیر است و دوباره منتشر نمی‌شود'
        USING ERRCODE = 'DA002';
    END IF;
    RETURN NEW;
  END IF;

  -- ۳. نسخهٔ پیش‌نویس: گذار وضعیت فقط طبق ماشین حالت مجاز است.
  IF OLD.status = 'draft' THEN
    IF NEW.status = 'published' THEN
      IF NEW.status <> OLD.status AND NOT snapshot_valid THEN
        RAISE EXCEPTION
          'انتشار بدون Snapshot معتبر مجاز نیست'
          USING ERRCODE = 'DA002',
                HINT = 'انتشار باید از مسیر اتمیک با ساخت Snapshot انجام شود.';
      END IF;
      IF NEW.published_at IS NULL THEN
        RAISE EXCEPTION
          'انتشار بدون published_at مجاز نیست'
          USING ERRCODE = 'DA002';
      END IF;
    ELSIF NEW.status = 'retired' THEN
      RAISE EXCEPTION
        'بازنشستگی فقط از وضعیت منتشرشده مجاز است'
        USING ERRCODE = 'DA002';
    END IF;
    RETURN NEW;
  END IF;

  -- ۴. هر وضعیت ناشناخته‌ای نباید از اینجا عبور کند.
  IF NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION
      'وضعیت % پشتیبانی نمی‌شود', OLD.status
      USING ERRCODE = 'DA002';
  END IF;
  RETURN NEW;
END;
$$;

-- Trigger موجود دوباره ساخته می‌شود تا هم برای UPDATE و هم DELETE فعال باشد.
DROP TRIGGER IF EXISTS konkur_blueprints_lifecycle_guard ON konkur_blueprints;
CREATE TRIGGER konkur_blueprints_lifecycle_guard
  BEFORE UPDATE OR DELETE ON konkur_blueprints
  FOR EACH ROW EXECUTE FUNCTION konkur_blueprints_lifecycle_guard_fn();

COMMIT;
