-- DANA-MISTAKE-23 — دفترچهٔ اشتباهات و تمرین هدفمند
-- هر پاسخ غلطِ عینیِ کوییز (تک‌گزینه‌ای، چندگزینه‌ای، جواب کوتاه) یک ردیف در
-- mistake_entries می‌سازد یا شمارندهٔ خطای همان سؤال را زیاد می‌کند. پاسخ درست در
-- تمرین هدفمند «زنجیرهٔ درست» را جلو می‌برد و پس از رسیدن به سقف تنظیم ادمین،
-- اشتباه «حل‌شده» می‌شود. داده‌ها فقط متعلق به همان کاربر است.

CREATE TABLE IF NOT EXISTS mistake_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quiz_id         uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  question_id     uuid NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
  topic_id        uuid,
  question_type   text NOT NULL DEFAULT 'single'
                  CHECK (question_type IN ('single', 'multi', 'short')),
  prompt          text NOT NULL,
  options         jsonb,
  answer          jsonb NOT NULL,
  explanation     text,
  wrong_count     int NOT NULL DEFAULT 1 CHECK (wrong_count > 0),
  correct_streak  int NOT NULL DEFAULT 0 CHECK (correct_streak >= 0),
  resolved_at     timestamptz,
  last_wrong_at   timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS mistake_entries_user_open_idx
  ON mistake_entries(user_id, last_wrong_at DESC)
  WHERE resolved_at IS NULL;

CREATE INDEX IF NOT EXISTS mistake_entries_user_topic_idx
  ON mistake_entries(user_id, topic_id);

-- منبع کوییز: 'ai' کوییز تولیدشده با مدل (مصرف سهمیهٔ روزانه) و 'practice' تمرین
-- هدفمند اشتباهات (بدون مدل و بدون مصرف سهمیه).
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'ai';
ALTER TABLE quizzes DROP CONSTRAINT IF EXISTS quizzes_source_check;
ALTER TABLE quizzes ADD CONSTRAINT quizzes_source_check CHECK (source IN ('ai', 'practice'));

-- ارجاع سؤال کپی‌شده در کوییز تمرین به سؤال اصلی؛ برای به‌روزرسانی اشتباه اصلی.
ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS source_question_id uuid
  REFERENCES quiz_questions(id) ON DELETE SET NULL;

-- Rollback (فقط مستند؛ اجرا با تأیید مالک روی دیتابیس هدف):
--   ALTER TABLE quiz_questions DROP COLUMN IF EXISTS source_question_id;
--   ALTER TABLE quizzes DROP CONSTRAINT IF EXISTS quizzes_source_check;
--   ALTER TABLE quizzes DROP COLUMN IF EXISTS source;
--   DROP TABLE IF EXISTS mistake_entries;
