# مانیفست پایه، تغییرات Working Tree و فایل‌های تحویل مدرسهٔ دانا

- **تاریخ:** 2026-12-27
- **مخزن:** `/data/workspace/dana`
- **شاخه:** `test/final-verification`
- **Commit پایه:** `89862229cc1ff5ff5426a23569fc049199e04e45` (`chore: import dana-hardened-complete baseline`)
- **وضعیت Git:** تمام تغییرات این مرحله **uncommitted** و **unpushed** هستند. هیچ Commit یا Push انجام نشد.
- **منبع بازیابی‌شده:** `/data/workspace/dana-handoff/dana-master-handoff/` (۲۳ فایل؛ بستهٔ Handoff و اسناد معماری/Roadmap/Decision Register). هش فایل‌های کلیدی در سند Provenance ثبت شده است.
- **تفکیک از سند تاریخی:** `docs/FINAL_VERIFICATION_REPORT_FA.md` (متعلق به 2026-12-26، تعداد ۲۵ مایگریشن و ۴۵۲ تست API) از قبل در working tree به‌صورت untracked موجود بود؛ **بازنویسی یا حذف نشد**. اسناد تاریخی موجود در `docs/` دست‌نخورده ماندند و گزارش‌های این مرحله با نام‌های تاریخ‌دار جدید اضافه شدند.

## خلاصهٔ عددی Working Tree

| دسته | تعداد | توضیح |
|---|---:|---|
| فایل‌های tracked تغییریافته | ۲۰ | `+۵۱۵ / -۳۴` خط |
| فایل‌های جدید کد/مایگریشن | ۱۴ | ۶٬۳۱۳ خط (API، Web و `0026_school_learning.sql`) |
| فایل‌های نمونهٔ محیط | ۲ | `.env.example` و `.env.production.example` بدون راز واقعی |
| گزارش‌های جدید School | ۷ | شامل همین مانیفست و سند Provenance |
| شواهد خام پیوست‌شده | ۱۲ | ۶ تصویر PNG، ۲ نتیجهٔ JSON مرورگر، ۴ لاگ تست/typecheck |
| اسناد تاریخی حذف/بازنویسی‌شده | ۰ | سند تاریخی 2026-12-26 حفظ شد |

> `git diff --check` بدون خطا بود. هیچ `.env`، توکن یا کلید خصوصی واقعی وارد فایل‌های تحویل یا شواهد نشد. توکن‌های آزمون فقط در `/data/tmp/opencode/` (خارج مخزن) با مجوز `600` باقی مانده‌اند.

## فایل‌های Tracked تغییریافته

| فایل | افزوده | حذف‌شده | هدف |
|---|---:|---:|---|
| `.dockerignore` | 1 | 1 | قاعدهٔ استثنای نمونه‌های محیط و هم‌راستایی build |
| `.github/workflows/ci.yml` | 3 | 1 | اجرای سریال تست‌های PG16 (`--no-file-parallelism`) |
| `.gitignore` | 3 | 1 | نادیده‌گرفتن `.env.*` با حفظ نمونه‌های template |
| `apps/api/src/app.ts` | 4 | 0 | ثبت ماژول‌های School و اتصال `requireAdmin` |
| `apps/api/src/lib/admin-permissions.ts` | 22 | 2 | چهار مجوز `school.*` و نگاشت نقش‌ها |
| `apps/api/src/lib/serialize.ts` | 32 | 0 | فیلدهای پروفایل تحصیلی در DTO کاربر |
| `apps/api/src/modules/chat.ts` | 3 | 3 | جداسازی صریح context چت عمومی از School |
| `apps/api/src/modules/quizzes.ts` | 34 | 2 | ثبت شواهد School از تلاش کوییز و جلوگیری از تکرار |
| `apps/api/src/test/owner-race.pg.test.ts` | 3 | 1 | هم‌راستایی انتظار مجوز پس از افزودن `school.*` |
| `apps/api/src/test/p1-integration.pg.test.ts` | 41 | 10 | انتظار کاتالوگ ۳۳ مجوزی و شمارش نقش‌ها + setup |
| `apps/api/src/test/rbac-phase1.test.ts` | 13 | 6 | انتظار کاتالوگ و نقش‌های به‌روز |
| `apps/api/src/test/rbac-phase3.test.ts` | 2 | 2 | انتظارهای مجوز/نقش |
| `apps/web/app/a/quiz/page.tsx` | 42 | 2 | شروع کوییز موجود از پارامتر `quizId` (برای کوییز School) |
| `apps/web/app/admin/page.tsx` | 4 | 0 | تب `school` در پنل ادمین |
| `apps/web/components/layout/Shell.tsx` | 2 | 1 | برچسب فارسی صفحهٔ School در پوسته |
| `apps/web/components/layout/nav.ts` | 1 | 0 | لینک «مدرسه من» در ناوبری |
| `apps/web/features/admin/AdminSidebar.tsx` | 1 | 1 | آیتم School در سایدبار ادمین |
| `apps/web/features/admin/panels/shared.tsx` | 2 | 1 | افزودن نوع تب/پنل School به switch |
| `apps/web/lib/messages/en.ts` | 151 | 0 | پیام‌های انگلیسی School |
| `apps/web/lib/messages/fa.ts` | 151 | 0 | پیام‌های فارسی School |

## فایل‌های جدید کد و مایگریشن (۱۴ فایل، ۶٬۳۱۳ خط)

| فایل | خطوط | نقش |
|---|---:|---|
| `apps/api/src/lib/schoolLearning.ts` | 225 | سیاست mastery، projection تسلط، FSRS و ثبت شواهد کوییز |
| `apps/api/src/lib/schoolPlanner.ts` | 346 | برنامه‌ریز تطبیقی `school-planner-v1` |
| `apps/api/src/lib/schoolTutor.ts` | 76 | پرامپت معلم محدود به کتاب و suggestion روش تدریس |
| `apps/api/src/lib/schoolValidation.ts` | 138 | اسکیمای پروفایل/دوره/پایه/شاخه/روش تدریس |
| `apps/api/src/modules/school.ts` | 1504 | ۲۱ مسیر یادگیرندهٔ School |
| `apps/api/src/modules/schoolAdmin.ts` | 804 | ۱۲ مسیر ادمین School با reason/audit/version |
| `apps/api/src/test/school.test.ts` | 268 | ۱۰ تست واحد دامنهٔ School |
| `apps/web/app/a/school/page.tsx` | 696 | داشبورد School، پروفایل، کتابخانه، برنامه و تقویم |
| `apps/web/app/a/school/books/[id]/page.tsx` | 314 | جزئیات کتاب، تسلط، کوییز |
| `apps/web/app/a/school/chat/[threadId]/page.tsx` | 336 | گفت‌وگوی School، منابع، مجوز خارج از کتاب |
| `apps/web/components/school/AcademicProfileForm.tsx` | 246 | فرم onboarding/ویرایش پروفایل تحصیلی |
| `apps/web/features/admin/panels/SchoolPanel.tsx` | 708 | پنل ادمین کتابخانه/فصل/درس/نسخه/انتشار |
| `apps/web/lib/school-types.ts` | 275 | تایپ‌های قرارداد School |
| `db/migrations/0026_school_learning.sql` | 377 | مایگریشن افزایشی دیتابیس و چهار مجوز School |

## فایل‌های نمونهٔ محیط

- `.env.example` (۱۴۹ خط) — نمونهٔ غیرحساس، شامل متغیرهای School/embedding/LiteLLM با مقادیر Placeholder.
- `.env.production.example` (۱۰۷ خط) — نمونهٔ غیرحساس تولیدی؛ هیچ کلید واقعی ندارد و فعال‌سازی Production با آن انجام نشد.

## اسناد جدید این مرحله (۷ فایل)

1. `docs/DANA_SCHOOL_MASTER_DELIVERY_REPORT_FA_2026-12-27.md`
2. `docs/DANA_SCHOOL_REQUIREMENTS_STATUS_REGISTER_FA_2026-12-27.md`
3. `docs/DANA_SCHOOL_SECURITY_PRIVACY_ADMIN_REPORT_FA_2026-12-27.md`
4. `docs/DANA_SCHOOL_DATABASE_MIGRATION_ROLLBACK_REPORT_FA_2026-12-27.md`
5. `docs/DANA_SCHOOL_TEST_LIVE_EVIDENCE_REPORT_FA_2026-12-27.md`
6. `docs/DANA_DOCUMENT_PROVENANCE_AND_HASH_REGISTRY_FA_2026-12-27.md`
7. `docs/DANA_SCHOOL_BASELINE_MANIFEST_AND_CHANGED_FILES_FA_2026-12-27.md` (همین فایل)

## شواهد خام پیوست‌شده

مسیر: `docs/evidence/2026-12-27-school/`

- تصاویر: `school-dashboard.png`، `school-book.png`، `school-chat.png`، `school-quiz.png`، `admin-school.png`
- نتایج JSON مرورگر: `school-e2e-result.json`، `school-quiz-e2e-result.json`
- لاگ‌ها: `final-api-test.log`، `final-web-test.log`، `final-pg16-test.log`، `final-api-typecheck.log`، `final-web-typecheck.log`

هیچ فایل شواهد حاوی JWT، API key، `DATABASE_URL`، `JWT_SECRET` یا URL امضاشدهٔ محرمانه نیست؛ اسکن الگو پس از کپی انجام شد.

## دادهٔ آزمون زنده (عمداً حذف نشد)

داده‌های آزمون در دیتابیس زندهٔ آزمون باقی مانده‌اند تا رفتار non-destructive و شواهد قابل‌بازبینی حفظ شود: دو کتاب آزمون، یک فصل/درس/تکه، سه شاهد کوییز، mastery، دو اجرای برنامه، تقویم و چت‌های آزمون. هیچ پاک‌سازی مخرب یا حذف داده‌ای انجام نشد.
