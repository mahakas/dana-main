-- 0013_phase7_remaining.sql - تکمیل باقی‌مانده‌های فاز ۷ (خانواده، معلم، گیمیفیکیشن)
-- مرجع: سند ۰۱ §۳٫۹ (چالش روزانه)، §۳٫۱۰ (تقویم و زمان مطالعه والد، سن دقیق زیر ۱۳)،
-- §۳٫۱۱ و سند ۰۲ §۶٫۸ (ساخت طرح درس و برگه تمرین معلم)، سند ۰۴ بند ۱۲ (نشان‌ها).
-- کد عضویت کلاس: ستون join_code_lookup برای جست‌وجوی ایندکس‌دار HMAC (pepper از env
-- سرور، OWASP Password Storage) کنار هش scrypt قبلی می‌آید تا عضویت دیگر با اسکن
-- همه کلاس‌ها انجام نشود؛ ردیف‌های قدیمی بدون این ستون فقط با مسیر سازگاری قدیمی
-- خوانده می‌شوند و هنگام مصرف موفق کدشان پر می‌شود.

BEGIN;

-- تاریخ تولد دقیق (علاوه بر birth_year تقریبی قدیمی) برای محاسبه دقیق سن زیر ۱۳ سال.
ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date date;

-- جست‌وجوی ایندکس‌دار کد کلاس (HMAC کلیددار با pepper خارج از دیتابیس).
ALTER TABLE teacher_classes ADD COLUMN IF NOT EXISTS join_code_lookup text;
CREATE UNIQUE INDEX IF NOT EXISTS teacher_classes_join_lookup_idx
  ON teacher_classes (join_code_lookup) WHERE join_code_lookup IS NOT NULL;

-- چالش روزانه گیمیفیکیشن: برای هر کاربر در هر روز تهران حداکثر یک ردیف؛
-- اولین پاسخ آن را کامل می‌کند و XP همان لحظه روی ردیف ثبت می‌شود (idempotent).
CREATE TABLE IF NOT EXISTS daily_challenges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day           date NOT NULL,
  title         text NOT NULL,
  prompt        text NOT NULL,
  choices       jsonb NOT NULL,
  correct_index int NOT NULL CHECK (correct_index >= 0 AND correct_index <= 3),
  explanation   text NOT NULL DEFAULT '',
  xp_reward     int NOT NULL DEFAULT 0 CHECK (xp_reward >= 0),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  chosen_index  int,
  xp_awarded    int,
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, day)
);
CREATE INDEX IF NOT EXISTS daily_challenges_user_day_idx ON daily_challenges(user_id, day);

-- زمان مطالعه تجمیع‌شده روزانه از heartbeat صفحه قابل مشاهده (ثانیه، سمت سرور سقف‌دار).
CREATE TABLE IF NOT EXISTS study_time_daily (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        date NOT NULL,
  seconds    int NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

-- طرح درس و برگه تمرین معلم (سند ۰۱ §۳٫۱۱): ساختار تولیدشده JSON است و با همان
-- خروجی PDF/DOCX گزارش‌ها صادر می‌شود؛ پاسخ‌نامه برگه داخل worksheet نگه داشته می‌شود.
CREATE TABLE IF NOT EXISTS teacher_lessons (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id        uuid REFERENCES teacher_classes(id) ON DELETE SET NULL,
  title           text NOT NULL,
  grade           text,
  source_text     text NOT NULL DEFAULT '',
  plan            jsonb NOT NULL,
  worksheet       jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS teacher_lessons_teacher_idx
  ON teacher_lessons(teacher_user_id, created_at DESC);

INSERT INTO badges (code, title_fa, icon) VALUES
  ('first_daily_challenge', 'اولین چالش روزانه', 'check')
ON CONFLICT (code) DO NOTHING;

COMMIT;
