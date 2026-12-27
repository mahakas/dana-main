# کنکور DANA-KONKUR-18 — شاهد پذیرش در محیط توسعه (2026-12-27)

- شاخه: `test/final-verification`
- محیط: سرویس‌های واقعی توسعه روی همین سندباکس — API `http://127.0.0.1:3001/v1`، وب `http://localhost:3000`
- مرورگر: Chromium نصب‌شده روی میزبان (`/usr/bin/chromium`) با Playwright
- دیتابیس E2E: `dana` (توسعه) — روی مهاجرت `0030`؛ هیچ دادهٔ Production لمس نشد
- دیتابیس تست PG: `dana_konkur_pg_test` روی PostgreSQL 16.16 — با اسکریپت پاک‌سازی از نو ساخته و به ۳۵ مهاجرت رسید
- هیچ Mockی در مسیر E2E و تست PG نیست؛ همهٔ آزمون‌ها روی دیتابیس واقعی و سرویس واقعی اجرا شدند.

## نتیجهٔ اجراها

| مجموعه | فایل | قبول | ناموفق | اسکیپ | شاهد |
| --- | --- | --- | --- | --- | --- |
| یکپارچهٔ PostgreSQL واقعی | `apps/api/src/test/konkur.pg.test.ts` | ۲۷ | ۰ | ۰ | `konkur-pg-test.log` |
| واحد کنکور | `apps/api/src/test/konkur.test.ts` | ۳۴ | ۰ | ۰ | `konkur-unit-test.log` |
| E2E مرورگر | `apps/web/e2e/konkur.spec.ts` | ۳ | ۰ | ۰ | `e2e-konkur.log` |
| typecheck API | `tsc --noEmit` | exit 0 | — | — | `typecheck.log` |
| typecheck Web | `tsc --noEmit` | exit 0 | — | — | `typecheck.log` |
| پاک‌سازی دیتابیس تست | `scripts/pg-konkur-test-cleanup.sh --apply` | ۳۵ مهاجرت، ۰ ردیف باقی‌مانده | — | — | `cleanup-apply.log` |

## سناریوهای E2E مرورگر (۳ از ۳)

1. **پنل ادمین**: ورود واقعی ادمین (OTP توسعه)، ساخت Blueprint از آزمون رسمی ریاضی با API، انتشار، دیدن ردیف `konkur-e2e-…` با وضعیت «منتشرشده» و بخش آمار تجمیعی.
2. **دانش‌آموز**: دیدن کارت آزمون تازه در `/a/konkur`، شروع، پاسخ به دو سؤال، دیدن «ذخیره شد»، تحویل با تأیید، دیدن کارنامهٔ واقعی (نمره، درصد)، بازگشت به فهرست.
3. **منفی**: Blueprint پیش‌نویس در فهرست دانش‌آموز نیست و `POST /v1/konkur/attempts` برای آن `404/409` می‌دهد.

فایل‌های تصویری:
- `konkur-admin-panel.png`
- `konkur-student-playing.png`
- `konkur-student-result.png`

## سناریوهای تازهٔ PostgreSQL (۱۱ تست تازه؛ جمع ۲۷)

علاوه بر ۱۶ سناریوی پیشین (اتمیک‌بودن انتشار، Snapshot، محافظ اقلام و وضعیت)، این موارد اضافه و سبز شدند:

- ترمیم Snapshot نسخهٔ میراثی با مجوز ادمین و ثبت در `audit_logs`
- رد ترمیم دوم و دست‌نخورده‌ماندن Snapshot
- رد ترمیم بدون دلیل/بدون مجوز `content.publish`/برای نسخهٔ پیش‌نویس (۴۰۰/۴۰۳/۴۰۹)
- محافظ SQL: نوشتن Snapshot بدون دروازهٔ `dana.konkur_backfill` و بازنویسی آن (`DA003`) رد می‌شود
- محافظ SQL: ویرایش/حذف نسخهٔ منتشرشده و بازنشسته رد می‌شود (`DA002`)
- هم‌زمانی دو Backfill: یکی موفق و دیگری `409`
- هم‌زمانی Backfill و بازنشستگی: هر دو موفق، Snapshot نهایی با وضعیت `retired`
- هم‌زمانی Backfill و تلاش تغییر اقلام: محافظ اقلام تغییر را رد می‌کند و ترمیم سالم می‌ماند
- هم‌زمانی Update vs Publish، Retire vs Publish مجدد، و Delete vs Publish

## آنچه این شاهد پوشش نمی‌دهد

- انتشار Production یا تأیید دامنهٔ عمومی (خارج از محدوده و نیازمند تأیید مالک).
- تست بارگذاری (load test).
- E2E روی دیتابیس تازه با هر ۳۵ مهاجرت در این میزبان اجرا شد؛ اجرای CI (jobهای تازهٔ `konkur-pg16` و `e2e-konkur`) پس از push روی GitHub Actions اجرا می‌شود و شاهد آن باید از خود Actions خوانده شود.

## یادداشت داده‌ای محیط توسعه

- دیتابیس `dana` هنوز روی مهاجرت `0030` است (طبق محدودهٔ کار، دیتابیس اصلی/توسعه مهاجرت تازه نگرفت). در این وضعیت FK قدیمی `konkur_blueprints_items.subject_id → konkur_subjects(id)` برقرار است و جدول `konkur_subjects` خالی بود؛ هفت ردیف دروس (`math`، `physics`، `chemistry`، `biology`، `literature`، `arabic`، `english`) در `konkur_subjects` همین دیتابیس توسعه درج شد تا مسیر E2E کار کند. در دیتابیس تازهٔ CI که هر ۳۵ مهاجرت اعمال می‌شود، FK روی `subjects(slug)` است و این ردیف‌ها لازم نیست.
- ردیف‌های ساخته‌شده با پیشوند `konkur-e2e-` در پایان تست پاک شدند (شمارش پس از اجرا: ۰).
