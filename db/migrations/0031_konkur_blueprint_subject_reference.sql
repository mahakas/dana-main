-- 0031_konkur_blueprint_subject_reference.sql — WP-KONKUR-SUBJECT-REFERENCE-FIX (اصلاح مرجع، غیرمخرب)
--
-- یافتهٔ ممیزی:
--   * `konkur_blueprint_items.subject_id` از نوع text است و FK آن به
--     `konkur_subjects(id)` (همچنین text) اشاره می‌کرد.
--   * اما تمام کد انتخاب سؤال در `apps/api/src/modules/konkur.ts` مقدار این ستون را
--     به‌عنوان **slug** درس می‌خواند: `WHERE s.slug = $1` روی جدول `subjects`.
--   * `subjects.slug` یکتا و NOT NULL است، پس می‌تواند مرجع FK باشد.
--   * `konkur_subjects` هیچ مسیر درج در مخزن ندارد و مرجع سؤال نیست.
--
-- نتیجه: مرجع اصلی `subjects(slug)` می‌شود. نوع ستون (text) عوض نمی‌شود، پس هیچ
-- تبدیل یا حدس داده لازم نیست و مسیر سازگاری موجود دست‌نخورده می‌ماند.
--
-- ایمنی داده: پیش از حذف FK قدیمی بررسی می‌شود که هیچ ردیفی به یک درس
-- ناشناخته در `subjects` اشاره نکند؛ در غیر این صورت مهاجرت متوقف می‌شود و
-- هیچ ردیفی حذف یا بازنویسی نمی‌گردد.
--
-- Rollback:
--   BEGIN;
--   ALTER TABLE konkur_blueprint_items DROP CONSTRAINT IF EXISTS konkur_blueprint_items_subject_slug_fkey;
--   ALTER TABLE konkur_blueprint_items
--     ADD CONSTRAINT konkur_blueprint_items_subject_id_fkey
--     FOREIGN KEY (subject_id) REFERENCES konkur_subjects(id) ON DELETE RESTRICT;
--   COMMIT;

BEGIN;

-- ۱. هیچ ردیف غیرقابل‌نگاشت نباید وجود داشته باشد.
DO $$
DECLARE
  orphan_count bigint;
BEGIN
  SELECT count(*) INTO orphan_count
  FROM konkur_blueprint_items i
  WHERE NOT EXISTS (SELECT 1 FROM subjects s WHERE s.slug = i.subject_id);

  IF orphan_count > 0 THEN
    RAISE EXCEPTION
      'مهاجرت ۰۰۳۱ متوقف شد: % قلم ترکیب به درسی اشاره می‌کند که در subjects نیست.', orphan_count;
  END IF;
END $$;

-- ۲. حذف FK قدیمی که مرجع اشتباه داشت.
ALTER TABLE konkur_blueprint_items
  DROP CONSTRAINT IF EXISTS konkur_blueprint_items_subject_id_fkey;

-- ۳. مرجع درست: slug درس از جدول رسمی subjects.
ALTER TABLE konkur_blueprint_items
  ADD CONSTRAINT konkur_blueprint_items_subject_slug_fkey
  FOREIGN KEY (subject_id) REFERENCES subjects(slug) ON DELETE RESTRICT;

-- ۴. ایندکس کمکی برای یافتن اقلام بر اساس درس.
CREATE INDEX IF NOT EXISTS konkur_blueprint_items_subject_idx
  ON konkur_blueprint_items(subject_id);

COMMIT;
