# گزارش مایگریشن، پشتیبان و سیاست Rollback — School

- **تاریخ:** 2026-12-27
- **مایگریشن:** `db/migrations/0026_school_learning.sql`
- **SHA-256 مایگریشن:** `13acf1b3e792b354b61657bb7f10794d73660b9fd67d8463bc3e5a0055ad56a2`
- **وضعیت روی DB زندهٔ آزمون:** اعمال‌شده و در `schema_migrations` با نسخه `0026_school_learning` و checksum `13acf1b3e792...` ثبت شده است (تاریخ اعمال: 2026-12-27).
- **پشتیبان پیش از اعمال:** `/data/tmp/opencode/dana-backups/schema-before-0026.sql` — اندازهٔ ۱۰۳KB، SHA-256: `38c884e313e80665574793279856004a9b3dce186d7effd944f012f36eef25d3`. این فایل backup اسکیمای پیش از مایگریشن است و خارج از مخزن نگه داشته می‌شود.

## ۱. خلاصهٔ تغییرات اسکیما

مایگریشن کاملاً افزایشی است و هیچ ستون/جدول/ردیف داده‌ای را حذف نمی‌کند. برای هم‌راستایی constraint دامنه و trigger، نسخهٔ قبلی با `DROP CONSTRAINT IF EXISTS` / `DROP TRIGGER IF EXISTS` بازسازی می‌شود؛ این دو عملیات داده‌ای حذف نمی‌کنند.

### ستون‌های افزوده به جدول موجود

- `users`: `province`، `city`، `school_name`، `education_period`، `study_branch`، `study_field`، `teaching_style` (پیش‌فرض `simple`، CHECK پنج روش) و `academic_profile_completed_at`؛ CHECK دورهٔ تحصیلی و گسترش CHECK پایه (`uni` نیز مجاز).
- `chat_threads`: `context` (پیش‌فرض `general`، CHECK `general|school`)، `school_book_id`، `school_chapter_id`، `school_lesson_id`، `school_edition`، `teaching_style` (CHECK پنج روش) و ایندکس `(user_id, context, updated_at DESC)`.
- `quizzes`: `context` (پیش‌فرض `general`، CHECK `general|school`)، `school_book_id`، `school_chapter_id`، `school_lesson_id`، `school_edition` برای اتصال کوییز School به کتاب/درس و ایندکس محدوده.

### جدول‌های جدید (۱۴ جدول)

| جدول | هدف |
|---|---|
| `learner_academic_history` | تاریخچهٔ append-only تغییر پروفایل تحصیلی |
| `school_books` | کتابخانهٔ مشترک و نسخه‌دار کتاب/منبع |
| `school_book_chapters` | فصل‌های کتاب با ترتیب |
| `school_book_lessons` | درس‌های کتاب/فصل |
| `school_book_chunks` | تکه‌های RAG کتاب با embedding و محدودهٔ فصل/درس |
| `learner_school_books` | انتخاب/برداشتن soft کتاب توسط یادگیرنده |
| `learning_evidence_events` | شواهد عینی عملکرد (کوییز/ارزیابی) |
| `school_mastery` | projection تسلط در سطح کتاب/فصل/درس |
| `learner_lesson_progress` | وضعیت مرور FSRS هر درس |
| `learner_study_preferences` | ظرفیت روزانه و تنظیمات برنامه‌ریز |
| `school_calendar_items` | تکالیف/امتحان/ددلاین تقویم یادگیرنده |
| `school_plan_runs` | نسخه‌های اجرای برنامهٔ مطالعه |
| `school_plan_items` | کارهای زمان‌بندی‌شده/تکمیل‌شده/superseded |
| `school_book_versions` | snapshot نسخه‌های کتاب برای audit/بازبینی |

### توابع، Trigger، ایندکس و مجوزها

- تابع `record_learner_academic_history()` و trigger `users_learner_academic_history_trg` روی `UPDATE` فیلدهای تحصیلی users؛ تغییر هم‌زمان را در تاریخچه ثبت می‌کند.
- ایندکس‌های کارایی/جست‌وجو از جمله `school_books_title_trgm_idx`، ایندکس محدودهٔ chunk، HNSW/vector embedding و ایندکس‌های تاریخ/کاربر.
- چهار مجوز `school.read`، `school.write`، `school.publish`، `school.archive` به `admin_permission_catalog` اضافه شدند (جمع ۳۳) و به نقش‌های `owner`، `admin`، `content` (هر چهار) و `analyst` (`school.read`) با `ON CONFLICT DO NOTHING` نگاشت شدند.
- CHECK دامنهٔ `admin_permission_catalog` با افزودن دامنهٔ `school` بازسازی شد.

## ۲. اعتبارسنجی اجراشده

1. **روی DB زندهٔ آزمون:** مایگریشن پس از backup اسکیما اجرا شد؛ `schema_migrations` ردیف `0026_school_learning` را دارد؛ سلامت API `{"status":"ok","db":"ok"}` و `/a/school` کد `200` را برگرداند.
2. **روی دیتابیس تازهٔ PostgreSQL 16.16:** هر ۲۶ مایگریشن از صفر اعمال، `db/seed.sql` اجرا و سه فایل تست PG16 (`p1-integration`، `owner-race`، `outbox-storage-cleanup`) به‌صورت سریال اجرا شدند: **۲۱/۲۱ تست سبز**. دیتابیس موقت پس از تست drop شد.
3. **بدون تغییر منفی داده:** هیچ `DROP TABLE`، `DELETE FROM` داده‌های موجود یا تغییر ستون پولی/مالی در مایگریشن نیست. ستون‌های پول همچنان `BIGINT` هستند و دست نخوردند.
4. **وضعیت RBAC:** هیچ Flag enforcement در این مایگریشن روشن نشد؛ فقط کاتالوگ/نگاشت مجوزها افزایشی به‌روز شد.

### شمارش فعلی داده‌های زندهٔ آزمون (برای ردیابی non-destructive)

| موجودیت | تعداد |
|---|---:|
| `school_books` | ۲ |
| `school_book_chapters` / `lessons` / `chunks` | ۱ / ۱ / ۱ |
| `school_book_versions` | ۲ |
| `learner_school_books` | ۱ |
| `chat_threads` با context=`school` (بدون deleted) | ۱ |
| `chat_threads` با context=`general` (بدون deleted) | ۳ |
| `learning_evidence_events` | ۳ |
| `school_mastery` | ۳ |
| `learner_lesson_progress` | ۱ |
| `school_plan_runs` | ۲ |
| `school_plan_items` | ۶ (۲ `done`، ۱ `planned`، ۳ `superseded`) |
| `school_calendar_items` | ۲ |
| `learner_academic_history` | ۲ |
| `audit_logs` با action `school.%` | ۷ |

## ۳. سیاست Rollback (اجرا نشده)

> **هشدار:** Rollback حذف‌کننده یا بازگردانی مستقیم DB زنده بدون تصمیم صریح مالک ممنوع است. در این مرحله هیچ rollback واقعی انجام نشد.

- **اولویت اول — Forward-fix:** برای هر نقص، ابتدا اصلاح کد/مایگریشن افزایشی جدید (`0027+`) یا خاموش‌کردن مسیر/UI School در لایهٔ اپ اعمال شود؛ داده‌ها و جدول‌ها حفظ شوند.
- **Rollback کد:** تغییرات uncommitted هستند و rollback خودکار Git وجود ندارد. بازگشت به رفتار قبل از School صرفاً با patch/revert و تصمیم مالک ممکن است؛ نکتهٔ مهم اینکه کد قدیمی `context='general'` را در چت فیلتر نمی‌کرد، پس بازگشت کد بدون قرنطینهٔ threadهای School می‌تواند جداسازی چت را نقض کند. بنابراین rollback کد باید همراه با خاموش‌کردن School یا پاک‌سازی کنترل‌شدهٔ دادهٔ آزمون در محیط غیرتولیدی و تصمیم مالک باشد.
- **Rollback دیتابیس:** مسیر امن پیشنهادی، توقف نوشتن‌ها، تهیهٔ dump جدید، بازگردانی `schema-before-0026.sql` فقط روی یک دیتابیس **isolated** و مقایسه/اعتبارسنجی است؛ سپس در صورت تأیید صریح مالک و برنامهٔ downtime می‌توان restore زنده را انجام داد. اسکریپت down خودکار نوشته/اجرا نشد چون حذف ۱۴ جدول و ستون‌ها بالقوه مخرب است.
- **بازیابی فایل/سرویس:** backup اسکیما در `/data/tmp/opencode/dana-backups/schema-before-0026.sql` است؛ این backup فقط DDL اسکیماست نه dump دادهٔ کامل. برای restore کامل داده به backup کامل دیتابیس (خارج از این مرحله) نیاز است. **Backup/restore drill انجام نشده و باید پیش از هر عملیات تولیدی با تصمیم مالک اجرا شود.**
- **Rollback مجوزها:** چهار مجوز School و نگاشت‌هایشان افزایشی‌اند؛ حذف آن‌ها نیز فقط با مایگریشن بررسی‌شده و مجوز مالک انجام شود، نه با SQL دستی روی DB زنده.
