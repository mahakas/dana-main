# متغیرهای محیطی دانا

> منبع حقیقت کد: `apps/api/src/env.ts` (اعتبارسنجی Zod) و `apps/web/lib/api.ts` / `apps/web/next.config.ts`.
> نمونه: `.env.example` (توسعه) و `.env.production.example` (تولید). هیچ مقدار رازی در این سند نیست.
> مقادیری که با `CHANGE_ME` آمده‌اند باید با راز واقعی جایگزین شوند.

## ۱. استقرار با Docker Compose

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `DOMAIN` | متن | ✅ | `dana.example.com` | دامنهٔ Caddy برای HTTPS خودکار |
| `POSTGRES_USER` | متن | - | `dana` | کاربر دیتابیس |
| `POSTGRES_PASSWORD` | راز | ✅ | `CHANGE_ME` | رمز دیتابیس؛ compose بدون آن بالا نمی‌آید |
| `POSTGRES_DB` | متن | - | `dana` | نام دیتابیس |

## ۲. API عمومی

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `NODE_ENV` | enum | ✅ | `production` | در compose تنظیم می‌شود؛ بررسی‌های fail-fast به آن وابسته‌اند |
| `HOST` | متن | - | `0.0.0.0` | آدرس شنود |
| `PORT` | عدد | - | `3001` | پورت API |
| `WEB_ORIGIN` | URL یا فهرست | ✅ | `https://dana.example.com` | مبدأهای مجاز CORS (با کاما) |
| `TRUST_PROXY` | bool/IP/CIDR | ✅ | `true` | پشت Caddy؛ هرگز روی اینترنت مستقیم `true` نگذار |
| `PUBLIC_URL` | URL | - | `http://localhost:3001` | نشانی عمومی API برای لینک‌های سرور |
| `DATABASE_URL` | URL | ✅ | `postgres://dana:pass@postgres:5432/dana` | DSN؛ در compose تنظیم می‌شود |
| `REDIS_URL` | URL | ✅ | `redis://redis:6379` | صف و سقف نرخ مشترک |

## ۳. احراز هویت و نشست

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `JWT_SECRET` | راز ≥۱۶ | ✅ | `CHANGE_ME` | با پیش‌فرض توسعه، API در production بالا نمی‌آید |
| `ACCESS_TTL_SECONDS` | عدد | - | `900` | عمر access token |
| `REFRESH_TTL_SECONDS` | عدد | - | `2592000` | عمر refresh (پیش‌فرض تنظیم ادمین هم دارد) |
| `OTP_DEV_CODE` | ۶ رقم | - | `123456` | فقط محیط غیر production؛ در production کد تصادفی است |

## ۴. پیامک (SMS)

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `SMS_PROVIDER` | `console`/`kavenegar` | ✅ | `kavenegar` | `console` در production یعنی درخواست OTP با ۵۰۳ رد می‌شود |
| `KAVENEGAR_API_KEY` | راز | ✅ | `CHANGE_ME` | کلید API کاوه‌نگار |
| `KAVENEGAR_SENDER` | متن | - | `10004346` | شمارهٔ فرستندهٔ تأییدشده |
| `KAVENEGAR_BASE_URL` | URL | - | `https://api.kavenegar.com/v1` | برای sandbox/تست |

## ۵. هوش مصنوعی و بردار

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `AI_PROVIDER` | `mock`/`openai` | ✅ | `openai` | `mock` در production فقط برای staging صریح |
| `AI_BASE_URL` | URL | ✅ | `https://api.example.com/v1` | هر endpoint سازگار OpenAI |
| `AI_API_KEY` | راز | ✅ | `CHANGE_ME` | کلید ارائه‌دهنده |
| `AI_CHAT_MODEL` | متن | ✅ | `dana-tutor` (نام مستعار عمومی) | نام واقعی فقط env |
| `AI_EMBED_MODEL` | متن | - | - | مدل بردار پیش‌فرض |
| `EMBEDDING_BASE_URL` | URL | - | `http://embed:80/v1` | سرویس بردار جدا (TEI) |
| `EMBEDDING_API_KEY` | راز | - | - | کلید سرویس بردار |
| `EMBEDDING_MODEL` | متن | - | `BAAI/bge-m3` | مدل بردار (ابعاد باید با `vector(1024)` بخواند) |
| `RERANK_BASE_URL` | URL | - | `http://rerank:80` | سرویس rerank اختیاری |
| `RERANK_API_KEY` | راز | - | - | کلید rerank |

## ۶. پرداخت

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `PAYMENT_PROVIDER` | `mock`/`zarinpal`/`zibal` | ✅ | `zarinpal` | `mock` در production مجاز نیست |
| `ZARINPAL_MERCHANT_ID` | متن | ✅ (زرین‌پال) | `CHANGE_ME` | شناسهٔ درگاه |
| `ZIBAL_MERCHANT` | متن | ✅ (زیبال) | `CHANGE_ME` | merchant زیبال |
| `ZARINPAL_ACCESS_TOKEN` | راز | برای بازپرداخت | `CHANGE_ME` | توکن نشست شخصی زرین‌پال |
| `ZARINPAL_SANDBOX` | bool | ✅ | `false` | در production حتماً `false` |

## ۷. ذخیره‌سازی

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `STORAGE_DIR` | مسیر | - | `/data/uploads` | ذخیرهٔ محلی (volume در compose) |
| `MAX_UPLOAD_MB` | عدد | - | `20` | سقف حجم فایل |
| `S3_ENDPOINT` | URL | - | - | خالی = دیسک محلی |
| `S3_PUBLIC_ENDPOINT` | URL | - | - | نشانی عمومی presigned PUT |
| `S3_BUCKET` | متن | - | `dana-files` | نام bucket |
| `S3_REGION` | متن | - | `us-east-1` | منطقه |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | راز | - | `CHANGE_ME` | کلید S3 |
| `S3_FORCE_PATH_STYLE` | bool | - | `true` | برای MinIO/RustFS |
| `S3_CORS_ALLOWED_ORIGINS` | فهرست URL | - | `https://dana.example.com` | مبدأهای مجاز آپلود مستقیم |

## ۸. رسانه: STT/TTS

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `STT_BASE_URL` | URL | - | - | خالی = Whisper محلی |
| `STT_API_KEY` | راز | - | - | کلید سرویس STT |
| `STT_MODEL` | متن | - | `whisper-1` | مدل STT HTTP |
| `WHISPER_PYTHON` | مسیر | - | `python3` | پایتون دارای faster-whisper |
| `WHISPER_MODEL` | متن | - | `large-v3` | مدل محلی |
| `TTS_BASE_URL` | URL | - | - | خالی = Piper محلی |
| `TTS_API_KEY` | راز | - | - | کلید TTS |
| `TTS_MODEL` | متن | - | `tts-1` | مدل TTS |
| `TTS_VOICE_A` / `TTS_VOICE_B` | متن | - | `alloy` / `echo` | صداهای HTTP گویندگان |
| `PIPER_BIN` | مسیر | - | `piper` | باینری Piper |
| `PIPER_VOICE_A` / `PIPER_VOICE_B` | متن/مسیر | - | `fa_IR-amir-medium` | صداهای فارسی |
| `FFMPEG_BIN` / `FFPROBE_BIN` | مسیر | - | `ffmpeg` / `ffprobe` | ابزار صدا |

## ۹. ایمیل

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `SMTP_HOST` | متن | - | - | خالی = ارسال ایمیل نیست |
| `SMTP_PORT` | عدد | - | `587` | پورت |
| `SMTP_SECURE` | bool | - | `false` | TLS مستقیم |
| `SMTP_USER` / `SMTP_PASS` | متن/راز | - | - | احراز SMTP |
| `SMTP_FROM` | ایمیل | - | `noreply@dana.example.com` | فرستنده |

## ۱۰. موبایل و IAP

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `ANDROID_PACKAGE_NAME` | متن | ✅ (TWA) | `ir.dana.app` | نام پکیج برای assetlinks |
| `BAZAAR_PACKAGE_NAME` | متن | - | `ir.dana.app` | پکیج بازار |
| `BAZAAR_RSA_PUBLIC_KEY` | کلید عمومی | - | - | تأیید امضای خرید بازار |
| `MYKET_PACKAGE_NAME` | متن | - | `ir.dana.app` | پکیج مایکت |
| `MYKET_RSA_PUBLIC_KEY` | کلید عمومی | - | - | fallback امضا |
| `MYKET_ACCESS_TOKEN` | راز | - | `CHANGE_ME` | API سروربه‌سرور |
| `MYKET_API_BASE` | URL | - | `https://developer.myket.ir` | مبدأ API |

## ۱۱. پایش

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `METRICS_TOKEN` | راز | ✅ | `CHANGE_ME` | Bearer برای `/metrics`؛ خالی در production یعنی ۴۰۴ |

## ۱۲. وب (build/runtime)

| متغیر | نوع | لازم در prod | نمونه | توضیح |
|---|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | URL | - | `/v1` | همان‌خاستگاه؛ در build داخل image تنظیم می‌شود |
| `API_INTERNAL_URL` | URL | ✅ | `http://api:3001` | مقصد rewrite سرور Next به API |
| `NEXT_PUBLIC_SITE_URL` | URL | - | `https://dana.example.com` | در صورت استفاده در متادیتا/متن‌ها |
| `E2E_API_URL` / `E2E_BASE_URL` / `E2E_PHONE` / `E2E_DEV_CODE` | متن | - | - | فقط تست Playwright |

## ۱۳. قواعد رازها

- `.env`، `.env.local` و `.env.production` در `.gitignore` هستند و هرگز commit نمی‌شوند.
- کلیدهای BAZAAR/MYKET و ZARINPAL فقط env/گاوصندوق‌اند، نه پنل ادمین و نه `app_settings`.
- در خطاها و لاگ‌ها هیچ متغیری چاپ نمی‌شود؛ آداپتور پیامک هم کلید را در پیام خطا نمی‌آورد.
- پس از تغییر هر راز، سرویس‌های `api` و `worker` را دوباره بالا بیاور و نشست‌های قبلی را با چرخش `JWT_SECRET` باطل کن.
