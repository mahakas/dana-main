# معماری دانا (Architecture)

## ۱. نمای کلی

دانا یک Monorepo با pnpm workspaces است که یک وب‌اپ Next.js، یک API Fastify، یک Worker پس‌زمینه و چهار پکیج مشترک را کنار هم نگه می‌دارد.

```text
┌──────────────────────────────┐
│  مرورگر / PWA (کاربر، والد،  │
│  معلم، مدیر)                 │
└──────────────┬───────────────┘
               │ HTTPS  (در توسعه: http://localhost:3000)
┌──────────────▼───────────────┐
│  apps/web — Next.js App Router│
│  React 19 + Tailwind + @dana/ui│
│  • صفحات و کامپوننت‌ها         │
│  • proxy  /api/:path* ────────┼──────────────┐
│  • /sw.js ، manifest ، آفلاین  │              │
└──────────────────────────────┘              │
                                              ▼
                                 ┌─────────────────────────────┐
                                 │ apps/api — Fastify 5        │
                                 │ /api/v1/* (۹ ماژول دامنه)   │
                                 │ JWT + Refresh Rotation      │
                                 │ Zod، Problem JSON، Rate     │
                                 │ Limit، Multipart            │
                                 └───┬───────────┬─────────┬───┘
                                     │           │         │
                         ┌───────────▼──┐  ┌─────▼─────┐  │
                         │ PostgreSQL 16│  │ Redis 7   │  │
                         │ + pgvector   │  │ (BullMQ)  │  │
                         │ + pg_trgm    │  └─────┬─────┘  │
                         └──────────────┘        │        │
                                     ┌───────────▼──┐  ┌──▼──────────────┐
                                     │ apps/worker  │  │ ذخیره‌سازی فایل  │
                                     │ نگهداری دورهای│  │ local یا S3     │
                                     │ چالش روزانه  │  └─────────────────┘
                                     └──────────────┘

سرویس‌های بیرونی (اختیاری/با کلید):
  AI OpenAI-compatible (chat + embeddings) · TTS/STT · Kavenegar SMS
  زرین‌پال / زیبال · S3-compatible · IAP بازار/مایکت
```

## ۲. ساختار مخزن

| مسیر | فناوری | مسئولیت |
| --- | --- | --- |
| `apps/web` | Next.js App Router، React 19، TypeScript، Tailwind CSS 3، KaTeX، Motion، Three.js (صحنهٔ سه‌بعدی هیرو)، Recharts | رابط کاربری، PWA، پروکسی `/api` |
| `apps/api` | Fastify 5، `pg`، `jose`، Zod، `@fastify/*`، `pdf-parse`، `mammoth`، `tesseract.js`، `@aws-sdk/client-s3` | REST API، احراز هویت، دامنه‌ها، مهاجرت/seed |
| `apps/worker` | BullMQ، ioredis، `pg`، tsx | کارهای زمان‌بندی‌شده: نگهداری دوره‌ای هر ۱۰ دقیقه، چالش روزانه ساعت ۰۰:۰۵ |
| `apps/mobile` | — (فقط README) | مستندسازی وضعیت اپ نیتیو؛ هنوز کدی ندارد |
| `packages/config` | Zod | اسکیمای متغیرهای محیطی، `env` با Proxy تنبل، `defaultFeatureFlags` |
| `packages/shared` | Zod، TS | اسکیماهای مشترک، SM-2، قوانین XP/سطح، محدودیت پلن‌ها، قالب‌بندی ریال/تومان و اعداد فارسی |
| `packages/ai` | TS | آداپتورهای OpenAI-compatible (Chat/Embedding/TTS/STT)، آداپتورهای آفلاین/محلی، chunking، ادغام رتبه‌ها، پرامپت‌ها |
| `packages/ui` | React، clsx، tailwind-merge | توکن‌های طراحی و ۱۵ کامپوننت پایه |
| `db/migrations` | SQL | `0001_init.sql` — ۵۸ جدول + `schema_migrations` |
| `scripts` | Node ESM بدون وابستگی | `setup`، `smoke`، `backup`، `restore`، `check-secrets` |
| `infra` | Docker، nginx | Dockerfileهای سه سرویس، `docker-compose.prod.yml`، کانفیگ nginx |
| `.github/workflows/ci.yml` | GitHub Actions | typecheck، test، build، E2E |

### وابستگی پکیج‌ها

```text
apps/web  ──▶ @dana/ui، @dana/shared
apps/api  ──▶ @dana/ai، @dana/config، @dana/shared
apps/worker ─▶ @dana/ai، @dana/config، @dana/shared
@dana/ai  ──▶ @dana/config، @dana/shared
@dana/ui  ──▶ (مستقل)
```

پکیج‌ها با `NodeNext` ساخته می‌شوند (پسوند `.js` در ایمپورت‌های نسبی). Next.js با `transpilePackages` و `extensionAlias` در `apps/web/next.config.mjs` این ایمپورت‌ها را به منابع TS نگاشت می‌کند.

## ۳. جریان‌های کلیدی

### ۳.۱ احراز هویت

```text
کاربر ──POST /auth/request-otp──▶ API
  API: نرمال‌سازی شماره → بررسی محدودیت ۴ کد/۱۰ دقیقه → تولید کد ۶ رقمی → hash (HMAC با JWT_SECRET)
       → ذخیره در otp_codes → sendSms (console/mock/kavenegar)
       → در حالت OTP_DEBUG_RETURN=true کد در debugCode برمی‌گردد
کاربر ──POST /auth/verify-otp──▶ API
  API: بررسی انقضا/تلاش/مصرف → ساخت/یافتن کاربر (شمارهٔ bootstrap → owner)
       → صدور Access Token (JWT، ۱۵ دقیقه) + Refresh Token تصادفی (ذخیره به‌صورت hash در sessions)
       → کوکی‌های HttpOnly dana_at و dana_rt + توکن‌ها در بدنه
درخواست‌های بعدی: Authorization: Bearer … یا کوکی dana_at
  اکسپایر → POST /auth/refresh با کوکی dana_rt → چرخش توکن (توکن قبلی revoked و replaced_by)
  استفادهٔ مجدد از توکن باطل → ابطال کل زنجیرهٔ نشست
```

### ۳.۲ آپلود و پردازش ماده (کتابخانه)

```text
POST /api/v1/materials  (multipart: file + title + subjectId?)
  ├─ بررسی نوع (پسوند + MIME + magic bytes) و حجم مؤثر طبق پلن
  ├─ ذخیرهٔ فایل: local (STORAGE_LOCAL_DIR) یا S3
  ├─ درج ردیف materials با وضعیت processing/queued
  ├─ پاسخ 201؛ پردازش در همان فرایند API (processMaterial) ادامه می‌یابد
  ▼
processMaterial: استخراج صفحه‌به‌صفحه (pdf-parse / mammoth / متن / OCR)
  → chunkPages (اندازه و هم‌پوشانی از تنظیمات runtime)
  → embed با AI (یا LocalHashEmbeddings آفلاین)
  → درج material_chunks (content, page, tsv, embedding vector(1024))
  → وضعیت ready (یا failed با error)
کلاینت با polling وضعیت (GET /materials/:id) تا ready شدن صبر می‌کند.
```

> نکته: پردازش هم‌زمان با درخواست در API انجام می‌شود (نه در صف جدا). Worker فعلی صف پردازش ماده ندارد. این تصمیم برای سادگی استقرار تک‌سروری است؛ برای بار سنگین باید به صف منتقل شود (در ROADMAP).

### ۳.۳ پرسش از معلم هوشمند (RAG + SSE)

```text
POST /api/v1/chat/ask  { question, mode, threadId?, materialIds[], attachmentId? }
  1. authenticate → بررسی پرچم chat / socratic_mode
  2. ساخت یا یافتن thread (مالکیت بررسی می‌شود)
  3. ثبت پیام کاربر
  4. reserveAi (سهمیهٔ AI)
  5. retrieve: full-text (to_tsquery('simple') روی tsv) + برداری (کسینوسی HNSW)
              → fuseRanks → topK
  6. اگر درگاه کلاینت SSE باشد: هدرهای text/event-stream، رویداد meta و sources
  7. حالت آفلاین: answerFromContextOffline (نقل‌قول با نام فایل و صفحه) — استریم گروه‌های ۲۴ کاراکتری
     حالت آنلاین: ai.chat.stream با STEP_MODE یا SOCRATIC_MODE + contextBlock → رویداد delta
  8. ذخیرهٔ پیام دستیار با citations، settleAi با مصرف واقعی توکن، اعطای XP
  9. رویداد done (شامل messageId, credits, tokensIn, tokensOut, offline, citations) و پایان
```

### ۳.۴ پرداخت

```text
POST /billing/checkout { planId } یا /billing/wallet/topup { amountRial }
  → محاسبهٔ مبلغ صحیح (ریال) با کوپن اختیاری (Math.floor درصد)
  → ایجاد orders (status=pending)
  → initPayment: mock (فقط غیر production) / zarinpal / zibal → paymentUrl
  → کاربر به درگاه می‌رود → بازگشت به /payments/callback?orderId=…&authority=…
  → verifyWithGateway → fulfillOrder (تراکنش اتمیک + FOR UPDATE + ایدمپوتنت):
        orders.status=paid، payments، فعال‌سازی/تمدید subscriptions یا شارژ wallets + wallet_transactions،
        صدور invoices، notification
  → ریدایرکت به {WEB_PUBLIC_URL}/pay/result?…
```

### ۳.۵ کارهای پس‌زمینه (Worker)

- `maintenance` هر ۱۰ دقیقه (و یک بار در بوت): حذف OTPهای منقضی‌شدهٔ قدیمی، حذف نشست‌های منقضی/باطل‌شدهٔ قدیمی، آزادسازی رزروهای AI منقضی، علامت‌گذاری پادکست‌های ناتمام به‌عنوان `failed`، حذف اعلان‌های خوانده‌شدهٔ قدیمی.
- `daily-challenges` روزانه ساعت ۰۰:۰۵ (به وقت تهران): اگر چالش فردا برای پایهٔ ۹ وجود ندارد، از سؤالات چهارگزینه‌ای آرشیو منتشرشده یک سؤال به‌صورت تصادفی انتخاب و درج می‌کند (هیچ سؤالی اختراع نمی‌شود).

## ۴. تصمیم‌های معماری و دلایل

| تصمیم | دلیل | پیامد/محدودیت |
| --- | --- | --- |
| API جدا از Next.js | جداسازی دامنه، امکان استفادهٔ اپ موبایل و تست مستقل، SSE تمیز | نیاز به پروکسی `/api` در Next و CORS |
| پروکسی `/api/:path*` در Next → API | هم‌مبدأ بودن کوکی‌ها و SSE در مرورگر؛ استقرار ساده‌تر | `API_INTERNAL_URL` در بیلد Docker وب تزریق می‌شود |
| pgvector + full-text + trigram | جست‌وجوی ترکیبی بدون سرویس برداری جداگانه | وابستگی به ابعاد ثابت `vector(1024)` |
| آداپتورهای AI در `packages/ai` | تعویض ارائه‌دهنده بدون تغییر کد دامنه؛ حالت آفلاین صادقانه | آداپتورهای واقعی بدون کلید تست نشده‌اند |
| ذخیره‌سازی local پیش‌فرض | MinIO در محیط توسعه در دسترس نبود؛ راه‌اندازی صفر-وابستگی | برای چند نمونه باید S3 یا دیسک مشترک استفاده شود |
| رزرو/تسویهٔ سهمیهٔ AI | جلوگیری از مصرف هم‌زمان بیش از حد مجاز و آزادسازی در خطا | رزروهای رهاشده توسط Worker آزاد می‌شوند |
| تنظیمات runtime در DB + env برای اسرار | مدیر می‌تواند پرچم‌ها و پارامترها را تغییر دهد؛ اسرار هرگز در DB/API نوشته نمی‌شوند | تاریخچهٔ تنظیمات در `settings_history` |
| مبلغ ریال BIGINT، نمایش تومان | جلوگیری از خطای شناور و گردکردن | `pg` نوع int8 را به number تبدیل می‌کند؛ مبالغ واقعی در محدودهٔ امن IEEE-754 هستند |
| Service Worker دستی (بدون workbox) | کنترل کامل و بدون وابستگی اضافه | باید کش را با تغییر نسخه دستی مدیریت کرد |
| Worker با BullMQ | زمان‌بندی پایدار و تکرارپذیر روی Redis موجود | تست اختصاصی خودکار ندارد |

## ۵. ساختار API

- همهٔ مسیرها زیر `/api/v1` ثبت می‌شوند؛ `/health` و `/api/v1/health` سلامت (DB و وضعیت AI) را گزارش می‌دهند.
- ۹ ماژول: `identity`، `meta`، `materials`، `chat`، `learning`، `gamification`، `billing`، `family` (شامل teacher)، `admin`.
- الگوی خطا: `ProblemError` یا `ZodError` → `application/problem+json` با `{ type, title, status, detail, instance, errors? }`.
- احراز هویت با `authenticate` (از هدر Bearer یا کوکی `dana_at`)، نقش با `requireRole` / `requireStaff` و جدول `PERM`.
- پرچم‌های قابلیت از `runtime_settings` (کلید `features`) خوانده می‌شوند و با `assertFeature` بررسی می‌شوند.

## ۶. فرانت‌اند

- **App Router** با گروه مسیر `(app)` که `AppShell` (احراز هویت، ناوبری کناری/کشویی، اعلان‌ها، تم/زبان) را اعمال می‌کند.
- **وضعیت سرور:** هوک‌های سبک `useLoad` و `api<T>()`؛ `AuthProvider` اطلاعات `/me` را مدیریت می‌کند و در خطای ۴۰۱ با `refreshSession` (de-duplicate) توکن را می‌چرخاند.
- **تم و زبان:** `ThemeProvider` مقادیر `data-theme` و `dir`/`lang` را روی `<html>` تنظیم و در `localStorage` ذخیره می‌کند.
- **Markdown/ریاضی:** `react-markdown` + `remark-math` + `rehype-katex` + `remark-gfm` با استایل KaTeX.
- **صفحات:** ۳۴ فایل `page.tsx` (لندینگ، ورود، نصب، آفلاین، پرداخت، عضویت خانواده، ۱۶ صفحهٔ دانش‌آموز/والد/معلم، ۱۱ بخش مدیریت، داشبورد) + `error.tsx` و `not-found.tsx` (Next.js: ۳۵ مسیر اپ با `_not-found`).
- **PWA:** manifest، آیکون‌ها و `sw.js` در `public/`؛ ثبت SW در `components/Pwa.tsx`.

## ۷. استقرار (نمای کلی)

- **توسعه:** `docker compose up -d` (Postgres روی ۵۴۳۳، Redis روی ۶۳۸۰) + `pnpm dev` (API 4000، Web 3000، Worker).
- **تولید تک‌سروری:** `infra/docker-compose.prod.yml` شامل `postgres`، `redis`، `api`، `worker`، `web`، سرویس یک‌بارمصرف `migrate` (پروفایل tools) و `nginx` (پروفایل edge). فقط پورت Web (یا nginx) به بیرون منتشر می‌شود.
- جزئیات کامل و چک‌لیست امنیتی در [`DEPLOYMENT.md`](DEPLOYMENT.md).
