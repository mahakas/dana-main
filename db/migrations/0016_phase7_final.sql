-- 0016_phase7_final.sql - تکمیل نهایی فاز ۷ (خانواده، معلم و گیمیفیکیشن)
-- مرجع: سند ۰۱ §۳٫۱۰ (اعلان هفتگی والد)، §۳٫۱۱ (تولید برگه تمرین/آزمون معلم)
-- و سند ۰۲ §۶٫۷/§۶٫۸ (تنظیم اعلان هفتگی، آزمون همراه طرح درس).
--
-- quiz در teacher_lessons سؤال‌های چندگزینه‌ای تولیدشده کنار طرح درس و برگه
-- تمرین را نگه می‌دارد (سند ۰۱ §۳٫۱۱: «تولید برگه تمرین/آزمون») و topic
-- موضوع درس را برای پرامپت و خروجی PDF/DOCX ثبت می‌کند.
-- weekly_digest_enabled انتخاب والد برای هر لینک فرزند است؛ last_digest_at
-- زمان آخرین ارسال خلاصه را نگه می‌دارد تا کارگر پس‌زمینه با UPDATE شرطی و
-- RETURNING (سند PostgreSQL: فقط ردیف‌های به‌روزشده برمی‌گردند) هر لینک را
-- حداکثر یک بار در هر بازه ارسال کند.

BEGIN;

ALTER TABLE teacher_lessons ADD COLUMN IF NOT EXISTS topic text;
ALTER TABLE teacher_lessons ADD COLUMN IF NOT EXISTS quiz jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE parent_links
  ADD COLUMN IF NOT EXISTS weekly_digest_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_digest_at timestamptz;

CREATE INDEX IF NOT EXISTS parent_links_weekly_digest_due_idx
  ON parent_links (last_digest_at)
  WHERE status = 'active' AND weekly_digest_enabled = true;

COMMIT;
