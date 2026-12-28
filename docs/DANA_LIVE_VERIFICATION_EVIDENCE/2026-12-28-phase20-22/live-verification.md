# شاهد پذیرش فازهای ۲۰ تا ۲۲ — مشاوره، کتابخانهٔ ویدئو و استودیوی ویدئوی AI

- تاریخ: 2026-12-28
- شاخه: `test/final-verification`
- محیط E2E: سرویس‌های واقعی توسعه روی همین سندباکس — API `http://127.0.0.1:3001/v1` و وب `http://localhost:3000` (بدون Mock؛ `AI_PROVIDER=mock` فقط برای چت/سرویس‌های دیگر محیط توسعه است و خط تولید ویدئوی AI آداپتر محلی قطعی `local/template-v1` است)
- مرورگر: Chromium میزبان (`/usr/bin/chromium`) با Playwright
- دیتابیس E2E: `dana` (توسعه) — پس از پشتیبان‌گیری خارج از مخزن (`/data/tmp/opencode/dana-dev-pre-0038.sql`)، مهاجرت‌های افزایشی ۰۰۳۱–۰۰۳۸ با `scripts/migrate.sh` روی آن اعمال شد و اکنون روی `0038_video_ai_generation` است
- دیتابیس تست PG: `dana_konkur_pg_test` روی PostgreSQL 16.16 — دارای هر ۳۸ مهاجرت
- هیچ دادهٔ رسمی ساختگی ساخته نشد؛ منبع مشاورهٔ E2E از نوع `demo` و با برچسب `DEMO` است و خروجی آن `provisional` می‌ماند. تنظیم `counsel_demo_data_enabled` فقط در طول تست روشن و در `afterAll` به `false` برگردانده شد (بررسی مستقیم `app_settings` پس از اجرا).

## نتیجهٔ اجراها

| مجموعه | فایل | قبول | ناموفق | اسکیپ | شاهد |
| --- | --- | --- | --- | --- | --- |
| یکپارچهٔ PostgreSQL واقعی | `apps/api/src/test/phase20_22.pg.test.ts` | ۵ | ۰ | ۰ | `pg-test.log` |
| واحد فازهای ۲۰–۲۲ + تنظیمات | `phase20_22.unit.test.ts` + `settings.test.ts` | ۱۷ | ۰ | ۰ | `unit-api.log` |
| واحد وب (پیام‌ها/دوسویگی) | `lib/messages/messages.test.ts` | ۳ | ۰ | ۰ | `unit-web.log` |
| E2E مرورگر فازهای ۲۰–۲۲ | `apps/web/e2e/phase20_22.spec.ts` | ۱ سناریوی کامل (چند مرحله‌ای) | ۰ | ۰ | `e2e-phase20-22.log` + ۵ اسکرین‌شات |
| E2E رگرسیون کنکور | `apps/web/e2e/konkur.spec.ts` | ۳ | ۰ | ۰ | `e2e-konkur-regression.log` |
| Typecheck API | `tsc --noEmit` | exit 0 | — | — | `typecheck-api.log` |
| Typecheck Web | `tsc --noEmit` | exit 0 | — | — | `typecheck-web.log` |
| Build API | `pnpm run build` | موفق | — | — | خروجی build در گزارش اصلی ثبت شد |
| Build Web | `pnpm run build` | موفق | — | — | خروجی build در گزارش اصلی ثبت شد |
| Rollback و اعمال دوبارهٔ ۰۰۳۶–۰۰۳۸ | دیتابیس موقت `dana_rb_phase2022` | ۱۱ جدول/۵ Trigger → ۰/۰ → ۱۱/۵ | — | — | `migration-rollback.log` |

### اجرای کامل تست‌های API و وب (اطلاعات تکمیلی)

- وب: `pnpm --filter @dana/web test` → ۱۳ فایل، ۵۳ تست قبول، ۰ ناموفق (`unit-web-full.log`).
- API: `pnpm --filter @dana/api test` → ۵۱ فایل قبول، ۱ فایل ناموفق، ۵۳۰ تست قبول، ۱ ناموفق، ۴۱ اسکیپ (`unit-api-full.log`). تست ناموفق `materials.test.ts > آپلود PDF اسکن‌شده با OCR...` است که در محیط این سندباکس به timeout پیش‌فرض ۵ ثانیه می‌خورد و در اجرای مجدد انفرادی نیز تکرار شد (`unit-api-rerun-materials.log`)؛ این تست به کد فازهای ۲۰–۲۲ مربوط نیست و تست/کد آن برای سبزکردن تغییر داده نشد. در CI با رانر سریع‌تر ارزیابی می‌شود.

## سناریوهای تست PG واقعی (۵ از ۵)

1. **DANA-COUNSEL-20 — گیت رضایت، منبع DEMO، خروجی provisional، تاریخچه، جداسازی مالکیت و اعتراض**: بدون رضایت ذخیره رد می‌شود؛ منبع DEMO فقط پس از تأیید و فعال‌بودن `counsel_demo_data_enabled` قابل استفاده است؛ خروجی `dataQuality=demo`، `label=DEMO_PROVISIONAL`، `provisional=true` با دلیل/قوت/ضعف/بده‌بستان/عدم‌قطعیت/منبع/اعتبار؛ دانش‌آموز دیگر به توصیه `404` می‌گیرد؛ اعتراض ثبت و توسط ادمین حل می‌شود؛ ویرایش/حذف منبع تأییدشده با `DC001/DC002` رد می‌شود.
2. **DANA-COUNSEL-20 — منبع رسمی تأییدشده و kill switch**: با منبع official خروجی `verified` و `provisional=false` می‌شود؛ بستن `counsel_enabled` مسیر دانش‌آموز را `503` می‌کند در حالی که مسیر ادمین باز است.
3. **DANA-VIDEO-LIB-21 — دروازهٔ حقوق/کیفیت، جست‌وجوی زیرنویس با timestamp، ادامهٔ تماشا بدون mastery، انقضا و برداشت**: انتشار بدون حقوق/کیفیت رد می‌شود؛ انتشار موفق در `/v1/videos` دیده می‌شود؛ جست‌وجوی زیرنویس زمان‌دار و ثبت پیشرفت بدون ایجاد رکورد mastery؛ برداشت فوری از فهرست عمومی حذف می‌کند؛ تغییرناپذیری published/withdrawn با `DV001/DV002`.
4. **DANA-VIDEO-LIB-21 — انقضای حقوق**: ویدئوی منقضی خودکار از فهرست عمومی خارج و `404` می‌شود؛ kill switch کتابخانه مسیر دانش‌آموز را `503` می‌کند.
5. **DANA-VIDEO-AI-22 — خط تولید کامل**: فقط منبع تأییدشده پذیرفته می‌شود؛ allowlist ارائه‌دهنده/مدل؛ `idempotencyKey` با قفل advisory؛ سقف هزینه/بودجه/کار روزانه/هم‌زمانی؛ پردازش قطعی، بررسی‌های خودکار، بازبینی انسانی با یادداشت اجباری، انتشار اتمیک به `video_items` با `is_ai_generated=true` و `aiLabel=AI_GENERATED`، replay انتشار idempotent، لغو ترمینال و kill switch.

## سناریوی E2E مرورگر (بدون Mock)

1. **مشاوره**: ادمین منبع DEMO را می‌سازد/تأیید می‌کند، برنامهٔ متصل را می‌سازد و منتشر می‌کند؛ دانش‌آموز پروفایل دارای رضایت را ذخیره می‌کند، توصیهٔ provisional با گزینهٔ همان برنامه و دلایل می‌گیرد، اعتراض ثبت می‌کند و ادمین آن را حل می‌کند. سپس مرورگر: `/admin?tab=counsel` عنوان، کد منبع و عنوان برنامه را نشان می‌دهد؛ `/a/counsel` برچسب «دادهٔ نمونه — آزمایشی»، برنامه و «دلایل پیشنهاد» را نشان می‌دهد.
2. **کتابخانهٔ ویدئو**: ادمین ویدئو را ثبت می‌کند، زیرنویس زمان‌دار (قطعهٔ ۱۰–۲۵ ثانیه) می‌گذارد، حقوق را با مجوز/دارنده/شاهد/انقضای آینده تأیید می‌کند، کیفیت را تأیید و منتشر می‌کند؛ دانش‌آموز در جست‌وجوی زیرنویس همان عبارت را با `0:10` می‌بیند و پیشرفت تماشا (`positionSeconds=42`) را ثبت می‌کند. مرورگر: `/admin?tab=videos` و `/a/videos` با جست‌وجوی زیرنویس و دیدن «لحظهٔ 0:10».
3. **استودیوی ویدئوی AI**: ادمین کار را از منبع تأییدشدهٔ واقعی (درس کتاب منتشرشده یا در نبود آن سؤال آزمون رسمی) می‌سازد، پردازش می‌کند تا `in_review`، با یادداشت بازبینی انسانی تأیید می‌کند و منتشر می‌کند؛ دانش‌آموز در `/v1/videos` همان ویدئو را با `isAiGenerated=true` و `aiLabel=AI_GENERATED` می‌بیند. مرورگر: `/admin?tab=videoAi` عنوان کار و پیکربندی/سقف‌ها را نشان می‌دهد.

فایل‌های تصویری:
- `phase2022-counsel-admin.png`
- `phase2022-counsel-student.png`
- `phase2022-videos-admin.png`
- `phase2022-videos-student.png`
- `phase2022-video-ai-admin.png`

## مهاجرت‌ها و Rollback

- `0036_counsel_admission_support.sql`: ۶ جدول (`counsel_sources`, `counsel_programs`, `counsel_profiles`, `counsel_profile_history`, `counsel_recommendations`, `counsel_disputes`) + ۳ Trigger/تابع محافظ. Rollback: `DROP TRIGGER`ها، `DROP FUNCTION`ها و `DROP TABLE` در ترتیب معکوس وابستگی.
- `0037_video_library.sql`: ۳ جدول (`video_items`, `video_transcript_segments`, `video_progress`) + Trigger `video_items_guard` + افزونهٔ `pg_trgm`. Rollback: حذف Trigger/تابع و سه جدول.
- `0038_video_ai_generation.sql`: ۲ جدول (`ai_video_jobs`, `ai_video_job_events`) + `ALTER TABLE video_items` برای `ai_job_id` و FK + Trigger `ai_video_jobs_guard`. Rollback: حذف FK، Trigger/تابع و دو جدول پیش از حذف `video_items`.
- شاهد `migration-rollback.log`: روی دیتابیس موقت تازه با ۳۸ مهاجرت، شمارش پیش از rollback برابر ۱۱ جدول و ۵ Trigger بود؛ پس از rollback برابر ۰ و ۰؛ پس از اعمال دوبارهٔ فایل‌های ۰۰۳۶–۰۰۳۸ برابر ۱۱ و ۵ شد. دیتابیس موقت سپس حذف شد. هیچ Triggerای برای پاک‌سازی خاموش نشد.

## CI

- `.github/workflows/ci.yml`: `konkur-pg16` اکنون `phase20_22.pg.test.ts` را نیز اجرا می‌کند؛ `e2e-konkur` یک گام E2E تازه برای `phase20_22.spec.ts` دارد. هیچ Secret واقعی در workflow نیست.
- اجرای واقعی jobهای تازه روی GitHub Actions تا لحظهٔ نگارش این سند خوانده نشده است؛ پس از push، شاهد آن باید از Actions گرفته شود.

## آنچه این شاهد پوشش نمی‌دهد / ریسک‌ها

- انتشار Production، دامنه/TLS، `JWT_SECRET` واقعی، پیامک واقعی، پشتیبان‌گیری Production، RBAC enforcement، پرداخت واقعی و بررسی نهایی حقوق نشر همچنان نیازمند تأیید صریح مالک است.
- دادهٔ E2E با پیشوند `phase2022-e2e-` در دیتابیس توسعه باقی می‌ماند؛ به‌دلیل Triggerهای تغییرناپذیری حذف مستقیم ندارند و دادهٔ رسمی نیستند. چند اجرای تکرارپذیری انجام شد و هر بار تست سبز بود.
- تست OCR در `materials.test.ts` در این میزبان با timeout ۵ ثانیه ناموفق بود؛ به فازهای ۲۰–۲۲ مربوط نیست و برای سبزکردن آن محافظی تغییر داده نشد.
- تست بارگذاری (load test) انجام نشد.
