# DANA — Master Implementation Manifest

- تاریخ نگارش: 2026-12-27
- شاخه: `test/final-verification`
- baseline: `8986222`
- وضعیت مخزن: همهٔ تغییرها uncommitted و unpushed
- مبنای دستور: `DANA_COMPLETE_IMPLEMENTATION_HANDOFF_v2.0.0` (SHA-256 آرشیو `b6af80f3f41a5f876970783fd98f9356e110a54e5ad22e47eb64f2187695dc9d`)

## هدف

رساندن DANA از وضعیت فعلی به محصول کامل با پیاده‌سازی واقعی هر ۲۹ Work Package، با شاهد اجراشده برای هر ادعا و بدون سامانهٔ موازی.

## وضعیت فعلی مخزن (اندازه‌گیری‌شده در همین تاریخ)

| شاخص | مقدار | روش سنجش |
| --- | --- | --- |
| ماژول‌های API | ۲۸ فایل ماژول | `ls apps/api/src/modules/*.ts` |
| فایل تست API | ۵۲ | `ls apps/api/src/test/*.test.ts` |
| صفحهٔ وب | ۲۸ مسیر `page.tsx` | `find apps/web/app -name page.tsx` |
| مهاجرت‌ها | ۲۷ | `ls db/migrations/*.sql` |
| جدول‌های PostgreSQL | ۸۸ | `information_schema.tables` |
| تست API | ۴۹۰ قبول / ۹ اسکیپ | `vitest run` |
| تست وب | ۵۳ قبول | `vitest run` |
| typecheck | API و Web بدون خطا | `tsc --noEmit` |
| build | API و Web موفق | `pnpm build` |

## دامنهٔ ۲۹ Work Package

`DANA-BASE-01`, `DANA-GAP-02`, `DANA-CURR-03`, `DANA-PROFILE-04`, `DANA-SCHOOL-05`, `DANA-BOOKS-06`, `DANA-INGEST-07`, `DANA-RAG-08`, `DANA-AGNES-09`, `DANA-CHAT-10`, `DANA-LEARN-11`, `DANA-EVID-12`, `DANA-MAST-13`, `DANA-PLAN-14`, `DANA-ASSESS-15`, `DANA-FSRS-16`, `DANA-EXAM-17`, `DANA-KONKUR-18`, `DANA-NOTE-19`, `DANA-COUNSEL-20`, `DANA-VIDEO-LIB-21`, `DANA-VIDEO-AI-22`, `DANA-FAMILY-23`, `DANA-HW-24`, `DANA-ADMIN-25`, `DANA-OPS-26`, `DANA-SEC-27`, `DANA-QA-28`, `DANA-RELEASE-29`

## قواعد سخت حاکم بر این پیاده‌سازی

1. مبلغ ریال در `BIGINT`؛ هیچ ستون اعشاری برای پول.
2. هیچ راز، کلید یا توکن در کد، لاگ، سند یا Git نوشته نمی‌شود.
3. تأیید پرداخت فقط سمت سرور.
4. TypeScript strict و بدون `any` غیرضروری.
5. RBAC enforcement خاموش می‌ماند تا تأیید کتبی مالک.
6. بدون شاهد اجراشده، وضعیت `TESTED` یا بالاتر ادعا نمی‌شود؛ تست اسکیپ‌شده = ناموفق.
7. دادهٔ رسمی یا حساس ساختگی ساخته نمی‌شود؛ هر دادهٔ تأییدنشده برچسب `DEMO` می‌گیرد.
8. بدون اجازهٔ صریح مالک: commit، push، انتشار production و عملیات برگشت‌ناپذیر انجام نمی‌شود.

## واژگان وضعیت

`NOT_STARTED`, `IN_PROGRESS`, `IMPLEMENTED`, `TESTED`, `RELEASED`, `LIVE_VERIFIED`, `BLOCKED_BY_OWNER_APPROVAL`

## وضعیت Work Packageها

جدول کامل و به‌روز در `docs/DANA_WORK_PACKAGE_BACKLOG.md` است. خلاصه:

| WP | موضوع | وضعیت |
| --- | --- | --- |
| DANA-SCHOOL-05 | مدرسه: کتاب، درس، چت، کوییز، برنامه | TESTED |
| DANA-NOTE-19 | دفترچهٔ شخصی خصوصی | TESTED |
| DANA-BASE-01 | پایه: auth، تنظیمات، audit، مهاجرت | TESTED |
| DANA-ASSESS-15 | آزمون و کوییز | TESTED (موتور موجود) |
| DANA-FSRS-16 | فلش‌کارت و تکرار فاصله‌دار | TESTED (موتور موجود) |
| DANA-CHAT-10 | چت AI با منبع | TESTED (موتور موجود) |
| DANA-EXAM-17 | آزمون شبیه‌سازی‌شده و آرشیو آزمون | TESTED (موتور موجود) |
| DANA-ADMIN-25 | پنل ادمین | TESTED (بخش دفترچه و مدرسه) |
| سایر WPها | کنکور، مشاوره، ویدئو، ویدئوی AI، تکمیل خانواده/معلم | NOT_STARTED |

## گردش‌کار ادامه

هر WP با این ترتیب بسته می‌شود: مهاجرت افزایشی → API با مجوز سمت سرور → UI فارسی/RTL → پنل ادمین و audit → تست واحد → تست زنده با شاهد در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/` → ثبت در رجیسترها.

## نکتهٔ صداقت

این سند فقط چیزهایی را «انجام‌شده» می‌نامد که فرمان یا شاهد اجراشده دارند. هر WP که در جدول بالا `NOT_STARTED` است، در واقع کد، جدول یا مسیر ندارد.

---

## به‌روزرسانی کنکور — WP-KONKUR-IMMUTABILITY-0032-0033 (2026-12-27)

- مهاجرت‌های تازه: `0031` (مرجع `subjects.slug`)، `0032` (محافظ اقلام با `DA001`)، `0033` (محافظ وضعیت و Snapshot با `DA002`/`DA003`) — فقط روی دیتابیس تست اعمال شدند.
- خطاهای دیتابیس به `409 BLUEPRINT_PUBLISHED_IMMUTABLE` ترجمه می‌شوند.
- شواهد: `apps/api/src/test/konkur.pg.test.ts` با ۱۶ تست قبول روی PostgreSQL 16.16؛ جزئیات در `DANA_TEST_EVIDENCE_REGISTER.md`.
- اسکریپت‌ها: `scripts/pg-konkur-test-setup.sh`، `scripts/pg-konkur-test-cleanup.sh`.
- وضعیت: `VERIFICATION_PENDING` (E2E زنده باقی است).

---

## به‌روزرسانی کنکور — WP-KONKUR-LIFECYCLE-HARDENING-0034 / BACKFILL / LEGACY-IMPORT-0035 / E2E / CI (2026-12-27)

- مهاجرت‌های تازه: `0034` (سخت‌کردن محافظ چرخهٔ عمر: قفل UPDATE/DELETE نسخهٔ منتشرشده/بازنشسته، Snapshot نخست فقط با پرچم تراکنشی `dana.konkur_backfill` و سند معتبر) و `0035` (بازکردن محدود INSERT اقلام میراثی فقط با پرچم تراکنشی `dana.konkur_legacy_import`) — فقط روی `dana_konkur_pg_test` اعمال شدند.
- مسیر ادمین `POST /v1/admin/konkur/blueprints/:id/backfill-snapshot` با `content.publish`، دلیل اجباری، `FOR UPDATE` و Audit `konkur.blueprint.backfill_snapshot`؛ دکمهٔ «ترمیم Snapshot» در پنل ادمین.
- شواهد: `konkur.pg.test.ts` ۲۷/۲۷، `konkur.test.ts` ۳۴/۳۴، E2E مرورگر `apps/web/e2e/konkur.spec.ts` ۳/۳، typecheck/build API و Web سبز؛ شاهد خام در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-27-konkur/`.
- اسکریپت پاک‌سازی: حالت `--apply` دیتابیس اختصاصی تست را بازسازی و هر ۳۵ مهاجرت را دوباره اعمال می‌کند (Triggerها هرگز خاموش نمی‌شوند).
- CI: دو job تازهٔ `konkur-pg16` و `e2e-konkur` در `.github/workflows/ci.yml` بدون هیچ Secret واقعی.
- دیتابیس `dana` همچنان روی مهاجرت `0030` است و پیش از استقرار باید `bash scripts/migrate.sh` روی آن اجرا شود.
- وضعیت: `TESTED` در محیط توسعه/تست (شواهد اجراشده)؛ انتشار Production همچنان `BLOCKED_BY_OWNER_APPROVAL`.


---

## به‌روزرسانی فازهای ۲۰ تا ۲۲ — مشاوره، کتابخانهٔ ویدئو، ویدئوی AI و آماده‌سازی انتشار (2026-12-28)

- مهاجرت‌های افزایشی تازه: `0036_counsel_admission_support.sql`، `0037_video_library.sql`، `0038_video_ai_generation.sql` (کل مهاجرت‌ها: ۳۸). روی `dana_konkur_pg_test` و پس از پشتیبان‌گیری خارج از مخزن (`/data/tmp/opencode/dana-dev-pre-0038.sql`) روی دیتابیس توسعهٔ `dana` نیز اعمال شدند؛ Rollback و اعمال دوباره روی دیتابیس موقت آزمایش شد.
- API: `apps/api/src/modules/counsel.ts`، `videoLibrary.ts`، `videoAi.ts` و `apps/api/src/lib/videoAiPipeline.ts` (ثبت‌شده در `app.ts`).
- تنظیمات زمان‌اجرا: ۱۲ کلید تازه در `apps/api/src/lib/settings.ts` (kill switchها، سقف هزینه/بودجه/کار روزانه/هم‌زمانی و allowlist ارائه‌دهنده/مدل) با تست رجیستری.
- وب: صفحات دانش‌آموز `/a/counsel` و `/a/videos`؛ پنل‌های ادمین `CounselPanel.tsx`، `VideoLibraryPanel.tsx`، `VideoAiPanel.tsx` متصل به تب‌های `counsel`، `videos` و `videoAi`؛ پیام‌های دوزبانه و تایپ‌ها.
- شواهد اجراشده: PG واقعی ۵/۵ (`phase20_22.pg.test.ts`)، واحد API ۱۷/۱۷ (`phase20_22.unit.test.ts` + `settings.test.ts`)، واحد وب ۳/۳ (`messages.test.ts`) و کل وب ۵۳/۵۳، E2E مرورگر فازهای ۲۰–۲۲ سبز و E2E رگرسیون کنکور ۳/۳، typecheck API/Web و build هر دو سبز. جزئیات در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/live-verification.md`.
- نتیجهٔ تست کامل API: ۵۳۰ قبول، ۱ ناموفق (timeout تست قدیمی OCR در `materials.test.ts` در این میزبان، بی‌ارتباط با این فازها و بدون تغییر تست/کد آن)، ۴۱ اسکیپ.
- اندازه‌گیری تازه: ۳۲ ماژول API، ۵۶ فایل تست API، ۳۲ صفحهٔ وب، ۳۸ مهاجرت. دیتابیس توسعه `dana` اکنون روی `0038` است.
- CI: `konkur-pg16` تست PG فازهای ۲۰–۲۲ و `e2e-konkur` گام E2E تازه را اجرا می‌کند؛ اجرای واقعی Actions پس از push خوانده می‌شود.
- وضعیت: `DANA-COUNSEL-20`، `DANA-VIDEO-LIB-21` و `DANA-VIDEO-AI-22` در محیط توسعه/تست `TESTED` (نه `RELEASED`/`LIVE_VERIFIED`)؛ `DANA-RELEASE-29` همچنان `BLOCKED_BY_OWNER_APPROVAL` است.

---

## به‌روزرسانی DANA-FINAL-VERIFY-30 — راستی‌آزمایی پس از انتشار (2026-12-28)

- Commit مرجع درخواست: `fe967bf`؛ `origin/main` و مبنای واقعی راستی‌آزمایی: `dc76358` (پس از دو Commit اصلاحی `9b1d879` و `dc76358` که هر دو روی `origin/main` هستند).
- Working Tree هنگام اجرا تمیز بود؛ تنها پوشهٔ شاهد `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-final-verification/` بدون Commit ماند.
- GitHub Actions واقعی: Run `52200241716` (`fe967bf`) و `52204059348` (`9b1d879`) ناموفق (علت‌ها در گزارش شاهد)؛ Run `52204967767` روی `dc76358` **هر ۶ job سبز** (`quality`، `openapi`، `database`، `api-integration-pg16`، `konkur-pg16`، `e2e-konkur`).
- تست OCR: `OCR_TEST_VERIFIED` — ریشهٔ timeout پیش‌فرض ۵ ثانیه در بار موازی بود؛ سقف همان تست ۲۰ ثانیه شد؛ ۵ اجرای مستقل و ۳ اجرای کامل فایل `materials.test.ts` قبول؛ کل API ۵۳۱/۵۳۱.
- دادهٔ باقی‌ماندهٔ `phase2022-e2e-`: ۹ جدول، ۶ دسته، همه تستی با Trigger فعال؛ هیچ ردیفی حذف نشد.
- هر ۹ سند مرجع به‌روز شد؛ شاهد خام و SHA-256 در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-final-verification/README.md`.
- وضعیت مأموریت: `FINAL_VERIFICATION_PASSED_WITH_LIMITATIONS` — `DANA-RELEASE-29` همچنان `BLOCKED_BY_OWNER_APPROVAL` با همان ده گیت Production.

---

## به‌روزرسانی نسل بعدی — DANA-MISTAKE-23: دفترچهٔ اشتباهات و تمرین هدفمند (2026-12-28)

اولین برش نسل بعدی از Roadmap پژوهش (`FEATURE_RESEARCH.md`، P1 «دفترچهٔ اشتباهات و تمرین هدفمند») پس از تحقیق در منابع ایرانی و خارجی (R-015):

- **مهاجرت `0039_mistake_notebook.sql`**: جدول `mistake_entries` (یکتا روی `user_id, question_id`)، ستون `quizzes.source` (`ai | practice`)، ستون `quiz_questions.source_question_id`؛ روی دیتابیس توسعه فقط در حالت Dry-Run تراکنشی تأیید شد (اعمال واقعی نیازمند اجرای `scripts/migrate.sh`).
- **API `modules/mistakes.ts`**: `GET /v1/mistakes` (فیلتر باز/حل‌شده/همه، محدود به `user_id` توکن)، `GET /v1/mistakes/stats` (شمارش تجمیعی)، `POST /v1/mistakes/practice` (کوییز تمرینی از اشتباه‌های باز، بدون مدل و بدون سهمیه). ثبت خودکار پاسخ غلط عینی در مسیر نمره‌دهی کوییز (`modules/quizzes.ts`)؛ پاسخ درست در تمرین، زنجیرهٔ درست را جلو می‌برد و پس از سقف، اشتباه را حل‌شده می‌کند. پاسخ تشریحی هرگز اشتباه ثبت نمی‌کند.
- **کنترل ادمین**: ۳ کلید جدید در `RUNTIME_SETTINGS` (`mistakes_enabled`، `mistakes_practice_max_questions` با بازهٔ ۳–۲۰، `mistakes_resolve_streak` با پیش‌فرض ۲).
- **وب**: صفحهٔ `/a/mistakes` و آیتم ناوبری «دفترچهٔ اشتباهات» در گروه سنجش؛ پیام‌های دوزبانهٔ fa/en؛ دکمهٔ «تمرین هدفمند» کوییز تمرینی را در `/a/quiz?quizId=…` باز می‌کند (مسیر موجود).
- **شاهد**: ۵/۵ تست новый `apps/api/src/test/mistakes.test.ts`، تست‌های `settings`/`quiz`/`quiz-multi` سبز؛ `typecheck` هر دو اپ سبز؛ ۵۳/۵۳ تست وب. E2E مرورگر و مشاهدهٔ UI انجام نشد.
- **وضعیت**: `TESTED` (واحد + typecheck + اعتبارسنجی Dry-Run مهاجرت)؛ بقیهٔ موارد P1/P2 Roadmap (ارزیابی تشخیصی، بازخورد مرحله‌ای، بستهٔ آفلاین، گزارش کلاس) باقی است.
