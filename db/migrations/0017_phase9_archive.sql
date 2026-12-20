-- 0017_phase9_archive.sql - فاز ۹: آرشیو امتحانات رسمی، ایمپورت محتوا و چهار چشم
-- مرجع: سند ۰۱ §۳٫۵ (کاتالوگ پایه/کشور/امتحان، نمونه سؤال با پاسخ، آزمون زمان‌دار)
-- و سند ۲۰ §۹ و §۱۶٫۵ (ایمپورت JSON/Markdown با پیش‌نمایش، گزارش، تاریخچه نسخه و
-- حذف آرشیوی با تأیید دو نفر).
--
--official_exams از فاز ۰ وجود دارد و ستون‌های کاتالوگ/نسخه/حذف نرم به آن اضافه
-- می‌شود. snapshot در official_exam_attempts سؤال‌ها و پاسخ صحیح را در لحظه شروع
-- آزمون ثابت نگه می‌دارد تا ویرایش بعدی ادمین نتیجهٔ آزمون‌های قبلی را عوض نکند.

BEGIN;

ALTER TABLE official_exams
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS grade text,
  ADD COLUMN IF NOT EXISTS exam_type text,
  ADD COLUMN IF NOT EXISTS topics jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS duration_minutes int NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS instructions text,
  ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS archive_reason text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'official_exams_duration_check') THEN
    ALTER TABLE official_exams
      ADD CONSTRAINT official_exams_duration_check CHECK (duration_minutes BETWEEN 5 AND 600);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS official_exams_catalog_idx
  ON official_exams (is_active, grade, country)
  WHERE deleted_at IS NULL;

ALTER TABLE official_exam_questions
  ADD COLUMN IF NOT EXISTS order_idx int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS official_exam_questions_order_idx
  ON official_exam_questions (exam_id, order_idx, id);

-- تاریخچه نسخه: هر پیش‌نویس/به‌روزرسانی موفق یک snapshot کامل از امتحان و سؤال‌ها
-- را در این جدول نگه می‌دارد؛ ویرایش تک‌صفحه‌ای و بازگردانی از همین تاریخچه می‌آید.
CREATE TABLE IF NOT EXISTS official_exam_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id     uuid NOT NULL REFERENCES official_exams(id) ON DELETE CASCADE,
  version     int NOT NULL,
  snapshot    jsonb NOT NULL,
  reason      text,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_id, version)
);

-- آزمون زمان‌دار کاربر: snapshot سؤال‌ها/پاسخ صحیح سمت سرور می‌ماند و تا پایان
-- آزمون به کلاینت برنمی‌گردد. زمان پایان از ساعت سرور محاسبه و در هر پاسخ/ثبت
-- بررسی می‌شود؛ نمره هم فقط سمت سرور از snapshot محاسبه می‌شود.
CREATE TABLE IF NOT EXISTS official_exam_attempts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id          uuid NOT NULL REFERENCES official_exams(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status           text NOT NULL DEFAULT 'in_progress'
                   CHECK (status IN ('in_progress', 'submitted', 'expired')),
  snapshot         jsonb NOT NULL,
  answers          jsonb NOT NULL DEFAULT '{}'::jsonb,
  score            int,
  correct_count    int,
  total_count      int NOT NULL DEFAULT 0,
  started_at       timestamptz NOT NULL DEFAULT now(),
  ends_at          timestamptz NOT NULL,
  submitted_at     timestamptz,
  duration_seconds int,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS official_exam_attempts_user_idx
  ON official_exam_attempts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS official_exam_attempts_exam_idx
  ON official_exam_attempts (exam_id, created_at DESC);

-- صف ایمپورت محتوا: پیش‌نمایش (اعتبارسنجی zod + diff ایجاد/به‌روزرسانی/خطا)، سپس
-- تأیید ادمین محتوا، صف BullMQ و گزارش نهایی قابل دانلود. raw_content فقط برای
-- گزارش/بازتولید خطاها نگه داشته می‌شود و در پاسخ فهرست برگردانده نمی‌شود.
CREATE TABLE IF NOT EXISTS content_import_jobs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            text NOT NULL DEFAULT 'official_exam'
                  CHECK (kind IN ('official_exam')),
  format          text NOT NULL CHECK (format IN ('json', 'markdown')),
  filename        text,
  raw_content     text NOT NULL,
  payload         jsonb,
  preview         jsonb,
  report          jsonb,
  status          text NOT NULL DEFAULT 'preview'
                  CHECK (status IN ('preview', 'queued', 'processing', 'completed', 'failed', 'cancelled')),
  error           text,
  created_by      uuid NOT NULL REFERENCES users(id),
  confirmed_by    uuid REFERENCES users(id),
  idempotency_key text UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  confirmed_at    timestamptz,
  completed_at    timestamptz
);

CREATE INDEX IF NOT EXISTS content_import_jobs_created_idx
  ON content_import_jobs (created_at DESC);
CREATE INDEX IF NOT EXISTS content_import_jobs_status_idx
  ON content_import_jobs (status);

-- درخواست حذف آرشیوی (soft delete) با قانون چهار چشم: درخواست‌کننده و تصمیم‌گیرنده
-- باید متفاوت باشند؛ فقط owner می‌تواند به‌عنوان استثنای مستند، درخواست خودش را
-- تأیید کند (با ثبت در audit). خود ردیف امتحان حذف فیزیکی نمی‌شود.
CREATE TABLE IF NOT EXISTS content_exam_archive_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id      uuid NOT NULL REFERENCES official_exams(id) ON DELETE CASCADE,
  reason       text NOT NULL,
  requested_by uuid NOT NULL REFERENCES users(id),
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected', 'executed')),
  decided_by   uuid REFERENCES users(id),
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS content_exam_archive_requests_exam_idx
  ON content_exam_archive_requests (exam_id, created_at DESC);

COMMIT;
