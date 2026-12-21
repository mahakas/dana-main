# تست و تضمین کیفیت دانا (Testing)

این سند انواع تست‌ها، دستور اجرا، پوشش واقعی و شکاف‌های باقی‌مانده را توضیح می‌دهد. اصل حاکم: **هرچه تست نشده، «تکمیل‌شده» اعلام نمی‌شود.**

## ۱. نمای کلی

| لایه | ابزار | محل | تعداد | وابستگی بیرونی |
| --- | --- | --- | ---: | --- |
| واحد پکیج مشترک | Vitest | `packages/shared/src/index.test.ts` | ۱۵ | ندارد |
| واحد پشتهٔ AI | Vitest | `packages/ai/src/ai.test.ts` | ۱۱ | ندارد |
| واحد فرمت وب | Vitest | `apps/web/src/lib/format.test.ts` | ۶ | ندارد |
| یکپارچهٔ API | Vitest + `app.inject()` | `apps/api/src/__tests__/api.test.ts` | ۱۱ (۹ `describe`) | **Postgres واقعی** (pgvector روی ۵۴۳۳) |
| بررسی سلامت HTTP | اسکریپت Node | `scripts/smoke.mjs` | ۱۴ بررسی | API در حال اجرا (پورت ۴۰۰۰) |
| End-to-End مرورگر | Playwright | `apps/web/e2e/smoke.spec.ts` | ۵ سناریو | Web روی ۳۰۰۰ + API روی ۴۰۰۰ + دیتابیس |
| اسکن اسرار | اسکریپت Node | `scripts/check-secrets.mjs` | — | ندارد |
| CI | GitHub Actions | `.github/workflows/ci.yml` | همان موارد بالا | GitHub واقعی (اجرا نشده) |

## ۲. پیش‌نیازها

- Node ≥ ۲۲ (در توسعه با ۲۴.۲۱.۰ اجرا شده)، pnpm 11.8.0.
- Postgres با افزونهٔ `pgvector` روی پورت میزبان `5433` و Redis روی `6380` (کانتینرهای `dana-postgres` و `dana-redis` از `docker-compose.yml`).
- `.env` از روی `.env.example` (در نبود `.env` هم پیش‌فرض‌های توسعهٔ `packages/config` کار می‌کنند، اما برای OTP آزمایشی `OTP_DEBUG_RETURN=true` لازم است).
- مهاجرت و seed: `pnpm db:migrate && pnpm db:seed`.

## ۳. دستورهای اجرا

```powershell
pnpm check:secrets     # اسکن سادهٔ الگوهای کلید/رمز در فایل‌های متنی مخزن
pnpm typecheck         # tsc --noEmit در همهٔ پکیج‌ها (۷ پروژه)
pnpm lint              # ESLint برای @dana/web (بقیهٔ پکیج‌ها اسکریپت lint سبک/خالی دارند)
pnpm test              # همهٔ تست‌های Vitest (shared + ai + web + api)
pnpm build             # بیلد تولیدی پکیج‌ها و Next.js
pnpm smoke             # بررسی سلامت API روی http://localhost:4000 (قابل تغییر با API_URL)
pnpm e2e               # Playwright؛ نیازمند Web و API در حال اجرا
$env:E2E_CHANNEL='chrome'; pnpm e2e   # اجرا با Chrome نصب‌شده روی سیستم
```

### نکات اجرای تست‌ها

- تست‌های API به `DATABASE_URL` واقعی نیاز دارند و **روی همان دیتابیس توسعه** داده می‌سازند (کاربران با شماره‌های `0912…`، `0997…` و…). این تست‌ها خودشان را پاک نمی‌کنند؛ برای محیط تمیز `pnpm db:reset` بزنید.
- Vitest در `apps/api` با `NODE_ENV=test` اجرا می‌شود (پیش‌فرض Vitest). در این حالت Worker خارج می‌شود، درگاه Mock همچنان در دسترس است (چون `NODE_ENV !== 'production'`) و لاگ‌های حساس redact می‌شوند.
- تست‌های یکپارچه فرض می‌کنند کاربر ادمین `09120000000` (از `ADMIN_BOOTSTRAP_PHONE` پیش‌فرض) به‌عنوان `owner` bootstrap شود. محدودیت OTP برای هر شماره **۴ کد در ۱۰ دقیقه** است؛ اگر تست‌ها یا E2E پیاپی شکست خوردند، ردیف‌های `otp_codes` مربوط به آن شماره را حذف کنید یا چند دقیقه صبر کنید.
- Playwright به‌صورت پیش‌فرض از Chromium همراه خودش استفاده می‌کند. اگر فقط مرورگر سیستمی نصب است، با `E2E_CHANNEL=chrome` اجرا کنید (`smoke.spec.ts` با Chrome اجرا و پاس شده است).
- `scripts/smoke.mjs` شمارهٔ تصادفی `0999…` می‌سازد؛ در حالت توسعه `debugCode` را از پاسخ `POST /auth/request-otp` می‌خواند. اگر سرور روی نسخهٔ تولیدی یا `OTP_DEBUG_RETURN=false` باشد، برای بخش احراز هویت باید `SMOKE_PHONE` و `SMOKE_CODE` بدهید.

## ۴. پوشش هر لایه

### ۴.۱ واحد — `@dana/shared` (۱۵ تست)

- الگوریتم SM-2 مرور فاصله‌دار: کارت جدید با پاسخ «خوب» → ۱ روز، تکرار دوم → ۶ روز، پاسخ «دوباره» → ریست تکرار و صف ۱۰ دقیقه‌ای، کران‌دار ماندن ease.
- نرمال‌سازی پاسخ فارسی: یکسان‌سازی ی/ک عربی و فارسی و ارقام، حذف نیم‌فاصله/اعراب.
- نرمال‌سازی و اعتبارسنجی شمارهٔ موبایل ایرانی.
- طرح‌واره‌های Zod: `askTutorSchema` (پیش‌فرض‌ها) و رد لیست خالی مواد برای کوییز.
- گیمیفیکیشن و کردیت: سطح از XP، محاسبهٔ کردیت بر اساس بلوک‌های ۵۰۰ توکنی، انسجام پلن رایگان، آفست صفحه‌بندی.
- نمایش پول: تبدیل ریال به تومان بدون اعشار و بدون ممیز شناور.

### ۴.۲ واحد — `@dana/ai` (۱۱ تست)

- تخمین توکن، قطعه‌بندی صفحه‌محور (حفظ شماره صفحه و پوشش کل متن)، ورودی خالی.
- ادغام رتبه‌ای RRF، شباهت کسینوسی.
- بردارساز محلی هش‌شده: نزدیک‌تر بودن عبارت مرتبط از نامرتبط.
- تولیدکننده‌های استخراجی آفلاین: کوییز چهارگزینه‌ای (پاسخ حتماً یکی از گزینه‌ها)، فلش‌کارت، اسکریپت پادکست دوگوینده، نمره‌دهی تشریحی (خالی < کامل)، پاسخ فقط از متن (و اعلام نبود منبع).

### ۴.۳ واحد — وب (۶ تست)

- `apps/web/src/lib/format.test.ts`: نمایش ریال به تومان (کف‌کردن باقی‌ماندهٔ زیر ۱۰ ریال)، اعداد فارسی و مقادیر خالی، مدت‌زمان، تاریخ‌های امروز/آینده، تاریخ و برچسب پایه.

### ۴.۴ یکپارچهٔ API (۱۱ تست روی Postgres واقعی و Redis واقعی)

`apps/api/src/__tests__/api.test.ts` اپ Fastify را با `buildApp()` می‌سازد و با `app.inject()` (بدون سوکت واقعی) درخواست می‌زند. موارد:

| گروه | چه چیزی تست می‌شود |
| --- | --- |
| health & public | اتصال DB در `/health`، لیست عمومی پلن‌ها، محافظت ۴۰۱ مسیرهای خصوصی |
| authentication | اعتبارسنجی شماره، رد کد اشتباه، چرخش Refresh Token (توکن قدیمی باطل می‌شود) |
| study & gamification | ثبت دقیقهٔ مطالعه، افزایش XP، به‌روزرسانی streak |
| whiteboard | ساخت، ویرایش، لیست و حذف تخته |
| billing (mock) | شارژ کیف پول، تکمیل پرداخت Mock، فعال‌سازی اشتراک، صدور فاکتور، و رد پرداخت لغوشده بدون تغییر کیف پول |
| parent panel | دعوت فرزند، دیدن گزارش، لغو دسترسی |
| teacher flow | درخواست معلمی، تأیید توسط ادمین، ساخت کلاس، ساخت طرح درس (آفلاین) |
| admin & RBAC | اعمال مجوزهای کارکنان، دسترسی فقط‌خواندنی `analyst`، پاسخ‌دهی همهٔ ۱۱ بخش ادمین و ثبت Audit |

**آنچه در این لایه پوشش داده نشده:** چت SSE به‌صورت تست خودکار در Vitest (فقط در E2E مرورگر و تست دستی)، آپلود PDF/DOCX/OCR، بازپرداخت کامل، IAP واقعی، درگاه‌های واقعی، Worker زمان‌بندی‌شده. برخی از این‌ها در E2E (آپلود TXT و چت آفلاین) پوشش داده شده‌اند.

### ۴.۵ اسکریپت بررسی سلامت (`scripts/smoke.mjs`)

روی API در حال اجرا ۱۴ بررسی انجام می‌دهد:

- عمومی (۶): `GET /health` (ok + db)، `GET /billing/plans`، `GET /subjects`، `GET /public/landing`، `GET /public/config` (`aiOnline` بولین)، `GET /me` بدون توکن → ۴۰۱.
- احراز هویت: `request-otp` (در توسعه با `debugCode`)، `verify-otp` → توکن، `GET /me`، `GET /dashboard`، `POST /study-sessions` (۵ دقیقه)، `GET /gamification/summary` (XP و نشان‌ها)، `POST /whiteboards` و `DELETE /whiteboards/:id`، `GET /materials`.

### ۴.۶ End-to-End — Playwright (`apps/web/e2e/smoke.spec.ts`)

پنج سناریو با viewport `1440×900` و locale `fa-IR`:

1. **لندینگ:** رندر فارسی RTL، وجود لینک ورود.
2. **PWA و صفحات خطا:** سرو شدن `manifest.webmanifest`، `sw.js`، `/offline`، `/install`، مسیر ۴۰۴ و صفحات خطا.
3. **دانش‌آموز:** ورود با OTP (شمارهٔ `0997…`)، داشبورد با دادهٔ واقعی، ثبت زمان مطالعه، تغییر تم/زبان.
4. **صفحات دانش‌آموز:** باز شدن ۱۵ صفحهٔ اصلی بدون خطای زمان اجرا، آپلود یک فایل متنی، ایندکس شدن و پرسش در چت آفلاین و دیدن پاسخ/ارجاع.
5. **ادمین:** ورود با `09120000000` و بارگذاری همهٔ ۱۱ بخش `/admin`.

اجرا با Chrome نصب‌شده: `$env:E2E_CHANNEL='chrome'; pnpm e2e` (پاس شده). بدون این متغیر، Playwright به Chromium دانلودشده نیاز دارد (`pnpm --filter @dana/web exec playwright install chromium`).

### ۴.۷ CI (`.github/workflows/ci.yml`)

جریان کار GitHub Actions با سرویس‌های `pgvector/pgvector:pg16` (روی ۵۴۳۳) و `redis:7-alpine` (روی ۶۳۸۰): نصب، اسکن اسرار، migrate و seed، typecheck، تست‌ها، بیلد تولیدی، نصب Chromium، اجرای API و Web، `smoke` و E2E. **این فایل هنوز روی GitHub واقعی اجرا نشده است** (مخزن محلی حتی `git init` نشده)؛ بنابراین سبز بودن آن تأیید نشده و ممکن است در اولین اجرا نیاز به تنظیم جزئی داشته باشد.

## ۵. تست‌های دستی انجام‌شده (خارج از تست خودکار)

- ورود OTP در توسعه، خروج، چرخش نشست.
- آپلود TXT و مشاهدهٔ قطعه‌بندی/ایندکس و چت آفلاین با ارجاع.
- پنل ادمین: مشاهدهٔ همهٔ ۱۱ بخش با کاربر owner و تست RBAC با `analyst`.
- درگاه Mock: شارژ کیف پول، خرید اشتراک، لغو پرداخت، فاکتور.
- والد: دعوت، گزارش، لغو دسترسی. معلم: درخواست، تأیید، کلاس، طرح درس.
- سفید تخته: ذخیره/بازخوانی/حذف از طریق API.
- اجرای اسکریپت‌های `setup`، `backup`، `restore` و بیلد compose تولید: نتیجهٔ واقعی در بخش ۹ و در [`DEPLOYMENT.md`](DEPLOYMENT.md) ثبت شده است.

## ۶. شکاف‌های تست (صادقانه)

| حوزه | وضعیت |
| --- | --- |
| تست واحد کامپوننت‌های React / تست بصری (Snapshot, Chromatic) | انجام نشده |
| دسترس‌پذیری خودکار (axe، Lighthouse CI، صفحه‌خوان) | انجام نشده؛ فقط `:focus-visible`، ARIA دیالوگ و `prefers-reduced-motion` پیاده‌سازی شده |
| تست بار/کارایی (k6 و…) و تست نشت حافظه | انجام نشده |
| تست امنیتی نفوذ، red-team تزریق پرامپت، بررسی وابستگی‌ها (`pnpm audit`) | انجام نشده |
| تست با کلید واقعی AI/SMS/درگاه/TTS/STT/S3 | **انجام نشده** (کلیدی موجود نیست) |
| OCR واقعی (`tesseract.js`) روی تصویر | انجام نشده |
| مسیر Worker (maintenance و daily-challenges) | فقط از طریق اجرای واقعی Worker بررسی شده، تست خودکار ندارد |
| پردازش PDF/DOCX واقعی | پارسرها پیاده‌سازی شده‌اند اما تست خودکار روی نمونه فایل واقعی ندارند |
| اپ Native بازار/مایکت | وجود ندارد؛ فقط PWA |
| CI روی GitHub واقعی | نوشته شده اما اجرا نشده؛ مخزن هنوز Git نیست |
| compose تولید | ✔ build/up/migrate/edge روی همین ماشین تست شد؛ جزئیات در بخش ۹ و [`DEPLOYMENT.md`](DEPLOYMENT.md) |
| اپ Native بازار/مایکت و تأیید واقعی IAP | وجود ندارد / تست نشده |

## ۷. افزودن تست جدید

- تست واحد پکیج‌ها کنار سورس با پسوند `*.test.ts` و Vitest.
- تست یکپارچهٔ API در `apps/api/src/__tests__/` با `buildApp()` و `app.inject()`؛ برای دادهٔ تست از شماره‌های تصادفی `099x` استفاده کنید تا با داده‌های seed تداخل نکند.
- برای قابلیت جدید حداقل یک تست موفق و یک تست رد (validation/authorization) اضافه کنید و در صورت تغییر API، `docs/API.md` و `docs/openapi.yaml` را هم‌زمان به‌روز کنید.

## ۸. عیب‌یابی خطاهای رایج تست

| خطا | علت/راه‌حل |
| --- | --- |
| `ECONNREFUSED 127.0.0.1:5433` | کانتینر `dana-postgres` بالا نیست: `docker compose up -d --wait` |
| خطای ۴۲۹ روی OTP | سقف ۴ کد در ۱۰ دقیقه؛ `DELETE FROM otp_codes WHERE phone='…';` یا صبر کنید |
| E2E: `Executable doesn't exist … chromium_headless_shell` | `$env:E2E_CHANNEL='chrome'` یا نصب Chromium |
| E2E روی بخش ادمین شکست می‌خورد | کاربر `09120000000` باید owner باشد؛ محدودیت OTP را پاک کنید |
| تست‌های API به هم می‌ریزند | دیتابیس را با `pnpm db:reset` تمیز کنید (seed دوباره اجرا می‌شود) |
| `pnpm e2e` بدون سرورهای در حال اجرا | ابتدا `pnpm build` و سپس `pnpm --filter @dana/api start` و `pnpm --filter @dana/web start` |

## ۹. نتایج آخرین اجرای تحویل

**تاریخ:** ۲۰ دسامبر ۲۰۲۶ (۲۹ آذر ۱۴۰۵) — **محیط:** Windows 11، Node 24.21.0، pnpm 11.8.0، Docker Desktop؛ Postgres 16.16 + pgvector 1.0.0 روی پورت ۵۴۳۳ و Redis 7 روی ۶۳۸۰؛ بیلد/تست با `AI_PROVIDER=mock` (بدون کلید بیرونی).

| # | دستور/بررسی | نتیجه |
| ---: | --- | --- |
| ۱ | `pnpm check:secrets` | ✔ ۱۷۵ فایل متنی، ۰ کلید/رمز مشکوک |
| ۲ | `pnpm typecheck` (۷ پروژه) | ✔ همه پاس |
| ۳ | `pnpm lint` | ✔ وب: «No ESLint warnings or errors»؛ API: `echo ok` |
| ۴ | `pnpm test` | ✔ ۴۳ تست: shared ۱۵، ai ۱۱، web ۶، API ۱۱ (روی Postgres واقعی)؛ worker/config/ui بدون فایل تست با خروجی ۰ |
| ۵ | `pnpm build` | ✔ بیلد تولیدی همهٔ پکیج‌ها + Next.js (۳۴ صفحه، ۳۵ مسیر اپ)، خروجی ۰ |
| ۶ | `pnpm smoke` (API و Web در حال اجرا) | ✔ ۱۴ بررسی موفق، ۰ ناموفق |
| ۷ | `E2E_CHANNEL=chrome pnpm --filter @dana/web e2e` | ✔ ۵ سناریو پاس (۱.۳ دقیقه) |
| ۸ | `pnpm db:reset` | ✔ اسکیمای تازه + seed: `users=0`، `subjects=12`، `plans=4`، `settings=8`، `official_exams=2`، `schema_migrations=1` |
| ۹ | `pnpm setup` (دو بار) | ✔ هر دو بار خروجی ۰؛ بار اول `.env` ساخت و migrate/seed زد، بار دوم ایدمپوتنت بود؛ هشدار `DEP0190` پس از اصلاح صفر شد |
| ۱۰ | `pnpm db:backup` | ✔ فایل SQL ۲۷۱.۹ کیلوبایتی؛ با فایل تست در `storage/` آرشیو tar ۳.۰ کیلوبایتی هم ساخته شد |
| ۱۱ | `pnpm db:restore … --yes` | ✔ ردیف نشانگر اضافه‌شده پس از بازیابی حذف شد (subjects ۱۳ → ۱۲)؛ افزونه‌ها و `schema_migrations` سالم؛ فایل ناموجود → خروجی ۱ |
| ۱۲ | `docker compose --env-file .env -f infra/docker-compose.prod.yml build` | ✔ چهار ایمیج `dana-api`، `dana-worker`، `dana-web`، `dana-migrate` ساخته شدند |
| ۱۳ | `… up -d --wait` روی دیتابیس کاملاً تازه + `… run --rm migrate` | ✔ همهٔ سرویس‌ها Healthy/Up؛ `web` تا Healthy شدن `api` صبر کرد؛ migrate + seed اعمال شد |
| ۱۴ | دسترسی production از `web:3000` و `nginx:8080` | ✔ `/`، `/login`، `/api/v1/health` و `/api/v1/public/landing` پاسخ ۲۰۰/دادهٔ واقعی دادند؛ هدرهای امنیتی nginx حاضرند |
| ۱۵ | محافظ‌های production | ✔ OTP با `SMS_PROVIDER=console`: `delivered:false` بدون `debugCode` و بدون کد در لاگ؛ درگاه Mock → `403`؛ IAP بدون توکن → `401` |
| ۱۶ | `… down -v` | ✔ کانتینرها/شبکه/volumeهای تست تولید پاک شدند |

**مشکلات واقعی کشف و رفع‌شده در این دور:**

1. **Worker روی دیتابیس تازه قبل از migrate crash-loop می‌شد** (`relation "otp_codes" does not exist`). اصلاح: maintenance اولیه در بوت در `try/catch` است و فقط هشدار می‌دهد؛ اجرای زمان‌بندی‌شدهٔ بعدی (هر ۱۰ دقیقه) پس از migrate موفق می‌شود. تست شد: Worker قبل از migrate پایدار ماند و تیک ۰۵:۲۰ پس از migrate با `[worker] maintenance done` اجرا شد.
2. **`restore.mjs` روی دیتابیس موجود کار نمی‌کرد** چون خروجی `pg_dump` اشیای قبلی را drop نمی‌کند. اصلاح: drop/recreate اسکیمای `public` در همان تراکنش؛ با نشانگر داده‌ای تأیید شد.
3. **گزارش نادرست تحویل پیامک در production**: قبلاً `SMS_PROVIDER=console` در production با وجود ارسال‌نشدن پیام، `delivered:true` برمی‌گرداند. اکنون console/mock در production و kavenegar بدون کلید `delivered:false` می‌دهند و کد در production لاگ نمی‌شود.
4. **هشدار `DEP0190` در `setup.mjs` روی ویندوز** با پاس‌دادن یک رشتهٔ دستور به‌جای آرایه برطرف شد.

**چیزهایی که هنوز تست نشده‌اند (تکرار صادقانه):** CI روی GitHub واقعی، TLS/دامنهٔ واقعی، کلیدهای واقعی AI/SMS/درگاه/TTS/STT/S3، تأیید سرور‌به‌سرور IAP بازار/مایکت، OCR واقعی، تست دسترس‌پذیری/بصری/بار، `pnpm audit` و ممیزی امنیتی مستقل، و نصب PWA روی گوشی واقعی. جزئیات در بخش ۶ و [`ROADMAP.md`](ROADMAP.md).
