# گزارش تحویل یکپارچهٔ بخش «مدرسه» در دانا و راستی‌آزمایی زنده

- **تاریخ اجرا:** 2026-12-27
- **مسیر مخزن:** `/data/workspace/dana`
- **شاخه:** `test/final-verification`
- **Commit پایه:** `8986222` (`chore: import dana-hardened-complete baseline`)
- **وضعیت Git:** همهٔ تغییرات این مرحله **uncommitted** هستند؛ هیچ Commit یا Push انجام نشد (طبق محدودیت صریح مالک).
- **وضعیت کلی:** قابلیت‌های دامنهٔ مدرسه پیاده‌سازی و روی محیط زندهٔ محلی/عمومی توکن‌دار راستی‌آزمایی شدند. این گزارش **Production Ready** یا `CLOSED_VERIFIED` اعلام نمی‌کند؛ موارد نیازمند تصمیم مالک و قابلیت‌های Roadmap باز می‌مانند.
- **مستندات مرتبط:**
  - `docs/DANA_SCHOOL_REQUIREMENTS_STATUS_REGISTER_FA_2026-12-27.md`
  - `docs/DANA_SCHOOL_SECURITY_PRIVACY_ADMIN_REPORT_FA_2026-12-27.md`
  - `docs/DANA_SCHOOL_DATABASE_MIGRATION_ROLLBACK_REPORT_FA_2026-12-27.md`
  - `docs/DANA_SCHOOL_TEST_LIVE_EVIDENCE_REPORT_FA_2026-12-27.md`
  - `docs/DANA_DOCUMENT_PROVENANCE_AND_HASH_REGISTRY_FA_2026-12-27.md`
  - شواهد خام: `docs/evidence/2026-12-27-school/`

---

## ۱. خلاصهٔ مدیریتی

1. بخش **مدرسه** به‌صورت یکپارچه داخل همان اپلیکیشن دانا و همان مسیرهای احراز هویت، چت/AI/RAG، کوییز، FSRS، پنل ادمین، نقش‌ها، audit و دیتابیس اضافه شد؛ سامانه یا ایجنت موازی ساخته نشد.
2. مسیر `/a/school` به‌عنوان داشبورد مدرسه، کتابخانه، جزئیات کتاب، معلم محدود به کتاب و کوییز مدرسه فعال شد؛ چت عمومی و مدرسه تاریخچه و context جدا دارند.
3. کتابخانهٔ مشترک و نسخه‌دار کتاب/فصل/درس با embedding، تکه‌های RAG، انتشار/بایگانی/بازگردانی، دلیل اجباری ادمین، snapshot نسخه و audit زنده پیاده شد.
4. تسلط فقط از شواهد عملکرد عینی (نتیجهٔ کوییزهای مدرسه) ساخته می‌شود؛ تکمیل کار برنامه به‌تنهایی شاهد تسلط نیست. مرور فاصله‌دار با FSRS موجود انجام می‌شود.
5. برنامه‌ریز تطبیقی نسخه‌دار `school-planner-v1` با سقف سخت ظرفیت روزانه، حسابداری شفاف کارهای unscheduled و بازچینش کارهای عقب‌مانده پیاده شد.
6. نتیجهٔ نهایی تست‌ها: **۴۷۵ تست API سبز** (۹ skip)، **۵۳ تست Web سبز**، **۲۱ تست PostgreSQL 16 واقعی سبز روی دیتابیس تازه**، typecheck API/Web سبز، build API/Web سبز، مایگریشن `0026` روی دیتابیس زنده اعمال و smoke زندهٔ API/UI سبز.
7. هیچ پرداخت واقعی، پیامک/ایمیل واقعی، object storage واقعی، OCR/rerank یا rollout تولیدی فعال نشد. RBAC enforcement همچنان خاموش است.

### شمارش وضعیت‌ها (۲۷ دسامبر ۲۰۲۶)

| وضعیت | تعداد |
|---|---:|
| `PLANNED` | ۷ |
| `IN_PROGRESS` | ۰ |
| `IMPLEMENTED` | ۱ |
| `TESTED` | ۸ |
| `LIVE_VERIFIED` | ۲۴ |
| `BLOCKED_OWNER_DECISION` | ۷ |
| **جمع** | **۴۷** |

جزئیات هر ردیف، معیار پذیرش و شواهد در فایل Register آمده است.

---

## ۲. الزامات بازیابی‌شده از Handoff و تصمیمات مالک

منابع بازیابی‌شده در `/data/workspace/dana-handoff/dana-master-handoff/` شامل `START_HERE_FA.md`، `MASTER_AGENT_INSTRUCTIONS_FA.md`، `MASTER_EXECUTION_PROGRAM_FA.md`، `DECISION_REGISTER_FA.md`، `PACKAGE_CONTENTS.md`، معماری `v7.6`، Roadmap `v7.2`، Finding Register `v4.4` و Pass42 هستند. هش‌ها و provenance در سند Registry ثبت شده‌اند.

الزامات غیرقابل‌نقض بازیابی‌شده و نحوهٔ رعایت:

- **بدون سامانه/ایجنت موازی:** مدرسه روی `chat_threads`، `chat_messages`، `quizzes`، `quiz_questions`، `quiz_attempts`، learner profile، FSRS، `audit_logs` و LiteLLM/embedding موجود سوار شد.
- **نقش‌ها:** `owner` همچنان Super Admin است و `admin` محدودتر؛ `admins.read/write` فقط برای owner است. RBAC DB catalog/shadow فعال نشد (`=== "true"` فقط و پیش‌فرض خاموش).
- **پروفایل تحصیلی:** استان/شهر در onboarding ذخیره و بعداً قابل ویرایش است؛ نام مدرسه متن آزاد است؛ تغییر پایه/دوره/شاخه/رشته/کتاب تاریخچهٔ یادگیری را حذف نمی‌کند (تاریخچهٔ پروفایل append-only و حذف کتاب soft است).
- **نظام آموزشی ایران:** پایه ۱ تا ۶ ابتدایی، ۷ تا ۹ متوسطهٔ اول، ۱۰ تا ۱۲ متوسطهٔ دوم؛ شاخه/رشته فقط برای ۱۰ تا ۱۲ و با اعتبارسنجی دوره/پایه.
- **منبع درسی:** کاتالوگ رسمی آموزش‌وپرورش ادعا یا اختراع نشد؛ برچسب «رسمی» صرفاً تصمیم مدیر است و UI/API تصریح می‌کند تأیید کاتالوگ رسمی نیست. تصمیم منبع رسمی باز است.
- **چت:** تاریخچه و context عمومی/مدرسه جدا؛ endpointهای عمومی فقط `context='general'` و endpointهای مدرسه فقط `context='school'` را می‌بینند. انتقال خودکار وجود ندارد. انتقال صریح بین دو محیط در Roadmap است.
- **روش تدریس:** پنج روش (ساده، کامل/تشریحی، سریع/خلاصه، مثال‌محور، سقراطی) پشتیبانی می‌شوند؛ پیشنهاد روش فقط نمایش داده می‌شود و تغییر روش نیاز به اقدام صریح کاربر دارد.
- **محدودهٔ پاسخ:** پاسخ‌های مدرسه فقط از تکه‌های کتاب/درس انتخاب‌شده بازیابی می‌شوند؛ در نبود منبع، پاسخ not-found صادقانه با پیشنهاد توضیح خارج از کتاب می‌آید و ارسال خارج از کتاب بدون پذیرش صریح با ۴۰۹ رد می‌شود.
- **تسلط:** فقط از شواهد عملکرد (کوییز عینی)؛ گزارش خود دانش‌آموز ثبت شاهد نمی‌شود. سیاست `evidence-v1` موقت است.
- **برنامه‌ریز:** امتحان/ددلاین/تکلیف/مرور سررسید/ضعف مبتنی بر شواهد/درس جدید لحاظ می‌شود؛ سقف روزانه نقض نمی‌شود؛ کار عقب‌مانده در ظرفیت آینده بازچینش و باقی‌مانده به‌صورت `unscheduledCount` شفاف گزارش می‌شود. `school-planner-v1` موقت است.
- **حریم خصوصی:** مالکیت thread/message/calendar/plan بر اساس `user_id` در SQL اعمال می‌شود؛ کاربر دیگر (حتی ادمین) به چت خصوصی مدرسه ۴۰۴ گرفت؛ چت‌های خصوصی به والد/معلم نمایش داده نمی‌شوند. قابلیت نمای پیشرفت School برای والد/معلم هنوز ساخته نشده و در Roadmap است؛ زیرساخت رابطه‌محور family/teacher موجود دست‌نخورده باقی ماند.
- **حاکمیت ادمین:** مجوزهای `school.read/write/publish/archive` به کاتالوگ و نقش‌های موجود اضافه شدند (بدون ساخت نقش تخصصی جدید)؛ همهٔ نوشتن‌ها `X-Admin-Reason` الزامی و audit دارند.
- **تصمیمات باز مالک:** کاتالوگ رسمی، کالیبراسیون mastery/confidence، وزن‌ها/ظرفیت پیش‌فرض planner، نقش‌های تخصصی، retention/consent، قیمت/هزینهٔ مدل، پرداخت/پیامک/ایمیل/Storage/OCR/rerank و rollout تولیدی.

---

## ۳. خروجی‌های پیاده‌سازی‌شده

### APIهای یادگیرنده (۲۱ مسیر، همگی احراز هویت‌شده)

- پروفایل و داشبورد: `GET /v1/school/profile`، `PATCH /v1/school/profile`، `GET /v1/school/dashboard`
- کتابخانه: `GET /v1/school/books`، `GET /v1/school/books/:id`، `POST /v1/school/books/:id/select`، `DELETE /v1/school/books/:id/select`
- گفت‌وگوی مدرسه: `GET /v1/school/threads`، `POST /v1/school/threads`، `GET /v1/school/threads/:id/messages`، `PATCH /v1/school/threads/:id/context`، `DELETE /v1/school/threads/:id`، `POST /v1/school/threads/:id/messages`
- کوییز مدرسه: `POST /v1/school/books/:id/quizzes`؛ شروع/پاسخ/نمره‌دهی از مسیرهای موجود `/v1/quizzes/:id/start` و `/v1/quizzes/:id/answers` استفاده می‌کند.
- برنامه و تقویم: `GET /v1/school/plan`، `POST /v1/school/plan`، `PATCH /v1/school/plan/settings`، `POST /v1/school/plan/items/:id/complete`، `GET /v1/school/calendar`، `POST /v1/school/calendar`، `PATCH /v1/school/calendar/:id`

### APIهای ادمین (۱۲ مسیر، همگی `authenticate` + `requireAdmin(permission)`)

- `GET /v1/admin/school/overview`
- `GET /v1/admin/school/books`، `GET /v1/admin/school/books/:id`
- `POST /v1/admin/school/books`، `PATCH /v1/admin/school/books/:id`
- `POST /v1/admin/school/books/:id/publish`، `POST /v1/admin/school/books/:id/archive`، `POST /v1/admin/school/books/:id/restore`
- `POST /v1/admin/school/books/:id/chapters`، `PATCH /v1/admin/school/chapters/:id`
- `POST /v1/admin/school/books/:id/lessons`، `PATCH /v1/admin/school/books/:id/lessons/:lessonId`

### UI/مسیرها

- `/a/school`: داشبورد مدرسه، ویرایش/تکمیل پروفایل تحصیلی، کتابخانه و جست‌وجو، انتخاب/برداشتن کتاب، برنامهٔ مطالعه، تقویم و کارهای امروز.
- `/a/school/books/[id]`: مشخصات کتاب، هشدار منبع، تسلط کتاب/فصل/درس، درس‌ها، شروع گفتگو، ساخت کوییز و شروع کوییز موجود.
- `/a/school/chat/[threadId]`: معلم مدرسه با روش تدریس، منابع و شمارهٔ منبع، پیام not-found، دکمهٔ اجازهٔ توضیح خارج از کتاب، پیشنهاد روش تدریس با Accept/Dismiss.
- `/a/quiz?quizId=...`: بازاستفاده از صفحهٔ کوییز موجود برای شروع کوییز مدرسه.
- `/admin?tab=school`: پنل «مدرسه» با آمار، فهرست/فیلتر کتاب‌ها، ساخت/ویرایش کتاب، فصل و درس، انتشار/بایگانی/بازیابی، نمایش نسخه‌ها و تکه‌های RAG؛ ورودی‌های نوشتن با هدر دلیل ادمین.
- ناوبری دسکتاپ/موبایل: افزودن «مدرسه من» در گروه اصلی؛ پیام‌های فارسی/انگلیسی کامل.

### ماژول‌های اصلی جدید/تغییریافته

- `apps/api/src/lib/schoolValidation.ts`: استان‌ها، پایه‌ها، دوره‌ها، شاخه‌ها، روش‌ها و Zod strict.
- `apps/api/src/lib/schoolLearning.ts`: سیاست mastery، projection تسلط، FSRS review و ثبت شواهد کوییز.
- `apps/api/src/lib/schoolPlanner.ts`: برنامه‌ریز قطعی/تطبیقی.
- `apps/api/src/lib/schoolTutor.ts`: پرامپت محدود به کتاب، برچسب خارج از کتاب و پیشنهاد روش.
- `apps/api/src/modules/school.ts` و `schoolAdmin.ts`: مسیرهای یادگیرنده و ادمین.
- `apps/web/app/a/school/**`، `apps/web/components/school/AcademicProfileForm.tsx`، `apps/web/lib/school-types.ts`، `apps/web/features/admin/panels/SchoolPanel.tsx`.
- اتصالات: `apps/api/src/app.ts`، `apps/api/src/modules/chat.ts`، `quizzes.ts`، `serialize.ts`، `admin-permissions.ts`، `nav.ts`، `Shell.tsx`، `admin/page.tsx`، `AdminSidebar.tsx`، `panels/shared.tsx`، `messages/fa.ts`، `messages/en.ts`، تست‌های RBAC/PG و `0026_school_learning.sql`.

---

## ۴. مایگریشن و داده

- مایگریشن افزایشی `db/migrations/0026_school_learning.sql` پس از تهیهٔ dump اسکیمای پیشین در `/data/tmp/opencode/dana-backups/schema-before-0026.sql` اعمال شد.
- ۲۶ مایگریشن از صفر روی دیتابیس تازهٔ PostgreSQL 16 نیز اعمال و سپس تست‌های PG16 اجرا شدند.
- جدول‌های جدید: `learner_academic_history`، `school_books`، `school_book_chapters`، `school_book_lessons`، `school_book_chunks`، `learner_school_books`، `learning_evidence_events`، `school_mastery`، `learner_lesson_progress`، `learner_study_preferences`، `school_calendar_items`، `school_plan_runs`، `school_plan_items`، `school_book_versions`.
- ستون‌های افزایشی: پروفایل تحصیلی روی `users`؛ تفکیک context و اتصال کتاب/فصل/درس/ویرایش روی `chat_threads` و `quizzes`؛ چهار مجوز School در کاتالوگ و نقش‌ها.
- جزئیات rollback/backup در گزارش دیتابیس آمده است. هیچ ستون/جدول/دادهٔ تاریخی حذف یا بازنویسی نشد.

---

## ۵. شواهد تست و راستی‌آزمایی زنده (خلاصه)

| بررسی | نتیجهٔ اجراشده |
|---|---|
| `pnpm --filter @dana/api test` | **PASS** — ۴۹ فایل موفق / ۲ skip؛ ۴۷۵ تست pass / ۹ skip؛ شامل `school.test.ts` با ۱۰ تست |
| `pnpm --filter @dana/web test` | **PASS** — ۱۳ فایل، ۵۳ تست |
| `pnpm --filter @dana/api typecheck` و `pnpm --filter @dana/web typecheck` | **PASS** |
| `pnpm --filter @dana/api build` | **PASS** |
| `pnpm --filter @dana/web build` | **PASS**؛ مسیرهای `/a/school`، `/a/school/books/[id]`، `/a/school/chat/[threadId]` و `/admin` در build حاضرند |
| تست‌های PG16 واقعی روی DB تازه (`p1-integration`، `owner-race`، `outbox-storage-cleanup`) | **PASS** — ۲۱/۲۱؛ سرور 16.16؛ اجرای سریال |
| زنده API: پروفایل/اعتبارسنجی/ویرایش پایه با حفظ تاریخچه و تسلط | **PASS** — PATCH نامعتبر ۴۲۲؛ grade 10→8 ذخیره و ۳ شاهد/تسلط حفظ شد؛ ۲ ردیف history |
| زنده API: ادمین، کتاب، فصل، درس، RAG، انتشار، بایگانی، بازیابی، audit | **PASS** — بدون reason ۴۲۲؛ ایجاد ۲۰۱؛ تکه ۱ با embedding؛ انتشار کتاب خالی ۴۰۹؛ بایگانی/بازگردانی ۲۰۰؛ ۷ ردیف audit |
| زنده API: معلم مدرسه | **PASS** — پاسخ فتوسنتز با استناد `[۱]` و منبع صفحهٔ ۱۲؛ سؤال بیرون از کتاب `notFound:true` + پیشنهاد؛ پذیرش صریح خارج از کتاب پاسخ برچسب‌دار؛ خارج بدون پیشنهاد ۴۰۹ |
| زنده API: جدایی چت عمومی/مدرسه و مالکیت | **PASS** — هر لیست فقط context خودش؛ دسترسی کاربر دیگر/ادمین به thread مدرسه ۴۰۴؛ دسترسی به چت عمومی دیگری ۴۰۴؛ ادمین‌شدن دانش‌آموز روی admin ۴۰۳ |
| زنده API: کوییز، شواهد، تسلط، FSRS | **PASS** — ۵ سؤال، شروع ۲۰۰، پاسخ ۱۰۰، ثبت دوباره ۴۰۹؛ پس از ۱ تلاش `insufficient`/confidence 0.3، پس از ۳ تلاش `secure`/confidence 0.75؛ `reps=1` و `nextReviewAt` ثبت |
| زنده API: برنامه، تقویم، تکمیل، replan | **PASS** — ظرفیت ۴۵، برنامه ۹۵/۳۱۵ دقیقه؛ تکمیل کار `done` و بستن امتحان تقویم؛ تکمیل دوباره ۴۰۹؛ replan ۲۰۰، کارهای done حفظ و planned قدیمی `superseded`؛ ردیف‌های DB: done 2، planned 1، superseded 3، دو plan run |
| زنده UI عمومی توکن‌دار با Playwright/Chromium | **PASS** — `/a/school`، کتاب، چت با منابع/پیام not-found/برچسب خارج از کتاب، پنل ادمین School بدون خطای console/HTTP/pageerror؛ کلیک «شروع کوییز» و نمایش «سؤال ۱ از ۵» با گزینه‌ها |
| سلامت سرویس زنده | **PASS** — `GET http://127.0.0.1:3001/v1/health` → `{"status":"ok","db":"ok"}`؛ `/a/school` روی Web → ۲۰۰ |

جزئیات کامل شواهد و مسیر فایل‌ها در گزارش تست/راستی‌آزمایی آمده است.

---

## ۶. محدودیت‌ها و ریسک‌های باقی‌مانده

1. **سیاست‌های موقت:** `evidence-v1` و `school-planner-v1` آزمایشی‌اند؛ آستانه‌ها/وزن‌ها نیازمند تصویب مالک هستند.
2. **کاتالوگ رسمی:** هیچ داده رسمی وزارت آموزش‌وپرورش وارد نشده؛ برچسب کتاب باید با منبع رسمی و مجوز محتوا تکمیل شود.
3. **Playwright UI:** UI در مرورگر با JWT کوتاه‌عمر آزمون که پس از ورود OTP از API گرفته شد (و برای تکرار تست‌ها با راز JWT همان محیط آزمون بازتولید شد) در localStorage تست شد؛ E2E خودکار داخل CI برای School هنوز اضافه نشده است.
4. **مقیاس/کارایی:** شمارش و بازیابی کتابخانه در مقیاس بزرگ نیازمند ایندکس/benchmark بیشتر و pagination سمت سرور است؛ جست‌وجوی کتابخانه فعلاً عنوان/نویسنده/موضوع را جست‌وجو می‌کند نه متن درس.
5. **والد/معلم:** School-specific progress sharing و کنترل‌های revocation در UI/API ساخته نشده؛ فقط مرز حریم خصوصی چت خصوصی تضمین و راستی‌آزمایی شده است.
6. **استخدام AI/هزینه:** تولید کوییز و پاسخ مدرسه از LiteLLM/مدل موجود استفاده می‌کند؛ سهمیه/بودجه و کیفیت علمی در مقیاس نیازمند eval و تصمیم هزینهٔ مالک است.
7. **عملیات:** GitHub Actions واقعی/Deploy تولیدی/بکاپ-ریستور کامل انجام نشده؛ این تحویل محلی و زنده روی سندباکس است.
8. **ادغام صریح چت:** انتقال تاریخچه بین چت عمومی و مدرسه به‌صورت قابلیت محصولی پیاده نشده و طبق تصمیم، فقط با اقدام/اجازهٔ صریح کاربر در آینده باید باشد.
9. **CI دستور PG16:** تست‌های PG16 در اجرای اخیر روی DB تازه سبز شدند، اما تغییر `--no-file-parallelism` در Workflow فقط محلی/در فایل است و GitHub Actions واقعی اجرا نشده است.
10. **عدم Commit/Push:** همه‌چیز در working tree است؛ برای تحویل نهایی نیازمند مجوز صریح مالک است.

---

## ۷. تصمیمات باز مالک (نیازمند تأیید صریح)

| شناسه | تصمیم/اقدام | وضعیت |
|---|---|---|
| OD-01 | منبع رسمی کاتالوگ curriculum ایران، مالکیت داده، نسخه‌بندی و چرخهٔ به‌روزرسانی | `BLOCKED_OWNER_DECISION` |
| OD-02 | تأیید/کالیبراسیون سیاست `evidence-v1`: آستانه‌ها، وزن شواهد، confidence | `BLOCKED_OWNER_DECISION` |
| OD-03 | تأیید/کالیبراسیون `school-planner-v1`: وزن‌ها، ظرفیت پیش‌فرض، قواعد استثنا | `BLOCKED_OWNER_DECISION` |
| OD-04 | نقش‌های تخصصی در برابر مجوزهای دقیق روی نقش‌های موجود | `BLOCKED_OWNER_DECISION` |
| OD-05 | Retention/consent و سیاست حذف داده‌های آموزشی/شواهد | `BLOCKED_OWNER_DECISION` |
| OD-06 | سیاست قیمت‌گذاری/هزینهٔ مدل و سهمیه‌های AI مدرسه | `BLOCKED_OWNER_DECISION` |
| OD-07 | فعال‌سازی پرداخت واقعی، SMS/Email واقعی، object storage، OCR/rerank، canary/rollout تولیدی | `BLOCKED_OWNER_DECISION` |

موارد خارج از مجوز فعلی: هیچ‌یک فعال نشده‌اند.

---

## ۸. اقدامات بعدی دقیق

1. **مالک:** تصمیم‌های OD-01 تا OD-07 را ثبت/تأیید کند؛ به‌ویژه کالیبراسیون mastery/planner و منبع کاتالوگ رسمی.
2. **توسعه:** پس از تأیید سیاست‌ها، نسخهٔ `evidence-v2`/`school-planner-v2` با migrationهای افزایشی و تست‌های eval/A-B اضافه شود؛ اسناد قبلی حفظ شوند.
3. **توسعه:** انتقال صریح و قابل‌حذف بین چت عمومی/مدرسه (با تأیید کاربر و audit) به‌عنوان WP جداگانه طراحی و پیاده شود.
4. **توسعه/محصول:** نمای پیشرفت School برای والد/معلم با reuse رابطه‌های موجود family/teacher، دامنهٔ هدف‌مند، رضایت و revocation + audit طراحی شود.
5. **کیفیت:** E2E پایدار Playwright/CI برای onboarding، کتابخانه، کوییز، برنامه/تقویم، چت و پنل ادمین اضافه شود؛ تست UI grade 1–9/10–12 و روش تدریس تکمیل گردد.
6. **AI/ارزیابی:** eval علمی و ایمنی برای کتاب‌های واقعی، بررسی هزینه/تأخیر و تست prompt-injection و citation accuracy در مقیاس انجام شود.
7. **عملیات:** پس از مجوز، Pipeline واقعی GitHub Actions، تصویر Docker، backup/restore drill و canary متناسب با Flagها اجرا شود.
8. **Git:** پس از بازبینی مالک و صدور مجوز صریح، تغییرات در Commitهای منطقی جدا شوند؛ تا آن زمان هیچ Commit/Push انجام نشود.

---

## ۹. فهرست فایل‌های تغییرکرده/جدید (خلاصه)

فهرست کامل و شمارش خطوط در سند registry/manifest آمده است. جمع تغییرات tracked: ۲۰ فایل؛ فایل‌های جدید اصلی: ۱۴ فایل کد/مایگریشن/سند + شواهد تصویری/متنی و فایل‌های نمونهٔ محیطی. هیچ فایل تاریخی حذف یا بازنویسی نشد؛ اسناد قدیمی `docs/` دست‌نخورده‌اند و فقط اسناد نسخه‌دار جدید اضافه شده‌اند.

**وضعیت نهایی:** تحویل آزمایشی/زندهٔ School انجام شد؛ تصمیم‌گیری دربارهٔ سیاست‌ها و مجوز Commit/Push/Production با مالک است.
