-- 0038_video_ai_generation.sql
-- DANA-VIDEO-AI-22: خط تولید ویدئوی آموزشی با هوش مصنوعی، بازبینی انسانی و کنترل هزینه
--
-- دامنه:
--   * ai_video_jobs: کار تولید متصل به منبع تأییدشده (درس کتاب منتشرشده، سؤال آزمون
--     رسمی فعال، یا ویدئوی منتشرشده با حقوق تأییدشده)؛ script/storyboard/assets/
--     preview/checks، provenance، برآورد و هزینهٔ واقعی (ریال، BIGINT)، سقف بودجه،
--     idempotency key، بازبین انسانی و ویدئوی منتشرشدهٔ متصل.
--   * ai_video_job_events: ثبت تغییر وضعیت‌ها برای ردیابی و ممیزی.
--
-- گارد دیتابیس:
--   * هیچ کار AI بدون بازبینی انسانی و checks_passed و اتصال به ویدئوی منتشرشده
--     منتشر نمی‌شود (AV001)؛ وضعیت published/cancelled ترمینال است.
--   * هزینهٔ واقعی از سقف بودجهٔ کار بیشتر نمی‌شود (AV002).
--   * video_items.ai_job_id به ai_video_jobs متصل می‌شود (SET NULL).
--
-- Rollback:
--   ALTER TABLE video_items DROP CONSTRAINT IF EXISTS video_items_ai_job_fk;
--   DROP TRIGGER IF EXISTS ai_video_jobs_guard ON ai_video_jobs;
--   DROP FUNCTION IF EXISTS ai_video_jobs_guard_fn();
--   DROP TABLE IF EXISTS ai_video_job_events, ai_video_jobs;

BEGIN;

CREATE TABLE IF NOT EXISTS ai_video_jobs (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title                 text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 240),
  brief                 text NOT NULL DEFAULT '',
  language              text NOT NULL DEFAULT 'fa' CHECK (language IN ('fa', 'en')),
  target_duration_sec   int NOT NULL DEFAULT 90 CHECK (target_duration_sec BETWEEN 15 AND 1800),
  source_kind           text NOT NULL
                        CHECK (source_kind IN ('book_lesson', 'official_exam_question', 'video_item')),
  source_id             uuid NOT NULL,
  source_title          text NOT NULL DEFAULT '',
  source_provenance     jsonb NOT NULL DEFAULT '{}'::jsonb,
  curriculum_node       text NOT NULL DEFAULT '',
  status                text NOT NULL DEFAULT 'queued'
                        CHECK (status IN (
                          'draft', 'queued', 'script_ready', 'storyboard_ready', 'preview_ready',
                          'checks_passed', 'in_review', 'approved', 'rejected', 'published',
                          'cancelled', 'failed'
                        )),
  script                text NOT NULL DEFAULT '',
  storyboard            jsonb NOT NULL DEFAULT '[]'::jsonb,
  assets                jsonb NOT NULL DEFAULT '[]'::jsonb,
  preview_markup        text NOT NULL DEFAULT '',
  checks                jsonb NOT NULL DEFAULT '{}'::jsonb,
  checks_passed         boolean NOT NULL DEFAULT false,
  provider              text NOT NULL DEFAULT 'local',
  model                 text NOT NULL DEFAULT 'template-v1',
  prompt_version        text NOT NULL DEFAULT 'video-ai-script-v1',
  estimated_cost_rial   bigint NOT NULL DEFAULT 0 CHECK (estimated_cost_rial >= 0),
  actual_cost_rial      bigint NOT NULL DEFAULT 0 CHECK (actual_cost_rial >= 0),
  budget_cap_rial       bigint NOT NULL DEFAULT 0 CHECK (budget_cap_rial >= 0),
  idempotency_key       text UNIQUE,
  created_by            uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  review_notes          text NOT NULL DEFAULT '',
  reviewed_at           timestamptz,
  published_video_id    uuid REFERENCES video_items(id) ON DELETE SET NULL,
  cancelled_at          timestamptz,
  cancel_reason         text,
  error_message         text,
  attempt_count         int NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_video_jobs_status_idx
  ON ai_video_jobs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_video_jobs_creator_idx
  ON ai_video_jobs(created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_video_jobs_source_idx
  ON ai_video_jobs(source_kind, source_id);

ALTER TABLE video_items
  DROP CONSTRAINT IF EXISTS video_items_ai_job_fk;
ALTER TABLE video_items
  ADD CONSTRAINT video_items_ai_job_fk
  FOREIGN KEY (ai_job_id) REFERENCES ai_video_jobs(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS ai_video_job_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id       uuid NOT NULL REFERENCES ai_video_jobs(id) ON DELETE CASCADE,
  from_status  text,
  to_status    text NOT NULL,
  actor_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  note         text NOT NULL DEFAULT '',
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_video_job_events_job_idx
  ON ai_video_job_events(job_id, created_at);

CREATE OR REPLACE FUNCTION ai_video_jobs_guard_fn() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('published', 'cancelled') THEN
      RAISE EXCEPTION 'کار تولید منتشرشده یا لغوشده حذف نمی‌شود'
        USING ERRCODE = 'AV001';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.actual_cost_rial > NEW.budget_cap_rial THEN
    RAISE EXCEPTION 'هزینهٔ واقعی از سقف بودجهٔ کار بیشتر است'
      USING ERRCODE = 'AV002';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IN ('published', 'cancelled') THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.script IS DISTINCT FROM OLD.script
       OR NEW.storyboard IS DISTINCT FROM OLD.storyboard
       OR NEW.published_video_id IS DISTINCT FROM OLD.published_video_id
       OR NEW.actual_cost_rial IS DISTINCT FROM OLD.actual_cost_rial THEN
      RAISE EXCEPTION 'کار تولید منتشرشده یا لغوشده ترمینال است'
        USING ERRCODE = 'AV001';
    END IF;
  END IF;

  IF NEW.status = 'published' THEN
    IF OLD.status IS DISTINCT FROM 'approved'
       OR NEW.checks_passed IS NOT TRUE
       OR NEW.reviewed_by IS NULL
       OR NEW.published_video_id IS NULL THEN
      RAISE EXCEPTION 'انتشار خروجی AI فقط پس از تأیید انسانی، checks_passed و ساخت ویدئو مجاز است'
        USING ERRCODE = 'AV001';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'approved' AND NEW.status NOT IN ('approved', 'published') THEN
    RAISE EXCEPTION 'کار تأییدشده فقط می‌تواند منتشر شود'
      USING ERRCODE = 'AV001';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ai_video_jobs_guard ON ai_video_jobs;
CREATE TRIGGER ai_video_jobs_guard
  BEFORE INSERT OR UPDATE OR DELETE ON ai_video_jobs
  FOR EACH ROW EXECUTE FUNCTION ai_video_jobs_guard_fn();

COMMIT;
