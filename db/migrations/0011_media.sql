-- 0011_media.sql - فاز ۶ (رسانه): پادکست درسی، تخته سفید و وضعیت پردازش صدای شفاهی
-- مرجع: Astra_REA/docs/13-roadmap.md فاز ۶ («تخته سفید (ذخیره/بازپخش)، ضبط صدا و STT،
-- امتحان شفاهی، پادکست TTS»)، سند ۰۴ بند ۸ (oral_exams با audio_key) و بند ۹ (podcasts)،
-- سند ۰۱ §۳.۳ (تخته سفید: صحنه JSON + تصویر PNG + بازپخش) و §۳.۸ (پادکست دو صدا)،
-- سند ۰۸ §۷ (صدا: Whisper با language=fa و تبدیل با FFmpeg؛ TTS قطعه<۵۰۰ و MP3 نهایی).
-- انطباق‌ها با بند ۹ سند ۰۴: پادکست علاوه بر topic_id اختیاری، material_ids هم دارد چون
-- قرارداد API فاز ۶ (specs/openapi.yaml) درخواست از مواد را هم پشتیبانی می‌کند؛ ستون
-- error پیام فارسی ناموفق‌بودن پردازش را نگه می‌دارد تا صفحه وضعیت را نشان دهد.

BEGIN;

CREATE TABLE podcasts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id     uuid REFERENCES exam_topics(id) ON DELETE SET NULL,
  material_ids uuid[] NOT NULL DEFAULT '{}',
  title        text NOT NULL,
  voice        text NOT NULL DEFAULT 'female' CHECK (voice IN ('female', 'male')),
  script       text,
  audio_key    text,
  duration_sec int,
  status       text NOT NULL DEFAULT 'queued'
               CHECK (status IN ('queued', 'generating', 'ready', 'failed')),
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX podcasts_user_created_idx ON podcasts(user_id, created_at DESC);

CREATE TABLE whiteboards (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      text NOT NULL,
  scene      jsonb NOT NULL,
  png_key    text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX whiteboards_user_created_idx ON whiteboards(user_id, created_at DESC);

-- پاسخ صوتی شفاهی: دو وضعیت میانی پردازش (رونویسی گفتار با STT سرور و نمره‌دهی)
-- و ستون error برای پیام فارسی ناموفق‌بودن؛ audio_key از مایگریشن ۰۰۰۹ هست.
ALTER TABLE oral_exams DROP CONSTRAINT IF EXISTS oral_exams_status_check;
ALTER TABLE oral_exams ADD CONSTRAINT oral_exams_status_check
  CHECK (status IN ('awaiting_answer', 'transcribing', 'grading', 'graded', 'failed'));
ALTER TABLE oral_exams ADD COLUMN IF NOT EXISTS error text;

COMMIT;
