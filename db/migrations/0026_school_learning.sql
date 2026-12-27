-- 0026_school_learning.sql — DANA School learning platform (additive, non-destructive)
-- Purpose: integrated School profile, versioned/shared textbook catalog, book-scoped RAG,
-- evidence-based mastery, adaptive study plan and strict general/school chat separation.
-- Money columns are untouched. RBAC enforcement flags are untouched (still OFF).
-- Historical rows are preserved: profile changes are captured by an append-only history
-- trigger; removing a selected book is a soft removal; plan runs/tasks are versioned.

BEGIN;

-- ===== Academic/profile fields on users (current projection; history is append-only) =====
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS province text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS school_name text,
  ADD COLUMN IF NOT EXISTS education_period text,
  ADD COLUMN IF NOT EXISTS study_branch text,
  ADD COLUMN IF NOT EXISTS study_field text,
  ADD COLUMN IF NOT EXISTS teaching_style text NOT NULL DEFAULT 'simple',
  ADD COLUMN IF NOT EXISTS academic_profile_completed_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_teaching_style_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_teaching_style_check
      CHECK (teaching_style IN ('simple', 'complete', 'concise', 'example', 'socratic'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_education_period_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_education_period_check
      CHECK (education_period IS NULL OR education_period IN ('primary', 'lower_secondary', 'upper_secondary'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_academic_grade_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_academic_grade_check
      CHECK (grade_level IS NULL OR grade_level IN ('1','2','3','4','5','6','7','8','9','10','11','12','uni'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS learner_academic_history (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  previous_province  text,
  new_province       text,
  previous_city      text,
  new_city           text,
  previous_school_name text,
  new_school_name    text,
  previous_education_period text,
  new_education_period text,
  previous_grade_level text,
  new_grade_level    text,
  previous_study_branch text,
  new_study_branch   text,
  previous_study_field text,
  new_study_field    text,
  previous_teaching_style text,
  new_teaching_style text,
  changed_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS learner_academic_history_user_idx
  ON learner_academic_history(user_id, changed_at DESC);

CREATE OR REPLACE FUNCTION record_learner_academic_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.province, NEW.city, NEW.school_name, NEW.education_period, NEW.grade_level,
         NEW.study_branch, NEW.study_field, NEW.teaching_style)
     IS DISTINCT FROM
     ROW(OLD.province, OLD.city, OLD.school_name, OLD.education_period, OLD.grade_level,
         OLD.study_branch, OLD.study_field, OLD.teaching_style) THEN
    INSERT INTO learner_academic_history (
      user_id, previous_province, new_province, previous_city, new_city,
      previous_school_name, new_school_name, previous_education_period, new_education_period,
      previous_grade_level, new_grade_level, previous_study_branch, new_study_branch,
      previous_study_field, new_study_field, previous_teaching_style, new_teaching_style
    ) VALUES (
      NEW.id, OLD.province, NEW.province, OLD.city, NEW.city,
      OLD.school_name, NEW.school_name, OLD.education_period, NEW.education_period,
      OLD.grade_level, NEW.grade_level, OLD.study_branch, NEW.study_branch,
      OLD.study_field, NEW.study_field, OLD.teaching_style, NEW.teaching_style
    );
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS users_learner_academic_history_trg ON users;
CREATE TRIGGER users_learner_academic_history_trg
  AFTER UPDATE OF province, city, school_name, education_period, grade_level, study_branch, study_field, teaching_style
  ON users FOR EACH ROW EXECUTE FUNCTION record_learner_academic_history();

-- ===== Shared central textbook/resource catalog =====
CREATE TABLE IF NOT EXISTS school_books (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              text UNIQUE NOT NULL,
  title             text NOT NULL,
  author            text,
  publisher         text,
  subject           text NOT NULL DEFAULT '',
  kind              text NOT NULL DEFAULT 'supplementary'
                    CHECK (kind IN ('official', 'supplementary', 'handout', 'other')),
  education_period  text NOT NULL DEFAULT 'upper_secondary'
                    CHECK (education_period IN ('primary', 'lower_secondary', 'upper_secondary')),
  grade_level       text NOT NULL DEFAULT '10' CHECK (grade_level IN ('1','2','3','4','5','6','7','8','9','10','11','12')),
  study_branch      text,
  study_field       text,
  edition           text NOT NULL DEFAULT '1',
  version           int NOT NULL DEFAULT 1,
  source_label      text NOT NULL DEFAULT '',
  source_url        text,
  license_note      text NOT NULL DEFAULT '',
  description       text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  published_at      timestamptz,
  archived_at       timestamptz
);
CREATE INDEX IF NOT EXISTS school_books_status_idx ON school_books(status, grade_level, subject);
CREATE INDEX IF NOT EXISTS school_books_title_trgm_idx ON school_books USING gin (title gin_trgm_ops);

CREATE TABLE IF NOT EXISTS school_book_chapters (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id     uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  title       text NOT NULL,
  order_index int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE INDEX IF NOT EXISTS school_book_chapters_book_idx ON school_book_chapters(book_id, order_index);

CREATE TABLE IF NOT EXISTS school_book_lessons (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id     uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  chapter_id  uuid NOT NULL REFERENCES school_book_chapters(id) ON DELETE CASCADE,
  title       text NOT NULL,
  order_index int NOT NULL DEFAULT 0,
  content     text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE INDEX IF NOT EXISTS school_book_lessons_book_idx ON school_book_lessons(book_id, chapter_id, order_index);

-- Scoped RAG store for shared books; intentionally not owned by a student user_id.
CREATE TABLE IF NOT EXISTS school_book_chunks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id         uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  edition         text NOT NULL,
  chapter_id      uuid NOT NULL REFERENCES school_book_chapters(id) ON DELETE CASCADE,
  lesson_id       uuid NOT NULL REFERENCES school_book_lessons(id) ON DELETE CASCADE,
  page            int,
  idx             int NOT NULL,
  content         text NOT NULL,
  embedding       vector(1024),
  embedding_model text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS school_book_chunks_scope_idx
  ON school_book_chunks(book_id, edition, chapter_id, lesson_id, idx);
CREATE INDEX IF NOT EXISTS school_book_chunks_embedding_idx
  ON school_book_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
CREATE INDEX IF NOT EXISTS school_book_chunks_search_idx
  ON school_book_chunks USING gin (to_tsvector('simple', content));

CREATE TABLE IF NOT EXISTS learner_school_books (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id     uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  selected_at timestamptz NOT NULL DEFAULT now(),
  removed_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS learner_school_books_active_uq
  ON learner_school_books(user_id, book_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS learner_school_books_user_idx
  ON learner_school_books(user_id, selected_at DESC);

-- ===== Chat separation and book binding (additive on existing chat tables) =====
ALTER TABLE chat_threads
  ADD COLUMN IF NOT EXISTS context text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS school_book_id uuid REFERENCES school_books(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS school_chapter_id uuid REFERENCES school_book_chapters(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS school_lesson_id uuid REFERENCES school_book_lessons(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS school_edition text,
  ADD COLUMN IF NOT EXISTS teaching_style text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_threads_context_check') THEN
    ALTER TABLE chat_threads ADD CONSTRAINT chat_threads_context_check
      CHECK (context IN ('general', 'school'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_threads_teaching_style_check') THEN
    ALTER TABLE chat_threads ADD CONSTRAINT chat_threads_teaching_style_check
      CHECK (teaching_style IS NULL OR teaching_style IN ('simple', 'complete', 'concise', 'example', 'socratic'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS chat_threads_context_idx ON chat_threads(user_id, context, updated_at DESC);

-- Existing quiz infrastructure reused for school-book scoped assessments.
ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS context text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS school_book_id uuid REFERENCES school_books(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS school_chapter_id uuid REFERENCES school_book_chapters(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS school_lesson_id uuid REFERENCES school_book_lessons(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS school_edition text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quizzes_context_check') THEN
    ALTER TABLE quizzes ADD CONSTRAINT quizzes_context_check CHECK (context IN ('general', 'school'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS quizzes_school_scope_idx ON quizzes(user_id, school_book_id, school_lesson_id, created_at DESC);

-- ===== Learning evidence (append-only) and derived mastery projection =====
CREATE TABLE IF NOT EXISTS learning_evidence_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type      text NOT NULL,
  source_type     text NOT NULL,
  source_id       text NOT NULL,
  book_id         uuid REFERENCES school_books(id) ON DELETE SET NULL,
  chapter_id      uuid REFERENCES school_book_chapters(id) ON DELETE SET NULL,
  lesson_id       uuid REFERENCES school_book_lessons(id) ON DELETE SET NULL,
  score           numeric(7,2),
  max_score       numeric(7,2),
  confidence      numeric(5,4) NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  actor_type      text NOT NULL DEFAULT 'system' CHECK (actor_type IN ('student', 'ai', 'teacher', 'system', 'parent')),
  evidence_class  text NOT NULL DEFAULT 'objective_performance'
                  CHECK (evidence_class IN ('objective_performance', 'teacher_assessment', 'retrieval_practice', 'explanation', 'self_report')),
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (user_id, source_type, source_id, event_type)
);
CREATE INDEX IF NOT EXISTS learning_evidence_user_book_idx
  ON learning_evidence_events(user_id, book_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS learning_evidence_lesson_idx
  ON learning_evidence_events(user_id, lesson_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS school_mastery (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id           uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  scope_type        text NOT NULL CHECK (scope_type IN ('book', 'chapter', 'lesson')),
  scope_id          uuid NOT NULL,
  mastery_estimate  numeric(5,4) NOT NULL DEFAULT 0 CHECK (mastery_estimate >= 0 AND mastery_estimate <= 1),
  confidence        numeric(5,4) NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
  evidence_count    int NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'no_evidence'
                    CHECK (status IN ('no_evidence', 'insufficient', 'weak', 'developing', 'secure')),
  algorithm_version text NOT NULL DEFAULT 'evidence-v1',
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, scope_type, scope_id)
);
CREATE INDEX IF NOT EXISTS school_mastery_user_book_idx ON school_mastery(user_id, book_id, scope_type);

-- ===== Lesson progress / spaced review state =====
CREATE TABLE IF NOT EXISTS learner_lesson_progress (
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id        uuid NOT NULL REFERENCES school_book_lessons(id) ON DELETE CASCADE,
  book_id          uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  chapter_id       uuid NOT NULL REFERENCES school_book_chapters(id) ON DELETE CASCADE,
  last_studied_at  timestamptz,
  next_review_at   timestamptz,
  stability        double precision NOT NULL DEFAULT 0,
  difficulty       double precision NOT NULL DEFAULT 5,
  reps             int NOT NULL DEFAULT 0,
  lapses           int NOT NULL DEFAULT 0,
  interval_days    int NOT NULL DEFAULT 0,
  last_score       numeric(5,2),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);
CREATE INDEX IF NOT EXISTS learner_lesson_progress_review_idx
  ON learner_lesson_progress(user_id, next_review_at);

-- ===== Adaptive plan (versioned runs; missed days are rescheduled, not accumulated) =====
CREATE TABLE IF NOT EXISTS learner_study_preferences (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  daily_minutes  int NOT NULL DEFAULT 45 CHECK (daily_minutes BETWEEN 15 AND 480),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS school_calendar_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('exam', 'deadline', 'homework')),
  title             text NOT NULL,
  due_at            timestamptz NOT NULL,
  book_id           uuid REFERENCES school_books(id) ON DELETE SET NULL,
  chapter_id        uuid REFERENCES school_book_chapters(id) ON DELETE SET NULL,
  lesson_id         uuid REFERENCES school_book_lessons(id) ON DELETE SET NULL,
  estimated_minutes int NOT NULL DEFAULT 30 CHECK (estimated_minutes BETWEEN 5 AND 600),
  status            text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'cancelled')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
CREATE INDEX IF NOT EXISTS school_calendar_user_due_idx ON school_calendar_items(user_id, due_at) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS school_plan_runs (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  algorithm_version       text NOT NULL DEFAULT 'school-planner-v1',
  horizon_start           date NOT NULL,
  horizon_end             date NOT NULL,
  daily_capacity_minutes  int NOT NULL,
  input_summary           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS school_plan_runs_user_idx ON school_plan_runs(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS school_plan_items (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id                uuid NOT NULL REFERENCES school_plan_runs(id) ON DELETE CASCADE,
  user_id               uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_date             date NOT NULL,
  book_id               uuid REFERENCES school_books(id) ON DELETE SET NULL,
  chapter_id            uuid REFERENCES school_book_chapters(id) ON DELETE SET NULL,
  lesson_id             uuid REFERENCES school_book_lessons(id) ON DELETE SET NULL,
  task_type             text NOT NULL CHECK (task_type IN ('review', 'practice', 'learn', 'exam_prep', 'homework')),
  title                 text NOT NULL,
  estimated_minutes     int NOT NULL CHECK (estimated_minutes > 0),
  reason_codes          text[] NOT NULL DEFAULT '{}',
  status                text NOT NULL DEFAULT 'planned'
                        CHECK (status IN ('planned', 'done', 'missed', 'skipped', 'superseded')),
  completed_at          timestamptz,
  source_calendar_item_id uuid REFERENCES school_calendar_items(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS school_plan_items_user_date_idx ON school_plan_items(user_id, plan_date, status);

-- Append-only content version snapshots for review/rollback evidence.
CREATE TABLE IF NOT EXISTS school_book_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id     uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  version     int NOT NULL,
  snapshot    jsonb NOT NULL,
  reason      text NOT NULL,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (book_id, version)
);
CREATE INDEX IF NOT EXISTS school_book_versions_book_idx ON school_book_versions(book_id, version DESC);

-- ===== Admin governance permissions for School domain =====
ALTER TABLE admin_permission_catalog DROP CONSTRAINT IF EXISTS admin_permission_catalog_domain_check;
ALTER TABLE admin_permission_catalog ADD CONSTRAINT admin_permission_catalog_domain_check
  CHECK (domain IN ('users', 'payments', 'plans', 'coupons', 'ai', 'content', 'system', 'team', 'audit', 'ops', 'support', 'school'));

INSERT INTO admin_permission_catalog (key, domain, risk_level, title_fa, description_fa, is_owner_only)
VALUES
  ('school.read',    'school', 'low',    'مشاهده کتابخانه مدرسه',      'مشاهده کتاب‌ها، فصل‌ها، درس‌ها و آمار منابع آموزشی مدرسه.', false),
  ('school.write',   'school', 'medium', 'مدیریت کتابخانه مدرسه',      'ایجاد/ویرایش کتاب، فصل و درس و تکه‌های RAG مدرسه.', false),
  ('school.publish', 'school', 'high',   'انتشار منابع مدرسه',         'انتشار کتاب و نسخه جدید پس از بازبینی محتوا.', false),
  ('school.archive', 'school', 'high',   'بایگانی منابع مدرسه',        'بایگانی یا بازگردانی کتاب‌های مدرسه با ثبت دلیل.', false)
ON CONFLICT (key) DO NOTHING;

-- owner: all; admin: all non-owner-only; content: read/write/publish/archive; analyst: read
INSERT INTO admin_role_permissions (role, permission_key, enabled)
SELECT 'owner'::admin_role, key, true FROM admin_permission_catalog WHERE key LIKE 'school.%'
ON CONFLICT (role, permission_key) DO NOTHING;
INSERT INTO admin_role_permissions (role, permission_key, enabled)
SELECT 'admin'::admin_role, key, true FROM admin_permission_catalog WHERE key LIKE 'school.%'
ON CONFLICT (role, permission_key) DO NOTHING;
INSERT INTO admin_role_permissions (role, permission_key, enabled)
VALUES
  ('content'::admin_role, 'school.read', true),
  ('content'::admin_role, 'school.write', true),
  ('content'::admin_role, 'school.publish', true),
  ('content'::admin_role, 'school.archive', true),
  ('analyst'::admin_role, 'school.read', true)
ON CONFLICT (role, permission_key) DO NOTHING;

COMMIT;
