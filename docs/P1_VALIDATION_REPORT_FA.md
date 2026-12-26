# گزارش اعتبارسنجی اصلاحات P1 — پروژه DANA

- **تاریخ:** 2026-12-24
- **محیط اعتبارسنجی:** Linux `6.18.39 x86_64` · Node `v24.24.0` · npm `11.21.3` · bun `1.5.0` · pnpm `12.23.0` (با `npm_config_manage_package_manager_versions=false` به‌دلیل نیاز `pnpm@11.25.0` به `libatomic.so.1`) · git موجود (پروژه فاقد `.git` است).
- **محدودیت‌های زیرساخت:** `docker`، `docker-compose`، `postgres`، `psql` و `redis-server` در این سندباکس ابری نصب نیستند؛ هیچ تنظیم Production یا داده واقعی تغییر نکرده است.

## ۱. روش ایجاد محیط اعتبارسنجی قابل تکرار
به‌جای نصب کل مونو‌ریپو (که با `next`/`playwright`/`three` از سقف ۹۰ ثانیه job عبور می‌کرد)، نصب ایزوله فقط روی گراف وابستگی API انجام شد:

```bash
export npm_config_manage_package_manager_versions=false
cd dana
pnpm install --frozen-lockfile --filter @dana/api... --ignore-scripts
pnpm --filter @dana/shared --filter @dana/ai build
pnpm --filter @dana/api typecheck
pnpm --filter @dana/api build
pnpm --filter @dana/api exec vitest run \
  src/test/p1-validation.test.ts \
  src/test/admin-management.test.ts \
  src/test/payments.test.ts \
  src/test/payments-admin.test.ts
```

نصب ۲۷۷ پکیج با موفقیت در حدود ۶۵ ثانیه انجام شد.

## ۲. نتایج واقعی اجرا

| بررسی | دستور | نتیجه | شاهد |
|---|---|---|---|
| **Shared & AI Build** | `pnpm --filter @dana/shared --filter @dana/ai build` | ✅ PASS | `packages/shared build: Done` · `packages/ai build: Done` |
| **API Typecheck** | `pnpm --filter @dana/api typecheck` | ✅ PASS | `API_TYPECHECK=PASS` (خروج ۰، صفر خطای تایپ) |
| **API Build** | `pnpm --filter @dana/api build` | ✅ PASS | `API_BUILD=PASS` (خروج ۰ + کپی فایل‌های `.py`) |
| **Targeted Vitest** | `vitest run p1-validation admin-management payments payments-admin` | ✅ PASS | `Test Files 4 passed (4)` · `Tests 63 passed (63)` |

> توجه: فایل `p1-validation.test.ts` در اجرای اول ۱۰/۹ داشت به‌دلیل رشته بودن `amountRial` در تست (تبدیل به عدد شد) و ۲ خطای تایپ درون تست (`OrderRow` و `PaymentRefundResult.raw`) که رفع و سپس `typecheck` و `build` مجدداً با خروج ۰ سبز شدند.

## ۳. پوشش تست‌های هر ۵ اصلاح P1 (`apps/api/src/test/p1-validation.test.ts`)

1. **B09-03 (`fulfillOrder`):**
   - شکست `INSERT INTO subscriptions`: rollback کامل تراکنش و باقی‌ماندن سفارش روی `pending` بدون فاکتور.
   - شکست `INSERT INTO wallet_transactions`: rollback کامل موجودی کیف پول و سفارش.
   - ایدمپوتنسی: عدم درج اشتراک/کیف پول/فاکتور در سفارش `fulfilled`.
   - retry پس از خطای موقت فاکتور: موفقیت در تلاش دوم با دقیقاً یک اشتراک و یک فاکتور.
2. **B08-01 (`sweepExpiredMedia`):**
   - شکست `storage.delete` برای صوت شفاهی و پادکست: `audio_key` حفظ می‌شود و شمارنده `0` می‌ماند.
   - retry پس از بازیابی Storage: حذف موفق، `audio_key = NULL` و شمارنده `1`.
3. **B10-01 (`processOralGradeJob` & `processPodcastJob`):**
   - حساب حذف‌شده (`deleted_at IS NOT NULL`): توقف پیش از `storage.read`/`put`، `transcribe`، `tts.synthesize` و `chat` و بدون آپدیت رکورد job.
4. **B17D-REFUND-01 (`POST /v1/admin/refunds`):**
   - دو درخواست هم‌زمان `300000` روی پرداخت `500000`: قفل `FOR UPDATE` داخل تراکنش → یک `201` و یک `409` و مجموع رزرو برابر `300000`.
5. **B17D-REFUND-02 (`POST /v1/admin/refunds/:id/approve`):**
   - دو تأیید هم‌زمان روی یک refund: claim اتمیک `status = 'sent'` → یک `200`، یک `409` و دقیقاً **۱** فراخوانی درگاه.
   - خطا/استثنای شبکه در درگاه: گذار `sent -> failed`، پاسخ `502` و عدم تغییر وضعیت پرداخت به `refunded`.

## ۴. ریسک‌های باقیمانده و محدودیت‌های تست
- **عدم اجرای Postgres/Redis واقعی:** تست‌های بالا رفتار تراکنش/قفل/claim را با DB شبیه‌سازی‌شده تأیید می‌کنند؛ برای اثبات نهایی race condition واقعی روی `READ COMMITTED` و `FOR UPDATE` در Postgres 16، باید در محیط staging/CI دارای Postgres و Redis اجرا شوند.
- **نبود `.git` در آرشیو:** وضعیت `git status` برگرداند `NO_GIT_REPO`؛ هیچ commit یا push انجام نشد.
- **فایل‌های تغییریافته در این دور:**
  - `dana/apps/api/src/lib/payments/fulfill.ts`
  - `dana/apps/api/src/lib/mediaProcessing.ts`
  - `dana/apps/api/src/modules/admin.ts`
  - `dana/apps/api/src/test/admin-management.test.ts`
  - `dana/apps/api/src/test/p1-validation.test.ts` (جدید)
  - `dana/docs/AGENT_PHASE_AB_REPORT_FA.md` (جدید)
  - `dana/docs/DECISION_PACKAGE_NEXT_FA.md` (جدید)
  - `dana/docs/P1_VALIDATION_REPORT_FA.md` (جدید)
