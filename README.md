# دانا (Dana)

> معلم هوشمند فارسی برای وب، اندروید و iOS. این مخزن پیاده‌سازی MVP است؛ مستندات کامل محصول در پوشه [`Astra_REA`](../Astra_REA) است.
>
> **مرجع واحد قواعد پروژه:** پیش از تغییر هر بخش (رنگ و UI/UX، معماری، داده، امنیت، تنظیم‌های ادمین) [نقشهٔ جامع پروژهٔ دانا](docs/PROJECT_BLUEPRINT.md) را بخوان؛ پالت دقیق، الگوهای کامپوننت، ساختارها و «نقشهٔ تغییر» همان‌جا یک‌جا آمده است.

## وضعیت

MVP ساخته و با تست زنده تأیید شده است (دیتابیس واقعی، API، وب production و مسیر ورود تا چت/کوییز/پرداخت mock). فاز صفر کامل است: رابط فارسی (پیش‌فرض، راست‌به‌چپ) و انگلیسی با انتخابگر زبان و کنترل فعال‌سازی از پنل ادمین؛ جزئیات در [`docs/changelog/phase-0-i18n.md`](docs/changelog/phase-0-i18n.md). فاز یک هم کامل است: ورود فقط با OTP موبایل، نشست چرخشی با کوکی httpOnly، پروفایل و حذف حساب؛ ارسال پیامک production تا دسترسی به پنل SMS روی رفتار توسعه می‌ماند و جزئیات در [`docs/changelog/phase-1.md`](docs/changelog/phase-1.md) است. فاز سه هم کامل است: متن استخراجی مواد درسی قابل ویرایش و اصلاح است، PDF اسکن‌شده صفحه‌به‌صفحه OCR می‌شود، پاسخ چت ارجاع منبع ساخت‌یافته (عنوان و صفحه) دارد و سؤال خارج از منابع در گفتگوی متصل به جزوه پاسخ قطعی «پیدا نشد» می‌گیرد؛ جزئیات در [`docs/changelog/phase-3.md`](docs/changelog/phase-3.md) است. فاز چهار هم کامل است: برنامه امتحان از مواد با موضوع‌های قابل ویرایش و تسلط، کوییز چندنوعی با تصحیح تشریحی rubric، فلش‌کارت SM-2، اشتراک برنامه با لینک فقط‌خواندنی، امتحان آزمایشی زمان‌دار با گزارش ضعف موضوعی و امتحان شفاهی با نمره‌دهی rubric؛ تبدیل گفتار به متن سمت سرور در فاز ۶ (رسانه) می‌آید. جزئیات در [`docs/changelog/phase-4.md`](docs/changelog/phase-4.md) است. فاز پنج هم کامل است: پرداخت ایرانی واقعی زرین‌پال و زیبال با callback و verify سروری و تطبیق مبلغ، خرید از صفحه صورتحساب تا فعال‌سازی اشتراک و شارژ کیف پول، فاکتور PDF فارسی با شماره و مالیات، تطبیق خودکار پرداخت‌های باز و پنل ادمین تراکنش (سفارش‌ها، استعلام و تأیید دستی، کد تخفیف) با کنترل کامل ادمین؛ جزئیات در [`docs/changelog/phase-5.md`](docs/changelog/phase-5.md) است. فاز شش هم کامل است: تخته سفید با ذخیره و بازپخش، رونویسی گفتار سرور (Whisper فارسی)، امتحان شفاهی صوتی، پادکست دوصدا با Piper و پیوست مستقیم عکس/PDF در چت؛ جزئیات در [`docs/changelog/phase-6.md`](docs/changelog/phase-6.md) است. فاز هفت هم کامل است: لینک والد با کد یک‌بارمصرف و داشبورد رابطه‌محور فقط برای فرزند لینک‌شده (بدون محتوای پیام‌ها) با انتقال اشتراک و رضایت زیر ۱۳ سال، نقش معلم با درخواست و تأیید ادمین، کلاس با کد عضویت و گزارش پیشرفت اعضا، خروجی PDF/DOCX برای والد و معلم و گیمیفیکیشن (streak روزانه Asia/Tehran، XP و نشان در پروفایل)؛ تکمیل دوم آن چالش روزانه، زمان مطالعه والد با heartbeat، سن دقیق زیر ۱۳ با تاریخ تولد کامل، ایمیل رضایت والد و طرح درس/برگه تمرین معلم را اضافه کرد؛ جزئیات در [`docs/changelog/phase-7.md`](docs/changelog/phase-7.md) است. فاز هشت هم کامل است: PWA کامل با manifest آیکون‌ها/اسپلش، سرویس‌ورکر و صفحه‌های نصب/آفلاین، TWA با assetlinks قابل مدیریت از پنل ادمین، مستندات اندروید/iOS و تأیید سروری خرید درون‌برنامه‌ای بازار (RSA) و مایکت (API سروربه‌سرور + fallback RSA) با ایدمپوتنسی و کنترل کامل ادمین؛ جزئیات در [`docs/changelog/phase-8.md`](docs/changelog/phase-8.md). فاز نه هم کامل است: آرشیو امتحانات رسمی با کاتالوگ/فیلتر و آزمون زمان‌دار با نمره‌دهی سرور، ایمپورت JSON/Markdown با پیش‌نمایش/تأیید/صف/گزارش، ویرایش تک‌صفحه‌ای با تاریخچهٔ نسخه و حذف آرشیوی چهارچشمی، پایش Prometheus و سلامت عملیاتی ادمین، تست بار k6، پشتیبان/بازگردانی رمزگذاری‌شده و CSP/هدرهای امنیتی؛ جزئیات در [`docs/changelog/phase-9.md`](docs/changelog/phase-9.md) و مستندات عملیات در [`docs/ops/`](docs/ops/). دامنه و معیار پذیرش در [`docs/MVP.md`](docs/MVP.md)، تقسیم کار در [`docs/TEAM.md`](docs/TEAM.md) و چک‌لیست تحویل در [`docs/DELIVERY.md`](docs/DELIVERY.md) است.

## استک

| لایه | فناوری |
|---|---|
| وب | Next.js 15 (App Router) + TypeScript + Tailwind، i18n فارسی/انگلیسی (فقط زبان فعال از سرور)، PWA |
| احراز هویت | OTP موبایل (۶ رقمی، هش scrypt) + JWT پانزده‌دقیقه‌ای + refresh چرخشی httpOnly |
| API | Fastify 5 + TypeScript + zod |
| دیتابیس | PostgreSQL 16 + pgvector |
| صف/کش | Redis 7 (اختیاری در MVP) |
| AI | آداپتور OpenAI-compatible + دروازهٔ LiteLLM (چت، بردار، گفتار، صدا) |
| پرداخت | آداپتور ایرانی: `mock` برای توسعه، زرین‌پال برای sandbox/واقعی |
| موبایل | اندروید TWA (Bubblewrap) + iOS PWA |

## اجرا

```bash
# 1) پیش‌نیاز
cp .env.example .env

# 2) زیرساخت: دیتابیس، صف، فضای ذخیره S3 و سرویس بردار محلی (فاز ۳)
docker compose up -d postgres redis rustfs embed rerank
pnpm db:migrate
pnpm db:seed

# 3) نصب
pnpm install

# 4) اجرا (کارگر پردازش مواد در ترمینال جدا)
pnpm dev                              # API روی :3001 و وب روی :3000
pnpm --filter @dana/api worker        # کارگر صف پردازش فایل و بردار
```

### دروازهٔ هوش مصنوعی (اختیاری)

برای مدیریت یک‌جای کلیدها، بودجه و مصرف مدل‌ها، LiteLLM هم در compose هست:

```bash
docker compose up -d litellm         # نشانی واحد: http://localhost:4000/v1
```

راهنمای کامل (اتصال پروژه، کلید مجازی، بودجه، مدل‌ها و عیب‌یابی) در
[`docs/AI_GATEWAY.md`](docs/AI_GATEWAY.md) است.

## استقرار Production

راهنمای گام‌به‌گام در [`DEPLOYMENT.md`](DEPLOYMENT.md)، متغیرها در [`ENVIRONMENT_VARIABLES.md`](ENVIRONMENT_VARIABLES.md) و چک‌لیست انتشار در [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md) است. خلاصه:

```bash
cp .env.production.example .env.production   # مقادیر واقعی را پر کن
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
bash scripts/migrate.sh                       # بدون seed در production
```

- فقط Caddy پورت عمومی دارد (TLS خودکار، پراکسی API/SSE، بستن `/metrics`).
- API و کارگر با خروجی build‌شده اجرا می‌شوند (`node dist/index.js` و `node dist/worker.js`)، نه `tsx`.
- در production بدون ارائه‌دهندهٔ واقعی پیامک (`SMS_PROVIDER=kavenegar` + کلید)، درخواست کد ورود با خطای ۵۰۳ رد می‌شود؛ کد بی‌صدا ساخته نمی‌شود.

## ساختار

```text
dana/
├─ apps/
│  ├─ api/            # Fastify API
│  ├─ web/            # Next.js PWA
│  └─ mobile/         # TWA اندروید + راهنمای iOS PWA
├─ packages/
│  ├─ shared/         # تایپ‌ها و اسکیمای مشترک
│  └─ ai/             # آداپتور مدل، پرامپت‌ها، RAG ساده
├─ db/                # مایگریشن و seed
├─ infra/k6/          # تست بار فاز ۹
├─ scripts/           # پشتیبان/بازگردانی رمزگذاری‌شده و smoke
├─ specs/openapi.yaml # قرارداد API
└─ docs/              # MVP، تیم، changelog و ops/
```

## قواعد

- متن رابط فارسی و RTL؛ همه رشته‌ها در i18n، نه هاردکد.
- پول: عدد صحیح ریال، نمایش تومان. هیچ float.
- هیچ راز یا کلید API در مخزن نیست؛ فقط `.env`.
- TypeScript strict؛ `any` ممنوع مگر با توضیح.
