# گزارش تست‌ها و راستی‌آزمایی زندهٔ School در دانا

- **تاریخ اجرا:** 2026-12-27
- **محیط:** `/data/workspace/dana`، Node.js 22، PostgreSQL 16.16 در `dana-postgres-1`، Redis، LiteLLM/Agnes و embedding محلی؛ وب روی پورت 3000 و API روی 3001.
- **قاعدهٔ گزارش:** فقط خروجی‌های واقعاً اجراشده ثبت شده‌اند؛ تست‌های skipشده جدا ذکر شده‌اند و هیچ نتیجه‌ای از سند تاریخی 2026-12-26 بازاستفاده نشده است.

## ۱. تست‌های خودکار و Build

| بررسی | دستور | نتیجهٔ واقعی |
|---|---|---|
| تست API (بدون نیاز به DB) | `pnpm --filter @dana/api test` | **PASS** — ۴۹ فایل موفق، ۲ فایل skip (۵۱)؛ **۴۷۵ تست pass، ۹ تست skip (۴۸۴)**؛ شامل `src/test/school.test.ts` با **۱۰ تست**؛ مدت ۲۴٫۲۴ ثانیه. دو فایل skip: `p1-integration.pg.test.ts` (۸ تست) و `live-db.test.ts` (۱ تست). |
| تست Web | `pnpm --filter @dana/web test` | **PASS** — ۱۳ فایل، **۵۳ تست**؛ مدت ۲٫۳۰ ثانیه. |
| تست واقعی PostgreSQL 16 | روی DB تازه: ۲۶ مایگریشن + seed؛ `vitest run --no-file-parallelism src/test/p1-integration.pg.test.ts src/test/owner-race.pg.test.ts src/test/outbox-storage-cleanup.pg.test.ts` | **PASS** — ۳ فایل، **۲۱/۲۱ تست** (۸ + ۸ + ۵)؛ سرور `PostgreSQL 16.16`؛ مدت ۳٫۹۳ ثانیه. DB موقت پس از تست drop شد. |
| Typecheck API | `pnpm --filter @dana/api typecheck` | **PASS** — exit 0. |
| Typecheck Web | `pnpm --filter @dana/web typecheck` | **PASS** — exit 0. |
| Build API | `pnpm --filter @dana/api build` | **PASS** — `apps/api/dist/index.js` و `worker.js` در 01:22:04 تولید شد و سرویس زنده با همان build اجرا شد. |
| Build Web | `pnpm --filter @dana/web build` | **PASS** — `BUILD_ID=Kj8BgINncayJ2CzhOaj9h` در 01:24:23؛ مسیر `/a/school` در build موجود و سرویس Next در 01:24:37 بالا آمد. |
| `git diff --check` | — | **PASS** — بدون خطای whitespace. |
| سلامت سرویس | `GET http://127.0.0.1:3001/v1/health` و `GET /a/school` | **PASS** — `{"status":"ok","db":"ok"}` و HTTP `200`. |

### نکتهٔ شفاف دربارهٔ تست PG16

در اجرای اول روی DB تازه، یک assertion قدیمی در `p1-integration.pg.test.ts` انتظار کاتالوگ ۲۹تایی/نقش admin 27تایی را داشت و پس از افزودن چهار مجوز School شکست خورد (expected 27, received 31). انتظارها به مقادیر واقعی طراحیِ جدید (۳۳ مجوز؛ owner 33، admin 31، content 9، analyst 8) اصلاح شد و سپس **همان تست‌ها روی یک DB تازهٔ دیگر ۲۱/۲۱ سبز شدند**. تست unit API نیز پس از آن ۴۷۵/۹ گذشت. این تغییر در `apps/api/src/test/p1-integration.pg.test.ts` و آزمون‌های RBAC مرتبط ثبت شده است.

## ۲. راستی‌آزمایی زندهٔ API

### پروفایل تحصیلی و تاریخچه

- اعتبارسنجی نامعتبر پایه/دوره → `422`.
- ذخیرهٔ تهران/کرج/دبیرستان نمونه با پایه ۱۰/شاخه نظری → `200`.
- ویرایش به پایه ۸ (`lower_secondary`)، حذف شاخه/رشته از projection فعلی، روش `example` → `200`.
- پس از ویرایش، `learner_academic_history` دو ردیف داشت؛ کتاب انتخابی، ۳ شاهد، mastery `secure` و `chunkCount=1` حفظ شدند.

### ادمین، کتابخانه، RAG و lifecycle

- ساخت کتاب توسط owner بدون `X-Admin-Reason` → `422`؛ با reason → `201`.
- کتاب تست B2: publish بدون درس → `409` با پیام «کتاب بدون درس قابل انتشار نیست.»؛ archive → `200`؛ PATCH پس از بایگانی → `409`؛ restore → `200` و وضعیت `draft`.
- ساخت فصل و درس با embedding در DB → `chunkCount=1`؛ `GET /v1/school/books/:id` نیز `chunkCount=1` واقعی را برگرداند.
- auditها در `audit_logs` (نه جدول موازی) با actionهای `school.*` ثبت شدند: create ۲، chapter.create ۱، lesson.create ۱، publish ۱، archive ۱، restore ۱ (جمع ۷ مورد مشاهده‌شده).

### معلم School، منابع و خارج از کتاب

- پرسش فتوسنتز در محدودهٔ کتاب/درس انتخاب‌شده → پاسخ با citation `[۱]` و منبع صفحهٔ ۱۲.
- پرسش خارج از محدوده (پایتخت استرالیا) → `notFound:true`، `sources:[]` و پیام صادقانهٔ نبود منبع؛ `outsideOffered:true`.
- ارسال با اجازهٔ صریح (`outside:true`) → پاسخ با برچسب `توضیح خارج از کتاب (با اجازهٔ صریح شما)` و `outsideBook:true`.
- ارسال دوبارهٔ خارج از کتاب بدون offer تازه → `409`.

### تفکیک چت و کنترل دسترسی

- لیست چت‌های عمومی دانش‌آموز فقط thread عمومی «تست زنده Agnes»؛ لیست School فقط thread مدرسه.
- توکن owner برای خواندن پیام‌ها/ارسال در School thread دانش‌آموز → `404`؛ خواندن چت عمومی دانش‌آموز → `404`؛ لیست School threads owner خالی.
- دانش‌آموز روی `/v1/admin/school/overview` → `403`.
- ساخت کاربر دوم در آزمون به‌دلیل محدودیت OTP همان IP (`429`) انجام نشد؛ به‌جای آن از توکن owner به‌عنوان «کاربر دیگر» برای تست مالکیت استفاده شد. هیچ کاربر آزمایشی جدیدی ساخته نشد.

### کوییز، شواهد، Mastery و FSRS

- ساخت کوییز School با ۵ سؤال (`quizId=6fe65690-dcc8-4974-bdd8-c3d546b0fc09`) → `201`؛ شروع، پاسخ‌دهی و ارسال از مسیرهای موجود کوییز.
- ارسال ۵/۵ صحیح → نمرهٔ ۱۰۰، `masteryDelta=0.5`؛ ارسال دوبارهٔ همان attempt → `409`.
- پس از تلاش اول: `insufficient` با confidence `0.3`؛ پس از سه تلاش ۱۰۰: `secure` با `confidence=0.75`، `evidenceCount=3` و average 100.
- DB: سه ردیف `learning_evidence_events`، سه projection `school_mastery` (کتاب/فصل/درس)، `learner_lesson_progress` با `reps=1`، `lastScore=100` و `nextReviewAt` سه روز بعد (2026-12-30).

### برنامه‌ریز تطبیقی و تقویم

- `PATCH /v1/school/plan/settings` با `dailyMinutes=45` → `200`.
- ایجاد تکلیف با موعد 2026-12-27 20:00 و امتحان 2026-12-29 09:00 → `201` هر دو.
- `POST /v1/school/plan?days=7` → `200`؛ `algorithmVersion=school-planner-v1`، سقف/ظرفیت ۴۵ دقیقه در روز، `plannedMinutes=95` از `capacityMinutes=315`، `unscheduledCount=0`؛ انواع work شامل تکلیف، `exam_prep` و `review` با دلیل.
- `GET /v1/school/plan` آخرین اجرا را بدون ساخت اجرای جدید برگرداند. `POST` ثبت شده بود؛ این دو مسیر در جریان رفع اشکال زنده اصلاح/تکمیل شدند.
- تکمیل یک آیتم برنامه → `200` `status=done` با پیام صریح «فقط زمان‌بندی مرور است و شاهد تسلط نیست»؛ تکمیل دوباره → `409`. تکمیل `exam_prep`، آیتم تقویم مبدأ را `done` کرد.
- `PATCH /v1/school/calendar/:id` برای تکلیف → `200` `done`؛ پس از `replan`، آیتم‌های done حفظ و plannedهای قدیمی `superseded` شدند؛ DB نهایی: `done=2`، `planned=1`، `superseded=3`، دو `school_plan_runs` (بدون انباشت نسخهٔ قدیمی به‌عنوان برنامه فعال).

## ۳. راستی‌آزمایی زندهٔ مرورگر (Playwright + Chromium)

- اسکریپت‌ها: `/data/tmp/opencode/school-e2e.mjs` و `/data/tmp/opencode/school-quiz-e2e.mjs` (خارج مخزن؛ خروجی‌ها و اسکرین‌شات‌ها در `docs/evidence/2026-12-27-school/` کپی شدند).
- مسیر عمومی توکن‌دار با احراز هویت پورت سندباکس باز شد؛ کاربر/توکن آزمون کوتاه‌عمر در localStorage قرار گرفت و refresh با همان توکن آزمون پاسخ داده شد. (توکن/URL حساس در گزارش یا شواهد ثبت نشد.)
- **`/a/school`:** نمایش استان/شهر/نام مدرسه/پایه ۸ متوسطه اول/روش مثال‌محور، ۱ کتاب انتخاب‌شده، ۳ شواهد، ۱ درس secure، کار امروز `1/2`، قدم بعدی، گفتگوی اخیر و بخش «برنامهٔ مطالعهٔ تطبیقی» با `school-planner-v1` و زمان‌بندی روزها؛ لینک «مدرسه من» در ناوبری.
- **`/a/school/books/[id]`:** هشدار منبع رسمی/غیررسمی، متادیتای کتاب، نمایش `secure` ۱۰۰٪ و شواهد ۳، فصل/درس با متن، `chunkCount=1`، کوییز موجود و دکمهٔ «شروع کوییز».
- **کلیک «شروع کوییز»:** انتقال به `/a/quiz?quizId=6fe65690-...`، نمایش «سؤال ۱ از ۵» با گزینه‌ها و تایمر؛ صفر خطای console/HTTP/pageerror.
- **`/a/school/chat/[threadId]`:** پاسخ فارسی با citation `[۱]` و «منابع از کتاب» صفحهٔ ۱۲؛ پیام not-found برای سؤال خارج از محدوده؛ دکمهٔ اجازهٔ توضیح خارج از کتاب؛ پاسخ برچسب‌دار `توضیح خارج از کتاب (با اجازهٔ صریح شما)`.
- **`/admin?tab=school`:** تب و سایدبار School، عنوان «کتابخانهٔ مدرسه»، آمار ۲ کتاب/۱ منتشرشده/۱ پیش‌نویس/۱ تکه/۱ درس/۱ یادگیرنده، فیلترها، فرم کتاب جدید، جزئیات کتاب انتخاب‌شده، ویرایشگر فصل/درس و نسخه‌ها v2/v3. `studentErrors=[]` و `adminErrors=[]`.
- تصاویر: `school-dashboard.png`، `school-book.png`، `school-chat.png`، `school-quiz.png`، `admin-school.png`.

### اشکالات زندهٔ کشف‌شده و رفع‌شده

1. `GET /v1/school/plan` قبلاً plan نمی‌ساخت و فقط `POST` موجود بود؛ در UI/API مسیرها هم‌راستا شد: `GET` فقط آخرین اجرا (یا 404) و `POST /v1/school/plan` برای ساخت/بازبرنامه‌ریزی.
2. داشبورد School باید آخرین برنامه را بدون خطا هنگام نبود برنامه بارگذاری کند (`404` نادیده گرفته می‌شود).
3. تکمیل آیتم برنامه باید `source_calendar_item_id` را بخواند و آیتم تقویم مبدأ را `done` کند؛ حذف هدر اشتباه ادمین از فراخوانی Planner وب.
4. `GET /v1/school/books/:id` شمارش واقعی `chunkCount` را برمی‌گرداند (قبلاً عدد نادرست/صفر بود).
5. `SchoolPanel` عنوان مرئی «کتابخانهٔ مدرسه» و راهنمای توضیحی داشت/اضافه شد.
6. پس از این رفع‌ها، سرویس‌ها بازساخته و restart شدند و تست‌های API/Web/typecheck/PG16 دوباره ثبت شدند.

## ۴. آنچه انجام نشد (شفاف)

- GitHub Actions واقعی اجرا نشد؛ تغییر CI فقط در فایل workflow است و تست‌های PG16 به‌صورت محلی/سریال روی PostgreSQL 16.16 سبز شدند.
- تست E2E پایدار School داخل CI و روی موبایل/مرورگرهای دیگر اضافه/اجرا نشد؛ Playwright فقط Chromium دسکتاپ بود.
- شبیه‌سازی زندهٔ «روز از دست رفته» انجام نشد؛ رفتار reschedule/unscheduled با تست واحد planner پوشش داده شده است.
- حملهٔ prompt-injection زندهٔ اختصاصی School، تست بار/مقیاس و تست امنیتی بیرونی انجام نشد.
- فعال‌سازی سرویس‌های واقعی (پرداخت/SMS/Email/object storage/OCR/rerank/rollout) انجام نشد و نیازمند تصمیم مالک است.
- هیچ Commit/Push انجام نشد.

## ۵. فایل‌های شواهد

- `docs/evidence/2026-12-27-school/final-api-test.log` — خروجی کامل تست API (۴۷۵ pass / ۹ skip).
- `docs/evidence/2026-12-27-school/final-web-test.log` — خروجی تست Web (۵۳ pass).
- `docs/evidence/2026-12-27-school/final-pg16-test.log` — خروجی PG16 (۲۱/۲۱).
- `docs/evidence/2026-12-27-school/final-api-typecheck.log` و `final-web-typecheck.log` — typecheck (کوتاه، exit 0).
- `docs/evidence/2026-12-27-school/school-e2e-result.json` و `school-quiz-e2e-result.json` — متن/URL/خطاهای E2E.
- پنج PNG مربوط به UI در همان پوشه.
