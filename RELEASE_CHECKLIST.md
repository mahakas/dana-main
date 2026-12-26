# چک‌لیست انتشار (GO / NO-GO)

> هر بند باید با شاهد واقعی تیک بخورد. بند تیک‌نخورده یعنی NO-GO یا CONDITIONALLY READY با پذیرش ریسک مکتوب.

## A. کیفیت کد و تست

- [x] `pnpm install --frozen-lockfile` بدون تغییر lockfile (۲۰۲۶-۱۲-۲۰)
- [x] `pnpm typecheck` برای همهٔ workspaceها
- [x] `pnpm test`: ۴۳۰ pass، ۱ skip (API ۳۱۰/۱، AI ۷۹، Web ۴۱)
- [x] `pnpm -r build` (پکیج‌ها + API + وب Next 15.5.31)
- [x] مایگریشن از صفر روی دیتابیس تازه + seed (۱۷ مایگریشن، ۵۹ جدول)
- [ ] Playwright E2E روی staging (نیازمند API/DB/Chrome)
- [ ] k6 load test روی staging (باینری k6 در محیط ممیزی نبود)
- [ ] `pnpm lint:openapi` (Redocly در محیط ممیزی نبود؛ CI با openapi-spec-validator اجرا می‌شود)

## B. امنیت

- [x] Fastify 5.12.10 (وصلهٔ امنیتی)
- [x] Next 15.5.31 (backport امنیتی 15.x)
- [x] postcss override (`>=8.5.23`)؛ `pnpm audit --prod` فقط یک هشدار zod دارد
- [ ] پذیرش ریسک مکتوب `zod@3` یا مهاجرت به zod 4
- [ ] CSP با nonce (فعلاً `unsafe-inline` در production)
- [x] CSP بدون `unsafe-eval` در production؛ HSTS فقط production
- [x] service worker مسیرهای `/a`, `/admin`, `/shared`, `/login` را کش نمی‌کند و با خروج پاک می‌شود
- [x] سقف نرخ AI در Redis مشترک با fallback
- [x] OTP production فقط با ارائه‌دهندهٔ واقعی پیامک؛ بدون آن ۵۰۳ (نه موفقیت جعلی)
- [ ] ESLint/SAST/secret scan/container scan در CI
- [ ] `scryptSync` → async

## C. سرویس‌های بیرونی (Blockerهای مالک پروژه)

- [ ] `KAVENEGAR_API_KEY` و `KAVENEGAR_SENDER` واقعی و تست دریافت پیامک
- [ ] `AI_PROVIDER=openai` با `AI_BASE_URL`/`AI_API_KEY` و مدل‌ها و `pnpm eval:ai` روی مدل مقصد
- [ ] درگاه پرداخت واقعی (`ZARINPAL_MERCHANT_ID` یا `ZIBAL_MERCHANT`) و تست sandbox
- [ ] `DOMAIN` با DNS و گواهی TLS (Caddy)
- [ ] کلیدهای بازار/مایکت و تست IAP (در صورت انتشار موبایل)
- [ ] (اختیاری) `SMTP_*`، `S3_*`، `STT_*`/`TTS_*`

## D. استقرار

- [x] Dockerfileهای API و وب ساخته و اجرا شدند (`/health` ۲۰۰، `/` و `/offline` ۲۰۰)
- [x] `docker-compose.prod.yml` با `docker compose config` معتبر است
- [ ] استقرار واقعی روی سرور staging و اجرای [[DEPLOYMENT.md]]
- [ ] اجرای `scripts/migrate.sh` روی دیتابیس production (بدون seed)
- [ ] بررسی `/v1/health`، `/v1/meta/locales` و ورود OTP واقعی
- [ ] تنظیم `METRICS_TOKEN` و بررسی `/metrics` از داخل سرور
- [ ] پشتیبان‌گیری خودکار + یک بار drill بازگردانی
- [ ] تنظیم `restart: unless-stopped` و `systemctl enable docker`

## E. محصول و تجربه

- [ ] مرور دستی همهٔ صفحات در عرض 320px تا دسکتاپ، RTL/LTR، تم روشن/تاریک
- [ ] بررسی خطاها/empty stateها با API خاموش
- [ ] بررسی یک چرخهٔ کامل: ورود → آپلود → چت → کوییز → پرداخت sandbox → فاکتور
- [ ] بررسی حذف حساب و پاک‌شدن کش نشست

## F. تصمیم

| شرط | نتیجه |
|---|---|
| A، B و D کامل + C کامل | **GO** |
| کد و استقرار آماده، سرویس‌های بیرونی ناقص | **CONDITIONALLY READY** (وضعیت فعلی) |
| آسیب‌پذیری Critical/High حل‌نشده بدون پذیرش ریسک | **NO-GO** |

امضا: مالک محصول ______ · مسئول فنی ______ · تاریخ ______
