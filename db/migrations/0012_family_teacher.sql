-- 0012_family_teacher.sql - فاز ۷ (خانواده، معلم، گیمیفیکیشن)
-- مرجع: Astra_REA/docs/13-roadmap.md فاز ۷ («لینک والد با کد، داشبورد، انتقال اشتراک،
-- کلاس معلم، خروجی PDF/DOCX، streak/XP/نشان»؛ دروازه: والد داده فرزند غیرلینک‌شده را
-- نمی‌بیند و streak با Asia/Tehran درست است)، سند ۰۱ §۳٫۹ (گیمیفیکیشن)، §۳٫۱۰
-- (داشبورد والد: کد دعوت ۶ رقمی، نه محتوای پیام‌ها، انتقال اشتراک) و §۳٫۱۱ (فضای
-- معلم: کلاس و کد عضویت)، سند ۰۴ بند ۱۲ (streaks/badges/user_badges)، سند ۰۲
-- §۶٫۷ (صفحه /a/parent) و §۶٫۸ (صفحه /a/teacher).
-- انطباق‌ها: سند ۰۴ برای XP ستون جدا ندارد؛ ستون xp روی streaks آمده تا قرارداد
-- GET /gamification/streak (specs/openapi.yaml) پوشش داده شود. کدهای لینک والد و
-- عضویت کلاس هرگز خام ذخیره نمی‌شوند (هش scrypt مثل OTP) و فقط هنگام ساخت یا
-- بازسازی یک‌بار به کاربر نشان داده می‌شوند.

BEGIN;

-- کد یک‌بارمصرف لینک والد: دانش‌آموز می‌سازد، والد با کد + شماره موبایل دانش‌آموز
-- آن را مصرف می‌کند؛ مصرف یا انقضا یعنی پایان عمر کد (مثل OTP سند ۱۱).
CREATE TABLE family_link_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash     text NOT NULL,
  attempts      int NOT NULL DEFAULT 0,
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz,
  consumed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX family_link_codes_child_idx ON family_link_codes(child_user_id, expires_at DESC);

-- رابطه والد-فرزند؛ مبنای دسترسی رابطه‌محور داشبورد والد (فقط لینک فعال).
CREATE TABLE parent_links (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  revoked_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  CHECK (parent_user_id <> child_user_id)
);
CREATE UNIQUE INDEX parent_links_active_pair_idx
  ON parent_links (parent_user_id, child_user_id) WHERE status = 'active';
CREATE INDEX parent_links_parent_idx ON parent_links(parent_user_id, created_at DESC);
CREATE INDEX parent_links_child_idx ON parent_links(child_user_id, created_at DESC);

-- درخواست نقش (معلم/والد) و تأیید ادمین؛ کاربر عادی با دست‌کاری پروفایل معلم نمی‌شود.
CREATE TABLE role_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('teacher', 'parent')),
  note        text,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE UNIQUE INDEX role_requests_pending_idx
  ON role_requests (user_id, role) WHERE status = 'pending';
CREATE INDEX role_requests_status_created_idx ON role_requests(status, created_at DESC);

-- کلاس معلم؛ کد عضویت هش می‌شود و فقط روی ساخت/بازسازی یک‌بار نشان داده می‌شود.
CREATE TABLE teacher_classes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            text NOT NULL,
  join_code_hash  text NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX teacher_classes_teacher_idx ON teacher_classes(teacher_user_id, created_at DESC);

CREATE TABLE class_members (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id       uuid NOT NULL REFERENCES teacher_classes(id) ON DELETE CASCADE,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at      timestamptz NOT NULL DEFAULT now(),
  removed_at     timestamptz
);
CREATE UNIQUE INDEX class_members_active_idx
  ON class_members (class_id, student_user_id) WHERE removed_at IS NULL;
CREATE INDEX class_members_student_idx ON class_members(student_user_id, joined_at DESC);

-- گیمیفیکیشن (سند ۰۴ بند ۱۲ + ستون xp برای قرارداد streak).
CREATE TABLE streaks (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_streak int NOT NULL DEFAULT 0,
  longest_streak int NOT NULL DEFAULT 0,
  last_day       date,
  xp             int NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE badges (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code     text UNIQUE NOT NULL,
  title_fa text NOT NULL,
  icon     text
);

CREATE TABLE user_badges (
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_id  uuid NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
  earned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, badge_id)
);

INSERT INTO badges (code, title_fa, icon) VALUES
  ('streak_7', '۷ روز پیاپی', 'flame'),
  ('streak_30', '۳۰ روز پیاپی', 'flame'),
  ('first_quiz_complete', 'اولین کوییز کامل', 'quiz'),
  ('first_flashcard_review', 'اولین مرور فلش‌کارت', 'layers'),
  ('first_mock_exam', 'اولین امتحان آزمایشی', 'calendar')
ON CONFLICT (code) DO NOTHING;

COMMIT;
