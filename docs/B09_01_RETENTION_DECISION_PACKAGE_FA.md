# بسته تصمیم سیاست حذف و نگهداری داده‌ها: `B09-01` (ADR + Data Retention Matrix)

- **تاریخ:** 2026-12-24
- **وضعیت:** **پیشنهاد نهایی جهت تأیید مالک پروژه** (**هیچ حذف واقعی، Migration مخرب یا تغییر Retention در Production انجام نشده است.**)
- **مبنای سورس واقعی:** استخراج **۶۴ جدول PostgreSQL** از `dana/db/migrations/*.sql` و رفتار فعلی soft-delete در `dana/apps/api/src/modules/me.ts:447-455` (که فقط `deleted_at = now()` می‌گذارد و `ON DELETE CASCADE` را فعال نمی‌کند).

---

## ۱. ADR-B09-01: معماری حذف حساب و نگهداری داده‌ها

### مسئله
در حال حاضر `DELETE /v1/me` تنها `users.deleted_at = now()` را تنظیم می‌کند. از آنجا که کلیدهای خارجی `ON DELETE CASCADE` فقط در حذف فیزیکی (`DELETE FROM users`) فعال می‌شوند، داده‌های آموزشی، مکالمات، فایل‌های رسانه‌ای، لاگ‌های استفاده و اطلاعات هویتی بدون سیاست یکپارچه باقی می‌مانند. از طرف دیگر، حذف سخت کامل (`HARD DELETE`) روی `orders`، `payments`، `invoices`، `refunds` و `audit_logs` غیرقابل‌قبول است زیرا الزامات مالی، مالیاتی و حسابرسی را نقض می‌کند.

### گزینه‌های بررسی‌شده
1. **گزینه A (پیشنهادی): Soft-Delete + Manifest حذف/ناشناس‌سازی زمان‌بندی‌شده (Tombstone + Durable Purge Worker)**
   - تعریف یک `DATA_DELETION_MANIFEST` نسخه‌دار برای تمام دامنه‌ها (`delete`, `anonymize`, `retain_legal`).
   - بلافاصله پس از درخواست حذف حساب: مسدودسازی ورود (`revoked sessions`), توقف jobهای رسانه‌ای (انجام‌شده در `B10-01`), ناشناس‌سازی فیلدهای هویتی مستقیم و ثبت `deletion_request_id` (رسید قابل اثبات).
   - پس از پایان دوره بازیابی (پیشنهاد: ۳۰ روز): پاک‌سازی سخت داده‌های غیرمالی/غیرحقوقی و ناشناس‌سازی برگشت‌ناپذیر سایر داده‌های آماری.
2. **گزینه B: Hard-Delete کامل با `ON DELETE CASCADE`** — رد شده (نابودی سوابق مالی/فاکتور/ممیزی).
3. **گزینه C: صرفاً غیرفعال‌سازی بدون پاک‌سازی محتوا** — رد شده (عدم رعایت حداقل‌سازی داده به‌خصوص برای کاربران زیر ۱۳ سال).

### پیش‌نیازهای حقوقی/مالکیتی نیازمند تأیید
- مدت نهایی نگهداری اسناد مالی/فاکتور (پیشنهاد اولیه برای بررسی با مشاور حقوقی/مالیاتی: **۵ تا ۱۰ سال** مطابق مقررات مالیاتی و حسابرسی جاری).
- مدت پنجره بازیابی (Grace Period) پس از درخواست حذف حساب (پیشنهاد: **۳۰ روز**).
- مدت نگهداری فایل‌های صوتی/رسانه‌ای پس از پردازش (پیشنهاد اولیه: هماهنگ با `sweepExpiredMedia` — `B08-01`).

---

## ۲. ماتریس جامع نگهداری و حذف داده‌ها (مبتنی بر ۶۴ جدول واقعی DANA)

| دامنه | جداول واقعی / محل ذخیره | مالک داده | هدف جمع‌آوری | وابستگی‌ها | سیاست حذف | سیاست ناشناس‌سازی | مدت نگهداری پیشنهادی | استثنای قانونی/مالی | رفتار Backup و بازیابی | قابلیت اثبات حذف | اثر بر گزارش‌ها |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **حساب و احراز هویت** | `users`, `sessions`, `otp_codes`, `user_consents`, `role_requests` | کاربر / سیستم | ورود، احراز هویت، رضایت‌نامه | ریشه تمام FKهای کاربری | `sessions` و `otp_codes`: **حذف فوری**؛ `users`: soft-delete + tombstone؛ `user_consents`: نگهداری محدود فقط به‌عنوان شاهد رضایت | جایگزینی `name`, `phone`, `email`, `avatar` با مقدار ناشناس/null پس از ۳۰ روز | `otp_codes`: ۲۴ ساعت؛ `sessions`: فوری پس از خروج/حذف؛ `user_consents`: تا ۳ سال پس از حذف حساب | اثبات اخذ رضایت والدین/کاربر | بازگردانی Backup نباید حساب tombstoned را احیا کند (re-apply `deletion_ledger`) | ثبت `deletion_receipt` با `sha256(user_id)` و timestamp | کاهش تعداد کاربران فعال؛ حفظ شمار کل ثبت‌نام تاریخی |
| **آموزش و یادگیری** | `subjects`, `exam_preps`, `exam_topics`, `exam_materials`, `quizzes`, `quiz_questions`, `quiz_attempts`, `flashcards`, `flashcard_reviews`, `mock_exams`, `mock_attempts`, `official_exams`, `official_exam_versions`, `official_exam_questions`, `official_exam_attempts`, `whiteboards`, `daily_challenges`, `badges`, `user_badges`, `streaks`, `study_time_daily` | کاربر (داده‌های شخصی) / پلتفرم (کاتالوگ عمومی) | ارائه یادگیری تطبیقی، آزمون، FSRS | `users`, `materials` | داده‌های شخصی کاربر (`attempts`, `flashcards`, `whiteboards`, `streaks`, `badges`): **حذف سخت** پس از ۳۰ روز؛ کاتالوگ عمومی (`subjects`, `official_exams`): **حفظ** | آمار روزانه `study_time_daily` قابل تجمیع ناشناس | کاتالوگ: دائمی؛ داده یادگیری کاربر حذف‌شده: **۳۰ روز** پس از درخواست | ندارد (مگر اختلاف حقوقی فعال) | حذف در دوره چرخش Backup (پیشنهاد ۳۰–۹۰ روز) + tombstone در بازیابی | گزارش شمارش ردیف‌های پاک‌شده به ازای هر جدول | افت جزئی در آمار فردی؛ حفظ متریک‌های تجمیعی پیشین |
| **مکالمات و AI** | `chat_threads`, `chat_messages`, `ai_usage`, `ai_quota_reservations` | کاربر / سیستم AI | گفت‌وگوی آموزشی، کنترل سهمیه و هزینه | `users` | `chat_threads`/`chat_messages`: **حذف سخت** پس از ۳۰ روز؛ `ai_quota_reservations`: حذف پس از تسویه | `ai_usage`: قطع اتصال `user_id` (ناشناس‌سازی) برای آمار هزینه | چت: **۳۰ روز** پس از حذف حساب؛ `ai_usage` ناشناس: ۱۲–۲۴ ماه | کنترل هزینه و جلوگیری از سوءاستفاده | پس از چرخش Backup پاک می‌شود | لاگ شمارش پیام‌های حذف‌شده بدون ذخیره متن | حفظ گزارش هزینه و توکن ماهانه |
| **فایل‌ها و رسانه** | `materials`, `material_chunks`, `oral_exams`, `podcasts` + Object Storage | کاربر / سیستم | منابع درسی، آزمون شفاهی، پادکست | `users`, `Storage` | حذف از **Storage** قبل از NULL کردن کلید (طبق `B08-01`) + حذف `material_chunks`/`materials`؛ توقف jobهای صف (طبق `B10-01`) | حذف متن و metadata شخصی | صوت/پادکست موقت: طبق چرخه `sweepExpiredMedia`؛ منابع کاربر حذف‌شده: **۳۰ روز** | ندارد | همگام‌سازی lifecycle storage با Backup | ثبت `storage_delete_verified=true` برای هر کلید | بی‌اثر بر گزارش مالی |
| **مالی و صورت‌حساب** | `plans`, `coupons`, `orders`, `payments`, `subscriptions`, `wallets`, `wallet_transactions`, `invoices`, `refunds` | پلتفرم / الزام حسابداری | فروش، تسویه، کیف پول، صدور فاکتور | `users` (باید `ON DELETE RESTRICT` یا nullable ناشناس باشد) | **ممنوعیت حذف سخت** در دوره قانونی | قطع ارجاع هویتی غیرالزامی در گزارش‌های تحلیلی؛ نگهداری شناسه فاکتور/سفارش | **۵ تا ۱۰ سال** (نیازمند تأیید مشاور مالیاتی/حقوقی مالک) | **الزام قطعی نگهداری مالی، مالیاتی و حسابرسی** | Backup رمزنگاری‌شده با دسترسی محدود | برچسب `retained_legal` در رسید حذف | هیچ اثری روی تراز مالی و فاکتورها ندارد |
| **خانواده و کنترل والدین** | `parent_links`, `family_link_codes`, `parental_controls` | والد / فرزند | پیوند خانواده و ایمنی زیر ۱۳ سال | `users` | `family_link_codes`: حذف فوری پس از انقضا؛ `parent_links`/`parental_controls`: **حذف** در حذف هر دو طرف یا قطع پیوند | قطع ارتباط با حساب حذف‌شده | کدهای دعوت: ۲۴ ساعت؛ پیوند فعال: تا زمان قطع یا حذف حساب | مستندات رضایت سرپرست (در `user_consents`) | tombstone در بازیابی | ثبت حذف پیوند در `audit_logs` | حفظ صرفاً شمار تجمیعی خانواده‌های فعال |
| **معلم و کلاس** | `teacher_classes`, `class_members`, `teacher_lessons` | معلم / دانش‌آموز | مدیریت کلاس و دروس | `users` | حذف عضویت دانش‌آموز حذف‌شده در `class_members`؛ برای معلم، انتقال مالکیت یا بایگانی کلاس | نمایش «کاربر حذف‌شده» در سوابق کلاس | ۳۰ روز پس از حذف حساب | حفظ سوابق آزمون رسمی در صورت نیاز مدرسه | tombstone | شمارش عضویت‌های حذف‌شده | حفظ آمار کلاس به‌صورت ناشناس |
| **پشتیبانی و اعلان‌ها** | `support_requests`, `notifications`, `notification_campaigns`, `content_reports`, `outbox` | کاربر / پشتیبانی | پاسخ‌گویی و ارسال اعلان | `users` | `notifications`/`outbox`: حذف پس از ۳۰–۹۰ روز؛ `support_requests`: ناشناس‌سازی پس از بسته شدن + ۶ تا ۱۲ ماه | حذف شماره/ایمیل از متن ذخیره ساختاریافته | `outbox` موفق: ۷–۳۰ روز؛ `support_requests`: ۱۲ ماه | پیگیری شکایت/تیکت مالی باز | چرخش Backup | وضعیت `anonymized`/`purged` در رسید | حفظ آمار SLA پشتیبانی |
| **ادمین، RBAC و ممیزی** | `admin_members`, `admin_approvals`, `admin_permission_catalog`, `admin_role_permissions`, `admin_member_permission_overrides`, `audit_logs`, `app_settings`, `feature_flags`, `content_import_jobs`, `content_exam_archive_requests` | سیستم / حسابرسی | کنترل دسترسی، ممیزی تغییرات، امنیت | `users` | **`audit_logs` و `admin_approvals`: غیرقابل‌حذف (append-only)**؛ `admin_members`: `revoked_at` (نه حذف فیزیکی)؛ کاتالوگ RBAC: حفظ | جایگزینی `name`/`phone` در نمایش با شناسه Actor | `audit_logs`: **۳ تا ۵ سال**؛ `admin_members`: دائمی در حالت revoked | **الزام امنیتی و حسابرسی داخلی** | Backup رمزنگاری‌شده با سیاست WORM/read-only | حفظ کامل زنجیره ممیزی | بدون اثر مخرب بر گزارش امنیت |
| **بکاپ‌ها (Backups)** | Snapshotهای PostgreSQL و Object Storage | زیرساخت | بازیابی فاجعه (DR) | کل دیتابیس | غیرقابل‌ویرایش موردی؛ پاک‌سازی خودکار با چرخش (Rotation) | نگهداری یک جدول مستقل **`deletion_ledger`** خارج از payload اصلی جهت بازاجرا پس از هر Restore | روزانه: ۳۰ روز؛ ماهانه: ۹۰ تا ۱۸۰ روز (بکاپ مالی مجزا در صورت نیاز قانونی) | نگهداری بکاپ مالی طبق الزام قانونی | **الزام قطعی:** پس از هر Restore، `deletion_ledger` دوباره اعمال شود تا حساب‌های حذف‌شده احیا نشوند | لاگ بازاجرای `deletion_ledger` در هر DR Drill | بدون اثر |

---

## ۳. برنامه اجرای پیشنهادی (صرفاً پس از تأیید مالک)
1. تأیید مدت‌های نگهداری پیشنهادی (مالی، Backup، Grace Period) توسط مالک/مشاور حقوقی.
2. افزودن جدول افزایشی `deletion_requests` و `deletion_ledger` (بدون تغییر جداول فعلی).
3. پیاده‌سازی Worker پاک‌سازی idempotent با حالت `dry-run` (گزارش تعداد ردیف‌های کاندید بدون حذف واقعی).
4. تست کامل روی PostgreSQL 16 واقعی در CI و تنها سپس فعال‌سازی تدریجی با تأیید مالک.
