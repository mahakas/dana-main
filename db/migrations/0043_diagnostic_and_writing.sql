-- DANA-DIAG-31 و DANA-WRITING-33 — ارزیابی تشخیصی کوتاه و تمرین نوشتار فارسی
-- ارزیابی تشخیصی: یک کوییز ۱۰ سؤالی از مواد آماده می‌سازد و پس از پاسخ، نمره و
-- موضوع‌های ضعیف را نگه می‌دارد تا برنامهٔ امتحان پیشنهادی (قابل ویرایش) از آن ساخته شود.
-- تمرین نوشتار: متن نوشته‌شدهٔ دانش‌آموز با rubric فارسی ارزیابی و فقط برای خود او ذخیره می‌شود.

CREATE TABLE IF NOT EXISTS diagnostic_assessments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quiz_id            uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  material_ids       uuid[] NOT NULL,
  exam_date          date,
  status             text NOT NULL DEFAULT 'in_progress'
                     CHECK (status IN ('in_progress', 'completed')),
  score              integer CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  weak_topics        jsonb NOT NULL DEFAULT '[]'::jsonb,
  suggested_plan_id  uuid REFERENCES exam_preps(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  completed_at       timestamptz,
  UNIQUE (quiz_id)
);

CREATE INDEX IF NOT EXISTS diagnostic_assessments_user_created_idx
  ON diagnostic_assessments(user_id, created_at DESC);

-- کوییز تشخیصی از مسیر کوییز استفاده می‌کند اما در سهمیهٔ روزانهٔ کوییزهای AI حساب نمی‌شود.
ALTER TABLE quizzes DROP CONSTRAINT IF EXISTS quizzes_source_check;
ALTER TABLE quizzes ADD CONSTRAINT quizzes_source_check
  CHECK (source IN ('ai', 'practice', 'diagnostic'));

CREATE TABLE IF NOT EXISTS writing_submissions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id   uuid REFERENCES materials(id) ON DELETE SET NULL,
  topic         text NOT NULL,
  text          text NOT NULL,
  word_count    integer NOT NULL DEFAULT 0 CHECK (word_count >= 0),
  score         integer NOT NULL DEFAULT 0 CHECK (score >= 0 AND score <= 100),
  feedback      text NOT NULL DEFAULT '',
  per_criterion jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS writing_submissions_user_created_idx
  ON writing_submissions(user_id, created_at DESC);

-- Rollback (فقط مستند؛ اجرا با تأیید مالک روی دیتابیس هدف):
--   DROP TABLE IF EXISTS writing_submissions;
--   ALTER TABLE quizzes DROP CONSTRAINT IF EXISTS quizzes_source_check;
--   ALTER TABLE quizzes ADD CONSTRAINT quizzes_source_check CHECK (source IN ('ai', 'practice'));
--   DROP TABLE IF EXISTS diagnostic_assessments;
