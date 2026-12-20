-- 0009_mock_oral_exams.sql - تکمیل فاز ۴: امتحان آزمایشی زمان‌دار و امتحان شفاهی
-- مرجع: Astra_REA/docs/04-data-model.md بند ۸ (mock_exams/mock_attempts/oral_exams)،
-- سند ۰۱ §۳.۷ (کتبی زمان‌دار با گزارش ضعف؛ شفاهی با نمره و بازخورد) و سند ۰۸ §۳.۶.
-- انطباق‌ها با بند ۸: سؤال‌های امتحان آزمایشی اینجا از برنامه کاربر ساخته می‌شوند
-- (نه آرشیو امتحان رسمی) پس داخل mock_exams.questions با کلید تصحیح سمت سرور می‌مانند؛
-- در oral_exams سؤال و وضعیت هم ذخیره می‌شود تا سرور به متن ارسالی کاربر اعتماد نکند
-- و رونویسی گفتار با STT سرور در فاز ۶ (رسانه) روی همین جدول سوار شود (audio_key).

BEGIN;

CREATE TABLE mock_exams (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_prep_id uuid REFERENCES exam_preps(id) ON DELETE SET NULL,
  title        text NOT NULL,
  exam_slug    text NOT NULL,
  duration_min int NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 5 AND 300),
  status       text NOT NULL DEFAULT 'in_progress'
               CHECK (status IN ('in_progress', 'submitted', 'graded')),
  -- سؤال‌ها با کلید تصحیح؛ هرگز خام به کاربر برگردانده نمی‌شود (فقط نمای بدون کلید).
  questions    jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz
);
CREATE INDEX mock_exams_user_created_idx ON mock_exams(user_id, created_at DESC);

CREATE TABLE mock_attempts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mock_exam_id uuid NOT NULL REFERENCES mock_exams(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  score        int CHECK (score BETWEEN 0 AND 100),
  -- گزارش ضعف: نمره کل، بخش‌های موضوعی، ضعیف‌ترین موضوع‌ها و توضیح هر سؤال.
  report       jsonb,
  answers      jsonb NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX mock_attempts_exam_idx ON mock_attempts(mock_exam_id, started_at DESC);

CREATE TABLE oral_exams (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id   uuid REFERENCES exam_topics(id) ON DELETE SET NULL,
  question   text NOT NULL,
  rubric     text,
  status     text NOT NULL DEFAULT 'awaiting_answer'
             CHECK (status IN ('awaiting_answer', 'graded', 'failed')),
  audio_key  text,
  transcript text,
  score      int CHECK (score BETWEEN 0 AND 100),
  feedback   jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oral_exams_user_created_idx ON oral_exams(user_id, created_at DESC);

COMMIT;
