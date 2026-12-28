-- بستهٔ نسل بعدی ۳ (DANA-LOOP-34 تا DANA-REMIND-41)
-- ۱) نوع خطا در دفترچهٔ اشتباهات: بی‌دقتی، نفهمیدن مفهوم، بدخوانی صورت سؤال.
-- ۲) اشتراک اختیاری نوشته با معلم کلاس و بازبینی انسانی معلم (نمره و بازخورد جدا از ارزیابی مدل).
-- ۳) نقشهٔ پیش‌نیاز مفاهیم برای موضوع‌های یک برنامهٔ امتحان.
-- ۴) تنظیمات یادآوری درون‌برنامه‌ای ملایم (فقط با انتخاب خود کاربر).
-- ۵) پرچم تطبیقی‌بودن امتحان آزمایشی.

ALTER TABLE mistake_entries ADD COLUMN IF NOT EXISTS error_type text
  CHECK (error_type IS NULL OR error_type IN ('careless', 'concept', 'misread'));

ALTER TABLE writing_submissions ADD COLUMN IF NOT EXISTS shared_with_teacher boolean NOT NULL DEFAULT false;
ALTER TABLE writing_submissions ADD COLUMN IF NOT EXISTS teacher_feedback text;
ALTER TABLE writing_submissions ADD COLUMN IF NOT EXISTS teacher_score integer
  CHECK (teacher_score IS NULL OR (teacher_score >= 0 AND teacher_score <= 100));
ALTER TABLE writing_submissions ADD COLUMN IF NOT EXISTS teacher_reviewed_by uuid
  REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE writing_submissions ADD COLUMN IF NOT EXISTS teacher_reviewed_at timestamptz;

CREATE TABLE IF NOT EXISTS concept_links (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_prep_id        uuid NOT NULL REFERENCES exam_preps(id) ON DELETE CASCADE,
  topic_title         text NOT NULL,
  prerequisite_title  text NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, exam_prep_id, topic_title, prerequisite_title)
);

CREATE INDEX IF NOT EXISTS concept_links_user_prep_idx
  ON concept_links(user_id, exam_prep_id);

CREATE TABLE IF NOT EXISTS reminder_preferences (
  user_id      uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enabled      boolean NOT NULL DEFAULT false,
  max_per_week integer NOT NULL DEFAULT 3 CHECK (max_per_week >= 1 AND max_per_week <= 7),
  quiet_start  smallint NOT NULL DEFAULT 22 CHECK (quiet_start BETWEEN 0 AND 23),
  quiet_end    smallint NOT NULL DEFAULT 7 CHECK (quiet_end BETWEEN 0 AND 23),
  last_sent_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE mock_exams ADD COLUMN IF NOT EXISTS adaptive boolean NOT NULL DEFAULT false;

-- Rollback (فقط مستند؛ اجرا با تأیید مالک روی دیتابیس هدف):
--   ALTER TABLE mock_exams DROP COLUMN IF EXISTS adaptive;
--   DROP TABLE IF EXISTS reminder_preferences;
--   DROP TABLE IF EXISTS concept_links;
--   ALTER TABLE writing_submissions DROP COLUMN IF EXISTS teacher_reviewed_at;
--   ALTER TABLE writing_submissions DROP COLUMN IF EXISTS teacher_reviewed_by;
--   ALTER TABLE writing_submissions DROP COLUMN IF EXISTS teacher_score;
--   ALTER TABLE writing_submissions DROP COLUMN IF EXISTS teacher_feedback;
--   ALTER TABLE writing_submissions DROP COLUMN IF EXISTS shared_with_teacher;
--   ALTER TABLE mistake_entries DROP COLUMN IF EXISTS error_type;
