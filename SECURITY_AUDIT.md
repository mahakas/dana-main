# ممیزی امنیت و حریم خصوصی دانا

> تاریخ بررسی: ۲۰ دسامبر ۲۰۲۶ · مبنا: OWASP ASVS 5.0 (<https://asvs.owasp.org/>)، OWASP API Security Top 10 2023 (<https://api-security.owasp.org/editions/2023/en/0x11-t10/>)، OWASP GenAI/LLM Top 10 نسخهٔ ۲۰۲۶ (منتشرشده اوت ۲۰۲۶).
>
> نتیجه: **هیچ آسیب‌پذیری Critical/High حل‌نشده در کد پیدا نشد** به‌جز وابستگی `zod@3` (High، وصله فقط در zod 4) که پذیرش ریسک مکتوب لازم دارد.

## ۱. مدل تهدید (خلاصه)

| دارایی | تهدید | کنترل اصلی |
|---|---|---|
| حساب دانش‌آموز/والد/معلم/ادمین | تصاحب حساب، replay OTP، سرقت refresh | OTP هش‌شده، نشست چرخشی، ابطال خانوادهٔ نشست |
| دادهٔ کودکان | دسترسی افقی/عمودی، نشت در گزارش والد | کنترل مالکیت در SQL، گزارش تجمیعی، رضایت زیر ۱۳ |
| محتوای درسی و چت | تزریق پرامپت، نشت tenant دیگر | RAG با فیلتر tenant در DB، guard ورودی/خروجی |
| فایل‌های آپلودی | malware، path traversal، archive bomb | magic bytes، سقف حجم/تعداد، مسیر امن، ذخیرهٔ خصوصی |
| پرداخت و IAP | callback جعلی، double-spend | verify سروری، idempotency، تأیید امضا/API فروشگاه |
| زیرساخت | نشت secret، دسترسی عمومی DB/Redis | env فقط، compose خصوصی، Caddy تنها درگاه |

## ۲. کنترل‌های تأییدشده (با شاهد کد)

### ۲.۱ احراز هویت و نشست (ASVS V2/V3 · API2)
- OTP ۶ رقمی با `randomInt`، هش **scrypt + نمک تصادفی**، مقایسهٔ `timingSafeEqual` (`apps/api/src/lib/otp.ts`).
- انقضا، سقف تلاش، سقف شماره در ۱۰ دقیقه و سقف IP در ساعت از تنظیم ادمین؛ مصرف و افزایش تلاش اتمیک (`modules/auth.ts`).
- refresh توکن ۲۵۶ بیتی؛ فقط SHA-256 در DB؛ کوکی `httpOnly`, `SameSite=Lax`, مسیر `/v1/auth`, `Secure` در production؛ چرخش اتمیک با تشخیص استفادهٔ مجدد و ابطال همه نشست‌ها (`lib/sessions.ts`).
- JWT با `typ` جداگانه (`at+jwt` و `dana-invoice+jwt`) برای جلوگیری از Cross-JWT confusion (`lib/auth.ts`).
- access token فقط در حافظهٔ مرورگر؛ localStorage فقط پروفایل نمایشی (`apps/web/lib/session.ts`).

### ۲.۲ مجوز و جداسازی داده (API1/API3/API5)
- `authenticate`/`requireAdmin(permission)` سمت سرور؛ ماتریس نقش/مجوز در `lib/admin-permissions.ts` و `can()` تنها مرجع.
- مالکیت رکورد در queryها با `user_id` از توکن سنجیده می‌شود (نه فیلد کلاینت)؛ نمونه‌های مالکیت در تست‌های `rbac.test.ts`، `phase7*.test.ts` و `phase9.test.ts` پوشش منفی دارند.
- آخرین `owner` قابل حذف/تنزل نیست؛ اقدامات پرخطر چهارچشمی‌اند و درخواست‌دهنده ≠ تأییدکننده.
- هر نوشتن ادمین `X-Admin-Reason` و audit دارد.

### ۲.۳ API، ورودی و فایل
- اعتبارسنجی Zod سمت سرور (`parseInput`)؛ خطاهای RFC 7807 بدون جزئیات داخلی.
- SQL پارامتری؛ تنها قطعهٔ الحاقی در `examArchive.ts` شرط‌های ثابت ساخته‌شده از enumهای اعتبارسنجی‌شده است و مقادیر `$n` هستند.
- آپلود: نوع از پسوند + **magic bytes**، mime کلاینت نادیده گرفته می‌شود، سقف حجم از env و سقف متن استخراجی (`lib/extract.ts`).
- ذخیره‌سازی: `path.resolve` و بررسی `startsWith(root + sep)` برای جلوگیری از path traversal (`lib/storage.ts`).
- `spawn` با آرگومان آرایه‌ای (بدون shell) برای ffmpeg/whisper/weasyprint با مهلت زمانی.
- سقف بدنهٔ درخواست از `MAX_UPLOAD_MB` و multipart محدود به ۱ فایل/۱۰ فیلد.

### ۲.۴ امنیت AI/RAG (LLM01/02/05/07/10 2026)
- محتوای RAG دادهٔ غیرقابل اعتماد است؛ دستورهای system در `packages/ai/src/prompts.ts` و خروجی مدل با `OutputStreamGuard` پاک‌سازی می‌شود.
- فیلتر tenant در query بازیابی سمت DB (نه فرانت).
- هویت مدل در سه لایه (پرامپت، تشخیص قطعی ورودی، پاک‌سازی خروجی)؛ نام واقعی فقط env.
- سقف خروجی، رزرو اتمیک سهمیه با advisory lock، مهلت ۱۲۰ ثانیه برای چت و ۳۰ ثانیه برای embedding.
- سقف نرخ مسیرهای AI: **در این ممیزی از Map محلی به Redis مشترک** تغییر کرد (`lib/rate-limit.ts`).

### ۲.۵ پرداخت و IAP (API6/API10)
- زرین‌پال/زیبال: verify سروری، تطبیق مبلغ/سفارش/درگاه، idempotency با قید یکتا، callback ناموفق پرداخت را `failed` نمی‌کند.
- بازار: امضای RSA؛ مایکت: API سرور‌به‌سرور + fallback RSA؛ یکتایی `purchaseToken`؛ `iap_enabled` پیش‌فرض خاموش.

### ۲.۶ هدرها، مرورگر و PWA
- CSP بدون `unsafe-eval` در production (این ممیزی)، `frame-ancestors 'none'`، `object-src 'none'`، `base-uri 'self'`.
- HSTS فقط در production (این ممیزی)؛ `nosniff`، `DENY`، `no-referrer`، COOP/CORP، Permissions-Policy.
- service worker: API/احراز هویت/غیر‌GET کش نمی‌شوند؛ **مسیرهای `/a`, `/admin`, `/shared`, `/login` در این ممیزی از کش عمومی خارج شدند** و کش صفحه با خروج/ورود پاک می‌شود.
- حساب‌های زیر ۱۳ سال رضایت والد؛ گزارش والد بدون محتوای پیام؛ حذف حساب با ناشناس‌سازی مالی.

### ۲.۷ رازها و زیرساخت
- هیچ راز در کد/مستند/DB؛ `.env` در `.gitignore`؛ `loadEnv` در production با `JWT_SECRET` پیش‌فرض متوقف می‌شود.
- `docker-compose.prod.yml`: فقط Caddy پورت عمومی دارد؛ Postgres/Redis/API/Web روی شبکهٔ داخلی.
- metrics با Bearer و در production بدون توکن ۴۰۴.

## ۳. یافته‌ها

| شدت | یافته | وضعیت |
|---|---|---|
| High | Fastify 5.12.9 آسیب‌پذیر (HTTP/2) | ✅ رفع: 5.12.10 |
| High | Next 15.5.29 بدون آخرین backport امنیتی | ✅ رفع: 15.5.31 |
| High | OTP production بدون ارسال واقعی و با پاسخ موفق | ✅ رفع: آداپتور SMS + fail-closed |
| High | کش عمومی صفحه‌های احرازشده در PWA | ✅ رفع: مسیر خصوصی + پاک‌سازی |
| High | `zod@3` GHSA-mrhx-c7xc-m3w5 | ⚠️ باز: وصله در zod 4؛ پذیرش ریسک لازم |
| Medium | سقف نرخ AI تک‌پروسه‌ای | ✅ رفع: Redis + fallback |
| Medium | `unsafe-eval` در CSP production | ✅ رفع؛ `unsafe-inline` باز |
| Medium | HSTS روی HTTP توسعه | ✅ رفع |
| Medium | ۳ هشدار postcss از next | ✅ رفع با override؛ build سبز |
| Medium | `scryptSync` بلاک‌کنندهٔ event loop | ⚠️ باز: پیشنهاد async |
| Low | نبود ESLint/secret scan/SAST در CI | ⚠️ باز |
| Low | OpenAPI و E2E و k6 در این محیط اجرا نشدند | ⚠️ مستند در AUDIT_REPORT |

## ۴. تست‌های امنیتی موجود

`security-hardening.test.ts`، `rbac.test.ts`، `auth.test.ts` (۲۴ تست)، `payments.test.ts`، `chat-sse.test.ts` (نشت هویت)، `phase8.test.ts` (IAP)، `phase9.test.ts` (آرشیو و ادمین) و تست‌های جدید `sms.test.ts` و `rate-limit.test.ts`. مجموع تست‌های API در این ممیزی: **۳۱۰ pass + ۱ skip**.

## ۵. پذیرش ریسک پیشنهادی برای zod 3

- بهره‌برداری نیازمند ورودی ساختاریافته و بزرگ به یک collection محدودشده در schema است.
- در این API بدنه‌ها با `bodyLimit` و schemaهای پروژه محدودند و مسیرهای عمومی گران سقف نرخ دارند.
- برنامه: مهاجرت به zod 4 در یک شاخه با اجرای کامل تست‌ها؛ تا آن زمان این ریسک باید توسط مالک محصول مکتوب پذیرفته شود.

## ۶. کارهای باقی‌مانده

1. zod 4.
2. `scrypt` async.
3. CSP با nonce.
4. ESLint + secret scan + SAST + container scan در CI.
5. اجرای Playwright و k6 روی staging.
6. بررسی شرایط نگهداری/آموزش دادهٔ ارائه‌دهندهٔ AI در قرارداد.
