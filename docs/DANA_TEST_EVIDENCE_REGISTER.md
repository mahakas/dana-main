# DANA — Test Evidence Register

- تاریخ اندازه‌گیری: 2026-12-27
- شاخه: `test/final-verification` — baseline `8986222`
- وضعیت مخزن: همهٔ تغییرها uncommitted

## نتیجهٔ اجرای کامل در همین تاریخ

| مجموعه | فایل | قبول | اسکیپ | ناموفق | فرمان |
| --- | --- | --- | --- | --- | --- |
| API | ۵۲ | ۴۹۸ | ۱ | ۰ | `npx vitest run` در `apps/api` |
| Web | ۱۳ | ۵۳ | ۰ | ۰ | `npx vitest run` در `apps/web` |
| typecheck API | — | سبز | — | ۰ | `tsc --noEmit` |
| typecheck Web | — | سبز | — | ۰ | `tsc --noEmit` |
| build API | — | سبز | — | ۰ | `pnpm build` |
| build Web | — | سبز | — | ۰ | `pnpm build` |

خروجی خام: `Test Files 51 passed | 1 skipped (52)` و `Tests 498 passed | 1 skipped (499)` برای API، و `Tests 53 passed (53)` برای وب.

## تنها تست اسکیپ‌شده

| فایل | تست | شرط اسکیپ | چرا اسکیپ است |
| --- | --- | --- | --- |
| `apps/api/src/test/live-db.test.ts` | «ادغام با Postgres واقعی (اختیاری): چرخه OTP تا /me روی دیتابیس زنده» | `describe.skipIf(!RUN_DB_TESTS \|\| !DATABASE_URL)` | تست اختیاری است و با `RUN_DB_TESTS=1` اجرا می‌شود؛ در اجرای پیش‌فرض CI اجرا نمی‌شود |

بر اساس قاعدهٔ پروژه، تست اسکیپ‌شده **شاهد موفقیت نیست**. مسیر OTP تا `/me` جداگانه با تست زنده در بخش شاهد زنده پوشش داده شده است، اما این فایل به‌عنوان اجراشده ثبت نمی‌شود.

## شاهد زندهٔ ثبت‌شده

| موضوع | فایل شاهد | SHA-256 | تاریخ |
| --- | --- | --- | --- |
| دفترچه و آمار ادمین روی لینک عمومی | `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-27-notebook/live-verification.md` | `f28e043126e4c8e864bd3a78899c5e8c9c1b0c3f3d68f67c5d14454304403fe8` | 2026-12-27 |

محتویات شاهد:

| سنجه | مقدار |
| --- | --- |
| owner به `/v1/admin/notebook/stats` | ۲۰۰ با بدنهٔ ۱۲ شاخص عددی |
| کاربر واقعی غیرادمین `b6dc1b56-…` به همان مسیر | ۴۰۳ |
| همان کاربر به `/v1/notebook/notes` | ۲۰۰ |
| بدون توکن به همان مسیر | ۴۰۱ |
| `/login`، `/a/notebook`، `/admin?tab=notebook` | ۲۰۰ / ۲۰۰ / ۲۰۰ |

## تست‌های کلیدی هر قابلیت

| قابلیت | فایل تست | تعداد تست در فایل |
| --- | --- | --- |
| دفترچهٔ شخصی | `apps/api/src/test/notebook.test.ts` | ۱۵ |
| مدرسه | `apps/api/src/test/school.test.ts` | — |
| تنظیمات زمان اجرا | `apps/api/src/test/settings.test.ts` | — |
| RBAC فاز ۱ تا ۴ | `rbac-phase1/3/4.test.ts`، `rbac-shadow.test.ts` | — |
| گزارش ممیزی ادمین | `apps/api/src/test/admin-audit.test.ts` | — |
| مالی و پرداخت | `apps/api/src/test/payments-admin.test.ts` | — |
| ایمنی و بحران | `apps/api/src/test/safety.test.ts` | — |
| سقف نرخ AI | `apps/api/src/test/rate-limit.test.ts` | — |

## آنچه این رجیستر مدعی نیست

- تست بارگذاری (load test) اجرا نشده است.
- تست E2E مرورگر برای مسیرهای v2 تازه (دفترچه، کنکور، مشاوره، ویدئو) اجرا نشده؛ شاهد مدرسه مربوط به پیش از v2 است و برای قابلیت‌های v2 دلیل نیست.
- هیچ تستی روی محیط production اجرا نشده است.

---

## شواهد یکپارچگی PostgreSQL کنکور (WP-KONKUR-IMMUTABILITY-0032-0033)

- تاریخ: 2026-12-27
- دیتابیس هدف: `dana_konkur_pg_test` (owner `dana`)، جدا از دیتابیس اصلی `dana`
- نسخهٔ PostgreSQL: `16.16 (Debian 16.16-1.pgdg13+1)` (`server_version_num=160016`)
- مهاجرت‌های اعمال‌شده روی دیتابیس تست: تا `0033_konkur_blueprint_lifecycle_immutability`
- دیتابیس اصلی `dana` در طول این کار تغییر نکرد (آخرین مهاجرت آن همچنان `0030_konkur_blueprint_snapshot`)

### دستور اجرا

```bash
cd apps/api
RUN_KONKUR_PG_TESTS=1 \
KONKUR_TEST_DATABASE_URL="postgres://dana:***@localhost:5432/dana_konkur_pg_test" \
npx vitest run src/test/konkur.pg.test.ts --reporter=verbose
```

### نتایج اندازه‌گیری‌شده

| مجموعه | فایل | Passed | Failed | Skipped | یادداشت |
| --- | --- | --- | --- | --- | --- |
| یکپارچهٔ PostgreSQL واقعی | `apps/api/src/test/konkur.pg.test.ts` | ۱۶ | ۰ | ۰ | دو اجرای متوالی، هر دو ۱۶/۱۶ |
| واحد کنکور | `apps/api/src/test/konkur.test.ts` | ۳۴ | ۰ | ۰ | بدون تغییر نسبت به Baseline |
| Typecheck API | `tsc --noEmit` | سبز | ۰ | — | exit=0 |
| Build API | `pnpm build` | سبز | ۰ | — | exit=0 |
| Regression توأم | اجرای هم‌زمان هر دو فایل | ۳۴ | ۰ | ۱۶ | ۱۶ اسکیپ‌شده همان تست‌های PG هستند چون در آن اجرا `RUN_KONKUR_PG_TESTS` ست نشده بود |

نکته: اجرای «Regression توأم» عمداً بدون `RUN_KONKUR_PG_TESTS=1` انجام شد تا مسیر پیش‌فرض (بدون دیتابیس تست) نیز سبز بماند؛ آن ۱۶ Skip در آن اجرا، خودِ تست‌های PG هستند و با شرط محیطی اسکیپ می‌شوند، نه اسکیپ برای سبز نشان‌دادن.

### هفده سناریوی فایل یکپارچه

| # | سناریو | نتیجه | شاهد مستقیم دیتابیس |
| --- | --- | --- | --- |
| ۱ | اعتبارسنجی Scenario | قبول | روابط، طول عنوان، الگوی slug، `subject_id = subjects.slug` |
| ۲ | انتشار موفق | قبول | وضعیت `published`، `question_snapshot` با `schema_version=1` و ۲ سؤال، Audit=۱ |
| ۳ | شکست ساخت Snapshot | قبول | وضعیت `draft`، `question_snapshot IS NULL`، Audit=۰ |
| ۴ | شکست UPDATE وضعیت | قبول | همان سه سنجه |
| ۵ | شکست ثبت Audit | قبول | همان سه سنجه، و `armedFaults()` خالی |
| ۶ | شروع از Snapshot | قبول | پس از حذف بانک سؤال، Attempt با ۲ سؤال ساخته شد |
| ۷ | Snapshot مفقود | قبول | `409 SNAPSHOT_MISSING` و Attempt=۰ |
| ۸ | Snapshot نامعتبر | قبول | `409` و Attempt=۰ |
| ۹ | دو انتشار هم‌زمان | قبول | کدها `[200,409]`، Audit=۱ |
| ۱۰ | انتشار هم‌زمان با شروع | قبول | شروع یا معتبر یا `409 SNAPSHOT_MISSING` |
| ۱۱ | دو شروع هم‌زمان | قبول | کدها `[200,201]`، Attempt=۱ |
| ۱۲ | Insert First | قبول | ترتیب رویداد: قفل درج → انتشار منتظر → Commit درج → Commit انتشار؛ Snapshot شامل ۳ سؤال از ۲ قلم |
| ۱۳ | Publish First | قبول | هر دو اتصال پشت قفل، سپس Commit انتشار، سپس رد درج با `DA001`؛ Snapshot دست‌نخورده، اقلام=۱ |
| ۱۴ | محافظت SQL مستقیم (اقلام/وضعیت/Snapshot) | قبول | `DA001` برای INSERT/UPDATE/DELETE، `DA002` برای published→draft، `DA003` برای بازنویسی Snapshot؛ Draft همچنان مجاز |
| ۱۵ | انتشار مجدد و حفظ Snapshot Attempt | قبول | Snapshot نسخهٔ قبلی و Attempt بدون تغییر |
| ۱۶ | قرارداد قفل: ویرایش نسخهٔ منتشرشده | قبول | `409` بدون تغییر عنوان و بدون Audit |

### شواهد SQL مستقیم محافظ چرخهٔ عمر

اجرا روی `dana_konkur_pg_test` با `psql` و `ON_ERROR_STOP=0` (خطاها عمدی):

| عملیات | هدف | نتیجه | کد |
| --- | --- | --- | --- |
| INSERT/UPDATE/DELETE قلم | Draft | موفق | — |
| INSERT قلم | Published | رد | `DA001` |
| UPDATE قلم | Published | رد | `DA001` |
| DELETE قلم | Published | رد | `DA001` |
| published → draft | Blueprint | رد | `DA002` |
| بازنویسی `question_snapshot` | Published | رد | `DA003` |
| published → retired | Blueprint | موفق | — |
| INSERT قلم | Retired | رد | `DA001` |

### مهاجرت‌های ۰۰۳۲ و ۰۰۳۳: Up و Rollback

| گام | نتیجه |
| --- | --- |
| اعمال ۰۰۳۲ | Trigger `konkur_blueprint_items_immutable` + تابع `konkur_blueprint_items_guard` |
| اعمال ۰۰۳۳ | Trigger `konkur_blueprints_lifecycle_guard` + تابع `konkur_blueprints_lifecycle_guard_fn` |
| Rollback هر دو (DROP TRIGGER + DROP FUNCTION) | Triggerها=۰، تابع‌ها=۰ |
| اعمال دوبارهٔ هر دو | هر دو Trigger برگشتند (idempotent) |

### آنچه این رجیستر ادعا نمی‌کند

- هیچ تستی روی دیتابیس اصلی `dana` یا محیط Production اجرا نشد.
- تست بارگذاری (load) و تست E2E مرورگر برای کنکور اجرا نشد.
- سناریوهای Publish First و Insert First در این محیط از `pg_stat_activity` (`wait_event_type='Lock'`) و نتیجهٔ نهایی استفاده می‌کنند، نه از خواندن قفل ردیفی از `pg_locks`؛ چون PostgreSQL قفل‌های ردیفی را در هدر tuple نگه می‌دارد و در `pg_locks` نمایش نمی‌دهد.

---

## به‌روزرسانی DANA-KONKUR-18 — محافظ ۰۰۳۴، ترمیم Snapshot، ۰۰۳۵، E2E و CI (2026-12-27)

> بخش‌های پیشین این رجیستر تاریخچه‌اند. ارقام زیر آخرین وضعیت اجراشده‌اند و شاهد خام آن‌ها در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-27-konkur/` است.

| مجموعه | فایل | Passed | Failed | Skipped | یادداشت |
| --- | --- | --- | --- | --- | --- |
| یکپارچهٔ PostgreSQL واقعی | `apps/api/src/test/konkur.pg.test.ts` | ۲۷ | ۰ | ۰ | روی `dana_konkur_pg_test` تازه‌ساخته‌شده با ۳۵ مهاجرت، PG 16.16؛ `konkur-pg-test.log` |
| واحد کنکور | `apps/api/src/test/konkur.test.ts` | ۳۴ | ۰ | ۰ | `konkur-unit-test.log` |
| E2E مرورگر | `apps/web/e2e/konkur.spec.ts` | ۳ | ۰ | ۰ | پنل ادمین + چرخهٔ دانش‌آموز + مسیر منفی پیش‌نویس؛ `e2e-konkur.log` و سه اسکرین‌شات |
| typecheck API | `tsc --noEmit` | exit 0 | — | — | `typecheck.log` |
| typecheck Web | `tsc --noEmit` | exit 0 | — | — | `typecheck.log` |
| Build API | `pnpm run build` | موفق | — | — | پس از به‌روزرسانی `konkur.ts` |
| Build Web | `pnpm run build` | موفق | — | — | پس از افزودن `hasSnapshot` به نوع `KonkurBlueprint` |
| پاک‌سازی دیتابیس تست | `bash scripts/pg-konkur-test-cleanup.sh --apply --confirm-db=dana_konkur_pg_test` | ۳۵ مهاجرت، ۰ ردیف باقی‌مانده | — | — | `cleanup-apply.log` |

### تست‌های تازهٔ فایل PG (۱۱ مورد؛ جمع ۲۷)

| # | سناریو | نتیجه |
| --- | --- | --- |
| ۱۷ | ترمیم Snapshot نسخهٔ میراثی با مجوز ادمین و ثبت Audit | قبول |
| ۱۸ | ترمیم بار دوم: `409` و Snapshot دست‌نخورده | قبول |
| ۱۹ | ترمیم بدون دلیل / بدون `content.publish` / برای پیش‌نویس: رد | قبول |
| ۲۰ | محافظ SQL: نوشتن Snapshot بدون دروازهٔ Backfill و بازنویسی آن (`DA003`) رد | قبول |
| ۲۱ | محافظ SQL: ویرایش و حذف نسخهٔ منتشرشده و بازنشسته (`DA002`) رد | قبول |
| ۲۲ | هم‌زمانی دو Backfill: یکی موفق، دیگری `409` | قبول |
| ۲۳ | هم‌زمانی Backfill و بازنشستگی: هر دو موفق، Snapshot نهایی با وضعیت `retired` | قبول |
| ۲۴ | هم‌زمانی Backfill و تلاش تغییر اقلام: محافظ اقلام تغییر را رد می‌کند و ترمیم سالم می‌ماند | قبول |
| ۲۵ | هم‌زمانی Update vs Publish: فقط دو حالت مجاز و Snapshot حفظ می‌شود | قبول |
| ۲۶ | هم‌زمانی Retire vs Publish مجدد: انتشار مجدد رد و وضعیت بازنشسته می‌ماند | قبول |
| ۲۷ | هم‌زمانی Delete vs Publish: حذف مستقیم پیش‌نویس در حین انتشار ملغی می‌شود | قبول |

### E2E مرورگر (Playwright، روی سرویس‌های واقعی توسعه)

| # | سناریو | نتیجه |
| --- | --- | --- |
| ۱ | ادمین: ساخت از آزمون رسمی ریاضی، انتشار، دیدن ردیف «منتشرشده» و آمار تجمیعی در `/admin?tab=konkur` | قبول |
| ۲ | دانش‌آموز: کارت آزمون در `/a/konkur`، شروع، پاسخ، «ذخیره شد»، تحویل، کارنامهٔ واقعی (نمره)، بازگشت به فهرست | قبول |
| ۳ | منفی: پیش‌نویس در فهرست نیست و شروعش `404/409` می‌دهد | قبول |

### مهاجرت‌های ۰۰۳۴ و ۰۰۳۵ و پاک‌سازی

| گام | نتیجه |
| --- | --- |
| اعمال ۰۰۳۴ (سخت‌کردن محافظ چرخهٔ عمر) روی `dana_konkur_pg_test` | موفق؛ ۱۵ سنجهٔ مستقیم SQL تأیید شد |
| اعمال ۰۰۳۵ (بازکردن محدود INSERT اقلام میراثی) روی `dana_konkur_pg_test` | موفق |
| `pg-konkur-test-cleanup.sh` → Dry Run | ۲۶۹ Blueprint، ۳۵ Attempt، ۱۳۱ Audit، ۲۵۱ آزمون، ۵۰۲ سؤال، ۵۰۲ کاربر پیشوندی گزارش شد؛ هیچ ردیفی حذف نشد |
| `pg-konkur-test-cleanup.sh --apply --confirm-db=dana_konkur_pg_test` (نسخهٔ اولیه با DELETE) | به محافظ اقلام ۰۰۳۲ برخورد (`DA001`) و کل تراکنش برگشت؛ هیچ ردیفی حذف نشد |
| بازنویسی حالت `--apply` به بازسازی دیتابیس اختصاصی + `migrate.sh` | موفق: ۳۵ مهاجرت، `konkur_blueprints`/`konkur_attempts`/`audit_logs` = ۰ |
| اجرای مجدد ۲۷ تست PG روی دیتابیس تازه‌ساخته | ۲۷/۲۷ قبول |
| پاک‌سازی دوباره پس از تست | ۰ ردیف باقی‌مانده |

### CI

| Job | کار | یادداشت |
| --- | --- | --- |
| `konkur-pg16` | PostgreSQL 16 + دیتابیس `dana_konkur_pg_test` + migrate + seed + `konkur.pg.test.ts --reporter=verbose` | هیچ Secret مخزنی خوانده نمی‌شود |
| `e2e-konkur` | PostgreSQL 16 + Redis + migrate + seed + build کل workspace + Chromium + اجرای `konkur.spec.ts` روی API و وب واقعی | `JWT_SECRET` فقط placeholder آزمایشی CI؛ در صورت شکست، اسکرین‌شات و لاگ API/وب به‌عنوان artifact بالا می‌رود |

### آنچه این به‌روزرسانی ادعا نمی‌کند

- اجرای واقعی jobهای تازهٔ CI روی GitHub Actions تا لحظهٔ نگارش این سند اجرا نشده و شاهد آن باید از خود Actions خوانده شود.
- E2E روی دیتابیسی با هر ۳۵ مهاجرت روی این میزبان اجرا نشد؛ E2E روی `dana` با ۳۰ مهاجرت اجرا شد. رفتار محافظ‌ها روی هر ۳۵ مهاجرت با تست PG پوشش داده شده است.
- تست بارگذاری و تأیید دامنهٔ Production همچنان انجام نشده است.
- دیتابیس اصلی/توسعه `dana` همچنان روی مهاجرت `0030` است و دست‌نخورده از مهاجرت‌های تازه مانده.


---

## به‌روزرسانی فازهای ۲۰ تا ۲۲ — DANA-COUNSEL-20 / DANA-VIDEO-LIB-21 / DANA-VIDEO-AI-22 (2026-12-28)

> شاهد خام: `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/` و گزارش `live-verification.md`.

| مجموعه | فایل | Passed | Failed | Skipped | شاهد |
| --- | --- | --- | --- | --- | --- |
| یکپارچهٔ PostgreSQL واقعی (PG 16.16، دیتابیس `dana_konkur_pg_test`) | `apps/api/src/test/phase20_22.pg.test.ts` | ۵ | ۰ | ۰ | `pg-test.log` |
| واحد فازهای ۲۰–۲۲ + تنظیمات | `phase20_22.unit.test.ts` + `settings.test.ts` | ۱۷ | ۰ | ۰ | `unit-api.log` |
| واحد وب (پیام‌های دوزبانه) | `lib/messages/messages.test.ts` | ۳ | ۰ | ۰ | `unit-web.log` |
| کل تست وب | `pnpm --filter @dana/web test` | ۵۳ (۱۳ فایل) | ۰ | ۰ | `unit-web-full.log` |
| E2E مرورگر فازهای ۲۰–۲۲ | `apps/web/e2e/phase20_22.spec.ts` | ۱ سناریوی کامل | ۰ | ۰ | `e2e-phase20-22.log` + ۵ PNG |
| E2E رگرسیون کنکور | `apps/web/e2e/konkur.spec.ts` | ۳ | ۰ | ۰ | `e2e-konkur-regression.log` |
| Typecheck API و Web | `tsc --noEmit` | exit 0 | — | — | `typecheck-api.log`, `typecheck-web.log` |
| Rollback/اعمال دوبارهٔ ۰۰۳۶–۰۰۳۸ | دیتابیس موقت | ۱۱/۵ → ۰/۰ → ۱۱/۵ | — | — | `migration-rollback.log` |
| کل تست API | `pnpm --filter @dana/api test` | ۵۳۰ | ۱ (timeout OCR در `materials.test.ts`) | ۴۱ | `unit-api-full.log`, `unit-api-rerun-materials.log` |

### پوشش سناریوها

- **مشاوره**: رضایت اجباری، منبع DEMO با پرچم مدیریتی، خروجی `DEMO_PROVISIONAL` با دلیل/قوت/ضعف/بده‌بستان/عدم‌قطعیت/منبع/اعتبار، جداسازی مالکیت (`404` برای دانش‌آموز دیگر)، اعتراض و حل آن، تغییرناپذیری منبع/برنامه (`DC001/DC002`)، منبع official → `VERIFIED_SOURCE`، kill switch.
- **کتابخانهٔ ویدئو**: دروازهٔ حقوق/کیفیت/بازبین، جست‌وجوی زیرنویس با timestamp، ادامهٔ تماشا بدون mastery، برداشت و خروج فوری از فهرست، انقضای خودکار حقوق، تغییرناپذیری (`DV001/DV002`)، kill switch.
- **ویدئوی AI**: منبع تأییدشده (درس کتاب/سؤال آزمون رسمی/ویدئوی معتبر)، allowlist ارائه‌دهنده/مدل، idempotency با advisory lock، سقف هزینه/بودجه/کار روزانه/هم‌زمانی، پردازش قطعی، بررسی‌های خودکار، بازبینی انسانی با یادداشت، انتشار اتمیک با برچسب AI و watermark، replay idempotent انتشار، لغو ترمینال، kill switch.
- **E2E مرورگر**: پنل‌های `/admin?tab=counsel`، `/admin?tab=videos`، `/admin?tab=videoAi`؛ صفحات `/a/counsel` و `/a/videos`؛ جست‌وجوی زیرنویس UI و دیدن «لحظهٔ 0:10»؛ نمایش برچسب «دادهٔ نمونه — آزمایشی» و «دلایل پیشنهاد»؛ ۵ اسکرین‌شات.

### آنچه این رجیستر ادعا نمی‌کند

- اجرای واقعی jobهای CI روی GitHub Actions پس از push باید از خود Actions خوانده شود.
- تست OCR در `materials.test.ts` در این میزبان ناموفق بود؛ برای سبزکردن آن محافظی حذف/تضعیف نشد.
- Releasable/LIVE_VERIFIED برای Production ادعا نمی‌شود؛ فقط محیط توسعه/تست.

---

## به‌روزرسانی DANA-FINAL-VERIFY-30 (2026-12-28)

> Commit مبنا: `dc76358` — شاهد خام و SHA-256: `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-final-verification/README.md`.

| مجموعه | محیط | Passed | Failed | Skipped | شاهد |
| --- | --- | ---: | ---: | ---: | --- |
| تست کامل API | محلی (بدون DB واقعی) | ۵۳۱ (۵۲ فایل) | ۰ | ۴۱ (۴ فایل) | `api-tests-full.log` |
| تست API | CI run 52204967767 job `quality` | ۵۱۸ | ۰ | ۵۴ | `ci-run-52204967767-quality.log` |
| تست AI | CI job `quality` | ۸۳ | ۰ | ۰ | همان |
| تست Web | محلی و CI | ۵۳ | ۰ | ۰ | `web-tests.log`, CI |
| `materials.test.ts` (تست OCR) | محلی، ۳ بار کامل فایل | ۱۲×۳ | ۰ | ۰ | `materials-file-runs.log` |
| تست OCR انفرادی | محلی، ۵ اجرای مستقل | ۵ | ۰ | ۰ | `ocr-isolated-runs.log` |
| `konkur.pg.test.ts` | PG 16.16 محلی | ۲۷ | ۰ | ۰ | `pg-tests.log` |
| `phase20_22.pg.test.ts` | PG 16.16 محلی | ۵ | ۰ | ۰ | `pg-tests.log` |
| PG integration (CI) | `api-integration-pg16` | ۲۱ | ۰ | ۰ | `ci-run-52204967767-api-integration-pg16.log` |
| PG integration (CI) | `konkur-pg16` | ۲۷ + ۵ | ۰ | ۰ | `ci-run-52204967767-konkur-pg16.log` |
| E2E مرورگر (CI) | `e2e-konkur` (کنکور + فازهای ۲۰–۲۲) | ۳ + ۱ | ۰ | ۰ | `ci-run-52204967767-e2e-konkur.log` |
| مهاجرت از صفر + Rollback ۰۰۳۶–۰۰۳۸ + اعمال دوباره | دیتابیس موقت | ۳۸ مهاجرت؛ ۱۱/۵ → ۰/۰ → ۱۱/۵ | — | — | `migration-fresh-rollback.log` |
| Typecheck و Build API/Web | محلی و CI | exit 0 | — | — | `typecheck-build.log`, CI |

وضعیت OCR: `OCR_TEST_VERIFIED`. ریشه: timeout پیش‌فرض ۵ ثانیه در رندر PDF زیر بار موازی؛ اصلاح فقط سقف همان تست به ۲۰ ثانیه در `9b1d879`.

**آنچه این به‌روزرسانی ادعا نمی‌کند:** هیچ تستی روی Production یا با پرداخت/پیامک واقعی اجرا نشد؛ تست بارگذاری اجرا نشد؛ گیت‌های Release-29 باز است.

---

## به‌روزرسانی 2026-12-28 — نسل بعدی: DANA-MISTAKE-23

| مجموعه | Passed | Failed | Skipped | شاهد |
| --- | ---: | ---: | ---: | --- |
| `apps/api/src/test/mistakes.test.ts` | ۵ | ۰ | ۰ | `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-mistake-notebook/` |
| `settings.test.ts` + `quiz.test.ts` + `quiz-multi.test.ts` (رگرسیون) | ۲۲ | ۰ | ۰ | همان |
| کل تست وب | ۵۳ (۱۳ فایل) | ۰ | ۰ | همان |
| Typecheck API و Web | exit 0 هر دو | — | — | همان |
| مهاجرت ۰۰۳۹ (Dry-Run تراکنشی روی `dana`) | اجرا و Rollback موفق؛ ۰ تغییر پایدار | — | — | همان |

پوشش تست واحد: فهرست با `user_id` توکن، آمار تجمیعی، ۵۰۳ با تنظیم خاموش، ۴۰۹ بدون اشتباه باز، ساخت کوییز `practice` و کپی سؤال‌ها با ارجاع به سؤال اصلی بدون فراخوانی مدل و بدون سهمیه.

**آنچه این به‌روزرسانی ادعا نمی‌کند:** E2E مرورگر، مشاهدهٔ UI صفحهٔ `/a/mistakes`، تست روی PostgreSQL واقعی برای جدول تازه (مهاجرت فقط Dry-Run شد) و اعمال مهاجرت ۰۰۳۹ روی دیتابیس توسعه/Production انجام نشد.
