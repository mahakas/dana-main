-- 0028_konkur_simulator.sql — DANA-KONKUR-18 شبیه‌ساز کنکور (افزایشی، غیرمخرب)
-- دامنه: blueprint نسخه‌دار آزمون، بخش‌بندی و قوانین، گروه درس/درس/مبحث،
-- تلاش قابل‌ادامه با ذخیره خودکار پاسخ، پاسخ‌نامه، نمره‌دهی قطعی نسخه‌دار،
-- تحلیل مبحثی و گزارش ناهنجاری برای بازبینی انسانی.
--
-- هیچ جدول موجودی تغییر نمی‌کند و هیچ داده حذف نمی‌شود. کلید، راز یا مبلغ
-- در این مهاجرت نیست؛ نمره‌دهی زمان‌اجرا از امتیاز سؤال در JSONB می‌آید و
-- هیچ ستون شناور برای پول اضافه نمی‌شود.
--
-- حریم خصوصی: هر تلاش مالک دارد؛ ادمین فقط blueprint، نسخه و گزارش تجمیعی
-- و ناهنجاری را می‌بیند و متن پاسخ دانش‌آموز را در فهرست نمی‌خواند.

BEGIN;

-- درس‌های کنکور: نگاشت شناسه پایدار به عنوان فارسی/انگلیسی و گروه آزمون.
CREATE TABLE IF NOT EXISTS konkur_subjects (
  id           text PRIMARY KEY,
  title_fa     text NOT NULL CHECK (char_length(btrim(title_fa)) BETWEEN 1 AND 120),
  title_en     text NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 120),
  group_id     text NOT NULL,
  position     int NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS konkur_subjects_group_idx ON konkur_subjects(group_id, position);

-- مباحث درسی برای تحلیل نقاط ضعف. هر مبحث یک بار تعریف و در blueprint ارجاع می‌شود.
CREATE TABLE IF NOT EXISTS konkur_topics (
  id          text PRIMARY KEY,
  subject_id  text NOT NULL REFERENCES konkur_subjects(id) ON DELETE CASCADE,
  title_fa    text NOT NULL CHECK (char_length(btrim(title_fa)) BETWEEN 1 AND 160),
  title_en    text NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 160),
  position    int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS konkur_topics_subject_idx ON konkur_topics(subject_id, position);

-- blueprint آزمون: هر ویرایش نسخه تازه می‌گیرد و نسخه منتشرشده تغییرناپذیر است.
-- وضعیت draft|published|retired و زمان انتشار برای ردیابی دقیق.
CREATE TABLE IF NOT EXISTS konkur_blueprints (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  title_fa      text NOT NULL CHECK (char_length(btrim(title_fa)) BETWEEN 1 AND 200),
  title_en      text NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 200),
  exam_group    text NOT NULL,
  version       int NOT NULL CHECK (version >= 1),
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft', 'published', 'retired')),
  duration_min  int NOT NULL CHECK (duration_min BETWEEN 5 AND 360),
  total_questions int NOT NULL CHECK (total_questions BETWEEN 1 AND 400),
  -- قوانین آزمون: ماشین‌حساب، پاسخ منفی، تعداد گزینه، امکان بازگشت.
  rules         jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- بخش‌بندی رسمی: [{ "key": "general", "titleFa": "...", "questionCount": 100, "minutes": 75 }]
  sections      jsonb NOT NULL DEFAULT '[]'::jsonb,
  scoring_policy text NOT NULL DEFAULT 'raw-v1',
  published_at  timestamptz,
  retired_at    timestamptz,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slug, version)
);
CREATE INDEX IF NOT EXISTS konkur_blueprints_published_idx
  ON konkur_blueprints(status, exam_group, published_at DESC);

-- ترکیب سؤال blueprint: سهم هر درس و مبحث، سختی هدف و وزن نمره.
CREATE TABLE IF NOT EXISTS konkur_blueprint_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blueprint_id  uuid NOT NULL REFERENCES konkur_blueprints(id) ON DELETE CASCADE,
  subject_id    text NOT NULL REFERENCES konkur_subjects(id) ON DELETE RESTRICT,
  topic_id      text REFERENCES konkur_topics(id) ON DELETE SET NULL,
  question_count int NOT NULL CHECK (question_count BETWEEN 1 AND 200),
  weight        numeric(6, 3) NOT NULL DEFAULT 1 CHECK (weight > 0 AND weight <= 100),
  difficulty    text NOT NULL DEFAULT 'mixed'
                CHECK (difficulty IN ('easy', 'medium', 'hard', 'mixed')),
  position      int NOT NULL DEFAULT 0,
  UNIQUE (blueprint_id, subject_id, topic_id)
);
CREATE INDEX IF NOT EXISTS konkur_blueprint_items_bp_idx
  ON konkur_blueprint_items(blueprint_id, position);

-- تلاش کنکور: یک ردیف به ازای هر شرکت دانش‌آموز در یک نسخه blueprint.
-- وضعیت in_progress → submitted (بسته‌شده برای ویرایش) و نمره‌دهی قطعی
-- در graded. draft_answer، autosave_id و زمان آخرین همگام‌سازی برای
-- ادامه پس از قطعی شبکه.
CREATE TABLE IF NOT EXISTS konkur_attempts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blueprint_id   uuid NOT NULL REFERENCES konkur_blueprints(id) ON DELETE RESTRICT,
  blueprint_version int NOT NULL,
  status         text NOT NULL DEFAULT 'in_progress'
                 CHECK (status IN ('in_progress', 'submitted', 'graded', 'abandoned')),
  started_at     timestamptz NOT NULL DEFAULT now(),
  ends_at        timestamptz NOT NULL,
  last_saved_at  timestamptz NOT NULL DEFAULT now(),
  autosave_seq   int NOT NULL DEFAULT 0,
  submitted_at   timestamptz,
  graded_at      timestamptz,
  attempts_count int NOT NULL DEFAULT 1,
  -- پاسخ‌های ذخیره‌شده: [{ "questionId": "...", "answer": {...}, "savedAt": "..." }]
  draft_answers  jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- تصویر لحظه‌ای سؤال‌های تحویل‌شده تا نمره‌دهی همیشه بازتولیدپذیر باشد.
  question_snapshot jsonb,
  score          numeric(5, 2) CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  raw_score      int,
  max_raw_score  int,
  -- نتیجهٔ قطعی با شمارش درست/غلط/نزده، زمان و تحلیل مبحثی.
  result         jsonb,
  scoring_policy text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS konkur_attempts_user_idx
  ON konkur_attempts(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS konkur_attempts_open_unique
  ON konkur_attempts(user_id, blueprint_id)
  WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS konkur_attempts_bp_idx
  ON konkur_attempts(blueprint_id, status);

-- پاسخ‌نامه نهایی: یک ردیف به ازای هر سؤال، با کلید و پاسخ کاربر برای بازبینی
-- و پاسخ‌نامه قابل چاپ. این جدول پس از نمره‌دهی نوشته می‌شود و تغییرناپذیر است.
CREATE TABLE IF NOT EXISTS konkur_answer_sheet_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id    uuid NOT NULL REFERENCES konkur_attempts(id) ON DELETE CASCADE,
  question_id   text NOT NULL,
  section_key   text NOT NULL,
  subject_id    text NOT NULL,
  topic_id      text,
  difficulty    text NOT NULL DEFAULT 'medium'
                CHECK (difficulty IN ('easy', 'medium', 'hard')),
  bank_question_id uuid,
  selected      text,
  correct       text,
  is_correct    boolean,
  score_awarded numeric(6, 3) NOT NULL DEFAULT 0,
  score_max     numeric(6, 3) NOT NULL DEFAULT 0,
  time_spent_sec int CHECK (time_spent_sec IS NULL OR time_spent_sec >= 0),
  UNIQUE (attempt_id, question_id)
);
CREATE INDEX IF NOT EXISTS konkur_answer_sheet_attempt_idx
  ON konkur_answer_sheet_items(attempt_id, section_key);
CREATE INDEX IF NOT EXISTS konkur_answer_sheet_topic_idx
  ON konkur_answer_sheet_items(attempt_id, topic_id);

-- گزارش ناهنجاری برای بازبینی انسانی: نشانه‌های رفتاری، نه محکومیت خودکار.
CREATE TABLE IF NOT EXISTS konkur_anomaly_reports (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id   uuid NOT NULL REFERENCES konkur_attempts(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL
               CHECK (kind IN ('tab_blur', 'rapid_answers', 'paste_attempt',
                               'resume_after_gap', 'duplicate_device', 'manual')),
  severity     text NOT NULL DEFAULT 'low'
               CHECK (severity IN ('low', 'medium', 'high')),
  signal_count int NOT NULL DEFAULT 1,
  details      jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewed_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at  timestamptz,
  review_note  text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS konkur_anomaly_attempt_idx
  ON konkur_anomaly_reports(attempt_id, created_at DESC);
CREATE INDEX IF NOT EXISTS konkur_anomaly_open_idx
  ON konkur_anomaly_reports(reviewed_at) WHERE reviewed_at IS NULL;

-- تخمین رتبه: همیشه از نتیجهٔ رسمی جدا نگه داشته می‌شود و برچسب روش و
-- سطح اطمینان دارد. جدول مرجع تخمین نسخه‌دار می‌ماند تا تخمین قدیمی
-- بازتولیدپذیر باشد.
CREATE TABLE IF NOT EXISTS konkur_rank_estimates (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id      uuid NOT NULL REFERENCES konkur_attempts(id) ON DELETE CASCADE,
  model_version   text NOT NULL,
  estimate_low    int CHECK (estimate_low IS NULL OR estimate_low >= 1),
  estimate_high   int CHECK (estimate_high IS NULL OR estimate_high >= 1),
  confidence      text NOT NULL DEFAULT 'low'
                  CHECK (confidence IN ('low', 'medium', 'high')),
  method_note_fa  text NOT NULL,
  method_note_en  text NOT NULL,
  disclaimer_fa   text NOT NULL,
  disclaimer_en   text NOT NULL,
  sample_size     int,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (estimate_low IS NULL OR estimate_high IS NULL OR estimate_high >= estimate_low)
);
CREATE INDEX IF NOT EXISTS konkur_rank_attempt_idx
  ON konkur_rank_estimates(attempt_id, created_at DESC);

COMMIT;
