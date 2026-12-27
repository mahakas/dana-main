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
