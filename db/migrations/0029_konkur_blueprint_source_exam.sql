-- 0029_konkur_blueprint_source_exam.sql — DANA-KONKUR-18 اصلاح منبع سؤال (افزایشی، غیرمخرب)
--
-- ریشه‌یابی (docs/DANA_RCA_OFFICIAL_QUESTION_SUBJECT.md): مرجع معتبر اتصال سؤال در
-- بانک رسمی، `official_exam_questions.exam_id` است و ستون `subject_id` هیچ‌گاه پر
-- نمی‌شود. بنابراین هر قلم ترکیب آزمون کنکور باید بتواند آزمون رسمی منبع را اعلام کند.
--
-- افزودنی‌ها:
--   1. ستون اختیاری `official_exam_id` روی `konkur_blueprint_items` با FK به
--      `official_exams`. مقدار NULL یعنی مسیر قدیمی (انتخاب بر اساس slug درس) معتبر است،
--      پس هیچ ردیف موجودی تغییر نمی‌کند و مهاجرت روی دادهٔ فعلی بی‌اثر است.
--   2. ایندکس کمکی برای یافتن اقلام یک آزمون رسمی.
--
-- بازگشت: DROP INDEX + DROP COLUMN در سند rollback ثبت شده است.
-- هیچ داده‌ای حذف یا بازنویسی نمی‌شود. مبلغ/راز/پرچم RBAC در این مهاجرت نیست.

BEGIN;

ALTER TABLE konkur_blueprint_items
  ADD COLUMN IF NOT EXISTS official_exam_id uuid
  REFERENCES official_exams(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS konkur_blueprint_items_exam_idx
  ON konkur_blueprint_items(official_exam_id)
  WHERE official_exam_id IS NOT NULL;

COMMIT;
