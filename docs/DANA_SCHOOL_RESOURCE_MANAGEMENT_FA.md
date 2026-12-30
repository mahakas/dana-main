# مدیریت حرفه‌ای منابع آموزشی مدرسه در دانا — گزارش پیاده‌سازی

این سند پیاده‌سازی دستورکار «مدیریت حرفه‌ای منابع آموزشی مدرسه در DANA» (نسخهٔ ۱.۰) را خلاصه می‌کند: قرارداد بسته، معماری، وضعیت‌ها، مجوزها، runbook و مسیر بازگشت.

## ۱. خلاصهٔ تغییرات

- مهاجرت جدید `db/migrations/0046_school_resource_management.sql` (اجرا شد؛ بازنویسی‌شده مهاجرت‌های قبلی ممنوع است؛ هر تغییر بعدی فقط `0047+`).
- کتابخانه‌های سرور:
  - `apps/api/src/lib/posixPath.ts`: مسیر امن POSIX برای اعضای ZIP.
  - `apps/api/src/lib/schoolPackage.ts`: باز کردن و اعتبارسنجی بستهٔ ZIP، محدودیت‌ها (`ZIP_LIMITS`, `IMAGE_LIMITS`)، ابعاد تصویر از هدر بدون decode، `validateFinalMetadata`، `validateImageBuffer`.
  - `apps/api/src/lib/schoolContent.ts`: تکه‌بندی/embedding درس و snapshot نسخه.
  - `apps/api/src/lib/schoolImportJobs.ts`: ساخت پیش‌نمایش/تفاوت، `finalMetadataFrom`، پردازش کار ایمپورت در worker (غیرفعال‌سازی staging، بایگانی نسخهٔ قبلی، فعال‌سازی اتمیک).
  - `apps/api/src/lib/schoolRetrieval.ts`: بازیابی RAG با FTS + vector و بارگذاری تصاویر درس‌های بازیابی‌شده.
- مسیرهای جدید API:
  - `apps/api/src/modules/schoolResources.ts` (ثبت‌شده در `app.ts`): ایمپورت/صف، دارایی‌های تصویری، فعال/غیرفعال سه‌سطحی، خروجی ZIP، مقایسه/بازگردانی/محافظت/نگه‌داری نسخه، QA ادمین، آمار مصرف.
  - `apps/api/src/modules/schoolAdmin.ts`: فیلترهای لیست، `isActive`، تصاویر و حجم/محافظت نسخه‌ها، آمار ذخیره‌سازی، هدرهای Deprecation/Sunset روی ایمپورت قدیمی.
  - `apps/api/src/modules/school.ts`: فقط کتاب/فصل/درس فعال و غیر-staging برای دانش‌آموز؛ منابع تصویری در پاسخ چت؛ `GET /v1/school/assets/:id` و `GET /v1/school/books/:id/lessons/:lessonId`.
- وب:
  - بازنویسی `apps/web/features/admin/panels/SchoolPanel.tsx` (ویزارد ایمپورت، فیلترها، دارایی‌ها، نمایشگر درس، نسخه‌ها، QA، خروجی، حجم ذخیره‌سازی).
  - `apps/web/components/school/SchoolImage.tsx` (بارگذاری امن تصویر با احراز هویت و fallback).
  - صفحهٔ کتاب دانش‌آموز: نمایش درس با محتوا و تصاویر؛ صفحهٔ چت: منابع تصویری زیر پاسخ.
  - کلیدهای i18n در `fa.ts` و `en.ts`.
- تست‌ها: `apps/api/src/test/school-package.test.ts` (۱۲ تست) در کنار `school.test.ts` (۱۰) و `school-import.test.ts` (۵) → ۲۷ تست School سبز.

## ۲. قرارداد بستهٔ ZIP (schemaVersion 1)

ساختار بسته:

```
metadata.json      (اجباری؛ schemaVersion=1)
book.md            یا content.json   (یکی از این دو؛ یا انتخاب با contentFile)
images/**          (اختیاری؛ PNG/JPEG/WebP)
```

- ریشهٔ تک‌پوشه‌ای به‌طور خودکار حذف می‌شود.
- نام‌های غیرمجاز (خارج از ریشه، `..`، بک‌اسلش، UTF-8 نامعتبر)، پیوند سمبلیک، نوع‌های اجرایی/HTML/SVG و آرشیوهای تودرتو رد می‌شوند.
- محدودیت‌های ZIP: `maxEntries=1500`، `maxTotalUncompressedBytes=150MB`، `maxSingleEntryBytes=30MB`، `maxCompressionRatio=250`.
- محدودیت‌های تصویر: حداکثر `8MB`، حداکثر بُعد `8000px`، حداکثر `30M` پیکسل؛ ابعاد از هدر خوانده می‌شود، نه decode کامل.
- فیلدهای `metadata.json` (همه در `schoolPackage.ts` اعتبارسنجی می‌شوند): `title`، `gradeLevel` (۱..۱۲)، `educationPeriod` (سازگار با پایه: ۱–۶ ابتدایی، ۷–۹ متوسطهٔ اول، ۱۰–۱۲ متوسطهٔ دوم)، `subject`، `kind` (`official|supplementary|handout|other`)، `studyBranch` (`theoretical|technical_vocational|kar_danesh` یا null)، `studyField`، `edition`، `author`، `publisher`، `sourceLabel`، `sourceUrl` (http/https)، `licenseNote`، `description`.
- `contentFile` فقط وقتی لازم است که بسته چند فایل متنی داشته باشد (`needsContentSelection`).
- سقف حجم ZIP از تنظیم `school_import_max_mb` و سهمیهٔ ذخیره‌سازی از `school_storage_quota_mb` خوانده می‌شود.

## ۳. جریان ایمپورت و وضعیت‌ها

1. `POST /v1/admin/school/imports?targetBookId&contentFile` (multipart، فیلد `file`، هدر `X-Admin-Reason`):
   - ZIP موقت در Storage با کلید `<actorId>/school-imports/<uuid>.<ext>` ذخیره می‌شود.
   - پیش‌نمایش (`preview`) با خلاصه، outline، تصاویر، خطاها، هشدارها و diff ساخته می‌شود.
   - پاسخ `201 { job, duplicate }`؛ برای فایل یکسان پیش از پردازش، همان کار برگردانده می‌شود (`duplicate: true`).
2. `GET /v1/admin/school/imports` و `GET /v1/admin/school/imports/:id`: فهرست/جزئیات کار.
3. `POST .../:id/reparse {contentFile}`: بازخوانی پیش‌نمایش با فایل محتوای انتخابی.
4. `POST .../:id/approve {targetMode, bookId?, contentFile?, reason, metadata?}`:
   - نیازمند هر دو مجوز `school.write` و `school.publish`؛ `reason` حداقل ۵ نویسه.
   - در `targetMode=new_book` کتاب پیش‌نویس جدید ساخته/به‌روزرسانی می‌شود؛ در `replace` کتاب مقصد (غیربایگانی) هدف است.
   - کار به صف `contentQueue` می‌رود (`status=queued`) و پردازش در worker انجام می‌شود.
5. `POST .../:id/cancel {reason}`: لغو پیش از تکمیل؛ اگر کار در حال پردازش باشد `cancel_requested=true` ثبت و پاک‌سازی فایل موقت از outbox انجام می‌شود.
6. `POST .../:id/retry {reason}` (نیازمند `school.write` و `school.publish`): فقط برای `failed`/`cancelled` با فایل منبع موجود.
7. `POST .../:id/cleanup`: پاک‌سازی فایل موقت برای `failed`/`cancelled`.

وضعیت‌های کار: `uploaded → validating → preview_ready → awaiting_approval → queued → processing → activating → completed` و شاخه‌های `failed`، `cancelled`، `cleanup_pending`. `cleanup_status`: `none|pending|deleted|failed`.

### جایگزینی اتمیک نسخه

- ردیف‌های staging با `staging_job_id=jobId` نوشته می‌شوند و برای دانش‌آموز دیده نمی‌شوند.
- هنگام فعال‌سازی: ردیف‌های نسخهٔ قبلی با `archived_at=now()` بایگانی، ردیف‌های staging از حالت staging خارج، metadata کتاب به‌روزرسانی و snapshot محافظت‌شده (`source:"publish"`) ثبت می‌شود.
- تا پایان موفق پردازش، نسخهٔ فعال قبلی بدون تغییر می‌ماند؛ در صورت خطا، کاربر کتاب قدیمی را می‌بیند.

### حذف/بایگانی

- حذف پیش‌فرض کتاب/فصل/درس، soft/archive است (`archived_at`)؛ سوابق یادگیری (mastery/progress/evidence) با cascade حذف نمی‌شوند.
- مسیرهای حذف:
  - `DELETE /v1/admin/school/books/:id` (نیازمند `school.archive` و بدنهٔ `{reason}`): کتاب به وضعیت `archived` می‌رود، `archived_at=now()` و `is_active=false` می‌شود. با `POST .../restore` قابل بازگشت است.
  - `DELETE /v1/admin/school/chapters/:id` و `DELETE /v1/admin/school/lessons/:id` (نیازمند `school.write`): `archived_at=now()` و `is_active=false` می‌شوند و از فهرست ادمین، صفحهٔ دانش‌آموز و بازیابی RAG حذف می‌شوند.
  - در پنل ادمین دکمهٔ «حذف» برای کتاب، فصل و درس با پیام تأیید وجود دارد. ردیف‌های حذف‌شده در جزئیات کتاب نمایش داده نمی‌شوند.

## ۴. تصاویر و دارایی‌ها

- جداول: `school_book_assets` (dedupe با یکتا بودن `book_id + sha256`) و `school_lesson_assets` (اتصال چند­به‌چند درس–تصویر).
- کلید Storage تصاویر: `<actorId>/school-assets/<uuid>.<ext>` با MIME تأییدشده (`image/png|jpeg|webp`).
- مسیرهای ادمین:
  - `GET /v1/admin/school/books/:id/lessons/:lessonId/view`: درس + تصاویر متصل.
  - `POST /v1/admin/school/books/:id/lessons/:lessonId/assets?alt&caption&page&originalPath`: افزودن تصویر (multipart `file`).
  - `POST .../lessons/:lessonId/assets/:assetId/replace`: جایگزینی فایل تصویر.
  - `DELETE .../lessons/:lessonId/assets/:assetId`: حذف اتصال (در صورت نبود اتصال دیگر، asset به `removed` و حذف از Storage در outbox).
  - `PATCH /v1/admin/school/assets/:id {alt?, caption?, page?}`: ویرایش متادیتای تصویر.
  - `GET /v1/admin/school/assets/:id/content`: محتوای تصویر برای ادمین.
- مسیر دانش‌آموز: `GET /v1/school/assets/:id?bookId=<id>` فقط برای دارایی‌هایready و در محدودهٔ کتاب در دسترس.
- در چت، `sources` آرایه‌ای از منابع متنی و entries تصویری (`type:"image"`, `assetId`, `contentUrl`) دارد؛ تصاویر فقط از درس‌های بازیابی‌شده همان پاسخ می‌آیند.
- در وب، `SchoolImage` بایت‌ها را با `apiFetchBlob` و احراز هویت می‌گیرد و در صورت خطا پیام «تصویر در دسترس نیست» نشان می‌دهد.

## ۵. فعال/غیرفعال‌سازی سه‌سطحی

- `POST /v1/admin/school/books/:id/availability`، `/chapters/:id/availability`، `/lessons/:id/availability` با بدنهٔ `{isActive, reason}`.
- `POST /v1/admin/school/availability/bulk` با بدنهٔ `{items:[{type:"book"|"chapter"|"lesson", id, isActive}], reason}` (حداکثر ۲۰۰ آیتم، اتمیک در تراکنش).
- کتاب/فصل/درس غیرفعال برای دانش‌آموز و بازیابی RAG (به‌جز QA ادمین) دیده نمی‌شود. کتاب/فصل/درس بایگانی‌شده قابل تغییر وضعیت فعال/غیرفعال نیست.
- فیلترهای لیست ادمین: `status`، `gradeLevel`، `educationPeriod`، `studyBranch`، `active=all|active|inactive`، `subject`، `edition`، `q`.

## ۶. خروجی ZIP

- `GET /v1/admin/school/books/:id/export` (نیازمند `school.read`): خروجی ZIP شامل `metadata.json`، `book.md` و `images/**` برای محتوای فعالِ غیر-staging؛ فایل با `Content-Type: application/zip` و `Content-Disposition` امن برمی‌گردد و در audit ثبت می‌شود.

## ۷. نسخه‌ها: مقایسه، بازگردانی، محافظت، نگه‌داری

- فهرست نسخه‌ها در `GET /v1/admin/school/books/:id`: `version، reason، createdAt، createdByName، protected، source، sizeBytes`.
- `GET .../versions/compare?from&to`: `metadataChanges`، فصل‌های افزوده/حذف‌شده، درس‌های افزوده/حذف‌شده/تغییر‌یافته/بی‌تغییر و تعداد تصاویر افزوده/حذف‌شده.
- `POST .../versions/:version/rollback {reason}` (نیازمند `school.write` و `school.publish`): محتوای snapshot را برمی‌گرداند، تکه‌ها را بازسازی می‌کند و snapshot جدید محافظت‌شده با `source:"rollback"` می‌سازد.
- `POST .../versions/:version/protect {protected, reason}`: محافظت/رفع محافظت نسخه.
- `POST .../versions/retention {keep, reason}`: حذف نسخه‌های غیرمحافظت‌شدهٔ قدیمی‌تر از `keep` نسخهٔ آخر.

## ۸. QA و آمار مصرف

- `POST /v1/admin/school/qa {bookId, chapterId?, lessonId?, question}` (نیازمند `school.read`): بازیابی با `includeInactive` (برای بازبینی پیش از انتشار)، پاسخ آزمایشی از همان مدل معلم، بدون ثبت شاهد/mastery برای هیچ دانش‌آموزی.
- `GET /v1/admin/school/books/:id/usage`: فقط آمار تجمیعی (`evidence_events`، `selected_learners`، `quizzes`، `chat_threads`، `mastered_lessons`، `progress_learners`)؛ متن خصوصی چت برگردانده نمی‌شود.
- `GET /v1/admin/school/overview`: شمارش‌ها (شامل `inactive_books`، `assets_count`، `pending_imports`) و `storage` (حجم واقعی تصاویر و ZIP موقت، سهمیه، درصد، هشدار `nearQuota` در آستانهٔ ۹۰٪، برآورد متن/تکه/نسخه/embedding از اندازهٔ واقعی ستون‌ها).

## ۹. مجوزها

| عملیات | مجوز |
| --- | --- |
| خواندن فهرست/جزئیات/نمایش درس/خروجی/QA/مصرف | `school.read` |
| ایمپورت (بارگذاری، reparse، cancel، cleanup)، ویرایش کتاب/فصل/درس، تصاویر، فعال/غیرفعال | `school.write` |
| تأیید ایمپورت، تلاش مجدد، بازگردانی نسخه (به‌همراه `school.write`) | `school.publish` |
| انتشار/بایگانی کتاب | مجوز انتشار طبق مسیرهای موجود `schoolAdmin` |

همهٔ عملیات نوشتن هدر `X-Admin-Reason` و رکورد audit دارند. `owner` همان Super Admin است.

## ۱۰. Runbook عملیاتی

### اجرای مهاجرت

```bash
bash scripts/migrate.sh
```

مهاجرت `0046_school_resource_management.sql` ایجاد می‌کند: ستون‌های `is_active` برای کتاب/فصل/درس، `page` برای درس، جدول‌های `school_import_jobs`، `school_book_assets`، `school_lesson_assets` و ستون‌های `staging_job_id`، `protected`، `source`.

### پردازش صف

- job ایمپورت تأییدشده در `contentQueue` صف می‌شود و worker آن را پردازش می‌کند. اگر صف در دسترس نباشد، تأیید با خطای ۵۰۳ برمی‌گردد و کار در وضعیت `preview_ready` باقی می‌ماند تا دوباره تأیید شود.
- پاک‌سازی فایل‌های موقت ZIP از طریق outbox حذف Storage (`outboxStorageCleanup`) انجام می‌شود؛ خطای حذف در `cleanup_status` قابل پیگیری است.

### پایش

- `GET /v1/admin/school/overview` برای حجم و سهمیه؛ هشدار `nearQuota` در UI نمایش داده می‌شود.
- `GET /v1/admin/school/imports?status=failed` برای کارهای ناموفق؛ سپس `retry` یا `cleanup`.

### بازگشت مهاجرت (rollback)

- در محیط توسعه/بازبینی، پیش از هر بازگشت، پشتیبان کامل دیتابیس بگیرید:

```bash
docker compose exec -T postgres pg_dump -U dana -d dana -Fc > backup_before_0046_rollback.dump
```

- سپس اشیای اضافه‌شده را حذف کنید (ستون‌های `is_active`، `page`، `staging_job_id`، `protected`، `source` و جدول‌های `school_lesson_assets`، `school_book_assets`، `school_import_jobs`) و ردیف مربوط به `0046` را از جدول مهاجرت‌ها بردارید. چون دادهٔ واقعی کتاب/تصویر ممکن است در جدول‌های جدید باشد، بازگشت فقط با پشتیبان و در پنجرهٔ نگه‌داری انجام شود.

## ۱۱. تست‌ها و وضعیت

- تست‌های بستهٔ ZIP (`school-package.test.ts`، ۱۲ تست): مسیر امن (zip slip)، انواع ممنوعه، محدودیت‌ها، محدودیت تصویر، متادیتا، جریان پیش‌نمایش/تأیید.
- تست‌های School موجود (`school.test.ts`، `school-import.test.ts`) سبز ماندند.
- دستورها:

```bash
pnpm --filter @dana/api typecheck
pnpm --filter @dana/api exec vitest run src/test/school-package.test.ts src/test/school.test.ts src/test/school-import.test.ts
pnpm --filter @dana/api build
pnpm --filter @dana/web typecheck
pnpm --filter @dana/web build
```

## ۱۲. نکات باقی‌مانده

- تست UI واقعی پنل ادمین و صفحهٔ دانش‌آموز با مرورگر انجام نشده است؛ باید یک بستهٔ نمونه از طریق پنل بارگذاری و تأیید شود.
- `settings.ts` کلیدهای `school_import_max_mb` و `school_storage_quota_mb` را در صورت نبود رکورد با مقدار پیش‌فرض برمی‌گرداند.
