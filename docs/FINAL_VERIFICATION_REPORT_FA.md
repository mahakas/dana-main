# گزارش اجرای مرحلهٔ Final Verification، Hardening و Deployment Readiness (محلی)

- **تاریخ اجرا:** 2026-12-26
- **مسیر پروژه:** `/data/workspace/dana`
- **شاخهٔ Git:** `test/final-verification`
- **وضعیت Git:** پایهٔ آرشیو در Commit محلی `8986222` ثبت شده؛ اصلاحات این گزارش هنوز **Commit/Push نشده‌اند**.
- **محدودیت ورودی:** از دستورالعمل جدید فقط مرحلهٔ ۱ (مراحل ۱ و ۲) دریافت شد؛ متن مراحل بعدی در پیام موجود نیست. بنابراین این گزارش فقط ادعای کارهای واقعاً اجراشده دارد و دربارهٔ مراحل نامعلوم ادعایی نمی‌کند.

---

## ۱. بستن پروژهٔ قبلی و آزادسازی حافظه

- تمام پروسه‌های `dana01-main` شامل API، Worker، Next.js و watcherها با `SIGTERM` (و در صورت نیاز `SIGKILL`) متوقف شدند؛ هیچ پروسه‌ای از مسیر `/data/home/Downloads/dana01-main` باقی نماند.
- کانتینرهای `dana01-main-postgres-1`، `dana01-main-redis-1`، `dana01-main-litellm-1` و `dana01-main-rustfs-1` متوقف شدند (`docker stop`)؛ **هیچ کانتینر، Volume یا داده‌ای حذف نشد**.
- پورت‌های `3000/3001/5432/6379/9000` پروژهٔ قبلی بسته شدند.
- حافظهٔ در دسترس پس از توقف: حدود `4.8Gi` از `7.8Gi`.

---

## ۲. باز کردن آرشیو و بررسی محیط

- سالم بودن آرشیو با `unzip -tq` تأیید شد (`No errors detected`).
- آرشیو در `/data/workspace/dana` باز شد (بدون فایل `.env` یا کلید واقعی).
- نسخه‌ها:
  - Node.js: `v22.23.5`
  - pnpm: `11.25.0`
  - Git: `2.47.3`
  - PostgreSQL واقعی تست: `16.16` (`server_version_num=160016`)
- `pnpm install --frozen-lockfile`: **موفق**؛ `430` بستهٔ workspace نصب/لینک شد و Lockfile بررسی supply-chain را پاس کرد.
- `pnpm --filter @dana/shared --filter @dana/ai build`: **موفق** (`shared build: Done`, `ai build: Done`).

---

## ۳. اسکن Secret و اصلاحات Hardening

### نتیجهٔ اسکن
- هیچ فایل `.env`، `.env.production`، کلید خصوصی (`*.pem/*.key/*.p12/*.pfx`) یا Secret واقعی در آرشیو/مخزن نبود.
- اسکن الگوهای رایج (`sk-...`, `ghp_...`, `AKIA...`, `BEGIN PRIVATE KEY`, `AIza...`) فقط نمونه‌های عمداً ساختگی موجود در تست‌های `eval.ts` و `guard.test.ts` را پیدا کرد (مثل `sk-abcdefghijklmnop123456` برای تست redaction)؛ هیچ Secret واقعی پیدا نشد.
- `RBAC_DB_CATALOG_ENABLED` و `RBAC_SHADOW_MODE` فقط با مقایسهٔ `=== "true"` خوانده می‌شوند؛ هیچ فایل `.env` آن‌ها را فعال نمی‌کند؛ پیش‌فرض هر دو **خاموش** است.

### شکاف‌های Deployment که پیدا و اصلاح شد
1. مستندات به `.env.example` و `.env.production.example` ارجاع می‌دادند اما این دو فایل در آرشیو نبودند و `docker-compose.prod.yml` بدون `.env.production` حتی قابل اعتبارسنجی نبود.
   - دو فایل نمونه از پروژهٔ قبلی بازیابی و با متغیرهای جدید کد (`NODE_ENV`, `HOST`, `PUBLIC_URL`, `LITELLM_BASE_URL`, `TTS_VOICE_A/B`) هم‌تراز شدند.
   - تمام مقادیر حساس خالی یا Placeholder غیرواقعی هستند؛ هیچ راز واقعی وارد نشد.
2. `.gitignore` فقط `.env` و `.env.local` را نادیده می‌گرفت و `.env.production` را **نه**؛ برخلاف ادعای مستندات.
   - اکنون `.env.*` نادیده گرفته می‌شود و فقط `!.env.example` و `!.env.production.example` قابل Track هستند.
3. `.dockerignore` فقط `.env` و `.env.local` را حذف می‌کرد؛ اکنون `.env.*` (از جمله `.env.production`) از Build Context کنار گذاشته می‌شود.

---

## ۴. اصلاحات تست‌ها و CI (بدون تغییر منطق Production)

### یافته‌های واقعی از اجرای PG16
1. `p1-integration.pg.test.ts`:
   - دو تست بازپرداخت از `payment_provider='mock'` و `payment_status='paid'` استفاده می‌کردند که در Enumهای واقعی اسکیمای `0001_init.sql` وجود ندارند (`payment_provider` شامل mock نیست؛ `payment_status` مقدار `verified` دارد).
   - دو تست آخر owner reference، owner فعال seed (`مالک دانا`) را در شمارش لحاظ نمی‌کردند؛ در نتیجه هر دو تراکنش هم‌زمان «موفق» می‌شدند و تست با `["revoked","revoked"]` یا `["ok","ok"]` شکست می‌خورد؛ در حالی که منطق واقعی قفل advisory درست بود.
   - **اصلاح:** استفاده از `provider='zarinpal'` و `status='verified'` در دادهٔ تست؛ افزودن Helper که ownerهای seed را فقط در طول دو تست مالکیت موقتاً غیرفعال و سپس بازگردانی می‌کند.
2. `owner-race.pg.test.ts` تست E:
   - انتظار `409` برای `adminRevoke` اشتباه بود؛ نقش `admin` طبق ماتریس مجوزها `admins.write` ندارد و پیش از رسیدن به Guard مالکیت با `403` رد می‌شود. این رفتار امن‌تر است و همچنان از صفر شدن ownerها جلوگیری می‌کند.
   - **اصلاح:** Assertion این مسیر به `403` اصلاح شد؛ سایر مسیرها همچنان `409` و بررسی «یک owner فعال باقی بماند» حفظ شد.
3. تداخل موازی تست‌های PG16:
   - اجرای دستور CI (سه فایل روی یک دیتابیس مشترک) به‌صورت موازی ناپایدار بود؛ در ۳ اجرای واقعی، `owner-race` تست A و `outbox-storage-cleanup` تست rollback به‌دلیل تغییر موقت ownerهای seed توسط فایل دیگر شکست خوردند.
   - **اصلاح:** افزودن `--no-file-parallelism` به دستور Vitest در `.github/workflows/ci.yml` برای اجرای سریال فایل‌های PG16.
   - پس از اصلاح، دستور CI در **۳ اجرای متوالی روی دیتابیس تازه هر بار `21/21` تست سبز** داشت.

---

## ۵. نتایج واقعی Verification

| بررسی | دستور / محیط | نتیجهٔ واقعی |
|---|---|---|
| Typecheck کل workspace | `pnpm -r typecheck` | **PASS** (۴ پروژه) |
| Build کل workspace | `pnpm -r build` | **PASS** (API + Web با ۲۶ صفحهٔ استاتیک + AI + Shared) |
| تست AI | `pnpm --filter @dana/ai test` | **PASS** — ۹ فایل، ۸۳ تست |
| تست Web | `pnpm --filter @dana/web test` | **PASS** — ۱۳ فایل، ۵۳ تست |
| تست API (بدون DB) | `pnpm --filter @dana/api test` | **PASS** — ۴۶ فایل موفق / ۴ فایل skip؛ ۴۵۲ تست pass / ۲۲ skip |
| تست Shared | `pnpm --filter @dana/shared test` | بدون فایل تست، exit 0 |
| تست PG16 واقعی — `p1-integration.pg.test.ts` | PostgreSQL 16.16، دیتابیس تازه | **PASS** — ۸/۸ |
| تست PG16 واقعی — `owner-race.pg.test.ts` | PostgreSQL 16.16، دیتابیس تازه | **PASS** — ۸/۸ |
| تست PG16 واقعی — `outbox-storage-cleanup.pg.test.ts` | PostgreSQL 16.16، دیتابیس تازه | **PASS** — ۵/۵ |
| اجرای CI PG16 (سریال) | سه فایل با `--no-file-parallelism`، ۳ بار روی DB تازه | **PASS** — هر بار ۲۱/۲۱ |
| مایگریشن‌ها | `scripts/migrate.sh` روی دو DB تازه | **PASS** — ۲۵ مایگریشن (`0001_init` تا `0025_outbox_durable_retry`) |
| بازاعمال `0024_rbac_catalog.sql` | روی DB دارای داده | **PASS** — Idempotent |
| ستون‌های Outbox | Query از `information_schema` | ستون‌های 0025 شامل `status`, `attempts`, `max_attempts`, `next_retry_at`, `locked_at`, `locked_by`, `last_error`, `idempotency_key`, `updated_at` موجود |
| OpenAPI | `python3 -m openapi_spec_validator specs/openapi.yaml` | **OK** |
| اعتبار YAML | ۴ فایل CI/Compose/OpenAPI | **PASS** |
| Compose توسعه | `docker compose -f docker-compose.yml config -q` | **PASS** (exit 0) |
| Compose تولید | با `.env.production` موقت از Template و سپس حذف فایل | **PASS** (exit 0) |
| نبود راز در Templateها | اسکن الگوها | فقط مقادیر خالی/Placeholder |

نکته: ۲۲ تست Skip در اجرای بدون DB شامل ۸+۸+۵ تست PG16 و ۱ تست `live-db.test.ts` است؛ همان تست‌های PG16 به‌صورت واقعی و سبز اجرا شدند.

---

## ۶. فایل‌های تغییرکرده (هنوز Commit/Push نشده)

- `apps/api/src/test/p1-integration.pg.test.ts` — اصلاح Enumها و ایزولاسیون ownerهای seed
- `apps/api/src/test/owner-race.pg.test.ts` — اصلاح انتظار `403` مجوز ادمین
- `.github/workflows/ci.yml` — اجرای سریال تست‌های PG16
- `.gitignore` — نادیده‌گرفتن `.env.*` با حفظ Templateها
- `.dockerignore` — حذف `.env.*` از Build Context
- `.env.example` — فایل نمونهٔ توسعه با Placeholderها (جدید)
- `.env.production.example` — فایل نمونهٔ تولید با Placeholderها (جدید)
- `docs/FINAL_VERIFICATION_REPORT_FA.md` — همین گزارش

---

## ۷. موارد باز و ادعاهای تأییدنشده

- **GitHub Actions واقعی اجرا نشده است** (هیچ Push یا Run در GitHub انجام نشده)؛ نتایج بالا محلی و روی PostgreSQL 16.16 واقعی Docker است.
- **هیچ Deploy واقعی Production انجام نشده** و Docker Image پروژه ساخته/بالا آورده نشده است؛ فقط Compose config اعتبارسنجی شد.
- **S3/RustFS واقعی و مسیر `deleteStrict` روی ذخیره‌سازی واقعی** در این دور تست نشد؛ تست‌های Outbox با Storage شبیه‌سازی‌شده و PostgreSQL واقعی بودند.
- درگاه پرداخت واقعی، پیامک واقعی، STT/TTS واقعی و ارسال ایمیل واقعی تست نشدند.
- یافته‌های باز طبق مستندات قبلی تغییر وضعیت داده نشدند:
  - `STORAGE-01A-KEYS-01` (کلیدهای `oral_exams.audio_key`، `podcasts.audio_key`، `whiteboards.png_key` طبق تصمیم مالک) همچنان OPEN است.
  - حذف فایل‌های یتیم قدیمی انجام نشد.
  - `sweepExpiredMedia` همچنان از `delete()` قدیمی استفاده می‌کند.
- هیچ وضعیت `CLOSED_VERIFIED` یا `Production Ready` اعلام نمی‌شود؛ شواهد PG16 محلی سبز است اما CI رسمی GitHub و بازبینی مستقل/Deploy هنوز انجام نشده‌اند.
- متن کامل مراحل بعدی دستورالعمل در پیام نبود؛ برای ادامهٔ مراحل ۲ به بعد، متن کامل باید ارسال شود.
