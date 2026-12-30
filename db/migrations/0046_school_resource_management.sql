-- DANA School Resource Management (versioned import packages, assets, availability).
-- Additive migration: existing rows remain valid; rollback path documented in
-- docs/DANA_SCHOOL_RESOURCE_MANAGEMENT_FA.md (drop new columns/tables in reverse order).

BEGIN;

-- Independent availability flag per book / chapter / lesson (separate from draft/published/archived).
ALTER TABLE school_books ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE school_book_chapters ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE school_book_lessons ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE school_book_lessons ADD COLUMN IF NOT EXISTS page int;

CREATE INDEX IF NOT EXISTS school_books_filter_idx ON school_books(status, is_active, grade_level, kind, subject);
CREATE INDEX IF NOT EXISTS school_book_chapters_active_idx ON school_book_chapters(book_id, is_active, archived_at);
CREATE INDEX IF NOT EXISTS school_book_lessons_active_idx ON school_book_lessons(book_id, chapter_id, is_active, archived_at);

-- Import jobs: only metadata/state/keys/hashes; source bytes stay in Storage.
CREATE TABLE IF NOT EXISTS school_import_jobs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id           uuid REFERENCES school_books(id) ON DELETE SET NULL,
  target_mode       text NOT NULL DEFAULT 'new_book'
                    CHECK (target_mode IN ('new_book', 'replace')),
  status            text NOT NULL DEFAULT 'uploaded'
                    CHECK (status IN ('uploaded', 'validating', 'preview_ready', 'awaiting_approval',
                                      'queued', 'processing', 'activating', 'completed', 'failed',
                                      'cancelled', 'cleanup_pending')),
  filename          text NOT NULL DEFAULT '',
  format            text NOT NULL DEFAULT 'zip',
  source_key        text,
  source_bytes      bigint NOT NULL DEFAULT 0,
  source_sha256     text,
  content_hash      text,
  idempotency_key   text,
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb,
  preview           jsonb,
  report            jsonb,
  progress          jsonb NOT NULL DEFAULT '{}'::jsonb,
  error             text,
  reason            text,
  cancel_requested  boolean NOT NULL DEFAULT false,
  cleanup_status    text NOT NULL DEFAULT 'none'
                    CHECK (cleanup_status IN ('none', 'pending', 'deleted', 'failed')),
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  confirmed_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  confirmed_at      timestamptz,
  started_at        timestamptz,
  completed_at      timestamptz
);
CREATE INDEX IF NOT EXISTS school_import_jobs_book_idx ON school_import_jobs(book_id, created_at DESC);
CREATE INDEX IF NOT EXISTS school_import_jobs_status_idx ON school_import_jobs(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS school_import_jobs_idempotency_uq
  ON school_import_jobs(idempotency_key)
  WHERE idempotency_key IS NOT NULL AND status NOT IN ('failed', 'cancelled');
CREATE UNIQUE INDEX IF NOT EXISTS school_import_jobs_source_active_uq
  ON school_import_jobs(source_sha256, COALESCE(book_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE source_sha256 IS NOT NULL AND status IN ('preview_ready', 'awaiting_approval', 'queued', 'processing', 'completed');

-- Book media assets owned by the shared School library (not user-owned materials).
CREATE TABLE IF NOT EXISTS school_book_assets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id         uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  import_job_id   uuid REFERENCES school_import_jobs(id) ON DELETE SET NULL,
  storage_key     text NOT NULL,
  original_path   text NOT NULL DEFAULT '',
  original_name   text NOT NULL DEFAULT '',
  mime_type       text NOT NULL,
  size_bytes      bigint NOT NULL,
  sha256          text NOT NULL,
  width           int,
  height          int,
  alt             text NOT NULL DEFAULT '',
  caption         text NOT NULL DEFAULT '',
  page            int,
  status          text NOT NULL DEFAULT 'ready'
                  CHECK (status IN ('ready', 'missing', 'removed')),
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS school_book_assets_book_sha_uq ON school_book_assets(book_id, sha256);
CREATE INDEX IF NOT EXISTS school_book_assets_book_idx ON school_book_assets(book_id, created_at);

-- One physical asset can be linked to one or many lessons without duplicating bytes.
CREATE TABLE IF NOT EXISTS school_lesson_assets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id        uuid NOT NULL REFERENCES school_book_assets(id) ON DELETE CASCADE,
  book_id         uuid NOT NULL REFERENCES school_books(id) ON DELETE CASCADE,
  chapter_id      uuid NOT NULL REFERENCES school_book_chapters(id) ON DELETE CASCADE,
  lesson_id       uuid NOT NULL REFERENCES school_book_lessons(id) ON DELETE CASCADE,
  original_path   text NOT NULL DEFAULT '',
  alt             text NOT NULL DEFAULT '',
  caption         text NOT NULL DEFAULT '',
  page            int,
  order_index     int NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS school_lesson_assets_lesson_idx ON school_lesson_assets(lesson_id, order_index);
CREATE INDEX IF NOT EXISTS school_lesson_assets_asset_idx ON school_lesson_assets(asset_id);

-- Staging marker for version replacement: staged rows stay archived (invisible to learners) until atomic activation.
ALTER TABLE school_book_chapters ADD COLUMN IF NOT EXISTS staging_job_id uuid REFERENCES school_import_jobs(id) ON DELETE SET NULL;
ALTER TABLE school_book_lessons ADD COLUMN IF NOT EXISTS staging_job_id uuid REFERENCES school_import_jobs(id) ON DELETE SET NULL;
ALTER TABLE school_book_assets ADD COLUMN IF NOT EXISTS staging_job_id uuid REFERENCES school_import_jobs(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS school_book_chapters_staging_idx ON school_book_chapters(staging_job_id);
CREATE INDEX IF NOT EXISTS school_book_lessons_staging_idx ON school_book_lessons(staging_job_id);
CREATE INDEX IF NOT EXISTS school_book_assets_staging_idx ON school_book_assets(staging_job_id);

-- Version protection / retention metadata.
ALTER TABLE school_book_versions ADD COLUMN IF NOT EXISTS protected boolean NOT NULL DEFAULT false;
ALTER TABLE school_book_versions ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS school_book_versions_protected_idx ON school_book_versions(book_id, protected, version DESC);

COMMIT;
