# DANA-FINAL-VERIFY-30 — شاهد راستی‌آزمایی نهایی پس از انتشار

- تاریخ اجرا: 2026-12-28 (UTC)
- میزبان: `instabox-blaj`، Linux 6.18، Node v22.23.5، pnpm 11.25.0، PostgreSQL 16.16
- شاخه: `test/final-verification`
- Commit مرجع درخواست: `fe967bf4d68bba863a4d8613f705ea2136e71b01`
- Commit مبنای واقعی راستی‌آزمایی و `origin/main` در پایان مأموریت: `dc76358f4443855782f58083ffdd27f6e9c1d75e`
- Commitهای بعد از مرجع: `9b1d879` (build پکیج‌ها پیش از typecheck، سقف ۲۰ ثانیه برای رندر PDF در تست OCR، build تولیدی در job E2E) و `dc76358` (`NEXT_PUBLIC_API_URL=/v1` در job E2E تا CSP مسدود نکند)
-Working Tree هنگام اجرا: تمیز به‌جز همین پوشهٔ شاهد (بدون Commit)
- این گزارش هیچ Secret یا مقدار حساسی ندارد.

## ۱. GitHub Actions (خوانده‌شده از API عمومی GitHub)

| Run ID | Commit | زمان شروع (UTC) | نتیجه | لینک |
| --- | --- | --- | --- | --- |
| 52200241716 | `fe967bf` | 2026-12-28T01:10:24Z | failure | https://github.com/mahakas/dana-main/actions/runs/52200241716 |
| 52204059348 | `9b1d879` | 2026-12-28T01:41:54Z | failure | https://github.com/mahakas/dana-main/actions/runs/52204059348 |
| 52204967767 | `dc76358` | 2026-12-28T01:49:35Z | **success** | https://github.com/mahakas/dana-main/actions/runs/52204967767 |

شکست‌های Run اول و دوم و علت واقعی آن‌ها:

- Run `fe967bf`: job `quality` در `pnpm -r typecheck` شکست خورد چون `dist` پکیج‌های `@dana/shared`/`@dana/ai` در checkout تمیز نبود؛ job `e2e-konkur` در گام build شکست خورد (Next با `NODE_ENV=development` صفحهٔ ۴۰۴ را خراب prerender می‌کرد).
- Run `9b1d879`: jobهای `quality`، `openapi`، `database`، `api-integration-pg16` و `konkur-pg16` سبز شدند؛ `e2e-konkur` در گام اجرای E2E شکست خورد چون `NEXT_PUBLIC_API_URL` در CI تعریف نشده بود و bundle مرورگر به `http://localhost:3001` مستقیم درخواست می‌زد و CSP تولیدی آن را می‌بست.
- Run `dc76358` (نسخهٔ نهایی): هر ۶ job سبز — `quality`، `openapi`، `database`، `api-integration-pg16`، `konkur-pg16`، `e2e-konkur`.

شواهد خام: `ci-run-52200241716-*`، `ci-run-52204059348-*`، `ci-run-52204967767-*` (meta، jobs و لاگ هر job).

## ۲. تست OCR (`materials.test.ts`)

- وضعیت: **`OCR_TEST_VERIFIED`**
- ریشه‌یابی: تست «آپلود PDF اسکن‌شده با OCR…» سند PDF ساختگی را با `pdf-parse/canvas` رندر می‌کند؛ OCR در همین تست mock است. در اجرای کامل موازی، رندر PDF زیر بار CPU از timeout پیش‌فرض ۵ ثانیهٔ Vitest می‌گذشت (در اجرای انفرادی ۱٫۴ تا ۱٫۸ ثانیه). نقص منطق محصول نبود؛ سقف زمانی نامتناسب بود.
- اصلاح: فقط سقف همان تست به ۲۰ ثانیه (`}, 20_000)`) در Commit `9b1d879` تغییر کرد؛ منطق محصول و mock دست‌نخورده ماند.
- اجرای مستقل ۵ بار پیاپی: هر بار ۱ تست قبول (`ocr-isolated-runs.log`).
- اجرای کامل فایل `materials.test.ts` ۳ بار پیاپی: هر بار ۱۲ از ۱۲ قبول، بدون Flaky (`materials-file-runs.log`).
- اجرای کامل تست‌های API روی `dc76358`: ۵۳۱ قبول / ۰ ناموفق / ۴۱ اسکیپ (`api-tests-full.log`). در CI نیز تست انتخاب‌شده در `api-integration-pg16` سبز بود.

خطاهای شبکه/سرویس بیرونی در این مسیر دخالت ندارند؛ OCR واقعی در تست‌های واحد شبیه‌سازی می‌شود.

## ۳. دادهٔ باقی‌ماندهٔ E2E با پیشوند `phase2022-e2e-`

بررسی فقط به‌صورت Read-Only در یک تراکنش `BEGIN … COMMIT` (`e2e-leftover-final-read-only.txt`)؛ هیچ ردیفی حذف نشد.

| جدول | ردیف | وضعیت محافظ |
| --- | ---: | --- |
| `counsel_sources` | ۶ | `approved` |
| `counsel_programs` | ۶ | `published` |
| `counsel_disputes` | ۶ | وابسته به برنامه |
| `counsel_recommendations` (ارجاع JSON) | ۷ | وابسته |
| `video_items` | ۱۲ | `published` |
| `video_transcript_segments` | ۳۰ | وابسته |
| `video_progress` | ۶ | وابسته |
| `ai_video_jobs` | ۶ | `published` |
| `ai_video_job_events` | ۲۴ | وابسته |

- ۶ دستهٔ E2E بین `2026-12-28 00:45:14Z` تا `01:50:34Z`.
- وابستگی‌های بیرون از مجموعه: ۲ کاربر (کاربران آزمایشی) و ۱ درس seed مدرسه که jobهای AI به آن ارجاع می‌دهند.
- وابستگی‌های FK: `counsel_programs.source_id → counsel_sources.id`، `counsel_disputes.program_id → counsel_programs.id`، `video_items.ai_job_id → ai_video_jobs.id`، `ai_video_jobs.published_video_id → video_items.id`، `video_transcript_segments.video_id → video_items.id`، `video_progress.video_id → video_items.id`.
- Triggerهای تغییرناپذیری روی هر ۴ جدول فعال‌اند (`ai_video_jobs_guard`، `counsel_programs_guard`، `counsel_sources_guard`، `video_items_guard`).
- نکتهٔ اضافه: در بررسی، ۹ ردیف `konkur_blueprints` و ۱ ردیف `konkur_attempts` با پیشوند `konkur-e2e-` نیز باقی مانده بود؛ آن هم تستی است و طبق `D-031` با بازسازی دیتابیس تست پاک می‌شود.
- روش پاک‌سازی امن (نیازمند تأیید مالک، اجرا نشد): بازسازی دیتابیس توسعه از پشتیبان `/data/tmp/opencode/dana-dev-pre-0038.sql` + `bash scripts/migrate.sh` + seed، یا پذیرش باقی‌ماندن ردیف‌های تستی. حذف مستقیم، خاموش‌کردن Trigger یا `session_replication_role=replica` ممنوع است.

## ۴. ممیزی ۹ سند مرجع

هر ۹ سند با بخش تاریخ‌دار «Final Verification 2026-12-28» به‌روز شد و تاریخچه بازنویسی نشد:

1. `docs/DANA_MASTER_IMPLEMENTATION_MANIFEST.md`
2. `docs/DANA_CAPABILITY_TRACEABILITY_MATRIX.csv`
3. `docs/DANA_WORK_PACKAGE_BACKLOG.md`
4. `docs/DANA_DECISION_REGISTER.md` (D-041 تا D-045)
5. `docs/DANA_DOCUMENT_REGISTRY.md`
6. `docs/DANA_RESEARCH_LOG.md` (R-011 تا R-014)
7. `docs/DANA_TEST_EVIDENCE_REGISTER.md`
8. `docs/DANA_MIGRATION_ROLLBACK_REGISTER.md`
9. `docs/DANA_RELEASE_ACCEPTANCE_REPORT.md`

مغایرت‌های پیدا و اصلاح‌شده:
- ادعای «CI اجرا نشده» و «تست OCR timeout» در گزارش‌های ۲۰۲۶-۱۲-۲۸ قدیمی بود؛ نتیجهٔ واقعی Run `52204967767` و `OCR_TEST_VERIFIED` ثبت شد.
- `DANA_RELEASE_ACCEPTANCE_REPORT` هنوز `DANA-RELEASE-29` را با فهرست ده‌گانه دارد؛ فهرست به‌روز و وضعیت هر گیت ثبت شد.
- `D-011` (تغییرها uncommitted) با واقعیت Commit و Push عنوان‌شده در بخش جدید اصلاح شد؛ رکورد تاریخی حفظ شد.

## ۵. کنترل کیفیت نهایی (روی `dc76358`، میزبان محلی + CI)

| بررسی | نتیجهٔ واقعی | شاهد |
| --- | --- | --- |
| API tests (محلی، بدون DB واقعی) | ۵۳۱ قبول / ۰ ناموفق / ۴۱ اسکیپ (۵۲ فایل قبول، ۴ فایل اسکیپ) | `api-tests-full.log` |
| API tests (CI، `quality`) | ۵۱۸ قبول / ۵۴ اسکیپ / ۰ ناموفق | `ci-run-52204967767-quality.log` |
| Web tests | ۵۳ قبول / ۰ ناموفق (۱۳ فایل) | `web-tests.log`, CI |
| AI tests (CI) | ۸۳ قبول / ۰ ناموفق (۹ فایل) | `ci-run-52204967767-quality.log` |
| PostgreSQL integration tests (محلی) | `konkur.pg.test.ts` ۲۷/۲۷ + `phase20_22.pg.test.ts` ۵/۵ | `pg-tests.log` |
| PostgreSQL integration tests (CI) | `api-integration-pg16` ۲۱/۲۱؛ `konkur-pg16` ۲۷/۲۷ + ۵/۵ | لاگ CI |
| E2E مرورگر (CI، `e2e-konkur`) | کنکور ۳/۳ + فازهای ۲۰–۲۲ ۱/۱ (سبز) | `ci-run-52204967767-e2e-konkur.log` |
| مهاجرت از دیتابیس خالی + Rollback + اعمال دوباره ۰۰۳۶–۰۰۳۸ | ۳۸ مهاجرت؛ ۱۱ جدول/۵ Trigger → ۰/۰ → ۱۱/۵ | `migration-fresh-rollback.log` |
| Typecheck API و Web | exit 0 هر دو | `typecheck-build.log`, CI |
| Build API و Web | exit 0 هر دو | `typecheck-build.log`, CI |

## ۶. Release-29 — گیت‌های باقی‌مانده (هیچ‌کدام اجرا نشد)

| گیت | وضعیت فعلی | شاهد | انجام‌نشده | ریسک | پیش‌نیاز | تأیید مالک |
| --- | --- | --- | --- | --- | --- | --- |
| دامنه و TLS | تعریف نشده | `docker-compose.prod.yml` با Caddy آماده است | دامنهٔ واقعی، گواهی، DNS | بالا | تصمیم مالک | لازم |
| `JWT_SECRET` و Secretها | فقط Placeholder در `.env.production.example` | اسکن راز: پاک | ساخت راز واقعی در Secret manager | بالا | تصمیم مالک | لازم |
| پیامک واقعی و OTP | `SMS_PROVIDER` واقعی متصل نیست؛ OTP ثابت فقط توسعه | D-002 | اتصال پنل SMS، حذف OTP ثابت، `NODE_ENV=production` | بالا | پنل SMS و کلید | لازم |
| Backup و Restore | اسکریپت رمزگذاری‌شده موجود، تست بازیابی روی production نشده | `scripts/` | زمان‌بندی روزانه + تست بازیابی | بالا | تصمیم مالک | لازم |
| RBAC Enforcement | خاموش (`RBAC_DB_CATALOG_ENABLED=false`) | D-008 | فعال‌سازی و تست | بالا | تأیید کتبی مالک | لازم |
| پرداخت واقعی | mock/آداپتور زرین‌پال؛ تراکنش واقعی نه | `modules/payments.ts` | کلید درگاه، تست پرداخت/استرداد واقعی | بالا | حساب درگاه + تأیید مالک | لازم |
| دادهٔ رسمی مشاوره | DEMO با برچسب، خروجی `provisional` | فاز ۲۰ | ورود منبع رسمی تأییدشده | متوسط | منبع رسمی مالک | لازم |
| ارائه‌دهندهٔ بیرونی ویدئوی AI | فقط `local/template-v1` در allowlist | فاز ۲۲ | انتخاب ارائه‌دهنده، کلید، سقف هزینه | متوسط | تصمیم مالک | لازم |
| حقوق نشر منابع و ویدئوها | دروازهٔ حقوق/کیفیت پیاده است؛ محتوای واقعی منتشر نشده | فاز ۲۱ | بازبینی حقوقی محتوای واقعی | بالا | تأیید حقوقی مالک | لازم |

## ۷. فایل‌های شاهد و SHA-256

| فایل | SHA-256 |
| --- | --- |
| `api-tests-full.log` | `4e24b55a092d368fc01479db6e652df78ab579be57d8e72c0b0012cfbf6ec1b1` |
| `ci-run-52200241716-e2e-konkur-failure.log` | `e2b0ff50d4887ee4e3356feacc88446e07d7a771a4bce452c35ff0b48bf414af` |
| `ci-run-52200241716-jobs.json` | `e262fdaa3d0ef23b0330738e062787a7f4a06829b6913983589346919e2ee431` |
| `ci-run-52200241716-konkur-pg16.log` | `3b480e78d920cd7bbea96645c93f21b7cdb5f569ab38d57dc6a085a5e4f28ded` |
| `ci-run-52200241716-meta.json` | `21babf145fcc2233fe2474b63d6c590f3f57751c7a8c222dd55f1004592e6c16` |
| `ci-run-52200241716-quality-failure.log` | `f9efaa685c43c67c06b8353c802695689ec4f0c6c9d2e0bbf975a269ca79dd7f` |
| `ci-run-52204059348-e2e-artifacts.zip` | `a8afd1fae42d9725032de7c658b1c3580d3eb5faee2b4a7106267fc5ab5df1cf` |
| `ci-run-52204059348-e2e-konkur-failure.log` | `55552aa2389007f18f7a567b4136ec64f36213bda8744f50b33fc9b8797daf16` |
| `ci-run-52204059348-jobs.json` | `cf981a818d5c465e621f13eb20a810c6e3dd1f5f0d8032cbd4e06ced35fd868a` |
| `ci-run-52204059348-meta.json` | `3665c3e874c2578df8cdf80a0520234524851aa25c6d1e6901d1d6925a5c358d` |
| `ci-run-52204967767-api-integration-pg16.log` | `c7527a7528956de56875c39d83a2cd4b7babe0ff0f920426d3115c185b92b901` |
| `ci-run-52204967767-database.log` | `10799109f3ac28ce7335cfa730c8e0151b7c39386eab18f05febdd721c346a65` |
| `ci-run-52204967767-e2e-konkur.log` | `fb969765e99610dd7444d7a0dfc0d8bb1fbd847b2d2d7f11c42f6c7277b15b9e` |
| `ci-run-52204967767-jobs.json` | `ac12e62208b14070f8e057471db1c930fd91b7675e8a44d4522ad95e64123a26` |
| `ci-run-52204967767-konkur-pg16.log` | `eaa0eb66eef1be275a4a477d3b9ed257c3e453af80c02381198becafd0509292` |
| `ci-run-52204967767-meta.json` | `5ee5e08a635881cf97c45951bbdf401e9ac08abc1dc987b100ec71464440e8d8` |
| `ci-run-52204967767-openapi.log` | `5ae39f0926b3a8a236b06e5f53298f392e8fd9bac48b9155d9c0b11e608ae7ed` |
| `ci-run-52204967767-quality.log` | `f56f095ac09dc5d79b175b62ff8318718901232f61cd8257de3f05a168b6fe05` |
| `e2e-konkur.log` | `4bb4c8969adc0333d65f0554c759263ea184268642edd68fc6e98d322781cbec` |
| `e2e-leftover-final-read-only.txt` | `6e38883bcb64cfe0e15b0db90fffd0ec1132a8afdef9473ba4e499b219b11c57` |
| `e2e-phase20_22.log` | `b1b33a9cbea86a6cf32857ce752d7ba5ae026b495c54a8fadb96c1ae0be0e687` |
| `environment.txt` | `96d7b367a0bcd2234c045d3849f89773e2fa340ab462bdef955073ef94e7914b` |
| `materials-file-runs.log` | `6fecaa613646fae1e42db913d6d9d4bd8d7810ba018172a8defcf7794a76b5e1` |
| `migration-fresh-rollback.log` | `95f83baf586c86cc484a1cb02d40b47d4bef082aee3ce314c1edb44c9ca6db31` |
| `ocr-isolated-runs.log` | `3c9a6a544963f1398dde4b888f7c33c77eea359b9f842f0c7ee435b857fb9aac` |
| `pg-tests.log` | `b0ab0aa2923f074b85fa6150f1d8e1f28aa903ee08dd2acd53db7ad0fd9d1161` |
| `phase2022-counsel-admin.png` | `9286d8f18598794683494ad5992759c861aa27227c6db9106a8cf8e997ec9525` |
| `phase2022-counsel-student.png` | `84e39a9cecef0e1413ccf007b18f22b73d16c937f21049b0ca105110172aa48b` |
| `phase2022-video-ai-admin.png` | `39ca95c5f52986be828490e1ebeff61a11c36836dd2e5f2b03019fc15b8a1bc8` |
| `phase2022-videos-admin.png` | `5ecd5a114c6e83cd9b3edcec77dd98aee48a8298a71226d34346ebfdc604fcf3` |
| `phase2022-videos-student.png` | `90d4f21b2b6b87c2c1415d981b4a00d6cd542d024954140c14c5967666221269` |
| `settings-after-e2e.txt` | `aa078271556995c076c1ff59a29e9fce1d7a1f6a28448784e1506f80967832c5` |
| `typecheck-build.log` | `a01333505b6428ebfb78c12a7240044ee2427af714fc85aa45c3d3f9c4e5a19b` |
| `web-tests.log` | `6e6ab4765b7c1a1bae3bc13ebccdb6b385f3ec05c494babb9352c0123df1e3c2` |

تفاوت با گزارش قبلی (`docs/DANA_RELEASE_ACCEPTANCE_REPORT.md` بخش ۲۰۲۶-۱۲-۲۸): در گزارش قبلی CI «پس از push» و تست OCR «timeout» ثبت شده بود؛ این دور نشان داد CI روی `dc76358` هر ۶ job سبز است و تست OCR با تثبیت سقف زمانی ۵ بار مستقل و ۳ بار کامل فایل قبول می‌شود (۵۳۱/۵۳۱).

## ۸. وضعیت نهایی مأموریت

**`FINAL_VERIFICATION_PASSED_WITH_LIMITATIONS`**

- Commit، CI واقعی (Run `52204967767` موفق)، OCR، دادهٔ E2E و هر ۹ سند تعیین تکلیف شدند.
- محدودیت: Release-29 همچنان `BLOCKED_BY_OWNER_APPROVAL` است و گیت‌های Production (بخش ۶) باز هستند. هیچ عملیات Production، حذف داده، تغییر Secret یا فعال‌سازی RBAC/پرداخت انجام نشد.
- این موفقیت مجوز انتشار Production نیست.
