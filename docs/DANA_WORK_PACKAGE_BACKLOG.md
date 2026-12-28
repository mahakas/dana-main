# DANA — Work Package Backlog

- تاریخ: 2026-12-27
- baseline: `8986222` — همهٔ تغییرها uncommitted
- واژگان: `NOT_STARTED` `IN_PROGRESS` `IMPLEMENTED` `TESTED` `RELEASED` `LIVE_VERIFIED` `BLOCKED_BY_OWNER_APPROVAL`

## قاعدهٔ وضعیت

| وضعیت | معنی دقیق در این مخزن |
| --- | --- |
| NOT_STARTED | هیچ کد، جدول یا مسیری برای آن وجود ندارد |
| IN_PROGRESS | بخشی پیاده شده و بخشی باقی است |
| IMPLEMENTED | کد و مسیر کامل است ولی شاهد اجراشده کافی نیست |
| TESTED | تست خودکار و در جای لازم تست زنده با شاهد ثبت‌شده دارد |
| RELEASED | روی محیط production منتشر شده (نیازمند تأیید مالک) |
| LIVE_VERIFIED | روی دامنهٔ واقعی با شاهد اجراشده تأیید شده |
| BLOCKED_BY_OWNER_APPROVAL | کار فنی تمام است و فقط تأیید مالک مانده |

## جدول ۲۹ Work Package

| WP | موضوع | وضعیت | شاهد |
| --- | --- | --- | --- |
| DANA-BASE-01 | پایه: auth/OTP، نشست، تنظیمات زمان اجرا، audit، مهاجرت | TESTED | ۴۹۰ تست API، `apps/api/src/test/settings.test.ts` |
| DANA-GAP-02 | تحلیل شکاف و رجیستر تصمیم | TESTED | `docs/DANA_DECISION_REGISTER.md` |
| DANA-CURR-03 | برنامهٔ درسی و تقویم | TESTED | جدول‌های `school_calendar_items`, `school_plan_*` |
| DANA-PROFILE-04 | پروفایل کاربر و نقش‌ها | TESTED | `apps/api/src/modules/me.ts`، `rbac-phase1/phase3` |
| DANA-SCHOOL-05 | مدرسه: کتاب، درس، چت کتاب، کوییز کتاب، برنامه | TESTED | `docs/evidence/2026-12-27-school/`، `0026_school_learning.sql` |
| DANA-BOOKS-06 | منابع درسی و پیوست متن کتاب | TESTED | `school_books`, `school_book_chunks` |
| DANA-INGEST-07 | ورود محتوا (PDF/OCR/صف) | TESTED | `apps/api/src/modules/materials.ts` |
| DANA-RAG-08 | جست‌وجوی ترکیبی و امبدینگ | TESTED | `rag_hybrid_search_enabled`، fastembed محلی |
| DANA-AGNES-09 | دروازهٔ مدل زبانی | TESTED | alias `dana-agnes-flash`، `adminAiGateway.ts` |
| DANA-CHAT-10 | چت با منبع و استناد | TESTED | `apps/api/src/modules/chat.ts` |
| DANA-LEARN-11 | مسیر یادگیری | TESTED | `school_mastery`، `school_plan_runs` |
| DANA-EVID-12 | شاهد یادگیری | TESTED | `evidence-v1` (نسخه‌دار، در انتظار کالیبراسیون) |
| DANA-MAST-13 | تسلط و پیشرفت | TESTED | `school_mastery` |
| DANA-PLAN-14 | برنامه‌ریز | TESTED | `school-planner-v1` (نسخه‌دار) |
| DANA-ASSESS-15 | آزمون و کوییز | TESTED | `modules/quizzes.ts`، `apps/web/app/a/quiz/page.tsx` |
| DANA-FSRS-16 | فلش‌کارت و تکرار فاصله‌دار | TESTED | `modules/flashcards.ts`، `/a/flashcards` |
| DANA-EXAM-17 | آزمون شبیه‌سازی و آرشیو آزمون | TESTED | `mock_exams`, `mock_attempts`, `official_exam_*` |
| DANA-KONKUR-18 | کنکور: شبیه‌ساز، کارنامه، پیش‌نمایش رشته/دانشگاه | TESTED (محیط توسعه/تست) | `0028`–`0035`، `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-27-konkur/` |
| DANA-NOTE-19 | دفترچهٔ شخصی خصوصی | TESTED | `0027_personal_notebook.sql`، `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-27-notebook/` |
| DANA-COUNSEL-20 | مشاورهٔ انتخاب رشته | TESTED (محیط توسعه/تست) | `0036`، `modules/counsel.ts`، `/a/counsel`، `?tab=counsel`، `phase20_22.pg.test.ts`، `e2e/phase20_22.spec.ts`، `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/` |
| DANA-VIDEO-LIB-21 | کتابخانهٔ ویدئو با دروازهٔ حق نشر | TESTED (محیط توسعه/تست) | `0037`، `modules/videoLibrary.ts`، `/a/videos`، `?tab=videos`، تست PG/E2E فازهای ۲۰–۲۲ |
| DANA-VIDEO-AI-22 | تولید ویدئوی آموزشی با تأیید انسانی | TESTED (محیط توسعه/تست) | `0038`، `modules/videoAi.ts`، `lib/videoAiPipeline.ts`، `?tab=videoAi`، تست PG/E2E فازهای ۲۰–۲۲ |
| DANA-FAMILY-23 | خانواده و پیوند والد | TESTED | `modules/family.ts`، `/a/parent` |
| DANA-HW-24 | تکلیف و کلاس معلم | TESTED | `modules/teacher.ts`، `/a/teacher` |
| DANA-ADMIN-25 | پنل ادمین: کاربران، مالی، مدرسه، دفترچه | TESTED | `/admin?tab=notebook`، `SchoolPanel.tsx` |
| DANA-OPS-26 | عملیات: backup، outbox، سلامت | TESTED | `0025_outbox_durable_retry.sql`، `/v1/health` |
| DANA-SEC-27 | امنیت: RBAC خاموش، rate limit، CSP | TESTED | `rbac-phase*`, `rate-limit.test.ts` |
| DANA-QA-28 | کیفیت: تست وب، E2E، RTL | TESTED | ۵۳ تست وب، شاهد Playwright مدرسه |
| DANA-RELEASE-29 | انتشار production | BLOCKED_BY_OWNER_APPROVAL | نیازمند تأیید کتبی مالک |

## کار باقی‌مانده به ترتیب اجرا

1. DANA-KONKUR-18 — انجام شد و در محیط توسعه/تست `TESTED` است.
2. DANA-COUNSEL-20 — انجام شد؛ در محیط توسعه/تست `TESTED` (دادهٔ رسمی واقعی وارد نشده؛ منبع DEMO با پرچم مدیریتی و خروجی provisional).
3. DANA-VIDEO-LIB-21 — انجام شد؛ در محیط توسعه/تست `TESTED`.
4. DANA-VIDEO-AI-22 — انجام شد؛ در محیط توسعه/تست `TESTED`.
5. DANA-RELEASE-29 — فقط با تأیید مالک (انتشار Production، دامنه/TLS، رازها، پیامک واقعی، پشتیبان‌گیری، RBAC enforcement، پرداخت واقعی و بررسی نهایی حقوق نشر).

---

## به‌روزرسانی WP-KONKUR-IMMUTABILITY-0032-0033 (2026-12-27)

| شناسه | موضوع | وضعیت | شاهد |
| --- | --- | --- | --- |
| WP-KONKUR-PG-CONCURRENCY-01 | هارنس هم‌زمانی با دو اتصال و Barrier | IMPLEMENTED_AND_VERIFIED | ۱۶ تست یکپارچه روی PG 16.16 |
| WP-KONKUR-BLUEPRINT-IMMUTABILITY-01 | محافظت اقلام منتشرشده (۰۰۳۲) | IMPLEMENTED_AND_VERIFIED | SQL مستقیم + تست |
| WP-KONKUR-IMMUTABILITY-0032-0033 | محافظت وضعیت و Snapshot (۰۰۳۳) + ترجمهٔ خطا | IMPLEMENTED_AND_VERIFIED | ۱۶ تست + DA001/DA002/DA003 |
| WP-KONKUR-PG-CLEANUP-01 | اسکریپت پاک‌سازی مستقل | IMPLEMENTED_AND_VERIFIED | Dry Run پیش‌فرض، گارد دیتابیس اصلی؛ `--apply` دیتابیس تست را بازسازی و ۳۵ مهاجرت را اعمال می‌کند |
| DANA-KONKUR-18 | شبیه‌ساز کنکور | TESTED (محیط توسعه/تست) | ۲۷/۲۷ PG، ۳/۳ E2E مرورگر، ۳۴/۳۴ واحد، typecheck/build سبز؛ شاهد در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-27-konkur/` |
| WP-KONKUR-LIFECYCLE-HARDENING-0034 | سخت‌کردن محافظ چرخهٔ عمر Blueprint | IMPLEMENTED_AND_VERIFIED | مهاجرت ۰۰۳۴ + ۱۵ سنجهٔ مستقیم SQL + تست PG |
| WP-KONKUR-BACKFILL-01 | مسیر ترمیم Snapshot دارای Audit | IMPLEMENTED_AND_VERIFIED | `POST .../backfill-snapshot` + دکمهٔ پنل ادمین + ۷ تست PG تازه |
| WP-KONKUR-LEGACY-IMPORT-0035 | بازسازی محدود اقلام نسخهٔ میراثی با پرچم تراکنشی | IMPLEMENTED_AND_VERIFIED | مهاجرت ۰۰۳۵ + `seedLegacyPublished` + تست هم‌زمانی |
| WP-KONKUR-E2E-01 | E2E مرورگر کنکور | IMPLEMENTED_AND_VERIFIED | `apps/web/e2e/konkur.spec.ts` ۳/۳ سبز؛ اسکرین‌شات‌ها ثبت شد |
| WP-KONKUR-CI-01 | jobهای CI تست PG و E2E کنکور | IMPLEMENTED | `.github/workflows/ci.yml`: `konkur-pg16`، `e2e-konkur`؛ اجرای واقعی پس از push در Actions |


---

## به‌روزرسانی WP-COUNSEL-20 / VIDEO-LIB-21 / VIDEO-AI-22 (2026-12-28)

| شناسه | موضوع | وضعیت | شاهد |
| --- | --- | --- | --- |
| DANA-COUNSEL-20 | مشاوره و انتخاب رشته به‌عنوان تصمیم‌یار با دروازهٔ منبع، رضایت، نسخه‌دار و اعتراض | TESTED (محیط توسعه/تست) | `0036_counsel_admission_support.sql`، `modules/counsel.ts`، `CounselPanel.tsx`، `/a/counsel`، `phase20_22.pg.test.ts` (۲ تست)، `phase20_22.unit.test.ts` (۳ تست)، E2E مرورگر |
| WP-COUNSEL-20-DATA | ورود دادهٔ رسمی واقعی | NOT_APPLICABLE / نیازمند منبع رسمی مالک | هیچ دادهٔ رسمی ساختگی درج نشد؛ مدل داده، مسیر ادمین، برچسب DEMO و خروجی provisional آماده است |
| DANA-VIDEO-LIB-21 | کتابخانهٔ ویدئوی آموزشی با دروازهٔ حقوق/کیفیت، زیرنویس زمان‌دار، ادامهٔ تماشا و برداشت | TESTED (محیط توسعه/تست) | `0037_video_library.sql`، `modules/videoLibrary.ts`، `VideoLibraryPanel.tsx`، `/a/videos`، `phase20_22.pg.test.ts` (۲ تست)، E2E مرورگر |
| DANA-VIDEO-AI-22 | خط تولید ویدئوی AI با منبع تأییدشده، سقف هزینه، بررسی خودکار، بازبینی انسانی و انتشار برچسب‌دار | TESTED (محیط توسعه/تست) | `0038_video_ai_generation.sql`، `modules/videoAi.ts`، `lib/videoAiPipeline.ts`، `VideoAiPanel.tsx`، `phase20_22.pg.test.ts`، `phase20_22.unit.test.ts` (۴ تست)، E2E مرورگر |
| WP-PHASE20-22-MIGRATION | مهاجرت‌های ۰۰۳۶–۰۰۳۸ و Rollback | IMPLEMENTED_AND_VERIFIED | اعمال روی `dana_konkur_pg_test` و `dana` (با backup)؛ `migration-rollback.log` |
| WP-PHASE20-22-CI | افزودن تست PG و E2E فازهای ۲۰–۲۲ به CI | IMPLEMENTED | `.github/workflows/ci.yml`؛ اجرای واقعی Actions پس از push خوانده می‌شود |
| DANA-RELEASE-29 | انتشار Production | BLOCKED_BY_OWNER_APPROVAL | چک‌لیست ده‌گانه در `DANA_RELEASE_ACCEPTANCE_REPORT.md` |

---

## به‌روزرسانی DANA-FINAL-VERIFY-30 (2026-12-28)

| شناسه | موضوع | وضعیت | شاهد |
| --- | --- | --- | --- |
| WP-FINAL-CI | راستی‌آزمایی GitHub Actions پس از push | VERIFIED | Run `52204967767` روی `dc76358`: ۶ از ۶ job سبز |
| WP-FINAL-OCR | تعیین تکلیف timeout تست OCR | VERIFIED (`OCR_TEST_VERIFIED`) | `ocr-isolated-runs.log` (۵/۵)، `materials-file-runs.log` (۳ بار ۱۲/۱۲)، `api-tests-full.log` (۵۳۱/۵۳۱) |
| WP-FINAL-LEFTOVER | بررسی دادهٔ `phase2022-e2e-` | VERIFIED (Read-Only) | `e2e-leftover-final-read-only.txt`؛ حذفی انجام نشد |
| WP-FINAL-DOCS | ممیزی و به‌روزرسانی ۹ سند | VERIFIED | `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-final-verification/README.md` |
| DANA-RELEASE-29 | انتشار Production | BLOCKED_BY_OWNER_APPROVAL | ده گیت باز در `DANA_RELEASE_ACCEPTANCE_REPORT.md` بخش ۲۰۲۶-۱۲-۲۸ |
| مأموریت کلی | وضعیت نهایی | FINAL_VERIFICATION_PASSED_WITH_LIMITATIONS | — |

---

## به‌روزرسانی نسل بعدی — DANA-MISTAKE-23 (2026-12-28)

| شناسه | موضوع | وضعیت | شاهد |
| --- | --- | --- | --- |
| DANA-MISTAKE-23 | دفترچهٔ اشتباهات و تمرین هدفمند (برش اول نسل بعدی) | TESTED (واحد + typecheck + Dry-Run مهاجرت؛ E2E/UI نه) | `0039_mistake_notebook.sql`، `modules/mistakes.ts`، `/a/mistakes`، گواهی در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-mistake-notebook/` |
| WP-MISTAKE-P1-REST | بقیهٔ موارد P1/P2 Roadmap: ارزیابی تشخیصی، بازخورد مرحله‌ای، بستهٔ آفلاین، گزارش کلاس، نقشهٔ مفهومی، حلقهٔ بازخورد | NOT_STARTED (باقی‌مانده) | `FEATURE_RESEARCH.md` |
| WP-MISTAKE-E2E | E2E مرورگر و مشاهدهٔ UI صفحهٔ `/a/mistakes` | NOT_STARTED | نیازمند اجرای سرویس‌های زنده و اجرای `scripts/migrate.sh` |

---

## به‌روزرسانی نسل بعدی — بستهٔ ۱ (۲۰۲۶-۱۲-۲۸)

| شناسه | موضوع | وضعیت | شاهد |
| --- | --- | --- | --- |
| DANA-FEEDBACK-26 | بازخورد مفید/نامفید به پاسخ معلم + زبانهٔ بازبینی ادمین | TESTED (واحد + Playwright روی UI و ادمین) | `0042_chat_feedback.sql`، `modules/chat.ts`، `MessageFeedback.tsx`، `FeedbackPanel.tsx`، `feedback.test.ts` (۵ تست)، شواهد در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-nextgen-batch/` |
| DANA-CLASS-WEAKPOINTS-27 | نقاط ضعف مشترک کلاس (حداقل ۵ عضو، تجمیعی، بدون شناسه) در API/گزارش/صفحهٔ معلم | TESTED در API (تست واحد + typecheck)؛ UI مرورگر دیده نشد | `modules/teacher.ts`، تست phase7 (۱۸ تست)، `weakPoints` در `types.ts` و `/a/teacher` |
| DANA-A11Y-28 | تنظیمات محلی دسترس‌پذیری و تمرکز (کاهش حرکت، کنتراست، متن راحت‌خوان، حالت تمرکز) | TESTED (typecheck + Playwright: ماندگاری پس از reload) | `lib/a11y.ts`، `layout.tsx`، `globals.css`، `/a/profile`، `use-reduced-motion-safe.ts` |
| WP-NEXTGEN-BLOCKED | پیامک واقعی و درگاه پرداخت واقعی | BLOCKED (عدم دسترسی مالک به پنل‌ها) | طبق درخواست مالک انجام نشد |
| WP-NEXTGEN-ROADMAP-REST | ارزیابی تشخیصی، بازخورد مرحله‌ای، بستهٔ آفلاین، نقشهٔ مفهومی، push، همگام‌سازی آفلاین، نوشتار فارسی | NOT_STARTED (باقی‌مانده) | `FEATURE_RESEARCH.md` |
| WP-NEXTGEN-VERIFY | typecheck وب/API، تست‌های واحد، buildها، Playwright چت/ادمین/پروفایل | PASSED | `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-nextgen-batch/README.md` |

---

## به‌روزرسانی نسل بعدی — بستهٔ ۲ و اولویت‌بندی باقی‌مانده (۲۰۲۶-۱۲-۲۸)

| اولویت | شناسه | موضوع | وابستگی بیرونی | وضعیت | شاهد |
| --- | --- | --- | --- | --- | --- |
| ۱ | DANA-DIAG-31 | ارزیابی تشخیصی کوتاه (۱۰ سؤال از مواد، موضوع‌های ضعیف، برنامهٔ پیشنهادی قابل ویرایش) | ندارد | TESTED (واحد + API زنده؛ UI فقط رندر شد) | `0043_diagnostic_and_writing.sql`، `modules/diagnostics.ts`، `apps/web/app/a/diagnostic/page.tsx`، `nextgen2.test.ts` (۳ تست)، `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-nextgen-batch-2/` |
| ۲ | DANA-STAGED-32 | بازخورد مرحله‌ای پاسخ تشریحی بدون نمره و اختیاری | ندارد | TESTED در API (واحد + typecheck)؛ کلیک UI در مرورگر دیده نشد | `modules/quizzes.ts` (`POST /v1/quizzes/:id/hint`)، `packages/ai/src/examPrep.ts`، دکمهٔ راهنما در `/a/quiz`، `nextgen2.test.ts` (۲ تست) |
| ۳ | DANA-WRITING-33 | تمرین نوشتار فارسی با بازخورد rubric و ذخیرهٔ خصوصی | ندارد | TESTED (واحد + API زنده + Playwright ثبت فرم) | `0043_diagnostic_and_writing.sql`، `modules/writing.ts`، `apps/web/app/a/writing/page.tsx`، `nextgen2.test.ts` (۲ تست)، شاهد بستهٔ ۲ |
| ۴ | DANA-OFFLINE-PACK | بستهٔ آفلاین کم‌حجم درس (خلاصه + فلش‌کارت ≤ ۵ MB) | ندارد | NOT_STARTED (آمادهٔ شروع) | `FEATURE_RESEARCH.md` |
| ۵ | DANA-CONCEPT-MAP | نقشهٔ مفهومی از مواد با ارجاع صفحه | ندارد | NOT_STARTED | `FEATURE_RESEARCH.md` |
| ۶ | DANA-ADAPTIVE-MOCK | آزمون آزمایشی تطبیقی بر اساس توانایی | ندارد | NOT_STARTED | `FEATURE_RESEARCH.md` |
| ۷ | DANA-OFFLINE-SYNC | صف همگام‌سازی آفلاین (IndexedDB) | ندارد | NOT_STARTED | `FEATURE_RESEARCH.md` |
| ۸ | DANA-PUSH | نوتیفیکیشن Push (FCM/APNs) | نیازمند حساب سرویس Push | BLOCKED_EXTERNAL | `FEATURE_RESEARCH.md` |
| — | WP-NEXTGEN-BLOCKED | پیامک واقعی و درگاه پرداخت واقعی | نیازمند پنل مالک | BLOCKED | طبق درخواست مالک انجام نشد |
| — | WP-NEXTGEN-BATCH2-VERIFY | typecheck، تست‌های واحد، buildها، Playwright رندر و فرم نوشتار، API زنده تشخیصی/نوشتار | — | PASSED | `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-nextgen-batch-2/README.md` |

---

## به‌روزرسانی نسل بعدی — بستهٔ ۳ حلقهٔ یادگیری (۲۰۲۶-۱۲-۲۸)

ایده‌های پیشنهادی به ترتیب ارزش، همه پیاده‌سازی و بررسی شدند:

| اولویت | شناسه | موضوع | وضعیت | شاهد |
| --- | --- | --- | --- | --- |
| ۱ | DANA-LOOP-34 | برنامهٔ مرور روزانهٔ یکپارچه (فلش‌کارت سررسید، اشتباه باز، موضوع ضعیف، نوشتار) | TESTED (واحد + API زنده + Playwright رندر) | `modules/studyLoop.ts` (`GET /v1/daily-review`)، `apps/web/app/a/today/page.tsx`، `nextgen3.test.ts` |
| ۲ | DANA-ERRTYPE-35 | نوع خطا در دفترچهٔ اشتباهات (بی‌دقتی، نفهمیدن مفهوم، بدخوانی صورت سؤال) | TESTED (واحد + API زنده ۴۰۴) | `0044_learning_loop.sql`، `modules/mistakes.ts` (`PATCH /v1/mistakes/:id/error-type`، `byErrorType`)، `/a/mistakes` |
| ۳ | DANA-REVIEW-36 | اشتراک اختیاری نوشتار با معلم کلاس و بازبینی انسانی (نمره و بازخورد جدا از مدل) | TESTED (واحد؛ Playwright فقط رندر صفحه‌ها) | `modules/writing.ts`، `modules/teacher.ts` (`GET /v1/teacher/classes/:id/writing`، `POST /v1/teacher/writing/:id/review`)، `/a/writing`، `/a/teacher` |
| ۴ | DANA-ADAPTIVE-MOCK | امتحان آزمایشی تطبیقی با تمرکز روی موضوع‌های ضعیف و حفظ پوشش کل مواد | TESTED (واحد؛ UI فقط رندر شد) | `modules/mockExams.ts` (`adaptive`)، `packages/ai/src/examPrep.ts` (`focusTopics`)، `/a/mock-exam` |
| ۵ | DANA-WEEK-38 | غنی‌شدن خلاصهٔ هفتگی والد با موضوع‌های ضعیف و کارهای باقی‌مانده | TESTED (واحد) | `lib/weeklyDigest.ts`، `phase7-final.test.ts`، `nextgen3.test.ts` |
| ۶ | DANA-OFFLINE-PACK | بستهٔ آفلاین موضوع‌های ضعیف (موضوع، فلش‌کارت، اشتباه باز، درس ضعیف؛ سقف ۵ مگابایت) | TESTED (واحد + API زنده) | `modules/studyLoop.ts` (`GET /v1/offline-pack`)، ذخیره در `localStorage` در `/a/today` |
| ۷ | DANA-MAP-37 | نقشهٔ پیش‌نیاز مفاهیم برای موضوع‌های برنامهٔ امتحان | TESTED (واحد) | `modules/studyLoop.ts` (`POST/GET /v1/concept-map`)، `packages/ai/src/examPrep.ts`، `/a/today` |
| ۸ | DANA-REMIND-41 | یادآوری ملایم درون‌برنامه‌ای (فقط با انتخاب کاربر، سقف هفتگی، ساعت سکوت) | TESTED (واحد + API زنده) | `lib/reminders.ts`، `worker.ts`، `modules/studyLoop.ts` (`GET/PUT /v1/reminders`)، `/a/today` |
| — | WP-NEXTGEN-BATCH3-VERIFY | typecheck، تست‌های واحد، buildها، API زنده، Playwright رندر | PASSED | `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-nextgen-batch-3/README.md` |
