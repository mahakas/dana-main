# گزارش ممیزی و آماده‌سازی Production پروژه دانا

> تاریخ: ۲۰ دسامبر ۲۰۲۶ (۱۴۰۵ آذر/دی) · دامنه: مخزن `dana01-main` · محیط: instabox Linux، Node 22.23.5، pnpm 11.25.0، Docker 29.
>
> **وضعیت نهایی: CONDITIONALLY READY**؛ کد و استقرار آماده‌اند، ولی چند وابستگی بیرونی (پیامک واقعی، کلید AI، درگاه پرداخت، دامنه/TLS، حساب فروشگاه‌ها) برای GO لازم‌اند. جزئیات در §۵.

---

## ۱. چه چیزی بررسی شد

- مستندات پروژه: `README.md`، `AGENTS.md`، `docs/PROJECT_BLUEPRINT.md`، `docs/SECURITY-PRIVACY.md`، `db/README.md` و قراردادهای ریشه.
- کد اجرایی: API (Fastify)، وب (Next 15)، پکیج‌های `@dana/ai` و `@dana/shared`، کارگر صف، مایگریشن‌ها، اسکریپت‌ها و CI.
- مسیرهای حساس امنیتی: OTP و نشست، سقف نرخ، آپلود/استخراج فایل، ذخیره‌سازی، پرداخت و IAP، CSP و هدرها، service worker.
- پوشش فایل‌به‌فایل در [`AUDIT_COVERAGE.md`](AUDIT_COVERAGE.md) با تعریف صادقانهٔ وضعیت هر فایل.

این مخزن Git نبود (بدون `.git` و branch). پیش از تغییرات یک آرشیو مبنا در `/data/home/Downloads/dana01-main-baseline-20261220-1350.tar.gz` ساخته شد؛ هیچ فایل کاربر overwrite نشد.

---

## ۲. Baseline و دستورهای اجراشده (با نتیجه واقعی)

| # | دستور | نتیجه | مدت/یادداشت |
|---|---|---|---|
| ۱ | `pnpm install --frozen-lockfile` | ✅ موفق | قفل وابستگی بدون تغییر ناخواسته |
| ۲ | `pnpm typecheck` | ✅ موفق | ۴ پروژه (API، web، ai، shared) |
| ۳ | `pnpm test` | ✅ موفق | API: ۳۱۰ pass + ۱ skip · AI: ۷۹ · Web: ۴۱ · مجموع **۴۳۰ pass، ۱ skip** |
| ۴ | `pnpm --filter @dana/api build` | ✅ موفق | خروجی `dist/` |
| ۵ | `pnpm --filter @dana/web build` | ✅ موفق | Next 15.5.31، ۲۵ صفحهٔ استاتیک |
| ۶ | `pnpm -r build` | ✅ موفق | پکیج‌ها → API → وب به ترتیب وابستگی |
| ۷ | مایگریشن از صفر روی دیتابیس تازه + seed | ✅ موفق | ۱۷ مایگریشن، ۵۹ جدول، seed بدون خطا (دیتابیس موقت بعداً حذف شد) |
| ۸ | `docker build apps/api/Dockerfile` + اجرا | ✅ موفق | `/health` = `200` و `{"status":"ok","db":"ok"}` |
| ۹ | `docker build apps/web/Dockerfile` + اجرا | ✅ موفق | `/` و `/offline` = `200` |
| ۱۰ | `docker compose -f docker-compose.prod.yml config` | ✅ موفق | سینتکس compose معتبر |
| ۱۱ | `pnpm audit --prod` | ⚠️ ۱ هشدار high باقی‌مانده | جزئیات در §۴ |
| ۱۲ | `pnpm lint:openapi` | ⛔ اجرا نشد | ابزار Redocly نصب/آفلاین نیست؛ در CI با openapi-spec-validator پوشش دارد |
| ۱۳ | Playwright E2E | ⛔ اجرا نشد | نیازمند API/دیتابیس زنده و Chrome؛ سناریوها در مخزن هستند |
| ۱۴ | k6 load test | ⛔ اجرا نشد | باینری k6 در این محیط نیست؛ سناریو در `infra/k6` آماده است |
| ۱۵ | `pnpm audit` کامل (dev) | ⚠️ اجرا نشد | فقط نسخهٔ `--prod` اجرا شد |

هیچ تستی که اجرا نشده «Passed» گزارش نشده است.

---

## ۳. مشکلات پیدا و رفع‌شده

| # | شدت | مشکل | ریشه | رفع و شاهد |
|---|---|---|---|---|
| ۱ | High | Fastify `5.12.9` | نسخهٔ دارای هشدار امنیتی (HTTP/2: GHSA-7qrp-hgc9-5878) | ارتقا به `5.12.10`؛ typecheck و همهٔ تست‌های API سبز |
| ۲ | High | Next `15.5.29` | شاخهٔ 15.x دیگر خط اصلی نیست | ارتقا به backport امنیتی `15.5.31`؛ build سبز. برنامهٔ مهاجرت به Next 16 مستند شد (اجرا نشد) |
| ۳ | High | اجرای Production با `tsx src/index.ts` | اسکریپت `start` متن TS را در prod اجرا می‌کرد | `start: node dist/index.js` و `worker:start: node dist/worker.js`؛ پکیج‌های workspace حالا به `dist` کامپایل و اکسپورت می‌شوند؛ اجرای واقعی `dist/index.js` تست شد |
| ۴ | High | نبود Dockerfile و استقرار Production | فقط compose زیرساخت توسعه بود | دو Dockerfile چندمرحله‌ای، `docker-compose.prod.yml`، `infra/Caddyfile`؛ هر دو image ساخته و اجرا شدند |
| ۵ | High | OTP در Production کد می‌ساخت ولی پیامک نمی‌فرستاد و پاسخ موفق می‌داد | آداپتور SMS نبود | `lib/sms.ts` (کاوه‌نگار + console توسعه)؛ در production بدون ارائه‌دهندهٔ واقعی پاسخ ۵۰۳، و در خطای ارسال کد باطل می‌شود؛ ۳ تست واحد |
| ۶ | High | service worker صفحه‌های `/a` را کش می‌کرد | `isPrivatePath` مسیر اپ را نداشت | `/a`، `/admin`، `/shared`، `/login` کنار گذاشته شدند؛ کش صفحه با خروج/ورود پاک می‌شود؛ نسخهٔ `v3`؛ تست اضافه شد |
| ۷ | Medium | سقف نرخ AI فقط در حافظهٔ یک پروسه | `Map` محلی | `lib/rate-limit.ts` با شمارندهٔ مشترک Redis، TTL خودکار، fallback حافظه‌ای هنگام قطع Redis و حالت تست بدون Redis؛ تست واحد |
| ۸ | Medium | `unsafe-eval` در CSP production و HSTS روی HTTP | تنظیم ثابت بدون تفکیک محیط | CSP وابسته به محیط؛ `unsafe-eval` فقط توسعه؛ HSTS فقط production؛ `connect-src` فقط مبدأهای واقعی؛ `API_INTERNAL_URL` قابل تنظیم؛ build وب سبز |
| ۹ | Medium | مایگریشن‌ها در سه جا دستی تکرار می‌شدند (package.json، smoke، CI) | نبود runner | `scripts/migrate.sh` با جدول `schema_migrations`، checksum، قفل، baseline دیتابیس قدیمی و اجرای از صفر؛ CI و docs همگام شدند |
| 10 | Medium | ۳ هشدار postcss از طریق next | وابستگی داخلی قدیمی | `overrides: postcss >=8.5.23` در `pnpm-workspace.yaml`؛ `pnpm audit --prod` از ۵ به ۱ هشدار رسید؛ build وب سبز |

---

## ۴. یافته‌های باز (رفع نشده)

| شدت | یافته | چرا باز است | پیشنهاد |
|---|---|---|---|
| High | `zod@3` (GHSA-mrhx-c7xc-m3w5) | وصله فقط در zod 4 است و مهاجرت major با تغییر API است | برنامهٔ مهاجرت zod 4 با تست کامل؛ تا آن زمان ورودی‌ها با `bodyLimit` و schema محدودند |
| Medium | `scryptSync` در مسیر OTP، event loop را بلاک می‌کند | تغییر همگام به async چند مصرف‌کننده را دست می‌زند | تبدیل به `scrypt` async با `promisify` و تست بار |
| Medium | CSP هنوز `unsafe-inline` دارد | Next برای بوت‌استرپ اسکریپت درون‌خطی nonce می‌خواهد و نیاز به تست مرورگر واقعی دارد | پیاده‌سازی nonce و تست همهٔ صفحات |
| Medium | Next 16 مهاجرت نشده | ریسک رگرسیون بالا در یک نشست | ابتدا 15.5.31 (انجام شد)، سپس ارتقای کنترل‌شده با rollback |
| Low | ESLint/Prettier در مخزن نیست | فقط typecheck و تست اجرا می‌شود | افزودن lint تدریجی با قاعده `warn` و سپس سخت‌گیرانه |
| Low | مستندات به `../Astra_REA/docs` ارجاع می‌دهند که در آرشیو نیست | محتوای منبع در دسترس نیست و جعل نمی‌شود | مستندات موجود جایگزین یا ارجاع صریح به سند غایب |

---

## ۵. Blockerهای بیرونی برای اعلام GO (مالک پروژه)

هیچ‌کدام را نمی‌توان با کد ساخت یا جعل کرد؛ نام متغیرها در [`ENVIRONMENT_VARIABLES.md`](ENVIRONMENT_VARIABLES.md) آمده است:

1. **پنل پیامک واقعی**: `KAVENEGAR_API_KEY` و `KAVENEGAR_SENDER` (بدون آن ورود Production ممکن نیست).
2. **کلید ارائه‌دهندهٔ AI**: `AI_PROVIDER=openai`، `AI_BASE_URL`، `AI_API_KEY`، مدل‌ها.
3. **درگاه پرداخت**: `ZARINPAL_MERCHANT_ID` یا `ZIBAL_MERCHANT` و در صورت بازپرداخت `ZARINPAL_ACCESS_TOKEN`.
4. **دامنه و TLS**: `DOMAIN` و DNS به سرور؛ Caddy خودکار گواهی می‌گیرد.
5. **فروشگاه‌ها**: کلیدهای بازار/مایکت برای IAP.
6. **Storage تولیدی** (اختیاری): `S3_*` برای ذخیرهٔ مرکزی به‌جای دیسک محلی.
7. **SMTP** برای ایمیل رضایت والد (اختیاری).

بدون موارد ۱ تا ۳ محصول باید **NO-GO** برای انتشار عمومی باشد؛ با آن‌ها و پشت دامنه، مسیر GO در [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md) است.

---

## ۶. فایل‌های مهم تغییرکرده

| فایل | علت |
|---|---|
| `apps/api/src/app.ts` | سقف نرخ توزیع‌شده + تزریق آداپتور SMS |
| `apps/api/src/modules/auth.ts` | ارسال واقعی OTP، fail-closed در production و باطل‌کردن کد ارسال‌نشده |
| `apps/api/src/lib/sms.ts` (جدید) | آداپتور پیامک |
| `apps/api/src/lib/rate-limit.ts` (جدید) | سقف نرخ Redis/حافظه |
| `apps/api/src/env.ts` | متغیرهای SMS |
| `apps/web/next.config.ts` | CSP/HSTS وابسته به محیط، `API_INTERNAL_URL` |
| `apps/web/public/sw.js` | عدم کش مسیرهای خصوصی + پاک‌سازی کش |
| `apps/web/lib/session.ts` | پاک‌سازی کش صفحه در ورود/خروج |
| `apps/api/package.json`، `packages/*/package.json`، `packages/*/tsconfig.json` | اجرای واقعی build در Production |
| `scripts/migrate.sh` (جدید)، `package.json` | یک منبع حقیقت برای مایگریشن |
| `apps/api/Dockerfile`، `apps/web/Dockerfile`، `docker-compose.prod.yml`، `infra/Caddyfile`، `.dockerignore`، `.env.production.example` | استقرار Production |
| `.github/workflows/ci.yml` | build کامل و مایگریشن واحد |
| `pnpm-workspace.yaml` | override امنیتی postcss |
| تست‌های جدید: `apps/api/src/test/sms.test.ts`، `apps/api/src/test/rate-limit.test.ts`، به‌روزرسانی `apps/web/lib/service-worker.test.ts` | رگرسیون رفع‌ها |

---

## ۷. کد مرده و وابستگی حذف‌شده

هیچ کدی با اثبات مرده بودن حذف نشد. ابزار Knip/depcheck در مخزن نیست و حذف بدون شواهد (import graph + runtime) مطابق قواعد پروژه مجاز نیست. این مورد به‌عنوان کار باقی‌مانده ثبت شد.

---

## ۸. وضعیت تست‌ها پس از تغییرات

- `pnpm typecheck`: ✅
- `pnpm test`: ✅ ۴۳۰ pass + ۱ skip (API ۳۱۰/۱، AI ۷۹، Web ۴۱)
- `pnpm -r build`: ✅
- مایگریشن از صفر: ✅
- Docker API/Web: ✅
- `pnpm audit --prod`: ۱ هشدار high باز (zod 3)

---

## ۹. نتیجه

کد، تست‌ها، build، مایگریشن و استقرار ظرف‌سازی‌شده سالم‌اند و مشکلات قابل‌رفع نسخهٔ تحویلی (۶ مورد High/Medium) رفع شد. اعلام **READY FOR PRODUCTION** فقط پس از اتصال سرویس‌های واقعی (پیامک، AI، پرداخت، دامنه) و اجرای Playwright/k6 روی staging مجاز است؛ فعلاً **CONDITIONALLY READY**.
