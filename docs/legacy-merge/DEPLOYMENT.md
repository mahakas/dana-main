# استقرار دانا (Deployment)

> این سند روش اجرای محلی، بیلد تولیدی و استقرار روی سرور تک‌میزبانی با Docker را توضیح می‌دهد و وضعیت واقعی تست هر بخش را صادقانه ثبت می‌کند.

## ۱. وضعیت تست‌شده (خلاصه)

| بخش | وضعیت |
| --- | --- |
| اجرای محلی با `pnpm dev` / سرورهای `start` روی Postgres و Redis داکری | ✔ تست و استفاده شده |
| `pnpm build` (بیلد تولیدی Next.js و پکیج‌ها) | ✔ تست شده |
| `scripts/setup.mjs` | ✔ اجرا و تست شد (بخش ۲.۱) |
| `infra/docker-compose.prod.yml` (`build` / `up` / `migrate` / `--profile edge`) | ✔ روی همین ماشین (Docker Desktop ویندوز) تست شد؛ جزئیات و مشکلات رفع‌شده در بخش ۵.۱ |
| پشتیبان‌گیری/بازیابی (`db:backup` / `db:restore`) | ✔ روی کانتینر توسعه (`dana-postgres`) تست شد (بخش ۸) |
| استقرار پشت TLS و دامنهٔ واقعی | ✘ انجام/تست نشده |
| CI در GitHub Actions واقعی | ✘ نوشته شده ولی اجرا نشده |
| کامیت واقعی به مخزن Git | ✘ پوشهٔ پروژه هنوز مخزن Git نیست (`git init` نشده) |

## ۲. توسعهٔ محلی

### ۲.۱ راه‌اندازی یک‌دستوری

```powershell
pnpm install
pnpm setup
pnpm dev
```

`scripts/setup.mjs` مراحل زیر را انجام می‌دهد:

1. بررسی نسخهٔ Node (≥ ۲۲) و آماده بودن موتور Docker (`docker info`).
2. نصب وابستگی‌ها فقط اگر `node_modules` نباشد یا `--install` داده شود.
3. اگر `.env` نباشد، آن را از `.env.example` کپی می‌کند.
4. `docker compose up -d --wait` برای Postgres (pgvector 16) و Redis روی پورت‌های میزبان `5433` و `6380`.
5. ساخت پوشهٔ `storage`.
6. `pnpm db:migrate` و `pnpm db:seed`.

**نتیجهٔ تست واقعی (۲۰ دسامبر ۲۰۲۶):** `pnpm setup` بار اول `.env` را از نمونه ساخت، کانتینرهای `dana-postgres` و `dana-redis` را بالا آورد، `[migrate] up to date` و seed را اجرا کرد و با خروجی ۰ تمام شد؛ بار دوم (ایدمپوتنت) هم بدون خطا و بدون هشدار `DEP0190` تمام شد. یک هشدار قدیمی Node دربارهٔ `shell: true` در ویندوز با پاس‌دادن یک رشتهٔ دستور به‌جای آرایه در `scripts/setup.mjs` برطرف شد.

### ۲.۲ راه‌اندازی دستی

```powershell
Copy-Item .env.example .env      # در صورت نبود .env
docker compose up -d --wait
pnpm db:migrate
pnpm db:seed
pnpm dev                         # API :4000 + Web :3000 + Worker
```

- API: `http://localhost:4000/api/v1/health`
- Web: `http://localhost:3000`
- در حالت توسعه، OTP با `SMS_PROVIDER=console` در لاگ چاپ می‌شود و چون `OTP_DEBUG_RETURN=true` است، `debugCode` در پاسخ API و روی فرم ورود هم نمایش داده می‌شود.
- هیچ `.env` واقعی در مخزن نیست؛ `.env` در `.gitignore` است. لودر env در `apps/api/src/env.ts` و `apps/worker/src/env.ts` از `process.loadEnvFile` استفاده می‌کند و متغیرهای محیطی واقعی (Docker/CI/هاست) بر فایل `.env` اولویت دارند.

### ۲.۳ Worker

`pnpm dev` سه پروسه را هم‌زمان اجرا می‌کند. Worker (`apps/worker/src/index.ts`) با BullMQ روی Redis دو کار زمان‌بندی‌شده دارد:

- `maintenance` هر ۱۰ دقیقه (و یک بار در بوت): حذف OTPهای منقضی قدیمی، حذف نشست‌های منقضی/باطل‌شدهٔ قدیمی، آزادسازی رزروهای سهمیهٔ AI منقضی‌شده، `failed` کردن پادکست‌های ناتمام قدیمی و حذف اعلان‌های خوانده‌شدهٔ قدیمی.
- `daily-challenges` با cron `5 0 * * *` (ساعت اجرا بر اساس منطقهٔ زمانی پروسهٔ Worker است؛ در کانتینر بدون `TZ` معمولاً UTC): اگر برای «فردای تهران» (محاسبه‌شده با `Asia/Tehran`) هیچ چالشی ثبت نشده باشد، از سؤال‌های چهارگزینه‌ای امتحانات منتشرشده یک چالش با پایهٔ همان امتحان (یا ۹) و ۲۵ XP می‌سازد. برای اجرای دقیق در نیمه‌شب تهران، `TZ=Asia/Tehran` را برای سرویس `worker` تنظیم کنید.

> پردازش فایل‌های آپلودی هنوز داخل خود پروسهٔ API (`setImmediate`) انجام می‌شود و به Worker منتقل نشده است.

## ۳. بیلد تولیدی بدون Docker

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
$env:NODE_ENV = 'production'
pnpm --filter @dana/api start    # پورت 4000
pnpm --filter @dana/web start    # پورت 3000
```

نکات:

- `pnpm build` پکیج‌های `config/shared/ai/ui` را بیلد و Next.js را برای تولید آماده می‌کند.
- در `NODE_ENV=production` درگاه Mock، توکن IAP آزمایشی و `debugCode` OTP مسدود هستند؛ پس برای ورود واقعی باید `SMS_PROVIDER=kavenegar` با کلید معتبر و برای پرداخت واقعی `PAYMENT_PROVIDER=zarinpal|zibal` با `PAYMENT_MERCHANT_ID` تنظیم شود.
- کوکی‌های `dana_at` و `dana_rt` در production پرچم `Secure` می‌گیرند؛ کاربر باید از طریق HTTPS متصل شود (مرورگرهای مدرن localhost را امن در نظر می‌گیرند، اما استقرار واقعی باید HTTPS باشد).
- `apps/web/next.config.mjs` درخواست‌های `/api/:path*` را به `API_INTERNAL_URL` (پیش‌فرض `http://localhost:4000`) پروکسی می‌کند. `API_INTERNAL_URL` در زمان بیلد Next برای rewriteها خوانده می‌شود؛ اگر آدرس API را عوض می‌کنید، وب را دوباره بیلد کنید.
- هیچ‌کدام از سرویس‌های خارجی (AI، SMS، درگاه، S3، TTS/STT، IAP) بدون کلید واقعی تست نشده‌اند؛ در نبود کلید، حالت آفلاین صادقانه یا خطای ۵۰۱ روشن فعال می‌شود.

## ۴. متغیرهای محیطی

فهرست کامل با توضیح در [`.env.example`](../.env.example) آمده است. حداقل متغیرهای حساس برای تولید:

| متغیر | توضیح |
| --- | --- |
| `NODE_ENV=production` | غیرفعال‌کردن مسیرهای آزمایشی و Mock |
| `DATABASE_URL` | رشتهٔ اتصال Postgres با pgvector |
| `REDIS_URL` | آدرس Redis برای Worker |
| `JWT_SECRET` | رشتهٔ تصادفی قوی (حداقل ۳۲ بایت)؛ در تولید مقدار پیش‌فرض را نگذارید. هم برای امضای JWT و هم HMAC کد OTP استفاده می‌شود |
| `WEB_PUBLIC_URL` / `API_PUBLIC_URL` | آدرس‌های عمومی HTTPS؛ برای CORS، ریدایرکت پرداخت و لینک‌ها |
| `COOKIE_DOMAIN` | در صورت نیاز به اشتراک کوکی بین زیردامنه‌ها |
| `ADMIN_BOOTSTRAP_PHONE` | شمارهٔ مالک اولیه؛ حتماً تغییر دهید |
| `SMS_PROVIDER=kavenegar`، `SMS_API_KEY`، `SMS_SENDER` | ارسال واقعی OTP |
| `OTP_DEBUG_RETURN=false` | هیچ کد OTP در پاسخ برنگردد |
| `AI_PROVIDER`، `AI_BASE_URL`، `AI_API_KEY`، `AI_MODEL`، `AI_EMBEDDING_MODEL`، `AI_EMBEDDING_DIM=1024` | مدل واقعی سازگار با OpenAI؛ برای حالت آفلاین `AI_PROVIDER=mock` |
| `PAYMENT_PROVIDER`، `PAYMENT_MERCHANT_ID`، `PAYMENT_CALLBACK_URL` | درگاه واقعی (زرین‌پال/زیبال) و آدرس عمومی کال‌بک |
| `STORAGE_DRIVER=local` یا `s3` + `S3_*` | ذخیره‌سازی فایل‌ها |
| `TTS_PROVIDER` / `STT_PROVIDER` | در صورت استفاده از صوت سازگار با OpenAI |
| `POSTGRES_PASSWORD` | فقط در `infra/docker-compose.prod.yml` برای سرویس Postgres و ساخت `DATABASE_URL` استفاده می‌شود |

> اسرار را در `.env` روی سرور یا Secret Manager نگه دارید؛ هرگز در Git، ایمیج Docker یا `runtime_settings` دیتابیس قرار ندهید. API ذخیرهٔ کلیدهای حاوی `key/secret/token/password/merchant` را در تنظیمات رد می‌کند.

## ۵. استقرار با Docker (compose تولید)

فایل‌ها:

- [`infra/docker/api.Dockerfile`](../infra/docker/api.Dockerfile) — ایمیج API (Node 24 slim، pnpm 11.8.0، کاربر `node`، `HEALTHCHECK` روی `/api/v1/health`).
- [`infra/docker/worker.Dockerfile`](../infra/docker/worker.Dockerfile) — ایمیج Worker.
- [`infra/docker/web.Dockerfile`](../infra/docker/web.Dockerfile) — بیلد چندمرحله‌ای Next.js با `API_INTERNAL_URL=http://api:4000` و `HEALTHCHECK` روی `/`.
- [`infra/docker-compose.prod.yml`](../infra/docker-compose.prod.yml) — پشتهٔ تک‌میزبانی.
- [`infra/nginx/dana.conf`](../infra/nginx/dana.conf) — پروکسی معکوس اختیاری با پشتیبانی SSE.

### سرویس‌ها

| سرویس | نقش | پورت میزبان | یادداشت |
| --- | --- | --- | --- |
| `postgres` | `pgvector/pgvector:pg16` | منتشر نمی‌شود | فقط شبکهٔ داخلی Docker؛ volume `dana_pgdata` |
| `redis` | `redis:7-alpine` با AOF | منتشر نمی‌شود | فقط شبکهٔ داخلی؛ volume `dana_redisdata` |
| `api` | Fastify | منتشر نمی‌شود | از طریق `web` یا nginx در دسترس است؛ volume `dana_storage` |
| `worker` | BullMQ | — | به Postgres و Redis وابسته است |
| `web` | Next.js | `${WEB_PORT:-3000}:3000` | پروکسی `/api/*` به `http://api:4000` |
| `migrate` | یک‌بارمصرف (پروفایل `tools`) | — | اجرای `pnpm db:migrate && pnpm db:seed` |
| `nginx` | پروکسی لبه (پروفایل `edge`) | `${EDGE_PORT:-8080}:80` | HTTP؛ TLS باید جلوی آن خاتمه یابد |

### دستورهای اجرا

```bash
# روی سرور (از ریشهٔ مخزن)
cp .env.example .env      # مقادیر تولید را پر کنید (JWT_SECRET، POSTGRES_PASSWORD، آدرس‌های عمومی، کلیدها)
docker compose --env-file .env -f infra/docker-compose.prod.yml up -d --build
docker compose --env-file .env -f infra/docker-compose.prod.yml run --rm migrate
docker compose --env-file .env -f infra/docker-compose.prod.yml ps

# فعال‌کردن nginx لبه (اختیاری)
docker compose --env-file .env -f infra/docker-compose.prod.yml --profile edge up -d
```

- **چرا `--env-file .env` لازم است؟** وقتی فایل compose داخل `infra/` است، Docker Compose برای جای‌گذاری `${…}` فایل `.env` را از پوشهٔ خود compose می‌خواند، نه ریشهٔ مخزن؛ با `--env-file .env` مقادیر ریشه (از جمله `JWT_SECRET`، `POSTGRES_PASSWORD`، `WEB_PUBLIC_URL`، `API_PUBLIC_URL`، `WEB_PORT`) جای‌گذاری می‌شوند. `env_file: ../.env` نیز (نسبت به فایل compose) فایل `.env` ریشه را داخل کانتینرهای `api`/`worker`/`migrate` قرار می‌دهد تا کلیدهای AI/SMS/درگاه/S3 هم در دسترس باشند.
- `api` و `worker` و `migrate` در `environment` مقادیر `NODE_ENV=production`، `DATABASE_URL` داخلی (`postgres:5432` با رمز `POSTGRES_PASSWORD`)، `REDIS_URL` داخلی (`redis://redis:6379`)، `STORAGE_LOCAL_DIR=/data/storage` و `OTP_DEBUG_RETURN=false` را بازنویسی می‌کنند.
- در استک داکری پورت API روی میزبان منتشر نمی‌شود و فقط از طریق `web` (پروکسی `/api/*`) یا `nginx` لبه در دسترس است؛ بنابراین در `.env` تولید، `API_PUBLIC_URL` و `PAYMENT_CALLBACK_URL` را روی آدرس عمومی وب/لبه بگذارید (مثلاً `https://dana.example.com` و `https://dana.example.com/api/v1/payments/callback`)، نه `http://localhost:4000`. مقدار پیش‌فرض `PAYMENT_CALLBACK_URL` در `.env.example` برای توسعهٔ محلی بدون داکر است.
- هیچ migrate خودکاری پیش از بالا آمدن `api` اجرا نمی‌شود؛ در اولین استقرار و پس از هر ارتقا دستور `run --rm migrate` را اجرا کنید (سرویس `migrate` یک‌بارمصرف است).
- `migrate` و `seed` ایدمپوتنت هستند (مهاجرت با `schema_migrations` و seed با `ON CONFLICT`).
- `web` به سلامت `api` وابسته است و `api`/`worker` به سلامت `postgres`/`redis`.
- `HEALTHCHECK` ایمیج `api` (روی `/api/v1/health`) توسط Docker Compose شناخته می‌شود و شرط `service_healthy` برای `web` در تست واقعی درست کار کرد؛ `worker` و `web` healthcheck سطح compose ندارند (`web` healthcheck ایمیج دارد و `worker` فقط «در حال اجرا» بودنش بررسی می‌شود).

### ۵.۱ نتیجهٔ تست واقعی compose (۲۰ دسامبر ۲۰۲۶ / ۲۹ آذر ۱۴۰۵)

محیط تست: Windows 11 + Docker Desktop، همان ماشینی که Postgres/Redis توسعه هم روی آن بودند (پروژهٔ compose با نام `dana` از کانتینرهای توسعهٔ `dana-postgres`/`dana-redis` جدا است).

| مرحله | دستور | نتیجه |
| --- | --- | --- |
| بیلد ایمیج‌ها | `docker compose --env-file .env -f infra/docker-compose.prod.yml build` | ✔ ایمیج‌های `dana-api:latest`، `dana-worker:latest`، `dana-web:latest` و `dana-migrate:latest` ساخته شدند (بیلد کامل چند دقیقه طول کشید؛ بار دوم به‌خاطر کش سریع‌تر بود) |
| بالا آمدن روی دیتابیس تازه (بدون migrate) | `… up -d --wait` | ✔ `postgres`، `redis`، `api` و `web` همگی Healthy شدند؛ `web` واقعاً تا Healthy شدن `api` صبر کرد. **مشکل واقعی:** Worker در اولین اجرا قبل از migrate با خطای `relation "otp_codes" does not exist` در حلقهٔ ری‌استارت می‌افتاد → اصلاح شد: maintenance اولیهٔ Worker اکنون خطا را می‌گیرد و فقط هشدار می‌دهد تا اجرای زمان‌بندی‌شدهٔ بعدی (هر ۱۰ دقیقه) پس از migrate موفق شود. پس از اصلاح، Worker قبل از migrate پایدار ماند و تیک زمان‌بندی‌شدهٔ ۰۵:۲۰ بدون خطا اجرا شد. |
| مهاجرت و seed | `… run --rm migrate` | ✔ `[migrate] applied 0001_init.sql` و `[seed] … are ready.`؛ خروجی ۰ |
| دسترسی از طریق web (پورت ۳۰۰۰) | `http://localhost:3000/`، `/login`، `/api/v1/health`، `/api/v1/public/landing` | ✔ همه ۲۰۰؛ `health` → `{ok:true, db:true, ai.offline:true}`؛ `/public/landing` آمار واقعی (۱۲ درس، ۲ امتحان نمونه، ۴ پلن) برگرداند |
| محافظ‌های حالت production | `POST /api/v1/auth/request-otp` با `SMS_PROVIDER=console`، `POST /api/v1/payments/mock/complete` | ✔ پاسخ OTP: `{sent:true, provider:"console", delivered:false}` بدون `debugCode` و بدون چاپ کد در لاگ؛ درگاه Mock با `403` («درگاه آزمایشی در محیط عملیاتی غیرفعال است») رد شد؛ IAP بدون توکن `401` |
| nginx لبه | `… --profile edge up -d --wait` سپس `http://localhost:8080/` و `/api/v1/health` | ✔ هر دو ۲۰۰؛ هدرهای `X-Content-Type-Options`، `X-Frame-Options`، `Referrer-Policy` و `Permissions-Policy` ارسال شدند؛ `X-Powered-By: Next.js` هم دیده می‌شود (حذف آن در برنامه نیست) |
| پاک‌سازی | `… --profile edge down -v --remove-orphans` | ✔ کانتینرها، شبکه و volumeهای تست تولید حذف شدند |

نکته‌های واقعی که در تست کشف و ثبت شد:

1. `docker compose -f infra/docker-compose.prod.yml …` بدون `--env-file .env` فایل `.env` ریشه را برای `${…}` جای‌گذاری نمی‌خواند؛ بنابراین همیشه `--env-file .env` را بیاورید (یا compose را از ریشه با همان الگو اجرا کنید). این موضوع در `.env.example` و دستورهای بالا ثبت شده است.
2. Worker قبل از migrate روی دیتابیس خالی crash می‌کرد؛ اکنون غیرمرگ‌بار است.
3. در حالت production، `SMS_PROVIDER=console` یا `kavenegar` بدون کلید، پیامک را «ارسال‌شده» گزارش نمی‌کند (`delivered:false`) و کد را در لاگ چاپ نمی‌کند؛ برای ورود واقعی کاربران باید `SMS_PROVIDER=kavenegar` و `SMS_API_KEY` معتبر تنظیم شود.
4. فراخوانی `migrate` پس از `up` انجام شد؛ اگر می‌خواهید `api` تا انجام migrate در دسترس نباشد، هنوز شرط/وابستگی خودکاری در compose نیست (کاربران تا migrate خطای جدول دریافت می‌کنند).

### TLS و دامنه

- کانفیگ nginx فعلی فقط HTTP روی پورت ۸۰ دارد و هدرهای `X-Content-Type-Options`، `X-Frame-Options`، `Referrer-Policy` و `Permissions-Policy` را می‌فرستد؛ SSE را بدون بافر و با timeout بلند پروکسی می‌کند و `/sw.js` را بدون کش نگه می‌دارد.
- برای تولید، TLS را در لبه (Cloudflare، Caddy، ALB یا nginx با certbot) خاتمه دهید و `WEB_PUBLIC_URL`/`API_PUBLIC_URL`/`PAYMENT_CALLBACK_URL` را با `https://` تنظیم کنید.
- CSP و HSTS در کانفیگ فعلی نیست و باید در لبه یا nginx اضافه شود.
- اگر `nginx` را با `--profile edge` روی پورت ۸۰۸۰ اجرا می‌کنید، `WEB_PORT` را روی میزبان منتشر نکنید یا فایروال ببندید تا فقط لبه در دسترس باشد.

### محدودیت‌های compose فعلی

- فقط یک نمونه از هر سرویس؛ مقیاس‌پذیری افقی API/Worker به Redis/Postgres مشترک و نرخ محدودیت سراسری وابسته است.
- ایمیج‌ها با `pnpm start` اجرا می‌شوند و سورس TypeScript پکیج‌ها در ایمیج بیلد نشده؛ API/Worker با `tsx` اجرا می‌شوند (برای تولید قابل قبول است اما سبک‌ترین گزینه نیست).
- `infra/docker/worker.Dockerfile` فقط `packages` و `apps/worker` را کپی می‌کند و `db` را ندارد (Worker به آن نیازی ندارد).
- در `docker-compose.prod.yml` مقدار پیش‌فرض `POSTGRES_PASSWORD` و `JWT_SECRET` همان مقادیر توسعه است؛ حتماً در `.env` سرور بازنویسی شوند.
- بکاپ خودکار درون compose تعریف نشده؛ باید cron/systemd timer روی میزبان اجرا شود.

## ۶. ارتقا و بازگردانی (Rollback)

1. قبل از ارتقا: `pnpm db:backup` (یا نسخهٔ متناسب با کانتینر تولید) و تگ‌گذاری ایمیج فعلی.
2. دریافت کد جدید، `pnpm install --frozen-lockfile`, اجرای تست‌ها/بیلد.
3. `docker compose --env-file .env -f infra/docker-compose.prod.yml build`
4. اگر مهاجرت جدیدی هست: ابتدا بکاپ، سپس `docker compose --env-file .env -f infra/docker-compose.prod.yml run --rm migrate`.
5. `docker compose --env-file .env -f infra/docker-compose.prod.yml up -d` و بررسی `/api/v1/health` و لاگ‌ها.
6. در صورت خطا: بازگشت به تگ ایمیج قبلی؛ اگر مهاجرت ناسازگار بوده، بازیابی از بکاپ (بخش ۸).

## ۷. مشاهده‌پذیری و لاگ

- API با Fastify logger (سطح `LOG_LEVEL`، پیش‌فرض `info`) لاگ می‌دهد و هدرهای `authorization`، `cookie` و `set-cookie` را redact می‌کند.
- `GET /api/v1/health` وضعیت اتصال DB و وضعیت پشتهٔ AI (`offline`, `chat`, `embed`, `tts`) را برمی‌گرداند و در healthcheck ایمیج API استفاده می‌شود.
- Worker رویدادهای `completed`/`failed` صف را در stdout لاگ می‌کند.
- Audit Log مدیریتی در جدول `audit_logs` و از پنل `/admin/audit` قابل مشاهده است.
- هیچ یکپارچه‌سازی آمادهٔ Sentry/Prometheus/OpenTelemetry وجود ندارد؛ در تولید باید جمع‌آوری لاگ کانتینرها و مانیتورینگ healthcheck در سطح زیرساخت اضافه شود.

## ۸. پشتیبان‌گیری و بازیابی

### دستورها

```powershell
pnpm db:backup
# خروجی: backups/dana-db-<timestamp>.sql و در صورت وجود فایل در storage/: backups/dana-storage-<timestamp>.tar

pnpm db:restore "backups/dana-db-<timestamp>.sql" --yes
```

- `scripts/backup.mjs` از `docker exec dana-postgres pg_dump -U dana -d dana --no-owner --no-privileges --encoding=UTF8` استفاده می‌کند (قابل تغییر با `PG_CONTAINER`، `PG_USER`، `PG_DB`) و خروجی را در `backups/` می‌نویسد. اگر پوشهٔ `storage/` فایل داشته باشد، با `tar` آرشیو می‌گیرد.
- `scripts/restore.mjs` فایل SQL را با `psql --single-transaction -v ON_ERROR_STOP=1` داخل کانتینر بازمی‌گرداند. **آرشیو storage به‌صورت خودکار بازیابی نمی‌شود**؛ در صورت نیاز محتوای آن را در ریشهٔ پروژه استخراج کنید و API را ری‌استارت کنید.
- خروجی `pg_dump` اشیای موجود را حذف نمی‌کند؛ به همین دلیل `restore.mjs` پیش از replay، در **همان تراکنش واحد** اسکیمای `public` را drop و دوباره می‌سازد. اگر هر بخشی از بازیابی شکست بخورد، تراکنش rollback می‌شود و دادهٔ فعلی دست‌نخورده می‌ماند.

**نتیجهٔ تست واقعی (۲۰ دسامبر ۲۰۲۶، روی `dana-postgres` توسعه):**

- `pnpm db:backup` → `backups/dana-db-20261220-012217.sql` (۲۷۱.۹ کیلوبایت)؛ چون `storage/` خالی بود، آرشیو storage ساخته نشد و پیام صریح داد.
- با گذاشتن یک فایل تست در `storage/`، اجرای دوم backup فایل `dana-storage-20261220-012352.tar` (۳.۰ کیلوبایت) را ساخت که با `tar -tf` محتوای `storage/test-backup-check/hello.txt` را نشان داد.
- پیش از بازیابی، یک ردیف نشانگر (`subjects.slug='zzz-restore-test'`) در DB گذاشته شد (تعداد subjects از ۱۲ به ۱۳ رسید). `pnpm db:restore "backups/dana-db-20261220-012217.sql" --yes` با خروجی ۰ اجرا شد و پس از آن تعداد subjects دوباره ۱۲ شد؛ `users=15`، `material_chunks=8`، `schema_migrations=1` و افزونه‌های `vector`، `pg_trgm`، `pgcrypto` و `plpgsql` سالم بودند. یعنی بازیابی واقعاً DB را به وضعیت پشتیبان برگرداند.
- اجرای restore با فایل ناموجود، خروجی ۱ و پیام فارسی «فایل پشتیبان پیدا نشد» داد (بدون تغییر داده).
- بازیابی آرشیو storage در تست انجام نشد؛ طبق مستند، دستی است.
- در محیط Docker تولید، نام کانتینر Postgres توسط compose تعیین می‌شود و کانتینر به میزبان پورت نمی‌دهد؛ اسکریپت‌ها با `PG_CONTAINER=<نام کانتینر postgres>` کار می‌کنند یا می‌توانید `pg_dump`/`psql` را مستقیماً داخل کانتینر اجرا کنید.
- پشتیبان‌ها حاوی دادهٔ کاربران و هش‌ها هستند؛ باید رمزنگاری‌شده نگهداری شوند و در Git قرار نگیرند (`backups/` در `.gitignore` قرار دارد، اما نگهداری آن‌ها در خارج از مخزن ارجح است).

### توصیه‌های تولید

- بکاپ روزانهٔ خودکار + نگهداری نسخه‌های چرخشی + تست دوره‌ای بازیابی روی محیط جدا.
- استفاده از `pg_dump -Fc` و ابزار `pg_restore` برای دیتابیس‌های بزرگ‌تر و بکاپ افزایشی/WAL در صورت نیاز به RPO پایین.
- پشتیبان‌گیری جداگانه از سرویس S3 در صورت استفاده از `STORAGE_DRIVER=s3`.

## ۹. عیب‌یابی سریع

| نشانه | بررسی |
| --- | --- |
| API خطای اتصال DB می‌دهد | `docker ps`، سلامت `dana-postgres`، درستی `DATABASE_URL` (پورت ۵۴۳۳ در محلی، `postgres:5432` در compose) |
| OTP نمی‌رسد | `SMS_PROVIDER` و `SMS_API_KEY`؛ در توسعه `console` لاگ API و `debugCode` را ببینید |
| ورود در production انجام نمی‌شود | `SMS_PROVIDER=kavenegar` با کلید معتبر؛ `OTP_DEBUG_RETURN` کد را برنمی‌گرداند |
| چت استریم نمی‌شود | هدرهای `X-Accel-Buffering: no` و کانفیگ SSE در nginx؛ `API_INTERNAL_URL` در بیلد Next |
| مدل AI پاسخ نمی‌دهد | `GET /api/v1/health` → `ai.offline`؛ `AI_PROVIDER=openai-compatible` + `AI_API_KEY`؛ خطای upstream در لاگ API |
| پرداخت Mock در production خطای ۵۰۱ می‌دهد | رفتار عمدی؛ `PAYMENT_PROVIDER` واقعی و مرچنت را تنظیم کنید |
| Worker کار نمی‌کند | `REDIS_URL`، لاگ Worker، `NODE_ENV` (در `test` خارج می‌شود) |
| QR/فونت/آیکون PWA بارگذاری نمی‌شود | کش `sw.js` و مسیرهای `manifest.webmanifest`/`icons/*` |

## ۱۰. چک‌لیست پیش از تولید

- [ ] جایگزینی `JWT_SECRET`، `POSTGRES_PASSWORD`، `ADMIN_BOOTSTRAP_PHONE`.
- [ ] فعال‌سازی SMS واقعی و تست ورود با شماره واقعی.
- [ ] تنظیم AI واقعی (یا پذیرش صریح حالت آفلاین) و تست کیفیت/هزینه.
- [ ] تنظیم درگاه واقعی، تست پرداخت موفق/ناموفق/تکراری و کال‌بک روی HTTPS.
- [ ] ذخیره‌سازی S3 یا بکاپ از volume `dana_storage`.
- [ ] TLS، CSP/HSTS، محدودسازی `trustProxy`، فایروال و عدم انتشار مستقیم پورت‌ها.
- [ ] بکاپ خودکار + تست بازیابی.
- [ ] تست کامل compose تولید روی سرور واقعی و اجرای CI روی GitHub.
- [ ] ممیزی امنیتی/دسترس‌پذیری و حذف داده‌های تست E2E از دیتابیس.
