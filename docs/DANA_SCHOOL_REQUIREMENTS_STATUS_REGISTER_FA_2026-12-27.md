# دفتر وضعیت الزامات و ردیابی مدرسهٔ دانا

- **تاریخ:** 2026-12-27
- **مبنا:** الزامات بازیابی‌شده از handoff، تصمیمات مالک در `DECISION_REGISTER_FA.md` و محدودیت‌های پیام تحویل
- **روش شمارش:** هر ردیف یک الزام قابل‌ردیابی است؛ وضعیت‌ها انحصاری‌اند و جمع آن‌ها ۴۷ می‌شود.
- **تعریف وضعیت‌ها:**
  - `PLANNED`: در Roadmap حفظ شده و در این مرحله پیاده نشده است.
  - `IN_PROGRESS`: هیچ موردی در پایان این تحویل باز نمانده است.
  - `IMPLEMENTED`: کد/قرارداد نوشته و typecheck/build شده، ولی تست اختصاصی یا اجرای زندهٔ مستقیم برای آن ثبت نشده است.
  - `TESTED`: تست خودکار/typecheck/build یا تست واحد مستقیماً آن را پوشش داده، ولی اجرای زندهٔ کامل انجام نشده است.
  - `LIVE_VERIFIED`: علاوه بر کد/تست، روی سرویس زندهٔ محلی/عمومی با درخواست یا مرورگر واقعی راستی‌آزمایی شده است.
  - `BLOCKED_OWNER_DECISION`: نیازمند تصمیم/مجوز صریح مالک است و بدون آن فعال/قطعی نشده است.

## خلاصهٔ شمارش

| وضعیت | تعداد |
|---|---:|
| `PLANNED` | ۷ |
| `IN_PROGRESS` | ۰ |
| `IMPLEMENTED` | ۱ |
| `TESTED` | ۸ |
| `LIVE_VERIFIED` | ۲۴ |
| `BLOCKED_OWNER_DECISION` | ۷ |
| **جمع** | **۴۷** |

## دفتر الزامات

| شناسه | الزام | وضعیت | شواهد/یادداشت |
|---|---|---|---|
| R-01 | مدرسه بخش درجه‌اول داخل ناوبری و داشبورد فعلی دانا باشد؛ سامانه/ایجنت موازی ساخته نشود. | `LIVE_VERIFIED` | لینک «مدرسه من» در `nav.ts`/`Shell.tsx`؛ `/a/school` زنده ۲۰۰؛ Playwright لینک ناوبری و داشبورد را دید؛ reuse جداول chat/quiz/FSRS/audit. |
| R-02 | UI فارسی-first و RTL برای مدرسه و پنل ادمین. | `LIVE_VERIFIED` | Playwright روی URL عمومی: محتوای فارسی `/a/school`، کتاب، چت و `/admin?tab=school`؛ صفر خطای console/pageerror/HTTP. |
| R-03 | استان/شهر یک‌بار در onboarding و ذخیره در پروفایل، قابل ویرایش بعدی. | `LIVE_VERIFIED` | `PATCH /v1/school/profile` تهران/کرج را ذخیره کرد؛ GET/داشبورد/Playwright همان را نمایش داد؛ ویرایش پایه ۱۰→۸ نیز ذخیره شد. |
| R-04 | نام مدرسه متن آزاد باشد، نه انتخاب اجباری از فهرست. | `LIVE_VERIFIED` | پذیرش «دبیرستان نمونه» در API و نمایش آن در UI؛ فیلد متنی در `AcademicProfileForm`. |
| R-05 | دوره/پایه سازگار با نظام ایران (۱–۶ ابتدایی، ۷–۹ متوسطه اول، ۱۰–۱۲ متوسطه دوم) و اعتبارسنجی سرور. | `LIVE_VERIFIED` | PATCH با پایه ۱۰ و دورهٔ ناسازگار ۴۲۲؛ PATCH معتبر ۲۰۰؛ تست واحد نگاشت پایه/دوره؛ UI خودکار دوره را تنظیم می‌کند. |
| R-06 | پایه‌های ۱–۹ سؤال/فیلد شاخه و رشته اضافه نداشته باشند و شاخه/رشتهٔ قبلی در current projection پاک شود. | `TESTED` | تست واحد `AcademicProfileSchema`؛ تغییر زنده به پایه ۸ شاخه/رشته را `null` کرد. ورود UI به حالت ویرایش پایهٔ ۸ مستقیماً کلیک‌آزمایی نشد. |
| R-07 | تغییر دوره/پایه/شاخه/رشته/کتاب‌ها تاریخچهٔ یادگیری را حذف نکند. | `LIVE_VERIFIED` | پس از تغییر پایه ۱۰→۸، ۳ شاهد، mastery `secure` و کتاب انتخابی حفظ شد؛ `learner_academic_history` دو ردیف داشت؛ برداشتن کتاب soft (`removed_at`) است. |
| R-08 | کاتالوگ مرجع رسمی curriculum ایران، مالکیت/نسخه‌بندی/به‌روزرسانی آن مشخص شود؛ داده رسمی جعل نشود. | `BLOCKED_OWNER_DECISION` | UI/API برچسب «رسمی» را تأیید کاتالوگ رسمی نمی‌داند؛ هیچ داده رسمی وارد نشد؛ OD-01. |
| R-09 | پنج روش تدریس قابل انتخاب: ساده، کامل/تشریحی، سریع/خلاصه، مثال‌محور، سقراطی. | `LIVE_VERIFIED` | `TEACHING_STYLES` و Zod؛ تغییر زنده simple→example؛ نمایش هر ۵ گزینه در صفحهٔ چت Playwright؛ تست واحد پرامپت سقراطی/ساده. |
| R-10 | پیشنهاد روش تدریس فقط پیشنهاد باشد و بدون پذیرش کاربر روش/هدف/موضوع تغییر نکند. | `TESTED` | تست واحد `suggestTeachingStyle`؛ UI Accept/Dismiss دارد؛ تغییر فقط با `PATCH context` صریح؛ سناریوی پیشنهاد در مرورگر زنده اجرا نشد. |
| R-11 | چت عمومی و مدرسه تاریخچه/context مستقل داشته باشند و زیرساخت AI/RAG مشترک باشد. | `LIVE_VERIFIED` | `chat_threads.context`؛ لیست عمومی فقط «تست زنده Agnes» و لیست مدرسه فقط thread مدرسه را دید؛ thread مدرسه روی LiteLLM/embedding موجود اجرا شد؛ Playwright مسیر `/a/school/chat/[id]` را دید. |
| R-12 | انتقال خودکار تاریخچه بین چت عمومی و مدرسه ممنوع باشد؛ دسترسی متقابل فقط با اقدام/اجازهٔ صریح. | `LIVE_VERIFIED` | endpointهای عمومی `context='general'` و مدرسه `context='school'`؛ user/admin دیگر روی thread مدرسه ۴۰۴؛ thread عمومی دیگر ۴۰۴؛ هیچ مسیر انتقال خودکاری وجود ندارد. |
| R-13 | جریان محصولی «انتقال صریح» سؤال/تاریخچه بین دو محیط با تأیید و audit. | `PLANNED` | در این increment پیاده نشد؛ ثبت‌شده در Roadmap. |
| R-14 | کاتالوگ مشترک و نسخه‌دار کتاب/فصل/درس با CRUD ادمین. | `LIVE_VERIFIED` | API/UI ادمین؛ ساخت کتاب ۲۰۱، فصل/درس، ویرایش، لیست/جزئیات، snapshot نسخه (v1..v3)؛ Playwright پنل School و کتاب را نمایش داد. |
| R-15 | تکه‌بندی و embedding کتاب‌ها در انبار RAG مشترک با محدودهٔ کتاب/ویرایش/فصل/درس. | `LIVE_VERIFIED` | درس ساخته‌شده `chunkCount:1`؛ DB: ۱ تکه با embedding؛ `GET book` `chunkCount:1`؛ بازیابی فقط همان محدوده؛ ساخت کوییز از همان تکه‌ها. |
| R-16 | پاسخ‌های معلم مدرسه فقط از کتاب/درس انتخاب‌شده باشد، منبع قابل‌ردیابی بدهد و در نبود شاهد پاسخ نسازد. | `LIVE_VERIFIED` | پاسخ زندهٔ فتوسنتز با `[۱]` و منبع صفحهٔ ۱۲؛ سؤال پایتخت استرالیا `notFound:true`، `sources:[]` و پاسخ صادقانه؛ تست واحد پرامپت `<book_sources>`. |
| R-17 | قبل از توضیح خارج از کتاب اجازه بگیرد؛ توضیح خارجی برچسب‌دار باشد؛ بدون پیشنهاد تازه ۴۰۹. | `LIVE_VERIFIED` | پاسخ not-found دارای `outsideOffered:true`؛ ارسال `outside:true` پاسخ برچسب «توضیح خارج از کتاب: ...» با `outsideBook:true`؛ ارسال مجدد بدون offer تازه ۴۰۹؛ UI دکمهٔ اجازه و برچسب را نمایش داد. |
| R-18 | حفاظت prompt injection، هویت مدل و پاک‌سازی خروجی/ورودی در معلم مدرسه. | `TESTED` | تست‌های `school.test.ts` برای مرز پرامپت و `safety.test.ts`/`guard.test.ts` در suite ۴۷۵تایی؛ `guardUserInput`، `OutputStreamGuard`، `sanitizeModelOutput` و `aiForbiddenTerms`؛ حملهٔ زندهٔ اختصاصی ثبت نشد. |
| R-19 | چرخهٔ انتشار/بایگانی/بازگردانی با گیت مجوز، عدم انتشار کتاب خالی، عدم ویرایش بایگانی و audit. | `LIVE_VERIFIED` | انتشار بدون درس ۴۰۹؛ بایگانی ۲۰۰؛ PATCH بایگانی ۴۰۹؛ بازگردانی ۲۰۰→draft؛ ۷ ردیف audit (`create` ۲، `chapter.create`، `lesson.create`، `publish`، `archive`، `restore`)؛ reason اجباری ۴۲۲. |
| R-20 | کوییز مدرسه از زیرساخت کوییز موجود استفاده کند و نمره‌دهی عینی باشد. | `LIVE_VERIFIED` | `POST /v1/school/books/:id/quizzes` ۲۰۱ با ۵ سؤال؛ شروع/پاسخ مسیر موجود؛ پاسخ ۱۰۰؛ Playwright «شروع کوییز» → «سؤال ۱ از ۵» با ۴ گزینه. |
| R-21 | تلاش کوییز تکراری/ثبت دوباره idempotent/۴۰۹ باشد و شواهد تکراری نسازد. | `LIVE_VERIFIED` | ثبت دوبارهٔ همان attempt ۴۰۹؛ `recordSchoolQuizEvidence` با `ON CONFLICT DO NOTHING` و unique evidence؛ DB سه شاهد برای سه تلاش موفق. |
| R-22 | تسلط فقط از شواهد عملکرد واقعی (نه اعلام «فهمیدم»/تکمیل کار) ساخته شود. | `LIVE_VERIFIED` | پس از تلاش کوییز، `learning_evidence_events` و `school_mastery` ساخته شد؛ پیام تکمیل برنامه صریحاً می‌گوید شاهد تسلط نیست و فقط FSRS را زمان‌بندی می‌کند؛ تست واحد `masteryStatusFor(0,0)=no_evidence`. |
| R-23 | سیاست آستانه/اعتماد mastery شامل no_evidence/insufficient/weak/developing/secure. | `TESTED` | تست واحد همهٔ transitionها؛ زنده: ۱ شاهد `insufficient` confidence 0.3، ۳ شاهد `secure` confidence 0.75؛ حالت `weak` فقط در تست واحد. سیاست موقت OD-02. |
| R-24 | مرور فاصله‌دار FSRS از عملکرد به‌روزرسانی شود. | `LIVE_VERIFIED` | `learner_lesson_progress` پس از کوییز `reps=1`، `lastScore=100` و `nextReviewAt` سه روز بعد؛ reuse `computeFsrsReview`. |
| R-25 | برنامه‌ریز تطبیقی با سقف سخت روزانه، دلیل هر کار و گزارش شفاف unscheduled. | `LIVE_VERIFIED` | پلن زنده ۹۵/۳۱۵ دقیقه با سقف ۴۵ و reasons؛ تست واحد ظرفیت ۱۵ دقیقه: `plannedMinutes<=15`, `infeasible=true`, `unscheduledCount>0`؛ GET plan بازیابی آخرین run. |
| R-26 | لحاظ‌کردن امتحان، ددلاین، تکلیف، مرور سررسید، درس ضعیف مبتنی بر شواهد و درس جدید. | `TESTED` | زنده: تکلیف، آماده‌سازی امتحان، مرور و FSRS. تست واحد همهٔ انواع از جمله deadline/weak/new را پوشش می‌دهد؛ ضعف بدون شاهد برنامه‌ریزی نمی‌شود. |
| R-27 | کارهای عقب‌مانده به‌جای انباشت، در ظرفیت آینده بازچینش و باقی‌مانده unscheduled گزارش شود. | `TESTED` | تست واحد rescheduled: title فقط یک‌بار، روز اول ≤۳۰ دقیقه، `rescheduled_missed`؛ در live روز missed واقعی شبیه‌سازی نشد. |
| R-28 | تنظیم ظرفیت روزانه، تکمیل کار برنامه، جلوگیری از تکمیل دوباره و بستن تقویم مرتبط. | `LIVE_VERIFIED` | PATCH settings ۴۵؛ تکمیل کار ۲۰۰؛ تکمیل دوباره ۴۰۹؛ تکمیل exam_prep تقویم امتحان را `done` کرد؛ PATCH تقویم تکلیف ۲۰۰. |
| R-29 | بازبرنامه‌ریزی نسخه‌دار، حفظ کارهای done و supersede کارهای planned قدیمی. | `LIVE_VERIFIED` | replan زنده ۲۰۰؛ DB: done=2، planned=1، superseded=3، دو `school_plan_runs`؛ GET plan آخرین run را برمی‌گرداند. |
| R-30 | CRUD/مالکیت تقویم و برنامهٔ مطالعه بر اساس کاربر. | `LIVE_VERIFIED` | ساخت/فهرست تقویم زنده ۲۰۱/۲۰۰؛ PATCH ۲۰۰؛ همهٔ کوئری‌ها `user_id=$1`؛ دسترسی کاربر دیگر در چت/threadها ۴۰۴؛ smoke مستقل برای تقویم کاربر دیگر انجام نشد. |
| R-31 | حاکمیت ادمین School با مجوزهای جدا read/write/publish/archive، دلیل اجباری و audit. | `LIVE_VERIFIED` | چهار مجوز در کاتالوگ/نقش‌ها؛ بدون `X-Admin-Reason` ۴۲۲؛ `POST/PATCH` ادمین با reason؛ audit ۷ ردیف؛ UI پنل School با فیلد reason؛ دانش‌آموز روی admin overview ۴۰۳. |
| R-32 | حفظ `owner` به‌عنوان Super Admin، محدودبودن `admin`، جلوگیری از self-escalation و محافظت از آخرین Super Admin؛ RBAC flags خاموش. | `TESTED` | تست‌های RBAC/PG16: ۲۱/۲۱ سبز روی DB تازه شامل owner-race و کاتالوگ ۳۳ مجوز؛ flags فقط `=== "true"` و در env فعال نشده؛ آزمون نفوذ مستقل انجام نشد. |
| R-33 | چت خصوصی دانش‌آموز برای کاربران دیگر/والد/معلم به‌طور خودکار قابل مشاهده نباشد؛ روابط موجود relationship-based/revocable باقی بمانند. | `LIVE_VERIFIED` | thread مدرسه فقط با `context='school'` و `user_id`; تلاش کاربر دیگر/ادمین روی thread مدرسه و چت عمومی ۴۰۴؛ هیچ مسیر والد/معلم به چت‌های مدرسه اضافه نشد؛ family/teacher موجود دست‌نخورده. |
| R-34 | نمای پیشرفت School والد/معلم با reuse رابطه‌ها/کلاس‌های موجود، هدف‌مند، قابل لغو و auditشده. | `PLANNED` | قابلیت جدید در این increment ساخته نشد؛ نیازمند طراحی UX/رضایت/audit است. |
| R-35 | بازخورد AI از نمره‌دهی رسمی معلم قابل تفکیک باشد. | `IMPLEMENTED` | AI tutor فقط شواهد `objective_performance`/`quiz_attempt` ثبت می‌کند؛ مسیرهای نمره‌دهی معلم موجود تغییر نکردند و AI نمرهٔ رسمی صادر نمی‌کند؛ تست اختصاصی UI/API برای برچسب معلم اضافه نشد. |
| R-36 | پیام‌های فارسی/انگلیسی School و admin tab/nav کامل و بدون کلید گمشده. | `TESTED` | `fa.ts`/`en.ts`؛ تست `messages.test.ts` در ۵۳ تست Web سبز؛ typecheck/build سبز؛ مرورگر فقط locale فارسی را دید. |
| R-37 | پرداخت واقعی، SMS/Email واقعی، object storage واقعی، OCR/rerank و rollout/canary تولیدی بدون مجوز فعال نشود. | `BLOCKED_OWNER_DECISION` | هیچ‌یک فعال نشد؛ محیط با OTP توسعه‌ای/Console/local embedding اجرا شد؛ OD-07. |
| R-38 | سیاست retention/consent و دوره‌های حذف/نگهداشت داده‌های آموزشی. | `BLOCKED_OWNER_DECISION` | تصمیم مالک ثبت نشده؛ حذف مخرب انجام نشد؛ OD-05. |
| R-39 | نقش‌های تخصصی School در برابر مجوزهای دقیق روی نقش‌های موجود. | `BLOCKED_OWNER_DECISION` | رویکرد فعلی: reuse نقش‌های موجود + چهار مجوز School؛ تصمیم نهایی OD-04. |
| R-40 | کالیبراسیون سیاست mastery و آستانه‌های confidence. | `BLOCKED_OWNER_DECISION` | `evidence-v1` موقت؛ OD-02. |
| R-41 | وزن‌ها، ظرفیت پیش‌فرض و قواعد استثنای برنامه‌ریز. | `BLOCKED_OWNER_DECISION` | `school-planner-v1` موقت؛ OD-03. |
| R-42 | شبیه‌ساز/کنکور مجازی با reuse بانک سؤال و موتور آزمون. | `PLANNED` | در Roadmap آینده حفظ شد؛ در این increment پیاده نشد. |
| R-43 | دفترچه یادداشت شخصی مجزا از دفترچه اشتباهات. | `PLANNED` | Roadmap آینده. |
| R-44 | مشاوره تحصیلی/انتخاب رشته مبتنی بر دادهٔ رسمی تاریخ‌دار و AI تصمیم‌یار. | `PLANNED` | Roadmap آینده؛ وابسته به OD-01. |
| R-45 | کتابخانهٔ ویدئوی آموزشی متصل به پایه/درس/فصل و حقوق استفاده. | `PLANNED` | Roadmap آینده. |
| R-46 | تولید ویدئوی آموزشی با AI از منبع تأییدشده، بازبینی انسانی و کنترل هزینه. | `PLANNED` | Roadmap آینده. |
| R-47 | سیاست قیمت‌گذاری/هزینهٔ مدل‌ها و سهمیه‌های اقتصادی. | `BLOCKED_OWNER_DECISION` | در repo تصمیم مصوب موجود نیست؛ هیچ قیمت/سهمیه‌ای تغییر نکرد؛ OD-06. |

## کنترل جمع و ردیابی

- `PLANNED`: R-13، R-34، R-42، R-43، R-44، R-45، R-46 = **۷**
- `IN_PROGRESS`: = **۰**
- `IMPLEMENTED`: R-35 = **۱**
- `TESTED`: R-06، R-10، R-18، R-23، R-26، R-27، R-32، R-36 = **۸**
- `LIVE_VERIFIED`: R-01، R-02، R-03، R-04، R-05، R-07، R-09، R-11، R-12، R-14، R-15، R-16، R-17، R-19، R-20، R-21، R-22، R-24، R-25، R-28، R-29، R-30، R-31، R-33 = **۲۴**
- `BLOCKED_OWNER_DECISION`: R-08، R-37، R-38، R-39، R-40، R-41، R-47 = **۷**
- **جمع: ۴۷**

هیچ ردیفی `CLOSED_VERIFIED` اعلام نشده و تحقق کل محصول/Production Readiness ادعا نمی‌شود.
