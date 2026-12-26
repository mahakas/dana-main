# گزارش اجرای فازهای A و B و اصلاحات امن P1 — پروژه DANA

- **تاریخ:** 2026-12-24
- **بسته تحویل:** `DANA_Master_Agent_Handoff_Package_v1.0.0.zip` (88.6 MB)
- **تطبیق سورس (SHA-256):** فایل `uploads/dana-main-main.zip` دقیقاً برابر با `source_packages/dana-main-main.zip` در `SHA256SUMS.txt` است:
  `c264b6499dfb682707a96990fc2995ff46ff379da33a2f04b2750795b242bc6c`

## ۱. فاز A — شناخت و Document Registry
- کل سورس پروژه در مسیر `dana/` استخراج شد (522 entry، حدود 6.59 MB).
- اسناد کلیدی بسته تحویل در مسیر `handoff/` استخراج و مطالعه شدند:
  - `START_HERE_FA.md`
  - `MASTER_AGENT_INSTRUCTIONS_FA.md`
  - `MASTER_EXECUTION_PROGRAM_FA.md`
  - `DECISION_REGISTER_FA.md`
  - `PACKAGE_CONTENTS.md`
  - `SHA256SUMS.txt`
  - `docs/DANA_Coding_Agent_Implementation_Plan_Pass42_v0.1.md`
  - `docs/DANA_Future_Capabilities_Product_Brief_v0.1.md`
  - `docs/DANA_Final_Architecture_Implementation_Readiness_Gate_v0.1.csv`
  - `docs/DANA_Pass38_Source_Evidence_Manifest.txt`
  - `docs/DANA_Unified_Finding_Register_v4.4.md`

## ۲. اصلاحات امن P1 اجراشده (تأییدشده در کد)

| ID یافته | فایل | تغییر دقیق | وضعیت |
|---|---|---|---|
| **B09-03** | `apps/api/src/lib/payments/fulfill.ts` | کل `fulfillOrder` (`UPDATE orders`, درج `subscriptions` یا `wallets`/`wallet_transactions` و `issueInvoice`) داخل `db.transaction(...)` اجرا می‌شود تا سفارش هیچ‌گاه نیمه‌کاره `fulfilled` نماند. | پیاده‌سازی شد (نیازمند اجرای تست با DB واقعی) |
| **B08-01** | `apps/api/src/lib/mediaProcessing.ts` | در `sweepExpiredMedia`، کلید `audio_key` و شمارنده حذف فقط پس از موفقیت `storage.delete` به‌روزرسانی می‌شوند؛ در خطا pointer حفظ می‌شود تا sweep بعدی دوباره تلاش کند. | پیاده‌سازی شد |
| **B10-01** | `apps/api/src/lib/mediaProcessing.ts` | تابع `isActiveOwner` اضافه شد؛ `processOralGradeJob` و `processPodcastJob` پیش از فراخوانی STT/AI/TTS وجود و عدم حذف نرم مالک (`deleted_at IS NULL`) را بررسی می‌کنند. | پیاده‌سازی شد |
| **B17D-REFUND-01** | `apps/api/src/modules/admin.ts` | در `POST /v1/admin/refunds` خواندن پرداخت با `FOR UPDATE`، محاسبه جمع بازپرداخت‌های رزروشده و درج رکورد داخل `db.transaction(...)` انجام می‌شود تا درخواست‌های هم‌زمان از مبلغ پرداخت عبور نکنند. | پیاده‌سازی شد |
| **B17D-REFUND-02** | `apps/api/src/modules/admin.ts` | در `POST /v1/admin/refunds/:id/approve` رکورد بازپرداخت پیش از فراخوانی درگاه به‌صورت اتمیک به `status = 'sent'` با شرط `status = 'requested' AND requested_by <> $2` claim می‌شود تا فراخوانی تکراری درگاه رخ ندهد. همچنین تست‌های `apps/api/src/test/admin-management.test.ts` برای این claim به‌روز شدند. | پیاده‌سازی شد |

## ۳. موارد نیازمند تصمیم/تأیید صریح مالک (متوقف‌شده طبق §6 فرمان مادر)

این موارد به‌دلیل سیاست محصولی/مالی/حریم خصوصی خودسرانه تغییر داده نشدند:
1. **B17D-REFUND-03 (مالی):** سیاست بازگردانی اعتبار کیف پول هنگام refund کامل شارژ کیف پول (به‌خصوص اگر بخشی از اعتبار خرج شده باشد).
2. **RBAC-01 (حاکمیت دسترسی):** تبدیل نقش `admin` (فعلاً 27/29 مجوز در `admin-permissions.ts`) به مجوزهای صریح/محدود قابل مدیریت توسط `owner`.
3. **B09-01 (حریم خصوصی/حذف حساب):** سیاست retention و استثناهای نگهداری قانونی برای جداول مالی/آموزشی/لاگ هنگام حذف حساب کاربر.
4. **RG-02 / RG-05 / RG-06 (آموزشی):** منبع رسمی کاتالوگ curriculum ایران، کالیبراسیون الگوریتم mastery/confidence و وزن‌های پیش‌فرض planner.

## ۴. وضعیت واقعی اجرا و محدودیت‌های محیط
- **Docker / docker-compose، PostgreSQL و Redis:** در این سندباکس ابری نصب نیستند؛ اجرای کانتینرها و تست DB زنده ممکن نیست.
- **نصب کامل مونو‌ریپو + تست‌ها:** `pnpm@11.25.0` bundled به `libatomic.so.1` نیاز دارد (با `npm_config_manage_package_manager_versions=false pnpm` نسخه `12.23.0` اجرا می‌شود)، اما نصب کامل وابستگی‌ها در محدودیت ۹۰ ثانیه‌ای job تمام نشد.
- هیچ تست یا build اجرا‌نشده‌ای به‌عنوان «pass» اعلام نمی‌شود.
