-- 0015_quota_reservations.sql - رزرو اتمیک سهمیه تولید هوش مصنوعی
-- مرجع: PostgreSQL 13.3.5 (Advisory Locks) و سیاست سقف مصرف OWASP LLM10.
-- پیش از تولید (چت، کوییز، امتحان آزمایشی) یک ردیف رزرو کوتاه‌عمر در تراکنش با
-- قفل مشورتی ثبت می‌شود تا درخواست‌های هم‌زمان از سقف پلن عبور نکنند؛ پس از
-- ثبت نتیجه واقعی یا شکست تولید حذف می‌شود و رزرو جامانده پس از ۱۵ دقیقه خودبه‌خود
-- بی‌اثر می‌شود (بیشتر از مهلت ۱۲۰ ثانیه‌ای هر فراخوانی مدل و دو تلاش).

BEGIN;

CREATE TABLE IF NOT EXISTS ai_quota_reservations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature    text NOT NULL CHECK (feature IN ('chat', 'quiz', 'mock_exam')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes'
);
CREATE INDEX IF NOT EXISTS ai_quota_reservations_user_feature_idx
  ON ai_quota_reservations (user_id, feature, expires_at);
CREATE INDEX IF NOT EXISTS ai_quota_reservations_expires_idx
  ON ai_quota_reservations (expires_at);

COMMIT;
