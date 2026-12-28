# DANA — Migration & Rollback Register

- تاریخ: 2026-12-27
- شاخه: `test/final-verification` — baseline `8986222`
- قاعده: هر مهاجرت باید افزایشی، تراکنشی و برگشت‌پذیر باشد؛ شمارش با فرمان واقعی، نه تخمین.

## وضعیت تاریخچهٔ مهاجرت در دیتابیس اصلی

| سنجه | مقدار | فرمان |
| --- | --- | --- |
| فایل مهاجرت | ۲۷ | `ls db/migrations/*.sql` |
| ردیف در `schema_migrations` | ۲۷ | `SELECT count(*) FROM schema_migrations` |
| قدیمی‌ترین نسخه | `0001_init` | — |
| جدیدترین نسخه | `0027_personal_notebook` | — |
| جدول در دیتابیس اصلی | ۸۸ | `information_schema.tables` |
| جدول‌هایی که مهاجرت‌ها می‌سازند | ۸۴ | اجرای کامل زنجیره روی دیتابیس موقت |

## دستورهای مخرب در مهاجرت‌ها

جست‌وجوی `DROP TABLE`، `DROP COLUMN`، `TRUNCATE` و `DELETE FROM` در همهٔ ۲۷ فایل مهاجرت **هیچ نتیجه‌ای نداد**. مهاجرت‌های فعلی هیچ دادهٔ موجودی را حذف نمی‌کنند.

## جدول‌های میراثی بدون مهاجرت (اختلاف ۸۴ با ۸۸)

چهار جدول در دیتابیس اصلی وجود دارند که هیچ فایل مهاجرت یا کدی در مخزن فعلی آن‌ها را نمی‌سازد یا نمی‌خواند. این‌ها بازماندهٔ نسخهٔ پیشین پروژه هستند و **دست‌نخورده** ماندند:

| جدول | تعداد ردیف | توضیح |
| --- | --- | --- |
| `focus_sessions` | ۰ | جدول خالی |
| `focus_events` | ۰ | جدول خالی |
| `study_activities` | ۰ | جدول خالی |
| `study_spaces` | ۱ | یک ردیف با شناسهٔ `guest:` از نسخهٔ قدیم |

درس آموخته: `schema_migrations` کامل است اما لزوماً همهٔ جدول‌های موجود را توصیف نمی‌کند؛ مقایسهٔ جدول‌های واقعی با مجموعهٔ مهاجرت‌ها یک بررسی لازم است. حذف این جدول‌ها بدون تصمیم مالک انجام نشد (حذف داده ممنوع است).

## تست واقعی rollback مهاجرت ۰۰۲۷

اجرا روی دیتابیس موقت تازه `dana_rb2_1798351894` که از دیتابیس اصلی جدا بود:

| گام | فرمان | نتیجه |
| --- | --- | --- |
| ساخت دیتابیس موقت | `CREATE DATABASE` | موفق |
| اعمال کل زنجیرهٔ ۲۷ مهاجرت | `bash scripts/migrate.sh` | «همهٔ مایگریشن‌ها اعمال شده‌اند» |
| جدول‌های ساخته‌شده | `information_schema.tables` | ۸۴ |
| جدول‌های دفترچه پیش از rollback | `table_name LIKE 'notebook%'` | ۵ |
| ایندکس‌های دفترچه پیش از rollback | `pg_indexes` | ۱۶ |
| rollback با ۵ `DROP TABLE` در ترتیب معکوس وابستگی | تراکنش واحد | `COMMIT` |
| جدول‌های دفترچه پس از rollback | همان کوئری | ۰ |
| ایندکس‌های دفترچه پس از rollback | همان کوئری | ۰ |
| اعمال دوبارهٔ مهاجرت | `psql -f 0027_...sql` | ۱۵ دستور `CREATE` بدون خطا |
| جدول‌های دفترچه پس از اعمال دوباره | همان کوئری | ۵ |

نتیجه: مهاجرت ۰۰۲۷ هم پیش‌رو قابل اعمال است، هم با پنج `DROP` در ترتیب معکوس کامل برگشت می‌خورد، و هم دوباره‌اجرا (idempotent) جدول‌ها را برمی‌گرداند.

## نکتهٔ روش‌شناختی

اجرای مستقیم `psql -f 0027_...sql` روی دیتابیس خالی **ناموفق** است چون جدول `users` را از مهاجرت‌های قبلی لازم دارد. توالی درست این است که کل زنجیره با `scripts/migrate.sh` اجرا شود، سپس rollback همان مهاجرت هدف انجام شود. نتیجهٔ تلاش اول (۰ جدول) نامعتبر بود و در این رجیستر به‌عنوان شاهد پذیرفته نشد.

## قالب rollback برای مهاجرت‌های آینده

هر مهاجرت تازه باید این چهار چیز را داشته باشد و در همین رجیستر ثبت شود:

1. ترتیب معکوس `DROP TABLE` با احترام به کلیدهای خارجی.
2. دستور `DROP INDEX` یا اتکا به `DROP TABLE` که ایندکس‌ها را می‌برد.
3. سنجهٔ «پیش» و «پس» (تعداد جدول و تعداد ایندکس).
4. گام اعمال دوباره برای اثبات idempotent بودن.

## دیتابیس‌های موقت

| دیتابیس | استفاده | وضعیت |
| --- | --- | --- |
| `dana_rb_test_1798351850` | تلاش اول نامعتبر | پاک شد |
| `dana_rb2_1798351894` | شاهد معتبر rollback | پاک شد |

### دیتابیس‌های موقت قدیمی که دست نخوردند

این سه دیتابیس از بررسی‌های پیشین باقی مانده‌اند و طبق قاعدهٔ «حذف بدون تأیید ممنوع» پاک نشدند:

| دیتابیس | جدول | حجم |
| --- | --- | --- |
| `dana_note_test_1798348729` | ۸۳ | ۱۵ MB |
| `dana_verify` | ۶۵ | ۱۳ MB |
| `dana_verify_fresh` | ۶۵ | ۱۳ MB |

پاک‌سازی این سه با تأیید مالک انجام می‌شود.

---

## مهاجرت‌های ۰۰۲۹، ۰۰۳۰، ۰۰۳۱، ۰۰۳۲، ۰۰۳۳ (کنکور)

تاریخ: 2026-12-27 — همه فقط روی دیتابیس تست `dana_konkur_pg_test` اجرا شدند.
دیتابیس اصلی `dana` در آن مرحله روی `0030` ماند و دست‌نخورده بود.

| نسخه | فایل | نوع تغییر | برگشت‌پذیر | وضعیت روی تست |
| --- | --- | --- | --- | --- |
| ۰۰۲۹ | `0029_konkur_blueprint_source_exam.sql` | ستون `official_exam_id` + FK `ON DELETE RESTRICT` + ایندکس | `DROP CONSTRAINT` + `DROP INDEX` | اعمال شد |
| ۰۰۳۰ | `0030_konkur_blueprint_snapshot.sql` | ستون `question_snapshot jsonb` + ایندکس جزئی | `DROP COLUMN` | اعمال شد |
| ۰۰۳۱ | `0031_konkur_blueprint_subject_reference.sql` | تغییر FK از `konkur_subjects(id)` به `subjects(slug)` | معکوس‌کردن FK (مستند در فایل) | اعمال شد |
| ۰۰۳۲ | `0032_konkur_blueprint_items_immutability.sql` | Trigger محافظ اقلام (`DA001`) | `DROP TRIGGER` + `DROP FUNCTION` | اعمال + Rollback + اعمال دوباره |
| ۰۰۳۳ | `0033_konkur_blueprint_lifecycle_immutability.sql` | Trigger چرخهٔ عمر (`DA002`/`DA003`) | `DROP TRIGGER` + `DROP FUNCTION` | اعمال + Rollback + اعمال دوباره |

### شاهد اجرای Rollback ۰۰۳۲/۰۰۳۳ روی `dana_konkur_pg_test`

| گام | فرمان | نتیجه |
| --- | --- | --- |
| پیش از Rollback | `pg_trigger` روی دو جدول | ۲ Trigger، ۲ تابع |
| Rollback | `DROP TRIGGER` + `DROP FUNCTION` برای هر دو | هر دو حذف شدند |
| پس از Rollback | همان کوئری | Trigger=۰، تابع=۰ |
| اعمال دوباره | `psql -f 0032…sql` و `-f 0033…sql` | هر دو موفق |
| پس از اعمال دوباره | همان کوئری | هر دو Trigger برگشتند |

### نکتهٔ داده‌ای ۰۰۳۳

پیش‌شرط اولیه (توقف در صورت وجود نسخهٔ `published` بدون Snapshot) روی ۲ ردیف باقی‌مانده از اجرای قبلی تست فعال شد. این ردیف‌ها دادهٔ اصلی نیستند (پیشوند `konkur-pgtest-`). پیش‌شرط به `NOTICE` تغییر یافت تا نسخه‌های منتشرشدهٔ قدیمی بتوانند دقیقاً یک بار Snapshot نخست خود را بنویسند و پس از آن نیز تغییرناپذیر بمانند. این تصمیم فنی در Decision Register ثبت شد.

---

## مهاجرت‌های ۰۰۳۴ و ۰۰۳۵ (سخت‌کردن چرخهٔ عمر و بازسازی محدود میراثی)

تاریخ: 2026-12-27 — فقط روی دیتابیس تست `dana_konkur_pg_test` اعمال شدند.
دیتابیس اصلی/توسعه `dana` همچنان روی `0030` و دست‌نخورده از مهاجرت‌های تازه است.

| نسخه | فایل | نوع تغییر | برگشت‌پذیر (Rollback) | وضعیت روی تست |
| --- | --- | --- | --- | --- |
| ۰۰۳۴ | `0034_konkur_blueprint_lifecycle_hardening.sql` | جایگزینی تابع `konkur_blueprints_lifecycle_guard_fn` و Trigger `konkur_blueprints_lifecycle_guard` (BEFORE UPDATE OR DELETE)؛ قفل UPDATE/DELETE نسخهٔ `published`/`retired`، Snapshot نخست فقط با GUC تراکنشی `dana.konkur_backfill` | `CREATE OR REPLACE FUNCTION` با بدنهٔ ۰۰۳۳ + `CREATE OR REPLACE TRIGGER` (بدون DROP؛ طبق سرصفحهٔ فایل) | اعمال شد؛ ۱۵ سنجهٔ مستقیم SQL + ۵ تست محافظ |
| ۰۰۳۵ | `0035_konkur_legacy_items_import.sql` | جایگزینی تابع `konkur_blueprint_items_guard`؛ پرچم تراکنشی `dana.konkur_legacy_import` فقط INSERT اقلام روی والد غیر`draft` را باز می‌کند؛ UPDATE/DELETE همچنان `DA001` | `CREATE OR REPLACE FUNCTION` با بدنهٔ ۰۰۳۲ (رجوع به `0032_konkur_blueprint_items_immutability.sql`) | اعمال شد؛ تست بازسازی نسخهٔ میراثی `seedLegacyPublished` + هم‌زمانی |

### شاهد پاک‌سازی دیتابیس تست با محافظ‌های فعال

| گام | نتیجه |
| --- | --- |
| Dry Run اسکریپت پاک‌سازی | ۲۶۹ Blueprint، ۳۵ Attempt، ۱۳۱ Audit، ۲۵۱ آزمون، ۵۰۲ سؤال، ۵۰۲ کاربر پیشوندی؛ هیچ حذفی انجام نشد |
| تلاش `--apply` با DELETE مستقیم (نسخهٔ اولیه) | `ERROR: blueprint … در وضعیت published است و اقلامش تغییرناپذیرند` (`DA001`)؛ تراکنش برگشت؛ این نشان داد محافظ‌ها درست کار می‌کنند |
| نسخهٔ نهایی `--apply`: `DROP DATABASE dana_konkur_pg_test WITH (FORCE)` + `CREATE DATABASE … OWNER dana` + `bash scripts/migrate.sh` | موفق: ۳۵ مهاجرت اعمال شد، ۰ Blueprint، ۰ Attempt، ۰ Audit |
| اجرای دوبارهٔ ۲۷ تست PG روی دیتابیس تازه‌ساخته | ۲۷/۲۷ قبول؛ سپس پاک‌سازی دوباره → ۰ ردیف |

هیچ Triggerای برای پاک‌سازی خاموش یا حذف نشد؛ `scripts/pg-konkur-test-cleanup.sh` هنوز Dry Run پیش‌فرض دارد و برای حذف واقعی هم `--apply` و هم `--confirm-db=dana_konkur_pg_test` می‌خواهد.

### گارد نسخهٔ Runner و CI

CI تازه (`.github/workflows/ci.yml`) دو job `konkur-pg16` و `e2e-konkur` دارد؛ هر دو PostgreSQL 16 (`mirror.gcr.io/pgvector/pgvector:pg16`) دارند و مهاجرت‌ها را با همان `scripts/migrate.sh` از صفر روی دیتابیس تازه اجرا می‌کنند. هیچ Secret واقعی در workflow نیست؛ `JWT_SECRET` فقط یک placeholder آزمایشی CI است. شاهد اجرای واقعی این jobها پس از push از GitHub Actions خوانده می‌شود.


---

## مهاجرت‌های ۰۰۳۶، ۰۰۳۷ و ۰۰۳۸ (فازهای ۲۰ تا ۲۲)

تاریخ: 2026-12-28 — روی `dana_konkur_pg_test` و (پس از پشتیبان‌گیری خارج از مخزن `/data/tmp/opencode/dana-dev-pre-0038.sql`) روی دیتابیس توسعه/اصلی `dana` با `scripts/migrate.sh` اعمال شدند. اکنون هر دو دیتابیس روی `0038_video_ai_generation` (۳۸ مهاجرت) هستند.

| نسخه | فایل | نوع تغییر | برگشت‌پذیر (Rollback) | وضعیت |
| --- | --- | --- | --- | --- |
| ۰۰۳۶ | `0036_counsel_admission_support.sql` | ۶ جدول مشاوره + ۳ Trigger/تابع محافظ (`DC001`/`DC002` منع ویرایش/حذف منابع و برنامه‌های تأییدشده/منتشرشده) | `DROP TRIGGER`ها، `DROP FUNCTION`ها و `DROP TABLE` در ترتیب معکوس وابستگی | اعمال شد؛ Rollback + اعمال دوباره آزمایش شد |
| ۰۰۳۷ | `0037_video_library.sql` | ۳ جدول ویدئو + Trigger `video_items_guard` (`DV001`/`DV002`) + افزونهٔ `pg_trgm` + ایندکس‌های trigram | حذف Trigger/تابع و `DROP TABLE` سه جدول | اعمال شد؛ Rollback + اعمال دوباره آزمایش شد |
| ۰۰۳۸ | `0038_video_ai_generation.sql` | ۲ جدول AI + `ALTER TABLE video_items` (`ai_job_id` و FK `video_items_ai_job_fk`) + Trigger `ai_video_jobs_guard` (`AV001`/`AV002`) | ابتدا `DROP CONSTRAINT video_items_ai_job_fk`، سپس Trigger/تابع و دو جدول AI پیش از حذف `video_items` | اعمال شد؛ Rollback + اعمال دوباره آزمایش شد |

### شاهد Rollback (دیتابیس موقت `dana_rb_phase2022`)

| گام | سنجه | نتیجه |
| --- | --- | --- |
| ساخت دیتابیس موقت و اعمال ۳۸ مهاجرت | جدول‌های مشاوره/ویدئو/AI + Triggerها | ۱۱ جدول، ۵ Trigger |
| Rollback در یک تراکنش (حذف FK، Triggerها، تابع‌ها و جدول‌ها در ترتیب معکوس) | همان شمارش | ۰ جدول، ۰ Trigger |
| اعمال دوبارهٔ مستقیم فایل‌های ۰۰۳۶، ۰۰۳۷، ۰۰۳۸ | همان شمارش | ۱۱ جدول، ۵ Trigger |
| حذف دیتابیس موقت | `DROP DATABASE ... WITH (FORCE)` | موفق |

شاهد خام: `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/migration-rollback.log`. هیچ Triggerای خاموش یا حذف نشد و هیچ ردیفی از دادهٔ واقعی پاک نشد.

### یادداشت دادهٔ E2E

ردیف‌های تست با پیشوند `phase2022-e2e-` در دیتابیس توسعه باقی می‌مانند، چون Triggerهای ۰۰۳۶–۰۰۳۸ حذف رکوردهای منتشرشده/تأییدشده را عمداً ممنوع کرده‌اند. این رکوردها دادهٔ رسمی نیستند و منبع مشاورهٔ آن‌ها `demo` است. گزینهٔ حذف کامل، بازسازی دیتابیس توسعه از پشتیبان است که نیازمند تأیید صریح مالک است.

---

## به‌روزرسانی DANA-FINAL-VERIFY-30 (2026-12-28)

- مهاجرت‌های تازه در این دور اضافه نشد؛ همان ۳۸ مهاجرت (`0001` تا `0038`).
- شاهد تازه: `migration-fresh-rollback.log` — از دیتابیس خالی ۳۸ مهاجرت اعمال شد؛ Rollback تراکنشی ۰۰۳۶–۰۰۳۸ شمارش را از ۱۱ جدول/۵ Trigger به ۰/۰ رساند و اعمال دوباره ۱۱/۵ را برگرداند؛ دیتابیس موقت حذف شد.
- در CI jobهای `database` (مهاجرت روی دیتابیس اصلی + دیتابیس تازه `dana_ci_fresh`)، `api-integration-pg16` و `konkur-pg16` مهاجرت‌ها از صفر سبز شدند (Run `52204967767`).
- وضعیت دادهٔ `phase2022-e2e-` در دیتابیس توسعه (۹ جدول، ۶ دسته، همه تستی) و ۹ ردیف `konkur-e2e-` بدون تغییر است؛ هیچ ردیفی حذف و هیچ Triggerای خاموش نشد. جزئیات در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-final-verification/README.md`.

---

## مهاجرت ۰۰۳۹ — دفترچهٔ اشتباهات و تمرین هدفمند (DANA-MISTAKE-23، 2026-12-28)

| نسخه | فایل | نوع تغییر | Rollback | وضعیت |
| --- | --- | --- | --- | --- |
| ۰۰۳۹ | `0039_mistake_notebook.sql` | جدول `mistake_entries` با UNIQUE روی `(user_id, question_id)` و دو ایندکس؛ `ALTER TABLE quizzes ADD COLUMN source` (`ai | practice` با CHECK)؛ `ALTER TABLE quiz_questions ADD COLUMN source_question_id` با FK خودارجاع | در انتهای فایل مستند شده: حذف ستون/محدودیت‌ها و `DROP TABLE mistake_entries` | Dry-Run تراکنشی روی دیتابیس `dana` (BEGIN → فایل → ROLLBACK) موفق؛ **اعمال واقعی انجام نشد** |

اعمال روی دیتابیس هدف تنها با `bash scripts/migrate.sh` و پس از پشتیبان‌گیری (طبق روند D-038) انجام شود. `db/migrations/` اکنون ۳۹ فایل دارد.
