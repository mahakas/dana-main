-- 0036_counsel_admission_support.sql
-- DANA-COUNSEL-20: مشاوره و انتخاب رشته به‌عنوان تصمیم‌یار (نه تصمیم‌گیر)
--
-- دامنه:
--   * منبع رسمی نسخه‌دار و تاریخ‌دار (counsel_sources) با چرخهٔ تأیید/بازنشستگی؛
--   * برنامه‌های تحصیلی/دانشگاهی متصل به منبع (counsel_programs)؛ نسخهٔ منتشرشده
--     تغییرناپذیر است و انتشار فقط با منبع تأییدشده و در بازهٔ اعتبار ممکن است؛
--   * پروفایل ورودی دانش‌آموز فقط با رضایت صریح (counsel_profiles) با تاریخچهٔ افزایشی؛
--   * توصیه‌های نسخه‌دار با تصویر ورودی‌ها، دلایل، عدم‌قطعیت و منبع (counsel_recommendations)؛
--   * گزارش خطا/اعتراض به داده (counsel_disputes) برای اصلاح توسط ادمین.
--
-- قواعد:
--   - هیچ داده رسمی ساختگی در این مهاجرت درج نمی‌شود؛ دادهٔ نمونه با برچسب DEMO از
--     مسیر ادمین/اسکریپت جدا وارد می‌شود و تا تأیید منبع، خروجی provisional است.
--   - هیچ جدول یا دادهٔ موجودی تغییر یا حذف نمی‌شود.
--
-- Rollback (فقط روی محیط تست/برگشتی با تأیید مالک):
--   DROP TRIGGER IF EXISTS counsel_sources_guard ON counsel_sources;
--   DROP TRIGGER IF EXISTS counsel_programs_guard ON counsel_programs;
--   DROP TRIGGER IF EXISTS counsel_profiles_history_trg ON counsel_profiles;
--   DROP FUNCTION IF EXISTS counsel_sources_guard_fn();
--   DROP FUNCTION IF EXISTS counsel_programs_guard_fn();
--   DROP FUNCTION IF EXISTS counsel_profiles_history_fn();
--   DROP TABLE IF EXISTS counsel_disputes, counsel_recommendations, counsel_profile_history,
--     counsel_profiles, counsel_programs, counsel_sources;

BEGIN;

CREATE TABLE IF NOT EXISTS counsel_sources (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  title              text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 240),
  publisher          text NOT NULL CHECK (char_length(btrim(publisher)) BETWEEN 1 AND 200),
  source_url         text NOT NULL CHECK (source_url ~ '^https?://'),
  source_kind        text NOT NULL DEFAULT 'official'
                     CHECK (source_kind IN ('official', 'demo', 'secondary')),
  version            text NOT NULL DEFAULT '1',
  effective_from     date NOT NULL,
  effective_to       date,
  verified_at        timestamptz,
  verification_note  text NOT NULL DEFAULT '',
  status             text NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft', 'approved', 'retired')),
  created_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX IF NOT EXISTS counsel_sources_status_idx
  ON counsel_sources(status, source_kind, effective_from DESC);

CREATE OR REPLACE FUNCTION counsel_sources_guard_fn() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'منبع مشاوره باید ابتدا پیش‌نویس ساخته و سپس از مسیر تأیید منتشر شود'
        USING ERRCODE = 'DC001';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('approved', 'retired') THEN
      RAISE EXCEPTION 'منبع تأییدشده یا بازنشسته حذف نمی‌شود'
        USING ERRCODE = 'DC001';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('approved', 'retired') THEN
    IF NEW.code IS DISTINCT FROM OLD.code
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.publisher IS DISTINCT FROM OLD.publisher
       OR NEW.source_url IS DISTINCT FROM OLD.source_url
       OR NEW.source_kind IS DISTINCT FROM OLD.source_kind
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.effective_to IS DISTINCT FROM OLD.effective_to
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.verification_note IS DISTINCT FROM OLD.verification_note THEN
      RAISE EXCEPTION 'منبع تأییدشده یا بازنشسته تغییرناپذیر است؛ منبع با نسخهٔ تازه بسازید'
        USING ERRCODE = 'DC001';
    END IF;
    IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN
      RAISE EXCEPTION 'منبع بازنشسته دوباره فعال نمی‌شود'
        USING ERRCODE = 'DC001';
    END IF;
    IF OLD.status = 'approved' AND NEW.status NOT IN ('approved', 'retired') THEN
      RAISE EXCEPTION 'وضعیت منبع تأییدشده فقط می‌تواند بازنشسته شود'
        USING ERRCODE = 'DC001';
    END IF;
  END IF;

  IF NEW.status = 'approved' THEN
    IF btrim(NEW.verification_note) = '' THEN
      RAISE EXCEPTION 'تأیید منبع نیازمند یادداشت بررسی است'
        USING ERRCODE = 'DC001';
    END IF;
    IF NEW.source_kind = 'official' AND NEW.verified_at IS NULL THEN
      RAISE EXCEPTION 'منبع رسمی بدون زمان راستی‌آزمایی تأیید نمی‌شود'
        USING ERRCODE = 'DC001';
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS counsel_sources_guard ON counsel_sources;
CREATE TRIGGER counsel_sources_guard
  BEFORE INSERT OR UPDATE OR DELETE ON counsel_sources
  FOR EACH ROW EXECUTE FUNCTION counsel_sources_guard_fn();

CREATE TABLE IF NOT EXISTS counsel_programs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id           uuid NOT NULL REFERENCES counsel_sources(id) ON DELETE RESTRICT,
  slug                text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  title_fa            text NOT NULL CHECK (char_length(btrim(title_fa)) BETWEEN 1 AND 240),
  title_en            text NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 240),
  degree_level        text NOT NULL DEFAULT 'bachelor'
                      CHECK (degree_level IN ('associate', 'bachelor', 'master', 'phd', 'integrated')),
  exam_group          text NOT NULL DEFAULT '',
  study_field         text NOT NULL DEFAULT '',
  university          text NOT NULL CHECK (char_length(btrim(university)) BETWEEN 1 AND 200),
  city                text NOT NULL DEFAULT '',
  province            text NOT NULL DEFAULT '',
  capacity            int CHECK (capacity IS NULL OR capacity >= 0),
  cutoff_rank_min     int CHECK (cutoff_rank_min IS NULL OR cutoff_rank_min >= 1),
  cutoff_rank_max     int CHECK (cutoff_rank_max IS NULL OR cutoff_rank_max >= 1),
  prerequisites       jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes               text NOT NULL DEFAULT '',
  status              text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft', 'published', 'retired')),
  version             int NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at        timestamptz,
  retired_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slug, version),
  CHECK (cutoff_rank_min IS NULL OR cutoff_rank_max IS NULL OR cutoff_rank_max >= cutoff_rank_min)
);
CREATE INDEX IF NOT EXISTS counsel_programs_source_idx
  ON counsel_programs(source_id, status);
CREATE INDEX IF NOT EXISTS counsel_programs_status_idx
  ON counsel_programs(status, city, study_field);

CREATE OR REPLACE FUNCTION counsel_programs_guard_fn() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  src_status text;
  src_kind text;
  src_effective_from date;
  src_effective_to date;
  src_verified_at timestamptz;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'برنامهٔ مشاوره باید ابتدا پیش‌نویس ساخته شود'
        USING ERRCODE = 'DC002';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('published', 'retired') THEN
      RAISE EXCEPTION 'برنامهٔ منتشرشده یا بازنشسته حذف نمی‌شود'
        USING ERRCODE = 'DC002';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('published', 'retired') THEN
    IF NEW.source_id IS DISTINCT FROM OLD.source_id
       OR NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.title_fa IS DISTINCT FROM OLD.title_fa
       OR NEW.title_en IS DISTINCT FROM OLD.title_en
       OR NEW.degree_level IS DISTINCT FROM OLD.degree_level
       OR NEW.exam_group IS DISTINCT FROM OLD.exam_group
       OR NEW.study_field IS DISTINCT FROM OLD.study_field
       OR NEW.university IS DISTINCT FROM OLD.university
       OR NEW.city IS DISTINCT FROM OLD.city
       OR NEW.province IS DISTINCT FROM OLD.province
       OR NEW.capacity IS DISTINCT FROM OLD.capacity
       OR NEW.cutoff_rank_min IS DISTINCT FROM OLD.cutoff_rank_min
       OR NEW.cutoff_rank_max IS DISTINCT FROM OLD.cutoff_rank_max
       OR NEW.prerequisites IS DISTINCT FROM OLD.prerequisites
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'برنامهٔ منتشرشده یا بازنشسته تغییرناپذیر است؛ نسخهٔ تازه بسازید'
        USING ERRCODE = 'DC002';
    END IF;
    IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN
      RAISE EXCEPTION 'برنامهٔ بازنشسته دوباره فعال نمی‌شود'
        USING ERRCODE = 'DC002';
    END IF;
    IF OLD.status = 'published' AND NEW.status NOT IN ('published', 'retired') THEN
      RAISE EXCEPTION 'وضعیت برنامهٔ منتشرشده فقط می‌تواند بازنشسته شود'
        USING ERRCODE = 'DC002';
    END IF;
  END IF;

  IF NEW.status = 'published' THEN
    SELECT status, source_kind, effective_from, effective_to, verified_at
      INTO src_status, src_kind, src_effective_from, src_effective_to, src_verified_at
      FROM counsel_sources WHERE id = NEW.source_id;
    IF src_status IS DISTINCT FROM 'approved' THEN
      RAISE EXCEPTION 'انتشار برنامه فقط با منبع تأییدشده مجاز است'
        USING ERRCODE = 'DC002';
    END IF;
    IF src_effective_from > current_date
       OR (src_effective_to IS NOT NULL AND src_effective_to < current_date) THEN
      RAISE EXCEPTION 'منبع در بازهٔ اعتبار فعلی نیست'
        USING ERRCODE = 'DC002';
    END IF;
    IF src_kind = 'official' AND src_verified_at IS NULL THEN
      RAISE EXCEPTION 'منبع رسمی بدون راستی‌آزمایی معتبر نیست'
        USING ERRCODE = 'DC002';
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS counsel_programs_guard ON counsel_programs;
CREATE TRIGGER counsel_programs_guard
  BEFORE INSERT OR UPDATE OR DELETE ON counsel_programs
  FOR EACH ROW EXECUTE FUNCTION counsel_programs_guard_fn();

CREATE TABLE IF NOT EXISTS counsel_profiles (
  user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  interests           jsonb NOT NULL DEFAULT '[]'::jsonb,
  preferred_fields    jsonb NOT NULL DEFAULT '[]'::jsonb,
  preferred_cities    jsonb NOT NULL DEFAULT '[]'::jsonb,
  self_reported       jsonb NOT NULL DEFAULT '{}'::jsonb,
  priorities          jsonb NOT NULL DEFAULT '{}'::jsonb,
  constraints         jsonb NOT NULL DEFAULT '{}'::jsonb,
  consent             boolean NOT NULL DEFAULT false,
  consent_at          timestamptz,
  consent_version     text NOT NULL DEFAULT 'counsel-consent-v1',
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS counsel_profile_history (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  previous_profile jsonb,
  new_profile      jsonb NOT NULL,
  changed_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS counsel_profile_history_user_idx
  ON counsel_profile_history(user_id, changed_at DESC);

CREATE OR REPLACE FUNCTION counsel_profiles_history_fn() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO counsel_profile_history (user_id, previous_profile, new_profile)
  VALUES (
    NEW.user_id,
    CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object(
      'interests', OLD.interests, 'preferred_fields', OLD.preferred_fields,
      'preferred_cities', OLD.preferred_cities, 'self_reported', OLD.self_reported,
      'priorities', OLD.priorities, 'constraints', OLD.constraints,
      'consent', OLD.consent, 'consent_at', OLD.consent_at, 'consent_version', OLD.consent_version
    ) ELSE NULL END,
    jsonb_build_object(
      'interests', NEW.interests, 'preferred_fields', NEW.preferred_fields,
      'preferred_cities', NEW.preferred_cities, 'self_reported', NEW.self_reported,
      'priorities', NEW.priorities, 'constraints', NEW.constraints,
      'consent', NEW.consent, 'consent_at', NEW.consent_at, 'consent_version', NEW.consent_version
    )
  );
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS counsel_profiles_history_trg ON counsel_profiles;
CREATE TRIGGER counsel_profiles_history_trg
  AFTER INSERT OR UPDATE ON counsel_profiles
  FOR EACH ROW EXECUTE FUNCTION counsel_profiles_history_fn();

CREATE TABLE IF NOT EXISTS counsel_recommendations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_snapshot   jsonb NOT NULL,
  algorithm_version  text NOT NULL DEFAULT 'counsel-v1',
  options            jsonb NOT NULL DEFAULT '[]'::jsonb,
  uncertainty        jsonb NOT NULL DEFAULT '{}'::jsonb,
  data_quality       text NOT NULL DEFAULT 'insufficient'
                     CHECK (data_quality IN ('verified', 'demo', 'insufficient')),
  provisional        boolean NOT NULL DEFAULT true,
  disclaimer_fa      text NOT NULL,
  disclaimer_en      text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS counsel_recommendations_user_idx
  ON counsel_recommendations(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS counsel_disputes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  program_id   uuid REFERENCES counsel_programs(id) ON DELETE SET NULL,
  source_id    uuid REFERENCES counsel_sources(id) ON DELETE SET NULL,
  kind         text NOT NULL DEFAULT 'data_error'
               CHECK (kind IN ('data_error', 'source_issue', 'other')),
  message      text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 10 AND 2000),
  status       text NOT NULL DEFAULT 'open'
               CHECK (status IN ('open', 'resolved', 'rejected')),
  resolution   text NOT NULL DEFAULT '',
  resolved_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS counsel_disputes_status_idx
  ON counsel_disputes(status, created_at DESC);

COMMIT;
