# فاز ۹ - سخت‌سازی و انتشار: آرشیو رسمی، ایمپورت محتوا، پایش، پشتیبان و امنیت

مرجع: `Astra_REA/docs/13-roadmap.md` فاز ۹ («آرشیو امتحانات رسمی با
ایمپورت/نسخه‌ها/حذف چهارچشمی؛ تست بار؛ سخت‌سازی امنیتی؛ پشتیبان/بازگردانی؛
پایش؛ مستندات عملیات»؛ دروازه: «آرشیو رسمی با حداقل ۳ امتحان و ۳۰ سؤال؛
p95 بار زیر ۸۰۰ms؛ تمرین پشتیبان/بازگردانی موفق»)، سند ۲۰ §۹ (ایمپورت محتوا)،
§۱۶ (پایش/پشتیبان/تست بار) و §۱۶٫۵. تصمیم‌ها با مستندات رسمی روز بررسی شد
(منابع در پایان).

## تصمیم‌ها (تحقیق پیش از کد)

- **طرح دادهٔ آرشیو** (مایگریشن `0017_phase9_archive.sql`): گسترش
  `official_exams` با `name_en`، `country`، `grade`، `exam_type`، `topics`
  (jsonb)، `duration_minutes` (۵ تا ۶۰۰، پیش‌فرض ۶۰)، `instructions`،
  `version`، `published_at`، `created_at/updated_at`، `deleted_at/deleted_by`،
  `archive_reason`، `created/updated_by`؛ جدول‌های `official_exam_versions`
  (snapshot کامل + دلیل + نسخهٔ یکتا در هر امتحان)،
  `official_exam_attempts` (snapshot سؤال‌ها همراه پاسخ صحیح در سرور، پاسخ‌های
  کاربر، نمره، شمارش، `started_at/ends_at/submitted_at/duration_seconds`،
  وضعیت `in_progress/submitted/expired`)، `content_import_jobs` (وضعیت‌های
  `preview/queued/processing/completed/failed/cancelled` و
  `idempotency_key` یکتا) و `content_exam_archive_requests` (چهار چشم).
  مایگریشن به `db:migrate` و فهرست مایگریشن‌های CI اضافه شد.
- **آزمون زمان‌دار امن**: snapshot در سرور با پاسخ‌ها ذخیره می‌شود و به
  کلاینت فقط سؤال/گزینه‌ها (بدون `correctIndex` و `explanation`) برمی‌گردد.
  نمره‌دهی فقط سمت سرور در submit (تکرارپذیر) یا پایان خودکار زمان انجام
  می‌شود؛ ویرایش پاسخ پس از پایان 409؛ دسترسی به آزمون کاربر دیگر 404
  (رابطه‌محور، بدون لو دادن وجود). سقف شروع آزمون در ۲۴ ساعت از تنظیم
  `exam_archive_max_attempts_per_day` (پیش‌فرض ۲۰). مرور پاسخ‌ها فقط برای
  آزمون پایان‌یافته.
- **ایمپورت محتوا با پیش‌نمایش و تأیید**: دو قالب JSON و Markdown (مستند در
  `docs/ops/content-import.md`) → اعتبارسنجی zod (هر امتحان جدا تا خطای یک
  ردیف بقیه را از بین نبرد) → پیش‌نمایش diff (ایجاد/به‌روزرسانی/خطا/تعداد
  سؤال) بدون تغییر داده → تأیید فقط وقتی `errors=0` → صف BullMQ
  `dana-content` → کارگر `processExamImportJob` هر امتحان را در تراکنش با
  snapshot نسخهٔ قبل اعمال می‌کند → گزارش JSON قابل دانلود. اگر صف در دسترس
  نباشد کار به `preview` برمی‌گردد و 503 `queue-unavailable` می‌آید. مسیر
  مدیریتی `process` برای گیرکردن صف با audit. `Idempotency-Key` از تکرار
  پیش‌نمایش جلوگیری می‌کند. سقف حجم از تنظیم `content_import_max_mb`
  (پیش‌فرض ۲، بازهٔ ۱..۱۰) و نمایش پیشرفت از
  `content_import_progress_enabled`.
- **نسخه‌ها و چهار چشم**: هر ویرایش تک‌صفحه‌ای (`PATCH .../exams/{id}`) یا
  ایمپورت، نسخهٔ قبلی را در `official_exam_versions` نگه می‌دارد؛ بازگردانی
  نسخه، نسخهٔ جدید می‌سازد و تاریخچه را حفظ می‌کند. حذف امتحان soft delete
  است: درخواست با دلیل ثبت می‌شود و تصمیم با ادمین دیگر است؛ فقط نقش `owner`
  می‌تواند درخواست خودش را تأیید کند (استثنای صریح چهار چشم با ثبت
  `ownerOverride` در audit). امتحان آرشیوی از کاتالوگ و جزئیات عمومی حذف
  می‌شود و با `restore` برمی‌گردد.
- **مجوزهای ادمین محتوا**: مجوزهای جدید `content.read/write/publish/archive`
  و `ops.read` در `admin-permissions.ts`؛ نقش `content` همهٔ مجوزهای محتوا
  به‌علاوهٔ `audit.read`، نقش `analyst` خواندن محتوا و `ops.read` را گرفت؛
  `owner` و `admin` همه به‌جز `admins.*`. همهٔ نوشتن‌ها به هدر
  `X-Admin-Reason` (حداقل ۵ نویسه) نیاز دارند و در `audit_log` ثبت می‌شوند.
- **معیارها و سلامت عملیاتی**: `MetricsRegistry` بدون وابستگی در
  `lib/metrics.ts` (شمارندهٔ درخواست با برچسب مسیر الگو، هیستوگرام تأخیر با
  سطل‌های `0.05..5`s، gaugeهای uptime/حافظه/DB) که در `onResponse` Fastify
  به‌روز می‌شود. `GET /metrics` در ریشهٔ API: با `METRICS_TOKEN` نیازمند
  Bearer؛ در production بدون توکن 404 و در توسعه باز. `GET /v1/admin/ops/health`
  با مجوز `ops.read`: وضعیت/تأخیر DB، حافظه/uptime، پرداخت‌های باز و
  اشتراک‌های فعال، شمارش آرشیو/ایمپورت/outbox و نام صف‌ها (برای تب ادمین).
- **تست بار k6**: اسکریپت `infra/k6/load-test.js` با سناریوهای
  `constant-arrival-rate` (سلامت، کاتالوگ آرشیو با فیلتر، جزئیات،
  متا/پلن‌ها/assetlinks و auth اختیاری) و آستانه‌های `p95<800ms`،
  `http_req_failed<0.01` و `checks>0.99` طبق مستندات k6.
- **پشتیبان/بازگردانی**: `scripts/backup.sh` و `scripts/restore.sh` با
  `pg_dump -Fc` + رمز متقارن GnuPG AES256 از فایل گذرواژهٔ `chmod 600` خارج
  از مخزن (`--batch --pinentry-mode loopback --passphrase-file`)؛ بررسی سلامت
  آرشیو با رمزگشایی و `pg_restore --list`؛ checksum SHA-256؛ نگهداری روزانه؛
  بازگردانی با `CONFIRM_RESTORE=yes`، محافظت از بازنویسی دیتابیس اصلی،
  بررسی checksum و حذف فایل رمزگشایی‌شده با `trap`. مستند در
  `docs/ops/backup-restore.md`.
- **سخت‌سازی وب**: CSP در `next.config.ts` (هم‌خاستگاه، `frame-ancestors
  'none'`، `object-src 'none'`، `base-uri 'self'`، `form-action 'self'`،
  اتصال توسعه به API محلی، `worker-src 'self'`)، هدرهای
  `Cross-Origin-Opener-Policy: same-origin-allow-popups`،
  `X-DNS-Prefetch-Control: off` و `Cache-Control: no-cache` +
  `Service-Worker-Allowed: /` برای `/sw.js`.
- **کنترل کامل ادمین**: تنظیم‌های جدید `exam_archive_enabled`،
  `exam_archive_max_attempts_per_day`، `content_import_progress_enabled`،
  `content_import_max_mb` در کنار `iap_*` فاز ۸؛ صفحهٔ `/admin/content`
  (امتحانات، ایمپورت با نوار پیشرفت مشترک `apiUploadForm`/XHR شامل کیلوبایت/
  مگابایت زنده، درصد، نوار پیشرفت دسترس‌پذیر و فاز «پردازش روی سرور» بعد از
  ۱۰۰٪، ویرایش تک‌صفحه‌ای، تاریخچهٔ نسخه‌ها، درخواست/تصمیم آرشیو و سلامت
  عملیاتی)؛ صفحه‌های عمومی `/a/exam-archive` و `/a/exam-archive/[slug]`
  (کاتالوگ با فیلتر، جزئیات و نمونه سؤال، آزمون زمان‌دار با شمارش معکوس
  مبتنی بر ساعت سرور، ذخیرهٔ خودکار پاسخ، ثبت خودکار در پایان زمان، نتیجه و
  مرور) با لینک در ناوبری و i18n کامل fa/en.

## ساخته شد

- **بک‌اند**: `modules/examArchive.ts`، `modules/adminContent.ts`،
  `lib/examImport.ts`، `lib/contentImport.ts`، `lib/metrics.ts`،
  `modules/ops.ts`، به‌روزرسانی `queue.ts` (صف `dana-content`)، `worker.ts`،
  `app.ts`، `settings.ts`، `admin-permissions.ts`، `problem.ts` (ترجمه‌های
  انگلیسی خطاهای جدید)، `env.ts` و `.env.example` (کلیدهای فاز ۸/۹).
- **دیتابیس**: `db/migrations/0017_phase9_archive.sql` و `db/seed.sql` با
  ۳ امتحان رسمی نمونه (کنکور ریاضی ۱۴۰۳، نهایی ریاضی دوازدهم ۱۴۰۴، نمونهٔ
  IB Math AA SL) هر کدام با ۳۰ سؤال چهارگزینه‌ای فارسی، پاسخ و توضیح.
  روی دیتابیس تازه: ۵۸ جدول، مایگریشن و seed سبز و هر سه امتحان ۳۰ سؤال.
- **وب**: صفحه‌های آرشیو و مدیریت محتوا، لینک `/admin/content` در سایدبار
  ادمین، تایپ‌های `types.ts`، پیام‌های fa/en، اصلاح `apiUploadForm` برای
  هدرهای اضافه (مثل `X-Admin-Reason` کدشده و پشتیبانی multipart).
- **عملیات**: `infra/k6/load-test.js`، `scripts/backup.sh`،
  `scripts/restore.sh`، `docs/ops/monitoring.md`،
  `docs/ops/backup-restore.md`، `docs/ops/content-import.md`، CSP/هدرهای
  امنیتی در `next.config.ts`، `.backups/` در `.gitignore`.
- **OpenAPI**: همهٔ مسیرهای جدید آرشیو عمومی، مدیریت محتوای ادمین، ops/health،
  `/metrics`، IAP و متاهای فاز ۸، به‌همراه schemaهای آن‌ها و نوع `text` در
  `RuntimeSetting`؛ ۴ خطای قدیمی redocly (`nullable` در OpenAPI 3.1 و
  license) هم اصلاح شد.
- **تست‌ها**: `apps/api/src/test/phase9.test.ts` (۱۸ تست): کاتالوگ/فیلتر/
  جزئیات، شروع آزمون و سقف روزانه، ذخیرهٔ پاسخ و مرز مالکیت/گزینه/انقضا،
  نمره‌دهی و مرور، اعتبارسنجی JSON/Markdown و پیش‌نمایش، مسیرهای ادمین و
  audit/RBAC، چهار چشم، سلامت ops، معیارها و توکن. تست‌های `settings.test.ts`
  برای کلیدهای جدید به‌روز شد.

## بازبینی وابستگی‌ها و ارتقای امنیتی

- `pnpm audit --prod` در ابتدا ۱۵ آسیب‌پذیری گزارش کرد (۳ بحرانی، ۶ بالا،
  ۶ متوسط) که همهٔ موارد بحرانی از `fast-jwt@5.0.6` (وابستهٔ
  `@fastify/jwt@9.1.0`) بودند. `@fastify/jwt` به `10.2.9` ارتقا یافت که
  `fast-jwt@6.3.8` را می‌آورد؛ پس از ارتقا تایپ‌چک، ۳۰۳ تست API و بررسی زندهٔ
  ورود/توکن سبز بودند و audit به ۵ مورد کاهش یافت (۲ متوسط، ۳ بالا، بدون
  بحرانی).
- ۵ مورد باقی‌مانده: چهار مورد `postcss` نسخهٔ ۸٫۴٫۳۱ بسته‌بندی‌شده داخل
  `next@15.5.29` (پردازش CSS در زمان build از فایل‌های خود مخزن، نه ورودی
  کاربر؛ رفع نیازمند به‌روزرسانی Next است) و یک مورد `zod@3.25.76` (وصله فقط
  در `zod>=4.6.6` که ارتقای major با تغییرات ناسازگار است؛ فعلاً با محدودیت
  حجم بدنه/فایل کاهش اثر داده شده و برای ارتقای برنامه‌ریزی‌شده ثبت می‌شود).
  این موارد در `docs/SECURITY-PRIVACY.md` هم آمده‌اند.
- اسکن راز روی فایل‌های مخزن فقط نمونه‌های تست (`sk-...` ساختگی) و `.env`
  خارج از git را نشان داد؛ هیچ راز واقعی در تغییرات کامیت‌شده نیست.

## باگ‌های واقعی پیدا و اصلاح‌شده در این دور

- **پارسر Markdown**: خط `answer: B` بلافاصله پس از گزینه‌ها نادیده گرفته
  می‌شد چون تشخیص خطوط متا به فاز «گزینه‌ها» مقید بود؛ باعث `answer = -1` و
  خطای zod می‌شد. شرط اصلاح و تست Markdown/preview سبز شد.
- **بررسی سلامت پشتیبان**: `pg_restore --list` پس از خواندن فهرست لوله را
  می‌بندد و با `pipefail`، `gpg` با SIGPIPE کد ۲ می‌داد و اسکریپت با وجود
  پشتیبان سالم شکست می‌خورد. بررسی داخل ساب‌شل با `set +o pipefail` انجام شد
  و ملاک، موفقیت `pg_restore` است.
- **کلیدهای تکراری ترجمهٔ خطا**: افزودن ترجمه‌های جدید به `problem.ts` دو
  کلید تکراری ساخت که تایپ‌چک strict آن را گرفت؛ حذف شد.
- **ورودی عددی تنظیمات ادمین**: `min=256/max=8192` هاردکد بود و تنظیم‌های
  عددی جدید (۱..۱۰ و ۱..۲۰۰) را در UI محدود می‌کرد؛ اکنون `min/max` از
  definition سرور می‌آید.

## نتیجهٔ دروازهٔ کیفیت

- `pnpm -r typecheck`: هر ۴ پکیج سبز.
- `pnpm -r test`: API ‏۳۰۳ قبول + ۱ skip قدیمی (۳۰ فایل، شامل ۷ تست فاز ۸ و
  ۱۸ تست فاز ۹)، `@dana/ai` ‏۷۹ قبول (۹ فایل)، `@dana/web` ‏۹ قبول (۳ فایل).
- `pnpm -r build`: وب با ۲۷ مسیر (شامل `/a/exam-archive`،
  `/a/exam-archive/[slug]`، `/admin/content`، `/install`، `/offline`،
  `/manifest.webmanifest`، `/api/assetlinks`) و API سبز.
- OpenAPI: `python -m openapi_spec_validator specs/openapi.yaml` سبز؛
  `pnpm lint:openapi` (Redocly) با ۰ خطا (۹۵ هشدار سبک) سبز.
- **تست بار زنده k6 v2.4.0** (باینری رسمی از GitHub در `/tmp/opencode`،
  `DURATION=20s`، `BASE_URL=http://127.0.0.1:3001/v1`): ۱۰۰۶ درخواست با
  ۵۰٫۲۹ rps، ۰ خطا، میانگین ۲٫۸۶ms، p(95)=۶٫۲۳ms، ۱۳۰۸/۱۳۰۸ check قبول؛
  هر سه آستانه سبز. (بدون سناریوی auth در این اجرا؛ محدودیت تک‌ماشینی در
  `docs/ops/monitoring.md` ثبت شد.)
- **تمرین پشتیبان/بازگردانی**: پشتیبان رمزگذاری‌شده ۱۴۳٫۷۶۸ بایتی با
  بررسی سلامت و checksum؛ بازگردانی به دیتابیس موقت `dana_restore_test` با
  ۵۸ جدول، ۶۶ کاربر و ۳ امتحان×۳۰ سؤال برابر مبدأ؛ رد بازگردانی بدون
  `CONFIRM_RESTORE=yes`، رد گذرواژهٔ اشتباه و checksum دست‌کاری‌شده.
- **بررسی زندهٔ ۷۹ موردی از طریق Tailscale** (با کوکی دروازه و حساب‌های
  owner/student، سپس پاک‌سازی کامل): PWA/CSP/manifest/sw/offline/install/
  آیکون‌ها، assetlinks با تنظیم ادمین و بازگردانی، IAP (خاموش/روشن/401/503)،
  `/metrics` مستقیم API و ۴۰۴ از تونل وب، ops/health با owner و ۴۰۳ دانش‌آموز،
  کاتالوگ ۳ امتحان×۳۰ سؤال و فیلترها، شروع آزمون زمان‌دار و نبود پاسخ‌ها در
  خروجی، ذخیره/رد ورودی نامعتبر/۴۰۴ کاربر دیگر/۴۰۹ پس از ثبت، نمره‌دهی و
  تکرارپذیری submit، مرور کامل، پیش‌نمایش JSON و Markdown (معتبر و دارای
  خطا)، رد تأیید کار خطادار، تأیید و پردازش واقعی توسط worker و دانلود
  گزارش، ویرایش و نسخه‌بندی و بازگردانی نسخه، درخواست آرشیو و تأیید با
  استثنای owner و پنهان‌شدن از کاتالوگ و بازگردانی، ۴۲۲ نبود دلیل، ۴۰۳
  دانش‌آموز. در پایان دیتابیس به خط پایه برگشت: ۳ امتحان، ۹۰ سؤال، صفر
  ایمپورت/آزمون آزمایشی، صفر ردیف تنظیم آزمایشی و assetlinks خالی.

## باقی‌مانده صادقانه (بیرون از کد/سرور)

- **زیرساخت بار واقعی**: تست k6 روی همان ماشین تک‌نمونه و provider ‏mock
  اجرا شد؛ بار staging با ترافیک واقعی AI، چند نمونهٔ API و Redis/DB جدا
  انجام نشده است.
- **پایش مدیریت‌شده**: Prometheus/Grafana/Alertmanager روی این سرور نصب
  نیستند؛ خروجی `/metrics`، قواعد نمونه و Runbook آماده‌اند ولی scrape و
  هشدار واقعی راه‌اندازی نشده است. `METRICS_TOKEN` در محیط زنده تنظیم نشده
  (حالت توسعه باز است).
- **پشتیبان زمان‌بندی‌شده**: cron/systemd timer و ذخیره‌سازی خارج از سرور
  (S3/rsync) و چرخش کلید رمزگذاری پیکربندی نشده؛ فقط اسکریپت و تمرین دستی
  انجام شد. بازگردانی روی خود دیتابیس اصلی با `ALLOW_OVERWRITE_SAME_DB=yes`
  تمرین نشد (دیتابیس موقت استفاده شد).
- **CSP در production**: برای سازگاری با Next.js و حالت توسعه،
  `'unsafe-inline'`/`'unsafe-eval'` در `script-src` هستند؛ سخت‌گیرانه‌ترکردن
  با nonce/hash نیازمند تست مرورگر واقعی در استقرار production است.
- **بازبینی امنیتی مستقل/نفوذ**: `pnpm audit` و اسکن راز اجرا شد ولی تست
  نفوذ یا بازبینی مستقل شخص ثالث انجام نشده است.
- **تست مرورگر واقعی UIهای جدید**: صفحه‌های آرشیو و `/admin/content` با
  تایپ‌چک، build و تست‌های API پوشش داده شدند و HTML/مسیرهای عمومی از طریق
  Tailscale ۲۰۰ گرفتند؛ کلیک‌به‌کلیک مرورگر واقعی (مخصوصاً نوار پیشرفت آپلود
  و شمارش معکوس) در این دور انجام نشد.
- **باقی‌مانده‌های فاز ۸**: APK/AAB واقعی TWA، خرید واقعی بازار/مایکت و تست
  دستگاه iOS (در `phase-8.md`).

## منابع بررسی‌شده

- Grafana k6 docs — Thresholds و Scenarios/constant-arrival-rate:
  <https://grafana.com/docs/k6/latest/using-k6/thresholds/> و
  <https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/>
- GnuPG Manual — `--symmetric --cipher-algo AES256`،
  `--pinentry-mode loopback` و `--passphrase-file`:
  <https://www.gnupg.org/documentation/manuals/gnupg/GPG-Configuration-Options.html>
- PostgreSQL Documentation — `pg_dump -Fc` و `pg_restore`:
  <https://www.postgresql.org/docs/16/app-pgdump.html> و
  <https://www.postgresql.org/docs/16/app-pgrestore.html>
- Prometheus Documentation — Exposition formats و Histograms/Quantiles:
  <https://prometheus.io/docs/instrumenting/exposition_formats/> و
  <https://prometheus.io/docs/practices/histograms/>
- OWASP Secure Headers / Content Security Policy Cheat Sheet:
  <https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html>
- MDN Content-Security-Policy و Service Worker API:
  <https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy> و
  <https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API>
- OpenAPI Specification 3.1 و Redocly CLI:
  <https://spec.openapis.org/oas/v3.1.0> و <https://redocly.com/docs/cli>
