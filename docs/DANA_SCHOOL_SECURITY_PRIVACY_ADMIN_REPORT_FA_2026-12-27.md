# گزارش امنیت، حریم خصوصی، حاکمیت ادمین و RBAC — School در دانا

- **تاریخ:** 2026-12-27
- **دامنه:** مسیرهای یادگیرنده و ادمین School، تفکیک چت، مجوزها، audit، حریم خصوصی دانش‌آموز و وضعیت RBAC.
- **اصل:** هیچ ادعای Production Ready، نفوذناپذیری کامل یا `CLOSED_VERIFIED` ثبت نمی‌شود؛ هر یافته با شاهد اجراشده یا محدودیت صریح آمده است.

## ۱. احراز هویت و مالکیت دادهٔ یادگیرنده

- هر ۲۱ مسیر `/v1/school/*` دارای `preHandler: [app.authenticate]` هستند؛ در `school.ts` هویت فقط از `request.user.sub` گرفته می‌شود و پارامتر/بدنهٔ کاربر قابل جعل نیست.
- کوئری‌های thread، messages، calendar، plan items، mastery، quiz scope و learner book همگی شرط `user_id` دارند. کتاب‌ها/فصل/درس مشترک فقط از طریق کتابخانهٔ منتشرشده خوانده می‌شوند.
- جزئیات پیاده‌سازی: `loadOwnedSchoolThread`، `loadOwnedPlanItem` و queryهای مستقل کاربر در `apps/api/src/modules/school.ts`؛ حذف thread/book-select به‌صورت soft (`deleted_at`/`removed_at`) است.
- **راستی‌آزمایی زنده:**
  - کاربر دیگر (حتی با توکن owner) خواندن پیام‌های School thread دانش‌آموز → `404`؛ ارسال پیام در آن thread → `404`؛ لیست threadهای School او خالی بود.
  - همان توکن owner خواندن پیام‌های چت عمومی دانش‌آموز → `404`.
  - دانش‌آموز با فراخوانی `/v1/admin/school/overview` → `403` («شما عضو تیم ادمین نیستید»).
- **محدودیت:** تست نفوذ مستقل/rate-limit اختصاصی School انجام نشد؛ rate-limit چت و OTP موجود حفظ شده است.

## ۲. جدایی چت عمومی و مدرسه

- مایگریشن `chat_threads.context` را با پیش‌فرض `'general'` اضافه کرد؛ چت عمومی فقط `context='general'` و School فقط `context='school'` را می‌بیند (`apps/api/src/modules/chat.ts` و `school.ts`).
- thread مدرسه به `school_book_id` الزامی و به‌اختیار `school_chapter_id`/`school_lesson_id` متصل است؛ ویرایش context فقط با `PATCH /v1/school/threads/:id/context` و مالکیت thread.
- هیچ endpoint یا job انتقال خودکار تاریخچه بین دو محیط وجود ندارد. انتقال صریح محصولی (با رضایت و audit) در Register با وضعیت `PLANNED` است.
- **راستی‌آزمایی زنده:** لیست threadهای عمومی دانش‌آموز فقط «تست زنده Agnes» و لیست School فقط thread مدرسه را برگرداند؛ بازیابی RAG پاسخ مدرسه فقط از تکه‌های کتاب انتخاب‌شده بود و چت عمومی از context School استفاده نکرد.

## ۳. معلم کتاب‌محدود، خارج از کتاب و پرامپت

- `schoolTutor.ts` پرامپت سیستم را با محدودهٔ کتاب/فصل/درس و `book_sources` می‌سازد؛ خروجی مدل با محافظ‌های موجود (`OutputStreamGuard` و ابزارهای guard AI) پردازش می‌شود.
- پاسخ مثبت ادعایی فقط وقتی `[n]` منبع معتبر داشته باشد/منطبق با منابع باشد ارائه می‌شود؛ در نبود شاهد زنده پاسخ صادقانهٔ `notFound:true` با `sources:[]` برگشت.
- خارج از کتاب فقط پس از `outsideOffered:true` و ارسال صریح `outside:true` پاسخ داده می‌شود؛ بدون پیشنهاد تازه `409`. پاسخ با `outsideBook:true` و برچسب «توضیح خارج از کتاب (با اجازهٔ صریح شما)» ذخیره و نمایش داده شد.
- پیشنهاد روش تدریس فقط داده‌ای در پاسخ است؛ تغییر روش از طریق `PATCH context` صریح انجام می‌شود. تست واحد تأیید می‌کند روش انتخابی در system prompt رعایت و پیشنهاد جایگزین بی‌اجازه اعمال نمی‌شود.
- **تست‌شده:** تست‌های `school.test.ts` برای مرز پرامپت، برچسب خارج از کتاب و پنج روش تدریس؛ تست‌های امنیتی/Guard موجود در suite ۴۷۵تایی. **انجام‌نشده:** حملهٔ prompt-injection زندهٔ اختصاصی روی School فقط با تست تخصصی ثبت نشد.

## ۴. حاکمیت ادمین School

- تمام ۱۲ مسیر `/v1/admin/school/*` ترکیبی از `app.authenticate` و `app.requireAdmin(<permission>)` دارند:
  - خواندن overview/book/detail: `school.read`
  - create/update book/chapter/lesson: `school.write`
  - publish: `school.publish`
  - archive/restore: `school.archive`
- **الزام دلیل:** همهٔ نوشتن‌ها هدر `X-Admin-Reason` را از طریق helper اعتبارسنجی می‌کنند؛ بدون دلیل در آزمون زنده `422` برگشت. web با `encodeHeaderValue` هدر را ارسال می‌کند.
- **Audit:** هر mutation با actor، action، target، reason و metadata در جدول موجود `audit_logs` ثبت می‌شود. پس از سناریوی زنده، ۴ نوع action و ۷ ردیف `school.%` مشاهده شد: `create` ۲، `chapter.create` ۱، `lesson.create` ۱، `publish` ۱، `archive` ۱، `restore` ۱.
- **نسخه‌برداری:** create/update/publish/archive/restore snapshot در `school_book_versions` می‌سازند؛ UI نسخه‌ها (v1..v3) را نمایش داد. انتشار کتاب بدون درس `409`؛ ویرایش کتاب بایگانی‌شده `409`؛ restore وضعیت را `draft` کرد.
- **داده/آمار:** پنل ادمین `SchoolPanel` صفحه‌بندی/فیلتر/جست‌وجو، فرم کتاب/فصل/درس، دلیل نوشتن، آمار کتاب/انتشار/پیش‌نویس/تکه/درس/یادگیرنده را دارد. جست‌وجوی کتابخانه فقط عنوان/نویسنده/موضوع است، نه متن درس.

## ۵. نقش‌ها، Super Admin و RBAC

- کاتالوگ مجوز ادمین از ۲۹ به **۳۳** مجوز رسید: `school.read`، `school.write`، `school.publish`، `school.archive`.
- نگاشت نقش‌ها (تأییدشده با تست واقعی PG16):
  - `owner`: ۳۳ (Super Admin)
  - `admin`: ۳۱ (همهٔ غیر `admins.read/write` شامل چهار School جدید)
  - `support`: ۶، `finance`: ۸، `content`: ۹ (۵ + ۴ School)، `moderator`: ۳، `analyst`: ۸ (۷ + `school.read`).
- `admins.read/write` فقط `owner` است؛ هیچ مسیر self-escalation وجود ندارد و محافظت از آخرین Super Admin با تست‌های هم‌زمانی واقعی PostgreSQL 16 (`owner-race.pg.test.ts`، ۸ تست) سبز شد.
- **وضعیت RBAC enforcement:** `RBAC_DB_CATALOG_ENABLED` و `RBAC_SHADOW_MODE` در فایل `.env` و محیط پروسهٔ API در زمان بررسی **حاضر نبودند** (`present=False`)؛ کد فقط با `=== "true"` آن‌ها را فعال می‌کند و پیش‌فرض هر دو `false` است. هیچ Flag یا جدول catalog/shadow فعال‌سازی نشد؛ نیاز به تصمیم کتبی مالک برای فعال‌سازی باقی است.
- **محدودیت:** نقش‌های تخصصی School (مثلاً teacher/editor جدا) ساخته نشد؛ رویکرد فعلی reuse نقش‌های موجود است و تصمیم نهایی `BLOCKED_OWNER_DECISION` (OD-04) است.

## ۶. حریم خصوصی، والد/معلم و دادهٔ تحصیلی

- پروفایل تحصیلی (استان، شهر، نام مدرسه آزاد، دوره، پایه، شاخه، رشته، روش تدریس) روی `users` نگه داشته می‌شود؛ تغییرات با trigger افزایشی در `learner_academic_history` ثبت می‌شوند (زنده: ۲ ردیف پس از تغییر پایه ۱۰ به ۸) و حذف تاریخچه یا learning data انجام نشد.
- انتخاب/برداشتن کتاب soft است؛ هیچ حذف فیزیکی کتاب/آزمون/شاهد در جریان عادی وجود ندارد.
- **والد/معلم:** مسیرهای موجود family/teacher دست‌نخورده ماندند و **هیچ دسترسی جدیدی به چت خصوصی School اضافه نشد**. قابلیت نمای پیشرفت School برای والد/معلم relationship-based/revocable هنوز پیاده نشده (`PLANNED`، R-34).
- **کاتالوگ رسمی:** برچسب `isOfficial` تصمیم ادمین است و UI/API تصریح می‌کند تأییدکنندهٔ کاتالوگ رسمی آموزش‌وپرورش نیست؛ هیچ دادهٔ رسمی جعل نشد (OD-01).
- **بازخورد AI در برابر نمرهٔ معلم:** AI فقط شواهد `quiz_attempt`/`objective_performance` ثبت می‌کند و نمرهٔ رسمی صادر نمی‌کند؛ مسیر نمره‌دهی معلم موجود تغییر نکرد. تست UI/API اختصاصی برای برچسب «نمرهٔ معلم» ثبت نشد.

## ۷. عملیات، رازها و محدودیت‌های فعال‌سازی

- پرداخت واقعی، SMS/Email واقعی، object storage واقعی، OCR/rerank، canary/rollout تولیدی و retention policy جدید فعال نشد؛ محیط زنده با `NODE_ENV=development`، OTP Console، embedding محلی و LiteLLM موجود اجرا شد.
- در اسکن `docs/evidence/2026-12-27-school/` و گزارش‌های School هیچ الگوی JWT، API key، `ibp_...`، `sk-...`، `PRIVATE KEY` یا `DATABASE_URL` یافت نشد. `.env` و `.env.local` در `.gitignore` می‌مانند و پاک‌سازی/Commit نشدند.
- توکن‌های آزمون زنده پس از ورود اولیهٔ OTP با راز JWT همان محیط آزمون برای دو کاربر آزمایشی موجود ساخته شدند (به‌دلیل اتمام سهمیهٔ OTP IP هنگام ساخت کاربر دوم، `429`). این توکن‌ها فقط در `/data/tmp/opencode/` با مجوز `600` نگه داشته شدند و وارد مخزن/گزارش نشدند.
- **تصمیم‌های باز:** سیاست retention/consent (OD-05)، قیمت/هزینهٔ مدل و سهمیهٔ AI (OD-06)، فعال‌سازی سرویس‌های واقعی/rollout (OD-07)، کالیبراسیون mastery/planner (OD-02/03).

## ۸. ریسک‌ها و اقدام‌های باقی‌مانده

1. تست نفوذ/DAST مستقل و بازبینی امنیتی بیرونی انجام نشد.
2. E2E مرورگر با JWT آزمون تزریق‌شده اجرا شد؛ برای CI نیاز به آزمون پایدار OTP/جلسه دارد.
3. سیاست‌های mastery/planner موقت‌اند و ممکن است با دادهٔ واقعی نیاز به کالیبراسیون و version جدید داشته باشند.
4. نمای والد/معلم و انتقال صریح تاریخچه پیاده نشده‌اند؛ نباید به‌عنوان قابلیت موجود معرفی شوند.
5. تا مجوز صریح مالک، هیچ Commit/Push، فعال‌سازی سرویس واقعی یا تغییر retention انجام نشود.
