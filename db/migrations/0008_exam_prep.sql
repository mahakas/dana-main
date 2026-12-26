-- 0008_exam_prep.sql - فاز ۴: Exam Prep، موضوع‌ها/mastery، و فلش‌کارت SM-2
-- مرجع: Astra_REA/docs/04-data-model.md بند ۶ و ۷، docs/13-roadmap.md فاز ۴.
-- روی دیتابیس موجود (۰۰۰۱ تا ۰۰۰۷ اجرا شده) اجرا می‌شود؛ جداول quizzes و
-- chat_threads از قبل ستون topic_id/exam_prep_id بدون FK دارند و اینجا وصل می‌شوند.

BEGIN;

CREATE TABLE exam_preps (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL,
  subject_id  uuid REFERENCES subjects(id) ON DELETE SET NULL,
  exam_date   date NOT NULL,
  share_token text UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE INDEX exam_preps_user_created_idx ON exam_preps(user_id, created_at DESC);

CREATE TABLE exam_topics (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_prep_id  uuid NOT NULL REFERENCES exam_preps(id) ON DELETE CASCADE,
  title         text NOT NULL,
  summary       text,
  weight        int NOT NULL DEFAULT 3 CHECK (weight BETWEEN 1 AND 5),
  est_minutes   int NOT NULL DEFAULT 30 CHECK (est_minutes BETWEEN 1 AND 600),
  order_idx     int NOT NULL,
  mastery       mastery_level NOT NULL DEFAULT 'new',
  mastery_score int NOT NULL DEFAULT 0 CHECK (mastery_score BETWEEN 0 AND 100),
  study_date    date
);
CREATE INDEX exam_topics_prep_order_idx ON exam_topics(exam_prep_id, order_idx);

CREATE TABLE exam_materials (
  exam_prep_id uuid NOT NULL REFERENCES exam_preps(id) ON DELETE CASCADE,
  material_id  uuid NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  PRIMARY KEY (exam_prep_id, material_id)
);

CREATE TABLE flashcards (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id      uuid REFERENCES exam_topics(id) ON DELETE SET NULL,
  front         text NOT NULL,
  back          text NOT NULL,
  ease          real NOT NULL DEFAULT 2.5,
  interval_days int NOT NULL DEFAULT 0,
  due_at        timestamptz NOT NULL DEFAULT now(),
  reps          int NOT NULL DEFAULT 0,
  lapses        int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX flashcards_user_due_idx ON flashcards(user_id, due_at);

-- اتصال‌های قبلی بدون FK: شناسه‌های ناموجود احتمالی خنثی و بعد FK گذاشته می‌شود.
UPDATE quizzes SET topic_id = NULL
 WHERE topic_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM exam_topics t WHERE t.id = quizzes.topic_id);
ALTER TABLE quizzes
  ADD CONSTRAINT quizzes_topic_id_fk
  FOREIGN KEY (topic_id) REFERENCES exam_topics(id) ON DELETE SET NULL;

UPDATE chat_threads SET exam_prep_id = NULL
 WHERE exam_prep_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM exam_preps p WHERE p.id = chat_threads.exam_prep_id);
ALTER TABLE chat_threads
  ADD CONSTRAINT chat_threads_exam_prep_id_fk
  FOREIGN KEY (exam_prep_id) REFERENCES exam_preps(id) ON DELETE SET NULL;

-- دشواری هر سؤال (سند ۰۸ §۳.۴: difficulty ۱ تا ۵)؛ سؤال‌های قدیمی پیش‌فرض ۳.
ALTER TABLE quiz_questions
  ADD COLUMN difficulty int NOT NULL DEFAULT 3 CHECK (difficulty BETWEEN 1 AND 5);

COMMIT;
