# پایگاه داده دانا (Database)

## ۱. نمای کلی

- **موتور:** PostgreSQL 16 با افزونه‌های `vector` (pgvector 1.0.0)، `pg_trgm` و `pgcrypto`.
- **مهاجرت‌ها:** فایل‌های SQL شماره‌دار در [`db/migrations/`](../db/migrations). تنها مهاجرت موجود `0001_init.sql` است که **۵۸ جدول دامنه** + جدول `schema_migrations` می‌سازد. در محیط توسعه ۱۲۱ ایندکس روی schema عمومی وجود دارد (شامل کلیدهای اصلی).
- **اجرا:** `pnpm db:migrate` (اعمال مهاجرت‌های جدید)، `pnpm db:seed` (داده‌های اولیه، ایدمپوتنت)، `pnpm db:reset` (حذف کامل schema عمومی، مهاجرت و seed مجدد — فقط توسعه).
- **تراکنش مهاجرت:** هر فایل در یک تراکنش اجرا و پس از موفقیت در `schema_migrations(name, applied_at)` ثبت می‌شود.

### قراردادها

| موضوع | قرارداد |
| --- | --- |
| شناسه‌ها | `uuid` با پیش‌فرض `gen_random_uuid()` (به‌جز جدول‌های گزارش `audit_logs` و `settings_history` که `bigserial` دارند) |
| زمان‌ها | `timestamptz` با پیش‌فرض `now()`؛ تاریخ‌های تقویمی (روز امتحان، چالش روز، streak) از نوع `date` |
| پول | `bigint` به **ریال**: `price_rial`، `amount_rial`، `discount_rial`، `payable_rial`، `balance_rial`، `balance_after`، `cost_rial` |
| JSON | `jsonb` برای ساختارهای انعطاف‌پذیر (محدودیت پلن، پاسخ‌ها، تحلیل، اسنپ‌شات، صحنهٔ تخته) |
| به‌روزرسانی خودکار | تریگر `set_updated_at()` روی جدول‌های دارای `updated_at` |
| حذف | بیشتر روابط فرزند `ON DELETE CASCADE`؛ کاربران به‌صورت نرم (`deleted_at`) حذف می‌شوند |
| مالکیت داده | در سطح برنامه و با شرط `user_id = req.auth.id` اعمال می‌شود؛ **RLS فعال نیست** |
| تبدیل BIGINT | `pg` نوع `int8` را در `apps/api/src/db/pool.ts` و `apps/worker/src/index.ts` به `number` تبدیل می‌کند |

## ۲. جدول‌ها به تفکیک دامنه

### ۲.۱ هویت و دسترسی (۵ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `users` | `id`, `phone` (یکتا), `name`, `bio`, `grade_level` (۱–۱۲), `role` (`student/parent/teacher/admin`), `status` (`active/suspended/pending_deletion`), `xp`, `locale`, `theme`, `last_seen_at`, `deleted_at` | حساب کاربران |
| `sessions` | `id`, `user_id`, `refresh_token_hash` (یکتا), `user_agent`, `ip`, `expires_at`, `revoked_at`, `replaced_by` | نشست‌های Refresh؛ `replaced_by` زنجیرهٔ چرخش را نگه می‌دارد |
| `otp_codes` | `phone`, `purpose`, `code_hash`, `attempts`, `ip`, `expires_at`, `consumed_at` | کدهای یک‌بارمصرف (فقط hash)؛ ایندکس `(phone, created_at DESC)` برای محدودیت نرخ |
| `user_consents` | `user_id`, `kind`, `version`, `accepted_at`, `ip` | رضایت‌نامه‌ها با نسخه |
| `admin_members` | `user_id` (PK), `role` (`owner/admin/support/finance/content/moderator/analyst`), `created_at` | نقش‌های کارکنان؛ `users.role='admin'` باید هم‌زمان با این جدول مدیریت شود |

### ۲.۲ محتوا و RAG (۵ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `subjects` | `slug` (یکتا), `title_fa`, `title_en`, `grade_level`, `order_index` | ۱۲ درس seed شده |
| `materials` | `user_id`, `subject_id`, `title`, `kind` (`pdf/docx/txt/md/image`), `status`, `storage_key`, `mime`, `size_bytes`, `page_count`, `language`, `extracted_text`, `error` | فایل‌های کتابخانهٔ کاربر |
| `material_chunks` | `material_id`, `page`, `idx`, `content`, `tokens`, `embedding vector(1024)`, `tsv tsvector` | قطعه‌های متنی برای RAG |
| `chat_threads` | `user_id`, `title`, `mode` (`step/socratic`), `pinned`, `material_ids uuid[]`, `last_message_at` | گفتگوها |
| `chat_messages` | `thread_id`, `user_id`, `role`, `content`, `mode`, `citations jsonb`, `attachment_id`, `tokens_in/out`, `model` | پیام‌ها با ارجاع‌ها |

ایندکس‌های کلیدی `material_chunks`:
- `material_chunks_tsv_idx` — GIN روی `tsv` (جست‌وجوی متنی).
- `material_chunks_embedding_idx` — HNSW با `vector_cosine_ops` (جست‌وجوی برداری).
- `material_chunks_trgm_idx` — GIN با `gin_trgm_ops` روی `content` (تطابق تقریبی/زیررشته).
- `chat_threads_title_trgm` — جست‌وجوی عنوان گفتگو.

> `embedding` باید با `AI_EMBEDDING_DIM` (پیش‌فرض ۱۰۲۴) هم‌خوان باشد. تغییر ابعاد نیازمند مهاجرت جدید و ایندکس مجدد همهٔ مواد است.

### ۲.۳ یادگیری: کوییز، فلش‌کارت، برنامهٔ امتحان (۷ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `quizzes` | `user_id`, `title`, `topic`, `difficulty`, `status` | کوییزها |
| `quiz_questions` | `quiz_id`, `idx`, `type` (`single_choice/multiple_choice/short_answer/essay`), `prompt`, `options`, `answer`, `explanation`, `points` | سؤال‌ها |
| `quiz_attempts` | `quiz_id`, `user_id`, `started_at`, `finished_at`, `score`, `max_score`, `answers`, `analysis` | تلاش‌ها و تحلیل |
| `flashcards` | `user_id`, `material_id`, `front`, `back`, `ease numeric(5,3)`, `interval_days`, `repetitions`, `due_at`, `last_reviewed_at` | کارت‌ها با وضعیت SM-2 |
| `flashcard_reviews` | `card_id`, `user_id`, `rating` (`again/hard/good/easy`), `prev_interval`, `next_interval` | تاریخچهٔ مرور |
| `exam_preps` | `user_id`, `title`, `exam_date`, `material_id`, `share_token` | برنامه‌های امتحان |
| `exam_topics` | `prep_id`, `title`, `priority`, `mastery`, `planned_minutes`, `done_minutes`, `order_index`, `scheduled_for` | موضوعات و پیشرفت |

### ۲.۴ امتحانات: آرشیو رسمی، آزمایشی، شفاهی (۸ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `official_exams` | `country`, `grade_level`, `subject_id`, `exam_type`, `year`, `title`, `source`, `version`, `status`, `published_at` | امتحانات آرشیو |
| `official_exam_questions` | `exam_id`, `idx`, `prompt`, `options`, `answer`, `explanation`, `topic`, `points` | سؤال‌های آرشیو |
| `official_exam_versions` | `exam_id`, `version`, `snapshot jsonb`, `created_by` | نسخه‌های منتشرشده (snapshot کامل) |
| `official_exam_attempts` | `exam_id`, `user_id`, `started_at`, `submitted_at`, `answers`, `score`, `max_score`, `analysis` | پاسخ‌های کاربران |
| `mock_exams` | `user_id`, `title`, `duration_minutes`, `total_points`, `status` | آزمون‌های آزمایشی کاربر |
| `mock_exam_questions` | `mock_id`, `idx`, `type`, `prompt`, `options`, `answer`, `explanation`, `topic`, `points` | سؤال‌های آزمایشی |
| `mock_attempts` | `mock_id`, `user_id`, `started_at`, `submitted_at`, `auto_submitted`, `answers`, `score`, `max_score`, `analysis` | تلاش‌های آزمایشی |
| `oral_exams` | `user_id`, `subject`, `topic`, `status`, `questions`, `answers`, `transcript`, `score`, `feedback`, `audio_key` | امتحان‌های شفاهی |

### ۲.۵ رسانه و ابزار (۲ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `podcasts` | `user_id`, `material_id`, `title`, `status`, `script jsonb`, `audio_key`, `duration_sec`, `progress`, `error` | پادکست‌ها؛ وضعیت‌های `queued/scripting/synthesizing/ready/failed` |
| `whiteboards` | `user_id`, `title`, `scene jsonb` | صحنهٔ تخته‌سفید |

### ۲.۶ خانواده و آموزش (۵ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `family_links` | `parent_user_id`, `child_user_id`, `code` (یکتا), `status`, `consent_at` | پیوند والد–فرزند |
| `teacher_classes` | `teacher_id`, `subject_id`, `title`, `join_code` (یکتا) | کلاس‌های معلم |
| `class_members` | `class_id`, `student_id`, `joined_at` | عضویت دانش‌آموزان |
| `teacher_lessons` | `teacher_id`, `class_id`, `title`, `kind`, `content jsonb` | طرح درس‌ها |
| `teacher_requests` | `user_id` (PK), `bio`, `status`, `reviewed_by`, `reviewed_at` | درخواست‌های نقش معلم |

### ۲.۷ گیمیفیکیشن (۸ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `streaks` | `user_id` (PK), `current_streak`, `longest_streak`, `last_active_date` | زنجیرهٔ روزهای فعالیت |
| `badges` | `slug`, `title_fa`, `title_en`, `description`, `icon`, `tier`, `criteria jsonb` | تعریف نشان‌ها (seed) |
| `user_badges` | `user_id`, `badge_id`, `awarded_at` | نشان‌های کسب‌شده |
| `daily_challenges` | `challenge_date`, `grade_level`, `subject_id`, `prompt`, `options`, `answer`, `explanation`, `xp` | چالش روز (یکتا برای هر تاریخ/پایه) |
| `daily_challenge_attempts` | `challenge_id`, `user_id`, `correct` | پاسخ‌های چالش |
| `xp_events` | `user_id`, `reason`, `xp`, `ref` | تاریخچهٔ XP (برای سقف‌های روزانه) |
| `study_sessions` | `user_id`, `kind`, `minutes`, `ref` | زمان مطالعه ثبت‌شده |
| `learning_profiles` | `user_id` (PK), `level`, `pace`, `strengths`, `weaknesses` | پروفایل یادگیری (آماده برای شخصی‌سازی) |

### ۲.۸ مالی و اشتراک (۱۰ جدول)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `plans` | `slug` (یکتا), `title_fa/en`, `description`, `price_rial bigint`, `interval`, `limits jsonb`, `features jsonb`, `is_active`, `sort` | پلن‌ها؛ ۴ پلن seed شده |
| `subscriptions` | `user_id`, `plan_id`, `status`, `started_at`, `current_period_end`, `canceled_at` | اشتراک‌های فعال/منقضی |
| `coupons` | `code` (یکتا), `percent`, `max_uses`, `uses`, `expires_at`, `is_active` | کدهای تخفیف درصدی |
| `orders` | `user_id`, `kind` (`subscription/wallet_topup`), `plan_id`, `amount_rial`, `discount_rial`, `payable_rial`, `coupon_id`, `status` (`pending/paid/canceled/failed`), `paid_at` | سفارش‌ها |
| `payments` | `order_id`, `provider`, `authority`, `ref_id`, `amount_rial`, `status`, `raw`, `verified_at` | تراکنش‌های درگاه |
| `refunds` | `payment_id`, `amount_rial`, `reason`, `status`, `requested_by`, `approved_by`, `decided_at` | درخواست/تصمیم بازپرداخت |
| `wallets` | `user_id` (PK), `balance_rial bigint` | کیف پول |
| `wallet_transactions` | `user_id`, `amount_rial`, `kind`, `ref`, `balance_after bigint` | گردش کیف پول |
| `invoices` | `order_id`, `number`, `pdf_key`, `issued_at` | فاکتورها (فایل PDF تولید نمی‌شود؛ شماره و رکورد صادر می‌شود) |
| `iap_receipts` | `user_id`, `store`, `sku`, `token`, `status`, `raw` | رسیدهای خرید درون‌برنامه‌ای |

### ۲.۹ سیستم، اعلان و ممیزی (۸ جدول + `schema_migrations`)

| جدول | ستون‌های کلیدی | توضیح |
| --- | --- | --- |
| `notifications` | `user_id`, `kind`, `title`, `body`, `link`, `read_at` | اعلان‌های داخل برنامه |
| `ai_usage` | `user_id`, `feature`, `model`, `tokens_in/out`, `credits`, `cost_rial` | مصرف تسویه‌شدهٔ AI |
| `ai_quota_reservations` | `user_id`, `feature`, `credits`, `status`, `expires_at` | رزرو سهمیه پیش از فراخوانی AI |
| `runtime_settings` | `key` (PK), `value jsonb`, `updated_by`, `updated_at` | تنظیمات قابل تغییر توسط مدیر |
| `settings_history` | `key`, `old_value`, `new_value`, `changed_by`, `changed_at` | تاریخچهٔ تغییر تنظیمات |
| `admin_approvals` | `action`, `payload`, `reason`, `requested_by`, `approved_by`, `status`, `decided_at` | جدول آماده برای تأیید دو مرحله‌ای (فعلاً در جریان اصلی استفاده نمی‌شود) |
| `audit_logs` | `actor_id`, `action`, `entity`, `entity_id`, `before`, `after`, `reason`, `ip`, `created_at` | گزارش ممیزی عملیات حساس |
| `content_import_jobs` | `admin_id`, `kind`, `filename`, `status`, `report`, `finished_at` | نتیجهٔ ورود دسته‌ای محتوا |
| `schema_migrations` | `name` (PK), `applied_at` | مدیریت مهاجرت‌ها |

## ۳. داده‌های اولیه (Seed)

`pnpm db:seed` (فایل `apps/api/src/db/seed.ts`) به‌صورت ایدمپوتنت ایجاد می‌کند:

- **۱۲ درس:** ریاضی، هندسه، فیزیک، شیمی، زیست‌شناسی، علوم تجربی، ادبیات فارسی، عربی، زبان انگلیسی، مطالعات اجتماعی، آمار و احتمال، علوم کامپیوتر (با عنوان فارسی/انگلیسی).
- **۱۰ نشان:** اولین پرسش، اولین جزوه، اولین کوییز، اولین فلش‌کارت، اولین برنامهٔ امتحان، اولین پادکست و نشان‌های streak، مرور فلش‌کارت، آزمون آزمایشی و سطح ۵ (تعریف نشان‌ها در `apps/api/src/db/seed.ts`).
- **۴ پلن:** رایگان (۰)، نقره‌ای (۱٬۴۹۰٬۰۰۰ ریال ماهانه)، طلایی (۲٬۴۹۰٬۰۰۰ ریال ماهانه)، طلایی سالانه (۲۴٬۹۰۰٬۰۰۰ ریال سالانه). پلن‌های موجود با اجرای مجدد seed بازنویسی نمی‌شوند تا ویرایش‌های مدیر حفظ شوند.
- **تنظیمات پیش‌فرض runtime:** ۸ کلید `features` (۱۷ پرچم)، `general`، `materials`، `rag`، `ai`، `chat`، `payments` و `pwa`. ۲۰ کلید مجاز در `SETTING_KEYS` تعریف شده‌اند و مدیر می‌تواند بقیه را هم ایجاد کند. مقادیر موجود بازنویسی نمی‌شوند.
- **آرشیو نمونه:** ۲ امتحان نمونه با عنوان و توضیح صریح «نمونه (غیررسمی)» همراه با سؤال.
- **چالش روز:** یک چالش برای امروز (در صورت نبود چالش).

## ۴. پشتیبان‌گیری و بازیابی

```powershell
pnpm db:backup                                        # خروجی SQL + آرشیو storage در backups/
node scripts/restore.mjs backups/dana-db-<زمان>.sql --yes   # بازیابی دیتابیس
```

- `scripts/backup.mjs` با `pg_dump` داخل کانتینر `dana-postgres` یک فایل `dana-db-<timestamp>.sql` و در صورت وجود فایل در `storage/` یک `dana-storage-<timestamp>.tar` در پوشهٔ `backups/` می‌سازد (`--out` برای مسیر دلخواه؛ `PG_CONTAINER`/`PG_USER`/`PG_DB` قابل تنظیم).
- `scripts/restore.mjs` فایل SQL را در یک تراکنش به کانتینر بازمی‌گرداند و **آرشیو storage را به‌طور خودکار بازیابی نمی‌کند**؛ در صورت وجود `dana-storage-*.tar` آن را دستی در ریشهٔ پروژه استخراج کنید.
- **وضعیت تست:** این دو اسکریپت نوشته شده‌اند اما هنوز به‌صورت واقعی اجرا و آزمون نشده‌اند؛ پیش از اتکا در تولید حتماً روی یک محیط آزمایشی تست شوند. برای محیط تولید، پشتیبان‌گیری حجم `dana_pgdata` در کنار `pg_dump` توصیه می‌شود.

## ۵. نکات عملیاتی

- **بازنشانی توسعه:** `pnpm db:reset` داده‌ها را کاملاً پاک می‌کند (از جمله داده‌های E2E و کاربران تست).
- **بزرگ‌شدن جدول‌ها:** `otp_codes`، `sessions`، اعلان‌های قدیمی، رزروهای AI منقضی و پادکست‌های ناتمام توسط Worker پاک‌سازی/به‌روزرسانی می‌شوند.
- **محدودیت OTP:** جدول `otp_codes` مبنای محدودیت ۴ کد در ۱۰ دقیقه است؛ برای رفع قفل در توسعه می‌توان ردیف‌های یک شماره را حذف کرد.
- **ایندکس برداری:** HNSW با `vector_cosine_ops` ساخته شده؛ بازیابی در `apps/api/src/lib/rag.ts` فاصلهٔ کسینوسی را به امتیاز تبدیل و با امتیاز کلیدواژه‌ای ادغام می‌کند.
- **مهاجرت بعدی:** فایل جدید با شمارهٔ بعدی (مثلاً `0002_xxx.sql`) اضافه کنید؛ `0001_init.sql` را ویرایش نکنید.
