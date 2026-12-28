-- 0037_video_library.sql
-- DANA-VIDEO-LIB-21: کتابخانه ویدئوی آموزشی با دروازهٔ حقوق و نقشهٔ برنامهٔ درسی
--
-- دامنه:
--   * video_items: فرادادهٔ ویدئو، نقشهٔ درسی (پایه/درس/کتاب/فصل/درس کتاب)،
--     وضعیت حقوق (pending/verified/expired/revoked)، مجوز و دارندهٔ حق، انقضا،
--     وضعیت کیفیت و چرخهٔ انتشار/لغو انتشار/برداشت.
--   * video_transcript_segments: متن گفتار/زیرنویس با بازهٔ زمانی و ایندکس جست‌وجو.
--   * video_progress: پیشرفت تماشای هر کاربر. تماشا به‌تنهایی mastery یا شاهد
--     یادگیری محسوب نمی‌شود و هیچ ردیفی در school_mastery/learning_evidence نمی‌سازد.
--
-- گارد دیتابیس:
--   * انتشار ویدئو بدون حقوق تأییدشده و منقضی‌نشده، کیفیت تأییدشده، مجوز/دارنده
--     غیرخالی و بازبین انسانی ممکن نیست (DV001).
--   * ویدئوی منتشرشده/برداشت‌شده تغییرناپذیر است؛ فقط وضعیت published می‌تواند
--     به unpublished/withdrawn برود و withdrawn ترمینال است (DV002).
--
-- Rollback:
--   DROP TRIGGER IF EXISTS video_items_guard ON video_items;
--   DROP FUNCTION IF EXISTS video_items_guard_fn();
--   DROP TABLE IF EXISTS video_progress, video_transcript_segments, video_items;

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS video_items (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                  text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,80}$'),
  title_fa              text NOT NULL CHECK (char_length(btrim(title_fa)) BETWEEN 1 AND 240),
  title_en              text NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 240),
  description           text NOT NULL DEFAULT '',
  provider              text NOT NULL DEFAULT 'embed'
                        CHECK (provider IN ('embed', 'mp4', 'hls', 'youtube', 'aparat', 'local')),
  source_url            text NOT NULL CHECK (char_length(btrim(source_url)) BETWEEN 1 AND 2000),
  embed_url             text,
  thumbnail_url         text,
  duration_seconds      int NOT NULL DEFAULT 0 CHECK (duration_seconds BETWEEN 0 AND 86400),
  language              text NOT NULL DEFAULT 'fa' CHECK (language IN ('fa', 'en', 'other')),
  subject_slug          text,
  grade_level           text CHECK (grade_level IS NULL OR grade_level IN ('1','2','3','4','5','6','7','8','9','10','11','12','uni')),
  school_book_id        uuid REFERENCES school_books(id) ON DELETE SET NULL,
  school_chapter_id     uuid REFERENCES school_book_chapters(id) ON DELETE SET NULL,
  school_lesson_id      uuid REFERENCES school_book_lessons(id) ON DELETE SET NULL,
  curriculum_node       text NOT NULL DEFAULT '',
  topic                 text NOT NULL DEFAULT '',
  level                 text NOT NULL DEFAULT 'intro'
                        CHECK (level IN ('intro', 'practice', 'review', 'advanced')),
  age_min               int CHECK (age_min IS NULL OR age_min BETWEEN 1 AND 99),
  age_max               int CHECK (age_max IS NULL OR age_max BETWEEN 1 AND 99),
  rights_status         text NOT NULL DEFAULT 'pending'
                        CHECK (rights_status IN ('pending', 'verified', 'expired', 'revoked')),
  rights_type           text NOT NULL DEFAULT 'licensed'
                        CHECK (rights_type IN ('licensed', 'creative_commons', 'public_domain', 'embed_allowed', 'ai_generated')),
  rights_license        text NOT NULL DEFAULT '',
  rights_holder         text NOT NULL DEFAULT '',
  rights_evidence_url   text,
  rights_expires_at     timestamptz,
  attribution_text      text NOT NULL DEFAULT '',
  status                text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'in_review', 'published', 'unpublished', 'withdrawn')),
  version               int NOT NULL DEFAULT 1 CHECK (version >= 1),
  quality_status        text NOT NULL DEFAULT 'unreviewed'
                        CHECK (quality_status IN ('unreviewed', 'approved', 'needs_fix', 'rejected')),
  is_ai_generated       boolean NOT NULL DEFAULT false,
  ai_job_id             uuid,
  created_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at           timestamptz,
  published_at          timestamptz,
  withdrawn_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (age_min IS NULL OR age_max IS NULL OR age_max >= age_min)
);
CREATE INDEX IF NOT EXISTS video_items_public_idx
  ON video_items(status, rights_status, subject_slug, grade_level)
  WHERE status = 'published';
CREATE INDEX IF NOT EXISTS video_items_title_trgm_idx
  ON video_items USING gin (title_fa gin_trgm_ops);

CREATE OR REPLACE FUNCTION video_items_guard_fn() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('published', 'withdrawn') THEN
      RAISE EXCEPTION 'ویدئوی منتشرشده یا برداشت‌شده حذف نمی‌شود'
        USING ERRCODE = 'DV002';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IN ('published', 'withdrawn') THEN
    IF NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.title_fa IS DISTINCT FROM OLD.title_fa
       OR NEW.title_en IS DISTINCT FROM OLD.title_en
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.source_url IS DISTINCT FROM OLD.source_url
       OR NEW.embed_url IS DISTINCT FROM OLD.embed_url
       OR NEW.thumbnail_url IS DISTINCT FROM OLD.thumbnail_url
       OR NEW.duration_seconds IS DISTINCT FROM OLD.duration_seconds
       OR NEW.language IS DISTINCT FROM OLD.language
       OR NEW.subject_slug IS DISTINCT FROM OLD.subject_slug
       OR NEW.grade_level IS DISTINCT FROM OLD.grade_level
       OR NEW.school_book_id IS DISTINCT FROM OLD.school_book_id
       OR NEW.school_chapter_id IS DISTINCT FROM OLD.school_chapter_id
       OR NEW.school_lesson_id IS DISTINCT FROM OLD.school_lesson_id
       OR NEW.curriculum_node IS DISTINCT FROM OLD.curriculum_node
       OR NEW.topic IS DISTINCT FROM OLD.topic
       OR NEW.level IS DISTINCT FROM OLD.level
       OR NEW.age_min IS DISTINCT FROM OLD.age_min
       OR NEW.age_max IS DISTINCT FROM OLD.age_max
       OR (NEW.status = OLD.status AND NEW.rights_status IS DISTINCT FROM OLD.rights_status)
       OR NEW.rights_type IS DISTINCT FROM OLD.rights_type
       OR NEW.rights_license IS DISTINCT FROM OLD.rights_license
       OR NEW.rights_holder IS DISTINCT FROM OLD.rights_holder
       OR NEW.rights_evidence_url IS DISTINCT FROM OLD.rights_evidence_url
       OR NEW.rights_expires_at IS DISTINCT FROM OLD.rights_expires_at
       OR NEW.attribution_text IS DISTINCT FROM OLD.attribution_text
       OR NEW.quality_status IS DISTINCT FROM OLD.quality_status
       OR NEW.is_ai_generated IS DISTINCT FROM OLD.is_ai_generated
       OR NEW.ai_job_id IS DISTINCT FROM OLD.ai_job_id
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'ویدئوی منتشرشده یا برداشت‌شده تغییرناپذیر است؛ نسخهٔ تازه بسازید'
        USING ERRCODE = 'DV002';
    END IF;
    IF OLD.status = 'withdrawn' AND NEW.status <> 'withdrawn' THEN
      RAISE EXCEPTION 'ویدئوی برداشت‌شده دوباره منتشر نمی‌شود'
        USING ERRCODE = 'DV002';
    END IF;
    IF OLD.status = 'published' AND NEW.status NOT IN ('published', 'unpublished', 'withdrawn') THEN
      RAISE EXCEPTION 'وضعیت ویدئوی منتشرشده فقط می‌تواند لغو انتشار یا برداشت شود'
        USING ERRCODE = 'DV002';
    END IF;
  END IF;

  IF NEW.status = 'published' THEN
    IF NEW.rights_status <> 'verified'
       OR NEW.quality_status <> 'approved'
       OR NEW.reviewed_by IS NULL
       OR btrim(NEW.rights_license) = ''
       OR btrim(NEW.rights_holder) = ''
       OR (NEW.rights_expires_at IS NOT NULL AND NEW.rights_expires_at <= now()) THEN
      RAISE EXCEPTION 'انتشار ویدئو بدون حقوق تأییدشده و کیفیت تأییدشده ممکن نیست'
        USING ERRCODE = 'DV001';
    END IF;
    IF NEW.is_ai_generated AND NEW.reviewed_by IS NULL THEN
      RAISE EXCEPTION 'ویدئوی تولیدشده با هوش مصنوعی بدون بازبینی انسانی منتشر نمی‌شود'
        USING ERRCODE = 'DV001';
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS video_items_guard ON video_items;
CREATE TRIGGER video_items_guard
  BEFORE INSERT OR UPDATE OR DELETE ON video_items
  FOR EACH ROW EXECUTE FUNCTION video_items_guard_fn();

CREATE TABLE IF NOT EXISTS video_transcript_segments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id       uuid NOT NULL REFERENCES video_items(id) ON DELETE CASCADE,
  start_seconds  int NOT NULL CHECK (start_seconds >= 0),
  end_seconds    int NOT NULL CHECK (end_seconds >= 0),
  text           text NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 5000),
  order_idx      int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (end_seconds >= start_seconds)
);
CREATE INDEX IF NOT EXISTS video_transcript_segments_video_idx
  ON video_transcript_segments(video_id, start_seconds);
CREATE INDEX IF NOT EXISTS video_transcript_segments_text_trgm_idx
  ON video_transcript_segments USING gin (text gin_trgm_ops);

CREATE TABLE IF NOT EXISTS video_progress (
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id          uuid NOT NULL REFERENCES video_items(id) ON DELETE CASCADE,
  position_seconds  int NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
  watched_seconds   int NOT NULL DEFAULT 0 CHECK (watched_seconds >= 0),
  completed         boolean NOT NULL DEFAULT false,
  last_watched_at   timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, video_id)
);
CREATE INDEX IF NOT EXISTS video_progress_user_idx
  ON video_progress(user_id, last_watched_at DESC);

COMMIT;
