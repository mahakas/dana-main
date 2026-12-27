-- 0027_personal_notebook.sql — DANA-NOTE-19 دفترچه شخصی دانش‌آموز (افزایشی، غیرمخرب)
-- دامنه: پوشه، یادداشت، برچسب، پیوست، پیوند به مواد درسی/کتاب، جست‌وجو، خروجی.
-- حریم خصوصی: هر ردیف مالک دارد و هیچ مسیر والد/معلم/ادمین محتوای یادداشت را
-- نمی‌خواند؛ ادمین فقط شمارش تجمیعی می‌بیند. حذف پوشه، یادداشت‌ها را حذف نمی‌کند
-- (SET NULL) و حذف یادداشت نرم است تا بازیابی ممکن بماند.
-- ستون‌های مالی و پرچم‌های RBAC دست‌نخورده‌اند. مبالغ در این مهاجرت وجود ندارد.

BEGIN;

CREATE TABLE IF NOT EXISTS notebook_folders (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  parent_id  uuid REFERENCES notebook_folders(id) ON DELETE CASCADE,
  color      text CHECK (color IS NULL OR color ~ '^#[0-9a-fA-F]{6}$'),
  position   int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notebook_folders_user_idx ON notebook_folders(user_id, position, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS notebook_folders_unique_name_idx
  ON notebook_folders(user_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

CREATE TABLE IF NOT EXISTS notebook_notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id   uuid REFERENCES notebook_folders(id) ON DELETE SET NULL,
  title       text NOT NULL DEFAULT '' CHECK (char_length(title) <= 300),
  body        text NOT NULL DEFAULT '' CHECK (char_length(body) <= 200000),
  body_format text NOT NULL DEFAULT 'markdown' CHECK (body_format IN ('markdown', 'plain')),
  tags        text[] NOT NULL DEFAULT '{}',
  is_pinned   boolean NOT NULL DEFAULT false,
  -- منبع یادداشت: دستی، از چت، از کوییز یا از کتاب درسی؛ برای ردیابی provenance.
  source      text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'chat', 'quiz', 'book', 'material')),
  source_ref  uuid,
  deleted_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notebook_notes_user_updated_idx
  ON notebook_notes(user_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS notebook_notes_user_folder_idx
  ON notebook_notes(user_id, folder_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS notebook_notes_tags_idx ON notebook_notes USING gin(tags);
-- جست‌وجوی متنی فارسی بدون وابستگی به پیکربندی زبان: ILIKE روی عنوان/متن با ایندکس trgm اگر موجود باشد.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS notebook_notes_title_trgm_idx
  ON notebook_notes USING gin(lower(title) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS notebook_note_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id    uuid NOT NULL REFERENCES notebook_notes(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target     text NOT NULL CHECK (target IN ('material', 'school_book', 'quiz', 'flashcard', 'chat_thread')),
  target_id  uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (note_id, target, target_id)
);
CREATE INDEX IF NOT EXISTS notebook_note_links_user_idx ON notebook_note_links(user_id, target);

-- پیوست متن‌محور (رونوشت/خلاصه)؛ فایل خام فقط از مسیر مواد درسی پیوند می‌شود.
CREATE TABLE IF NOT EXISTS notebook_attachments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id    uuid NOT NULL REFERENCES notebook_notes(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('text', 'url', 'material')),
  label      text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 200),
  content    text CHECK (content IS NULL OR char_length(content) <= 50000),
  material_id uuid REFERENCES materials(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notebook_attachments_note_idx ON notebook_attachments(note_id);

-- بازبینی تغییرها برای بازیابی و رفع اختلاف همگام‌سازی چند دستگاهی.
CREATE TABLE IF NOT EXISTS notebook_note_revisions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id    uuid NOT NULL REFERENCES notebook_notes(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version    int NOT NULL,
  title      text NOT NULL,
  body       text NOT NULL,
  tags       text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (note_id, version)
);
CREATE INDEX IF NOT EXISTS notebook_note_revisions_note_idx ON notebook_note_revisions(note_id, version DESC);

COMMIT;
