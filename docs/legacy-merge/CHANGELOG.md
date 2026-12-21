# تاریخچهٔ تغییرات دانا (Changelog)

قالب این فایل بر اساس [Keep a Changelog](https://keepachangelog.com/fa/1.1.0/) است و نسخه‌گذاری از [SemVer](https://semver.org/lang/fa/) پیروی می‌کند. تا زمان انتشار اولین نسخهٔ رسمی، همهٔ تغییرات در بخش `Unreleased` ثبت می‌شوند.

## [Unreleased] — نسخهٔ ۰.۱.۰ (تحویل اولیه، آذر ۱۴۰۵ / دسامبر ۲۰۲۶)

اولین نسخهٔ کامل دانا از صفر ساخته شد: مونوریپو، API، Worker، وب اپ Next.js، پکیج‌های مشترک، دیتابیس با مهاجرت و seed، زیرساخت Docker، CI و مستندات. این نسخه در حالت «آفلاین صادقانه» و با خدمات آزمایشی (Mock) به‌صورت سرتاسری تست شده و برای اتصال به سرویس‌های بیرونی (AI، پیامک، درگاه، S3، IAP) باید کلیدهای واقعی تنظیم شوند.

### Added — زیرساخت و پکیج‌ها

- مونوریپو با `pnpm@11.8.0` و Node ≥ ۲۲: `apps/web`، `apps/api`، `apps/worker`، `apps/mobile` (فقط مستندات وضعیت) و `packages/config`، `packages/shared`، `packages/ai`، `packages/ui`.
- `@dana/config`: طرح‌وارهٔ Zod برای همهٔ متغیرهای محیطی با پیش‌فرض‌های امن توسعه و پرچم‌های پیش‌فرض قابلیت‌ها.
- `@dana/shared`: طرح‌واره‌های Zod دامنه، الگوریتم SM-2، نرمال‌سازی متن/عدد/موبایل فارسی، قوانین گیمیفیکیشن و کردیت AI، محاسبهٔ کردیت بر اساس بلوک ۵۰۰ توکنی، کمک‌کننده‌های نمایش پول (ریال → تومان بدون اعشار).
- `@dana/ai`: آداپتورهای Chat/Embedding/TTS/STT سازگار با OpenAI، پیاده‌سازی‌های آفلاین (`OfflineChat`، `LocalHashEmbeddings`، `OfflineTts`، `OfflineStt`)، قطعه‌بندی صفحه‌محور، RRF، کسینوس و تولیدکننده‌های استخراجی آفلاین (کوییز، فلش‌کارت، برنامهٔ امتحان، پادکست، نمره‌دهی، پاسخ از متن).
- `@dana/ui`: ۱۵ کامپوننت پایه (`Button`, `Card`, `Input`, `Textarea`, `Label`, `FieldError`, `Badge`, `Progress`, `Skeleton`, `EmptyState`, `Spinner`, `Tabs`, `Dialog` و زیرکامپوننت‌های Card) با توکن‌های طراحی، دو تم، RTL/LTR.

### Added — دیتابیس و API

- مهاجرت `db/migrations/0001_init.sql` با ۵۸ جدول، افزونهٔ `pgvector` و ایندکس‌های HNSW/GIN؛ اسکریپت migrate/seed/reset.
- Seed: ۱۲ درس، ۱۰ نشان، ۴ پلن، ۲۰ کلید مجاز تنظیمات، ۲ امتحان نمونه با برچسب صریح «نمونه (غیررسمی)»، چالش روز.
- API با Fastify و ۱۳۹ مسیر در ماژول‌های `auth`، `account` (پروفایل/رضایت/خروجی داده/حذف حساب)، `meta` (عمومی/سلامت)، `study` (داشبورد/جلسات/اعلان‌ها)، `materials` (آپلود/استخراج/ایندکس)، `chat` (گفتگو + SSE)، `learning` (کوییز، فلش‌کارت، برنامهٔ امتحان، آزمایشی، آرشیو رسمی، شفاهی، پادکست، تخته‌سفید)، `gamification`، `family` (والد + معلم)، `billing` (پلن، سفارش، کیف پول، درگاه Mock/زرین‌پال/زیبال، کال‌بک، IAP)، `admin` (۱۱ بخش، RBAC، Audit، تنظیمات، ورود دسته‌ای).
- احراز هویت: OTP شش‌رقمی با هش HMAC، محدودیت ۴ کد در ۱۰ دقیقه، انقضای ۵ دقیقه و ۵ تلاش؛ JWT کوتاه‌مدت + Refresh Token چرخشی با شناسهٔ نشست و کوکی‌های HttpOnly؛ ابطال همهٔ نشست‌ها.
- سهمیهٔ AI تراکنشی (`ai_quota_reservations` + `ai_usage`) با قفل `FOR UPDATE`، هزینهٔ ثابت هر قابلیت و کردیت توکنی.
- RAG ترکیبی: Full-text با `to_tsquery('simple')` + جست‌وجوی برداری کسینوسی با HNSW + ادغام RRF، محدود به مواد `ready` کاربر، ارجاع صفحه‌محور.
- پردازش مواد: PDF (صفحه‌به‌صفحه)، DOCX، TXT/MD، تصویر با OCR اختیاری (`tesseract.js`)، خطای صریح برای PDF اسکن‌شده و نبود OCR؛ ایندکس خودکار پس از آپلود در پروسهٔ API.
- مالی: مبالغ `BIGINT` ریالی، تکمیل سفارش تراکنشی و ایدمپوتنت با `FOR UPDATE`، کوپن تخفیف، پرداخت با کیف پول، فاکتور، بازپرداخت به کیف پول با تفکیک وظایف؛ درگاه Mock فقط در غیر production؛ IAP فقط با توکن `mock-` در غیر production و در غیر این صورت خطای صریح ۵۰۱.
- Worker با BullMQ: کار `maintenance` هر ۱۰ دقیقه (و در بوت) و `daily-challenges` روزانه؛ خروج در حالت تست.
- پنل ادمین ۱۱ بخشی (`overview`, `users`, `staff`, `settings`, `plans`, `payments`, `exams`, `teachers`, `challenges`, `notifications`, `audit`) با RBAC هفت‌نقشی (`owner`, `admin`, `support`, `finance`, `content`, `moderator`, `analyst`) و Audit Log فقط‌افزودنی از طریق API.
- ساختار `runtime_settings` با تاریخچه و مسدودسازی کلیدهای محرمانه.

### Added — وب اپ

- Next.js 15 App Router + React 19 + TypeScript + Tailwind؛ ۳۴ صفحهٔ `page.tsx` (۳۵ مسیر اپ با `_not-found`) شامل لندینگ، ورود، نصب، آفلاین، خطا، ۴۰۴، داشبورد، چت سه‌ستونی با SSE و رندر Markdown/KaTeX، کتابخانه، کوییز، فلش‌کارت، برنامهٔ امتحان، آزمایشی، آرشیو رسمی، شفاهی، پادکست، تخته‌سفید (Three.js)، پنل والد، کلاس معلم، گیمیفیکیشن، پلن‌ها/کیف پول/پرداخت، پروفایل و ۱۱ صفحهٔ ادمین.
- تم تاریک/روشن کامل با Design Token، پیش‌فرض فارسی RTL و انگلیسی LTR، فونت‌های Vazirmatn/Inter/JetBrains Mono، انیمیشن با Motion، نمودار با Recharts.
- PWA: `manifest.webmanifest`، آیکون‌ها، Service Worker با کش پوسته و صفحهٔ آفلاین، صفحهٔ نصب، متادیتای iOS.
- لایهٔ API کلاینت با تمدید خودکار توکن، مدیریت خطای ساخت‌یافته (`Problem`-like) و Toast.

### Added — زیرساخت، ابزار و مستندات

- `docker-compose.yml` توسعه (Postgres pgvector روی ۵۴۳۳ و Redis روی ۶۳۸۰؛ MinIO به دلیل در دسترس نبودن ایمیج حذف و ذخیره‌سازی local پیش‌فرض شد).
- `infra/docker-compose.prod.yml` و Dockerfileهای API/Worker/Web با کاربر غیر-root و healthcheck، کانفیگ nginx با پشتیبانی SSE، `.dockerignore`.
- اسکریپت‌ها: `setup.mjs`، `smoke.mjs` (۱۴ بررسی)، `check-secrets.mjs`، `backup.mjs`، `restore.mjs`.
- CI در `.github/workflows/ci.yml` (نوشته‌شده، هنوز روی GitHub واقعی اجرا نشده).
- ESLint برای وب (`next/core-web-vitals`) و پاس شدن lint.
- تست‌ها: ۴۳ تست Vitest (۱۵ shared، ۱۱ ai، ۶ web، ۱۱ یکپارچهٔ API روی Postgres واقعی) و ۵ سناریوی Playwright E2E.
- مستندات: `README.md`، `AGENTS.md`، `docs/PRODUCT_SPEC.md`، `ARCHITECTURE.md`، `DATABASE.md`، `API.md`، `openapi.yaml`، `DESIGN_SYSTEM.md`، `SECURITY.md`، `AI_PIPELINE.md`، `DEPLOYMENT.md`، `ADMIN_GUIDE.md`، `TESTING.md`، `CHANGELOG.md`، `ROADMAP.md` و کپی مشخصات در `specs/`.

### Changed / Fixed

- بارگذار env بدون وابستگی اضافه با `process.loadEnvFile` و اولویت متغیرهای محیطی واقعی.
- جزئیات SSE چت با رویداد `delta` و ساختار `{text}` هم‌راستا شد؛ مستندات و OpenAPI اصلاح شدند.
- بدنهٔ `POST /oral-exams/:id/answer` به شکل واقعی `{ questionId, answer }` در OpenAPI و API.md ثبت شد.
- `POST /admin/imports` با بدنهٔ JSON واقعی `{ kind, filename, content }` مستند شد.
- مصرف کردیت آزمون آزمایشی در حالت آنلاین از `quiz` به `mock_exam` اصلاح شد تا با سیاست سهمیه هم‌خوان باشد.
- `backups/` به `.gitignore` اضافه شد.
- `scripts/restore.mjs` اکنون پیش از replay، اسکیمای `public` را در همان تراکنش drop/recreate می‌کند تا بازیابی روی دیتابیس موجود هم کار کند (با ردیف نشانگر تست شد).
- maintenance اولیهٔ Worker روی دیتابیس تازه (قبل از migrate) دیگر باعث crash-loop نمی‌شود؛ فقط هشدار می‌دهد و اجرای زمان‌بندی‌شدهٔ بعدی پس از migrate موفق می‌شود (در compose تولید تست شد).
- `sendSms` در production با `console`/`mock` یا `kavenegar` بدون کلید دیگر `delivered:true` جعلی برنمی‌گرداند و کد OTP را در production لاگ نمی‌کند.
- هشدار `DEP0190` در `scripts/setup.mjs` روی ویندوز برطرف شد (اجرای دستور به‌صورت یک رشته با `shell: true`).

### Known limitations / Test-note

- هیچ اتصال واقعی به سرویس‌های بیرونی (مدل زبانی، embedding، TTS/STT، کاوه‌نگار، زرین‌پال/زیبال، S3، تأیید IAP بازار/مایکت) با کلید واقعی تست نشده است؛ همهٔ این مسیرها یا Mock/آفلاین هستند یا آداپتور بدون تست واقعی.
- اپ Native (بازار/مایکت) پیاده‌سازی نشده؛ فقط PWA و endpointهای IAP وجود دارد.
- آداپتور Piper برای TTS وجود ندارد؛ STT در هیچ endpointی استفاده نشده و امتحان شفاهی پاسخ متنی می‌گیرد و با روبریک محلی نمره می‌دهد.
- OCR واقعی روی تصویر و PDF اسکن‌شده تست نشده؛ PDF اسکن‌شده صریحاً خطا می‌دهد.
- Worker پردازش فایل‌ها را انجام نمی‌دهد (پردازش در پروسهٔ API است) و زمان‌بندی cron آن بر اساس منطقهٔ زمانی پروسه است.
- فاکتورها/اعلان‌ها فقط درون‌برنامه‌ای‌اند؛ Push واقعی، ارسال ایمیل و صورت‌حساب مالیاتی رسمی وجود ندارد.
- بازیابی خودکار فایل‌های storage در `db:restore` انجام نمی‌شود.
- نتیجهٔ تست واقعی compose تولید و اسکریپت‌های setup/backup/restore در بخش «نتایج آخرین اجرای تحویل» در `docs/TESTING.md` ثبت شده است. CI هنوز روی GitHub واقعی اجرا نشده است.

## قالب آیندهٔ تغییرات

- `Added` برای قابلیت جدید.
- `Changed` برای تغییر رفتار موجود.
- `Fixed` برای رفع اشکال.
- `Security` برای رفع آسیب‌پذیری.
- `Deprecated` / `Removed` برای حذف‌ها.
