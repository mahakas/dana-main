-- 0001_init.sql - اسکیمای پایه «دانا» (PostgreSQL 16 + pgvector)
-- مرجع: Astra_REA/docs/04-data-model.md
-- قواعد: uuid با gen_random_uuid()، همه زمان‌ها timestamptz، همه پول‌ها BIGINT ریال.
-- این مایگریشن یک‌بار روی دیتابیس تازه اجرا می‌شود.

BEGIN;

-- ===== افزونه‌ها =====
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS vector;     -- embedding (pgvector)
CREATE EXTENSION IF NOT EXISTS citext;     -- users.email
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- جستجوی فارسی/فازی در پنل ادمین

-- ===== Enumها (سند ۰۴، بند ۲) =====
CREATE TYPE user_role AS ENUM ('student', 'parent', 'teacher', 'admin');
CREATE TYPE plan_code AS ENUM ('free', 'plus', 'pro');
CREATE TYPE order_status AS ENUM ('created', 'pending', 'paid', 'fulfilled', 'failed', 'refunded', 'expired');
CREATE TYPE payment_provider AS ENUM ('zarinpal', 'zibal', 'idpay', 'nextpay', 'bazaar', 'myket', 'wallet');
CREATE TYPE payment_status AS ENUM ('created', 'redirected', 'callback_received', 'verified', 'failed', 'expired', 'refunded');
CREATE TYPE mastery_level AS ENUM ('new', 'learning', 'mastered');
CREATE TYPE material_status AS ENUM ('uploaded', 'extracting', 'ready', 'failed');
CREATE TYPE job_status AS ENUM ('queued', 'running', 'done', 'failed');

-- ===== هویت و نشست (سند ۰۴، بند ۳) =====
CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             citext UNIQUE,
  phone             text UNIQUE,
  password_hash     text,                                  -- اختیاری؛ احراز هویت OTP محور است
  name              text NOT NULL,
  role              user_role NOT NULL DEFAULT 'student',
  birth_year        int,
  grade_level       text,                                  -- '7'، '12'، 'uni'
  locale            text NOT NULL DEFAULT 'fa',
  timezone          text NOT NULL DEFAULT 'Asia/Tehran',
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  parent_email      text,                                  -- برای کاربران زیر ۱۳ سال
  parent_consent_at timestamptz,
  is_suspended      boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
CREATE INDEX users_role_idx ON users(role);
CREATE INDEX users_created_at_idx ON users(created_at);

CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_hash text NOT NULL,
  user_agent   text,
  ip           inet,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_refresh_hash_idx ON sessions(refresh_hash);
CREATE INDEX sessions_active_expiry_idx ON sessions(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE otp_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target      text NOT NULL,                               -- ایمیل یا موبایل
  code_hash   text NOT NULL,
  purpose     text NOT NULL,                               -- login | consent | link-child
  attempts    int NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX otp_codes_target_purpose_idx ON otp_codes(target, purpose);
CREATE INDEX otp_codes_expires_at_idx ON otp_codes(expires_at);

-- ===== مواد درسی و RAG (سند ۰۴، بند ۴) =====
CREATE TABLE materials (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  title      text NOT NULL,
  kind       text NOT NULL,                                -- pdf | image | text | audio
  s3_key     text NOT NULL,                                -- کلید فایل در storage (S3/MinIO یا دیسک محلی)
  mime       text NOT NULL,
  bytes      bigint NOT NULL CHECK (bytes >= 0),
  pages      int,
  status     material_status NOT NULL DEFAULT 'uploaded',
  error      text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX materials_user_created_idx ON materials(user_id, created_at DESC);
CREATE INDEX materials_status_idx ON materials(status);

CREATE TABLE material_chunks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id uuid NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  page        int,
  idx         int NOT NULL,
  content     text NOT NULL,
  embedding   vector(1024),                                -- ابعاد باید با مدل embedding هماهنگ باشد (مثلاً BGE-M3)
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX material_chunks_material_id_idx ON material_chunks(material_id);
CREATE INDEX material_chunks_embedding_idx ON material_chunks
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- ===== چت (سند ۰۴، بند ۵) =====
CREATE TABLE chat_threads (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id),
  title        text NOT NULL DEFAULT 'گفتگوی جدید',
  mode         text NOT NULL DEFAULT 'step',               -- step | socratic | quick
  exam_prep_id uuid,                                       -- FK به exam_preps در فاز Exam Prep اضافه می‌شود
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE INDEX chat_threads_user_updated_idx ON chat_threads(user_id, updated_at DESC);

CREATE TABLE chat_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id   uuid NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  role        text NOT NULL,                               -- user | assistant | system
  content     text NOT NULL,
  attachments jsonb NOT NULL DEFAULT '[]',
  tokens_in   int,
  tokens_out  int,
  model       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_thread_created_idx ON chat_messages(thread_id, created_at);

-- ===== کوییز (سند ۰۴، بند ۷ - بخش MVP) =====
CREATE TABLE quizzes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  topic_id   uuid,                                        -- FK به exam_topics در فاز Exam Prep اضافه می‌شود
  title      text NOT NULL,
  status     text NOT NULL DEFAULT 'ready',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quizzes_user_created_idx ON quizzes(user_id, created_at DESC);

CREATE TABLE quiz_questions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id     uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  idx         int NOT NULL,
  type        text NOT NULL,                               -- single | multi | short | essay
  prompt      text NOT NULL,
  options     jsonb,                                       -- [{id,text}]
  answer      jsonb NOT NULL,                              -- کلید تصحیح
  rubric      text,
  explanation text
);
CREATE INDEX quiz_questions_quiz_idx ON quiz_questions(quiz_id, idx);

CREATE TABLE quiz_attempts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id     uuid NOT NULL REFERENCES quizzes(id),
  user_id     uuid NOT NULL REFERENCES users(id),
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  score       int,
  answers     jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX quiz_attempts_quiz_idx ON quiz_attempts(quiz_id);
CREATE INDEX quiz_attempts_user_started_idx ON quiz_attempts(user_id, started_at DESC);

-- ===== کاتالوگ محتوا (سند ۰۴، بند ۱۰) =====
CREATE TABLE subjects (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug      text UNIQUE NOT NULL,
  name_fa   text NOT NULL,
  name_en   text NOT NULL,
  icon      text,
  order_idx int NOT NULL DEFAULT 0
);

CREATE TABLE official_exams (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text UNIQUE NOT NULL,
  name_fa     text NOT NULL,
  country     text,
  description text,
  is_active   boolean NOT NULL DEFAULT true
);

CREATE TABLE official_exam_questions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id     uuid NOT NULL REFERENCES official_exams(id) ON DELETE CASCADE,
  subject_id  uuid REFERENCES subjects(id),
  prompt      text NOT NULL,
  options     jsonb,
  answer      jsonb NOT NULL,
  explanation text,
  difficulty  int NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 5),
  year        int
);
CREATE INDEX official_exam_questions_exam_idx ON official_exam_questions(exam_id);
CREATE INDEX official_exam_questions_subject_idx ON official_exam_questions(subject_id);

-- ===== مالی (سند ۰۴، بند ۱۱ و سند ۰۹) =====
CREATE TABLE plans (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       plan_code NOT NULL,
  interval   text NOT NULL,                               -- month | year
  price_rial bigint NOT NULL CHECK (price_rial >= 0),
  limits     jsonb NOT NULL,                              -- {chatPerDay, quizzesPerDay, ...}
  active     boolean NOT NULL DEFAULT true,
  UNIQUE (code, interval)
);

CREATE TABLE orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id),
  plan_id       uuid REFERENCES plans(id),
  kind          text NOT NULL,                             -- subscription | wallet_topup | addon
  amount_rial   bigint NOT NULL CHECK (amount_rial >= 0),
  discount_rial bigint NOT NULL DEFAULT 0 CHECK (discount_rial >= 0),
  total_rial    bigint NOT NULL CHECK (total_rial >= 0),
  coupon_id     uuid,                                      -- FK به coupons در مایگریشن بعدی/فاز بعد
  status        order_status NOT NULL DEFAULT 'created',
  meta          jsonb NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  paid_at       timestamptz
);
CREATE INDEX orders_user_created_idx ON orders(user_id, created_at DESC);
CREATE INDEX orders_status_idx ON orders(status);
CREATE INDEX orders_created_at_idx ON orders(created_at);

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id),
  provider        payment_provider NOT NULL,
  status          payment_status NOT NULL DEFAULT 'created',
  amount_rial     bigint NOT NULL CHECK (amount_rial > 0),
  authority       text,                                    -- authority زرین‌پال / trackId زیبال / id آیدی‌پی
  ref_id          text,                                    -- شماره مرجع بانکی
  card_pan        text,                                    -- ماسک‌شده؛ هرگز PAN کامل
  raw_callback    jsonb,
  idempotency_key text UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  verified_at     timestamptz
);
CREATE INDEX payments_order_id_idx ON payments(order_id);
CREATE INDEX payments_status_created_idx ON payments(status, created_at);
CREATE INDEX payments_authority_idx ON payments(authority);

CREATE TABLE subscriptions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  plan_id    uuid NOT NULL REFERENCES plans(id),
  status     text NOT NULL DEFAULT 'active'
             CHECK (status IN ('active', 'expired', 'cancelled', 'paused')),
  starts_at  timestamptz NOT NULL DEFAULT now(),
  ends_at    timestamptz NOT NULL,
  source     payment_provider NOT NULL,
  order_id   uuid REFERENCES orders(id),
  auto_renew boolean NOT NULL DEFAULT false
);
CREATE INDEX subscriptions_user_status_idx ON subscriptions(user_id, status);
CREATE INDEX subscriptions_ends_at_idx ON subscriptions(ends_at);

CREATE TABLE wallets (
  user_id      uuid PRIMARY KEY REFERENCES users(id),
  balance_rial bigint NOT NULL DEFAULT 0 CHECK (balance_rial >= 0)
);

CREATE TABLE wallet_transactions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  delta_rial bigint NOT NULL,                              -- مثبت: شارژ، منفی: برداشت
  reason     text NOT NULL,
  order_id   uuid REFERENCES orders(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_transactions_user_created_idx ON wallet_transactions(user_id, created_at DESC);
CREATE INDEX wallet_transactions_order_idx ON wallet_transactions(order_id);

CREATE TABLE coupons (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text UNIQUE NOT NULL,
  percent    int CHECK (percent BETWEEN 0 AND 100),
  max_uses   int,
  used       int NOT NULL DEFAULT 0,
  expires_at timestamptz,
  active     boolean NOT NULL DEFAULT true
);

CREATE TABLE invoices (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id  uuid UNIQUE NOT NULL REFERENCES orders(id),
  number    text UNIQUE NOT NULL,                           -- مثل 1405-000123
  pdf_key   text,
  issued_at timestamptz NOT NULL DEFAULT now()
);

-- ===== اعلان‌ها (سند ۰۴، بند ۱۲ - بخش MVP) =====
CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  kind       text NOT NULL,
  title      text NOT NULL,
  body       text,
  data       jsonb NOT NULL DEFAULT '{}',
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_created_idx ON notifications(user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications(user_id) WHERE read_at IS NULL;

-- ===== عملیات و رصد (سند ۰۴، بند ۱۳) =====
CREATE TABLE ai_usage (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid REFERENCES users(id),
  feature        text NOT NULL,                            -- chat | quiz | embedding | ...
  model          text NOT NULL,
  tokens_in      int NOT NULL DEFAULT 0,
  tokens_out     int NOT NULL DEFAULT 0,
  cost_micro_usd bigint NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_usage_user_created_idx ON ai_usage(user_id, created_at);
CREATE INDEX ai_usage_created_idx ON ai_usage(created_at);

-- دفتر حسابرسی: فقط append. ستون actor_id عمداً FK ندارد تا پس از حذف کاربر هم رکورد بماند.
CREATE TABLE audit_logs (
  id         bigserial PRIMARY KEY,
  actor_id   uuid,
  action     text NOT NULL,
  entity     text,
  entity_id  text,
  diff       jsonb,
  ip         inet,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_actor_created_idx ON audit_logs(actor_id, created_at);
CREATE INDEX audit_logs_entity_idx ON audit_logs(entity, entity_id);
CREATE INDEX audit_logs_created_at_idx ON audit_logs(created_at);

CREATE TABLE outbox (
  id           bigserial PRIMARY KEY,
  topic        text NOT NULL,
  payload      jsonb NOT NULL,
  processed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_unprocessed_idx ON outbox(created_at) WHERE processed_at IS NULL;

COMMIT;
