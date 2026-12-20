# ایمپورت محتوای آرشیو امتحانات رسمی

این سند قالب فایل‌های ایمپورت و گردش کار پیش‌نمایش/تأیید را توضیح می‌دهد.
پیاده‌سازی: `apps/api/src/lib/examImport.ts` (اعتبارسنجی zod و تبدیل Markdown)،
`apps/api/src/lib/contentImport.ts` (پیش‌نمایش و اعمال در کارگر)،
`apps/api/src/modules/adminContent.ts` (مسیرهای ادمین).

## گردش کار

1. ادمین با مجوز `content.write` فایل JSON یا Markdown را در `/admin/content`
   بارگذاری می‌کند: `POST /v1/admin/content/exams/import/preview` (multipart با
   فیلد `file` یا بدنهٔ JSON؛ پارامتر `format=json|markdown` اختیاری است و در
   نبودش از پسوند فایل تشخیص داده می‌شود). هدر `X-Admin-Reason` و در صورت
   تمایل `Idempotency-Key` همراه می‌شود.
2. فایل با zod اعتبارسنجی می‌شود و **بدون هیچ تغییری در دادهٔ امتحانات** یک
   پیش‌نمایش برمی‌گردد: `summary` (ایجاد/به‌روزرسانی/خطا/مجموع سؤال‌ها)،
   `create`، `update` (با فهرست `changes`) و `errors` (مسیر + پیام). خطاهای
   محتوایی به‌صورت `errors` در پیش‌نمایش می‌آیند، نه 500.
3. اگر `errors` خالی باشد، ادمین با `POST /v1/admin/content/exams/import/{jobId}/confirm`
   کار را تأیید می‌کند. کار در وضعیت `queued` قرار می‌گیرد و در صف BullMQ
   (`dana-content`) به کارگر سپرده می‌شود. اگر صف در دسترس نباشد، وضعیت به
   `preview` برمی‌گردد و پاسخ 503 با کد `queue-unavailable` است.
4. کارگر (`apps/api/src/worker.ts`) هر امتحان را در یک تراکنش اعمال می‌کند:
   پیش از تغییر، نسخهٔ فعلی در `official_exam_versions` snapshot می‌شود، نسخه
   یک واحد بالا می‌رود و سؤال‌ها جای‌گزین می‌شوند. گزارش کامل در
   `content_import_jobs.report` ذخیره و از
   `GET /v1/admin/content/exams/import/{jobId}/report` قابل دانلود است.
5. در صورت گیرکردن صف، ادمین با `POST /v1/admin/content/exams/import/{jobId}/process`
   می‌تواند کار تأییدشده را مستقیم اعمال کند (با audit).

سقف حجم فایل از تنظیم ادمین `content_import_max_mb` (۱ تا ۱۰ مگابایت) و
فعال‌بودن نمایش پیشرفت از `content_import_progress_enabled` می‌آید؛ وضعیت
عمومی از `GET /v1/meta/exam-archive` خوانده می‌شود. فایل باید متن UTF-8 بدون
بایت صفر باشد.

## قالب JSON

بدنه می‌تواند یک شیء `{ "exams": [...] }`، یک آرایه از امتحان‌ها، یا یک شیء
تک‌امتحان باشد. فیلدهای هر امتحان:

| فیلد | نوع | الزام | توضیح |
|---|---|---|---|
| `slug` | string | بله | ۳ تا ۸۰ نویسه `a-z0-9-`، یکتا در فایل |
| `nameFa` | string | بله | ۲ تا ۲۰۰ نویسه |
| `nameEn` | string \| null | خیر | حداکثر ۲۰۰ نویسه |
| `country` | string \| null | خیر | حداکثر ۸۰ نویسه |
| `grade` | string \| null | خیر | حداکثر ۸۰ نویسه |
| `examType` | string \| null | خیر | حداکثر ۸۰ نویسه |
| `description` | string \| null | خیر | حداکثر ۵۰۰۰ نویسه |
| `instructions` | string \| null | خیر | حداکثر ۵۰۰۰ نویسه |
| `durationMinutes` | integer | خیر (پیش‌فرض ۶۰) | ۵ تا ۶۰۰ |
| `topics` | string[] | خیر | هر موضوع ۱ تا ۱۲۰ نویسه، حداکثر ۵۰ |
| `isActive` | boolean | خیر (پیش‌فرض true) | انتشار در کاتالوگ |
| `questions` | array | بله | ۱ تا ۲۰۰۰ سؤال |

فیلدهای هر سؤال:

| فیلد | نوع | الزام | توضیح |
|---|---|---|---|
| `prompt` | string | بله | ۵ تا ۵۰۰۰ نویسه |
| `options` | string[] | بله | ۲ تا ۶ گزینه، هر کدام ۱ تا ۱۰۰۰ نویسه |
| `answer` | integer | بله | شمارهٔ گزینهٔ صحیح، صفرپایه و کمتر از تعداد گزینه‌ها |
| `explanation` | string \| null | خیر | حداکثر ۵۰۰۰ نویسه |
| `difficulty` | integer | خیر (پیش‌فرض ۲) | ۱ تا ۵ |
| `year` | integer \| null | خیر | ۱۳۰۰ تا ۲۲۰۰ |
| `orderIdx` | integer | خیر | ترتیب نمایش (۰ تا ۱۰۰۰۰۰) |
| `subjectId` | uuid \| null | خیر | اتصال اختیاری به موضوع درسی |

نمونهٔ حداقلی:

```json
{
  "exams": [
    {
      "slug": "ir-sample-math-1404",
      "nameFa": "آزمون نمونهٔ ریاضی ۱۴۰۴",
      "country": "ایران",
      "grade": "دوازدهم",
      "examType": "نهایی",
      "durationMinutes": 45,
      "topics": ["مشتق", "حد"],
      "questions": [
        {
          "prompt": "مشتق تابع f(x)=x^2 در x=3 چند است؟",
          "options": ["3", "6", "9", "12"],
          "answer": 1,
          "explanation": "f'(x)=2x پس f'(3)=6.",
          "difficulty": 1,
          "year": 1404
        }
      ]
    }
  ]
}
```

## قالب Markdown

هر امتحان با خط `# نام امتحان` شروع می‌شود. خطوط سرصفحه به شکل `کلید: مقدار`
هستند: `slug`، `country`، `grade`، `exam-type`، `duration`، `topics` (با
ویرگول/ویرگول فارسی جدا)، `description`، `instructions`، `name-en` و `active`.
هر سؤال با `## سؤال` شروع می‌شود؛ متن سؤال خطوط بعدی تا اولین گزینه است،
گزینه‌ها با `- ` می‌آیند و پس از آن‌ها کلیدهای `answer` (حرف A-F یا شمارهٔ
صفرپایه)، `explanation`، `difficulty`، `year` و `order` مجازند.

```md
# آزمون نمونهٔ ریاضی ۱۴۰۴
slug: ir-sample-math-1404
country: ایران
grade: دوازدهم
exam-type: نهایی
duration: 45
topics: مشتق، حد

## سؤال
مشتق تابع f(x)=x^2 در x=3 چند است؟
- 3
- 6
- 9
- 12
answer: B
explanation: f'(x)=2x پس f'(3)=6.
difficulty: 1
year: 1404
```

## قواعد نسخه و آرشیو

- هر ویرایش تک‌صفحه‌ای (`PATCH /v1/admin/content/exams/{id}`) یا ایمپورت
  موفق، نسخهٔ قبلی را در `official_exam_versions` نگه می‌دارد و `version` را
  افزایش می‌دهد. بازگردانی نسخه (`POST .../versions/{version}/restore`) همان
  محتوا را به‌عنوان یک نسخهٔ جدید ثبت می‌کند و تاریخچه حفظ می‌شود.
- حذف امتحان **آرشیوی (soft delete)** است: درخواست با
  `POST .../archive-request` ثبت می‌شود و ادمین دیگری (چهار چشم؛ فقط نقش
  `owner` می‌تواند درخواست خودش را تأیید کند) با `decide` تأیید/رد می‌کند.
  امتحان آرشیوی از کاتالوگ عمومی حذف می‌شود ولی سؤال‌ها و آزمون‌های قبلی
  کاربران حفظ می‌شوند. بازگردانی با `POST .../restore` انجام می‌شود.
- همهٔ نوشتن‌ها هدر `X-Admin-Reason` (حداقل ۵ نویسه) می‌خواهند و در `audit_log`
  با نقش و دلیل ثبت می‌شوند. مجوزها: `content.read`، `content.write`،
  `content.publish`، `content.archive` (نقش `content` همه را دارد؛ `analyst`
  فقط خواندن؛ `owner`/`admin` همه به‌جز مدیریت ادمین‌ها).
