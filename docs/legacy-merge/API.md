# API دانا (API Reference)

- **Base URL (توسعه):** `http://localhost:4000/api/v1` — در وب از طریق پروکسی هم‌مبدأ `/api/v1` قابل فراخوانی است.
- **سلامت:** `GET /health` و `GET /api/v1/health` → `{ ok, db, ai: { offline, chat, embed, tts }, version, time }` (کد ۲۰۰ یا ۵۰۳).
- **مشخصهٔ ماشین‌خوان:** [`docs/openapi.yaml`](openapi.yaml) (OpenAPI 3.0) — خلاصه‌ای از قرارداد اصلی؛ مرجع نهایی، خود مسیرهای Fastify هستند.
- **قالب داده:** JSON (به‌جز آپلود `multipart/form-data`، خروجی `text/event-stream` در چت، و دانلود صوت/متن).

## ۱. قواعد عمومی

### احراز هویت
- `Authorization: Bearer <accessToken>` یا کوکی HttpOnly `dana_at` (۱۵ دقیقه).
- Refresh با کوکی HttpOnly `dana_rt` (مسیر `/api/v1/auth`) یا فیلد `refreshToken` در بدنهٔ `POST /auth/refresh`. توکن‌های ورود/refresh در بدنه هم برمی‌گردند.
- نشست با Access Token معتبر و کاربر غیرمسدود/حذف‌نشده شناسایی می‌شود. در صورت استفادهٔ مجدد از Refresh Token باطل‌شده، همهٔ نشست‌های زنجیره ابطال می‌شوند.

### خطاها (RFC 7807)
همهٔ خطاها `Content-Type: application/problem+json` دارند:

```json
{
  "type": "dana:validation",
  "title": "اطلاعات ورودی نامعتبر است",
  "status": 422,
  "detail": "موارد مشخص‌شده را اصلاح کنید.",
  "instance": "/api/v1/auth/request-otp",
  "errors": { "phone": ["شماره موبایل معتبر نیست"] }
}
```

| نوع (`type`) | کد | معنا |
| --- | --- | --- |
| `dana:validation` | 422 | خطای Zod؛ جزئیات در `errors` (کلید → آرایهٔ پیام‌ها) |
| `dana:bad-request` | 400 | درخواست نامعتبر یا قاعدهٔ دامنه (مثلاً کد OTP اشتباه) |
| `dana:unauthorized` | 401 | نبود/انقضای توکن یا نشست نامعتبر |
| `dana:forbidden` | 403 | نداشتن نقش/مجوز یا حساب مسدود |
| `dana:not-found` | 404 | منبع پیدا نشد (یا متعلق به کاربر نیست) |
| `dana:conflict` | 409 | تضاد وضعیت (مثلاً سفارش قبلاً پرداخت‌شده) |
| `dana:too-large` | 413 | فایل بزرگ‌تر از سقف مجاز |
| `dana:too-many` | 429 | عبور از محدودیت OTP/سهمیه |
| `dana:feature-off` | 501 | قابلیت غیرفعال یا سرویس خارجی پیکربندی‌نشده |
| `dana:upstream` | 502 | خطای درگاه/سرویس بیرونی |
| `dana:rate-limited` | 429 | محدودیت نرخ عمومی |
| `dana:internal` | 500 | خطای پیش‌بینی‌نشده |

> کدهای دقیق برخی خطاها مثل `401/403/409/429` بسته به هندلر ممکن است متفاوت باشد؛ کلاینت باید `status` و `type` را با هم بررسی کند.

### صفحه‌بندی
پارامترهای `page` (≥۱) و `pageSize` (۱ تا ۱۰۰، پیش‌فرض ۲۰) با `paginationSchema`. پاسخ‌های فهرستی معمولاً `{ items, total?, page, pageSize }` هستند.

### محدودیت نرخ
- عمومی: `RATE_LIMIT_MAX` در `RATE_LIMIT_WINDOW` (پیش‌فرض ۲۴۰ در دقیقه)؛ `/health` معاف است. در `NODE_ENV=test` عملاً غیرفعال (۱۰۰٬۰۰۰).
- OTP: حداکثر ۴ درخواست در ۱۰ دقیقه برای هر شماره؛ حداکثر ۵ تلاش برای هر کد؛ انقضای ۵ دقیقه.

### پرچم‌های قابلیت
مسیرهای دارای `assertFeature` در صورت خاموش بودن پرچم در `runtime_settings.features` پاسخ `501` با `dana:feature-off` می‌دهند.

## ۲. Identity — `/auth/*` و `/me/*`

| متد | مسیر | احراز | توضیح |
| --- | --- | --- | --- |
| POST | `/auth/request-otp` | عمومی | `{ phone }` → `{ sent, provider, delivered, expiresInMinutes, debugCode? }`؛ `debugCode` فقط در غیر production (وقتی `OTP_DEBUG_RETURN=true` یا `SMS_PROVIDER !== 'kavenegar'`) |
| POST | `/auth/verify-otp` | عمومی | `{ phone, code, name? }` → `{ accessToken, refreshToken, user }` + کوکی‌ها |
| POST | `/auth/refresh` | کوکی/بدنه | چرخش Refresh Token → توکن‌های جدید |
| POST | `/auth/logout` | کوکی/بدنه | ابطال نشست فعلی و پاک‌کردن کوکی‌ها |
| GET | `/auth/validate-phone?phone=` | عمومی | `{ valid }` |
| POST | `/auth/check-code-format` | عمومی | `{ code }` → `{ valid }` |
| GET | `/me` | ✔ | پروفایل، نقش، سطح، streak، مصرف و محدودیت‌های پلن |
| PATCH | `/me` | ✔ | `{ name?, gradeLevel?, bio? }` |
| POST | `/me/logout-all` | ✔ | ابطال همهٔ نشست‌ها |
| POST | `/me/consent` | ✔ | `{ kind, version }` ثبت رضایت |
| GET | `/me/consents` | ✔ | فهرست رضایت‌ها |
| DELETE | `/me` | ✔ | حذف نرم حساب (`pending_deletion`) و ابطال نشست‌ها |
| GET | `/me/export` | ✔ | خروجی JSON از داده‌های کاربر |

## ۳. Meta — محتوای عمومی، اعلان‌ها و مصرف

| متد | مسیر | احراز | توضیح |
| --- | --- | --- | --- |
| GET | `/subjects` | عمومی | فهرست ۱۲ درس |
| GET | `/public/landing` | عمومی | `{ stats, plans, features, ai: { online }, payment: { provider, live } }`؛ آمار واقعی شامل `official_exams`, `official_questions`, `subjects`, `learners`, `materials_indexed` |
| GET | `/public/plans` | عمومی | پلن‌های فعال |
| GET | `/public/config` | عمومی | `{ features, aiOnline }` برای UI |
| GET | `/me/usage` | ✔ | مصرف روز/ماه به تفکیک قابلیت و سهمیهٔ باقی‌مانده |
| GET | `/notifications` | ✔ | اعلان‌های کاربر |
| POST | `/notifications/read-all` | ✔ | خواندن همه |
| POST | `/notifications/:id/read` | ✔ | خواندن یکی |

## ۴. Materials — کتابخانه و RAG

| متد | مسیر | احراز | توضیح |
| --- | --- | --- | --- |
| POST | `/materials` | ✔ | `multipart/form-data`: `file` (الزامی)، `title`، `subjectId?`، `gradeLevel?` → `201 { material }`؛ پردازش (استخراج/چانک/embedding) در پس‌زمینهٔ همان فرایند ادامه می‌یابد |
| GET | `/materials` | ✔ | فهرست مواد کاربر با صفحه‌بندی (`page`, `pageSize`) و فیلترهای اختیاری `q` (عنوان)، `status`، `subjectId` |
| GET | `/materials/:id` | ✔ | جزئیات ماده + تعداد چانک‌های ایندکس |
| GET | `/materials/:id/content` | ✔ | متن/بخش‌های استخراج‌شده (حداکثر ۲۰۰ قطعه) برای نمایش منبع |
| PATCH | `/materials/:id` | ✔ | تغییر `title` یا اصلاح دستی `extractedText` (حداقل ۱۰ کاراکتر؛ ایندکس بازسازی می‌شود) |
| POST | `/materials/:id/reindex` | ✔ | ایندکس مجدد (چانک و embedding) |
| DELETE | `/materials/:id` | ✔ | حذف ماده، فایل ذخیره‌شده و چانک‌ها (Cascade) |

## ۵. Chat — معلم هوشمند

| متد | مسیر | احراز | توضیح |
| --- | --- | --- | --- |
| GET | `/chat/threads` | ✔ | فهرست گفتگوها |
| POST | `/chat/threads` | ✔ | `{ title?, mode?, materialIds? }` → `201 { thread }` |
| GET | `/chat/threads/:id` | ✔ | گفتگو + پیام‌ها + ارجاع‌ها |
| PATCH | `/chat/threads/:id` | ✔ | `{ title, pinned? }` |
| DELETE | `/chat/threads/:id` | ✔ | حذف گفتگو |
| POST | `/chat/ask` | ✔ | `{ question, mode?: 'step'\|'socratic', threadId?, materialIds?, attachmentId?, gradeLevel? }` → پاسخ SSE |

### رویدادهای SSE در `/chat/ask`

```text
event: meta      data: {"threadId":"…","userMessageId":"…","mode":"step","offline":true,"model":"offline"}
event: sources   data: {"citations":[{"materialId":"…","materialTitle":"…","page":12,"snippet":"…"}]}
event: delta     data: {"text":"متن بخشی از پاسخ"}
event: done      data: {"messageId":"…","credits":1,"tokensIn":120,"tokensOut":80,"offline":true,"citations":[…]}
event: error     data: {"title":"خطا در تولید پاسخ","detail":"…"}
```

- پاسخ به‌صورت `text/event-stream; charset=utf-8` است؛ حتی در حالت آفلاین استریم تکه‌تکه (هر ۲۴ کاراکتر) انجام می‌شود تا رفتار UI مثل مسیر زنده باشد.
- اگر هدر `Accept: application/json` باشد و AI آفلاین باشد، پاسخ به‌جای SSE به‌صورت JSON (`{ threadId, userMessage, message, credits, offline, citations }`) برمی‌گردد.
- `citations` شامل `materialId`, `materialTitle`, `page`, `snippet` است (در صورت وجود `chunkId`).
- قطع اتصال کلاینت باعث `abort` درخواست upstream می‌شود؛ اگر پاسخی تولید نشده باشد رزرو سهمیه آزاد می‌شود و در غیر این صورت پاسخ ناقصِ تولیدشده ذخیره و تسویه می‌شود.

## ۶. Learning — کوییز، فلش‌کارت، برنامه و امتحان‌ها

### کوییز
| متد | مسیر | توضیح |
| --- | --- | --- |
| POST | `/quizzes/generate` | `{ title?, materialIds[1..5], topic?, questionCount 2..20, difficulty, types[] }` → ساخت و ذخیرهٔ کوییز |
| POST | `/quizzes` | ساخت دستی: `{ title, difficulty?, questions: [{ type, prompt, options?, answer, explanation?, topic?, points? }] }` (۱ تا ۵۰ سؤال) |
| GET | `/quizzes` | فهرست کوییزها |
| GET | `/quizzes/:id` | کوییز + سؤال‌ها (پاسخ/توضیح در Attempt افشا می‌شود) |
| POST | `/quizzes/:id/submit` | `{ answers: [{ questionId, answer }] }` → `{ attempt: { id, score, maxScore, percent, finishedAt }, details[], xpAwarded, perfect }` |
| DELETE | `/quizzes/:id` | حذف کوییز |

### فلش‌کارت (SM-2)
| متد | مسیر | توضیح |
| --- | --- | --- |
| GET | `/flashcards` | فهرست کارت‌ها (فیلتر `due=true` برای سررسیدها) |
| POST | `/flashcards` | `{ front, back, materialId? }` |
| POST | `/flashcards/generate` | `{ materialIds[1..5], count 3..30 }` |
| POST | `/flashcards/:id/review` | `{ rating: 'again'\|'hard'\|'good'\|'easy' }` → `{ card, xpAwarded }` |
| DELETE | `/flashcards/:id` | حذف کارت |

### برنامهٔ امتحان
| متد | مسیر | توضیح |
| --- | --- | --- |
| GET | `/exam-prep` | فهرست برنامه‌ها با تعداد موضوع و دقیقهٔ برنامه‌ریزی‌شده |
| POST | `/exam-prep` | `{ title, examDate, materialId, minutesPerDay 15..480 }` → برنامه با موضوعات |
| GET | `/exam-prep/:id` | برنامه + موضوعات |
| PATCH | `/exam-topics/:id` | `{ mastery?: 0..100, doneMinutes?: 0..2000 }`؛ افزایش زمان انجام‌شده XP و streak می‌دهد |
| DELETE | `/exam-prep/:id` | حذف برنامه |

### آزمون آزمایشی
| متد | مسیر | توضیح |
| --- | --- | --- |
| POST | `/mock-exams` | `{ title, materialIds[1..5], questionCount 2..30, durationMinutes 5..180 }` |
| GET | `/mock-exams` | فهرست آزمون‌های آزمایشی کاربر |
| GET | `/mock-exams/:id` | آزمون + سؤال‌ها |
| POST | `/mock-exams/:id/submit` | `{ answers, autoSubmitted? }` → `{ attempt: { id, score, maxScore, percent, autoSubmitted }, details[], xpAwarded }` |
| GET | `/mock-exams/:id/attempts` | تلاش‌های قبلی |
| DELETE | `/mock-exams/:id` | حذف |

### آرشیو امتحانات
| متد | مسیر | توضیح |
| --- | --- | --- |
| GET | `/official-exams` | فیلتر `country`, `gradeLevel`, `subjectId`, `year`, `examType`, `q` + صفحه‌بندی؛ فقط `published` |
| GET | `/official-exams/:id` | جزئیات امتحان و سؤال‌ها |
| POST | `/official-exams/:id/submit` | `{ answers }` → `{ attempt: { id, score, maxScore, percent }, details[] }` |

### امتحان شفاهی، پادکست، تخته‌سفید
| متد | مسیر | توضیح |
| --- | --- | --- |
| POST | `/oral-exams` | `{ subject, topic, materialIds?[≤5], questionCount 2..8 }` |
| GET | `/oral-exams` | فهرست آزمون‌های شفاهی |
| GET | `/oral-exams/:id` | سؤال‌ها، پاسخ‌ها، نمره و بازخورد |
| POST | `/oral-exams/:id/answer` | `{ questionId: number, answer: string }` → در میانهٔ آزمون `{ oralExam, completed: false }`؛ پس از پاسخ به همهٔ سؤال‌ها ارزیابی با روبریک و `{ oralExam, completed: true }` با نمره/بازخورد |
| POST | `/podcasts` | `{ materialId, title?, minutes 2..15 }` → ساخت متن گفتار و تلاش برای TTS |
| GET | `/podcasts` | فهرست پادکست‌ها |
| GET | `/podcasts/:id` | جزئیات + متن گفتار |
| GET | `/podcasts/:id/audio` | جریان فایل صوتی در صورت وجود `audio_key`؛ در حالت آفلاین/نبود فایل صوتی `404` با پیام «فایل صوتی» |
| DELETE | `/podcasts/:id` | حذف |
| GET | `/whiteboards` | فهرست تخته‌ها |
| GET | `/whiteboards/:id` | تخته + صحنه |
| POST | `/whiteboards` | `{ title?, scene: { width, height, background, elements[] } }` |
| PUT | `/whiteboards/:id` | ذخیرهٔ صحنه/عنوان |
| DELETE | `/whiteboards/:id` | حذف |

## ۷. Gamification و داشبورد

| متد | مسیر | توضیح |
| --- | --- | --- |
| GET | `/dashboard` | دادهٔ واقعی داشبورد: `counts`، `week` (فعالیت هفته)، `streak`، `xp/level`، آخرین مواد و بررسی‌ها |
| GET | `/gamification/summary` | XP، سطح، نشان‌ها، streak، رتبه |
| POST | `/study-sessions` | `{ kind, minutes, ref? }` → ثبت زمان مطالعه، XP و به‌روزرسانی streak؛ پاسخ شامل `loggedMinutes` |
| GET | `/gamification/challenges/today` | چالش امروز (بر اساس پایه) + وضعیت پاسخ |
| POST | `/gamification/challenges/:id/answer` | `{ answer }` → بررسی، XP در صورت صحیح بودن |
| GET | `/gamification/leaderboard` | جدول امتیاز |

## ۸. Billing و پرداخت

| متد | مسیر | احراز | توضیح |
| --- | --- | --- | --- |
| GET | `/billing/plans` | عمومی | پلن‌های فعال |
| GET | `/billing/subscription` | ✔ | اشتراک فعلی و انقضا |
| GET | `/billing/wallet` | ✔ | موجودی (ریال) + تراکنش‌ها |
| POST | `/billing/checkout` | ✔ | `{ planId, couponCode? }` → سفارش و `paymentUrl` (یا فعال‌سازی مستقیم پلن رایگان) |
| POST | `/billing/wallet/topup` | ✔ | `{ amountRial 10_000..500_000_000 }` → سفارش شارژ و `paymentUrl` |
| GET | `/billing/orders` | ✔ | سفارش‌های کاربر |
| GET | `/billing/invoices` | ✔ | فاکتورها |
| POST | `/billing/orders/:id/pay-with-wallet` | ✔ | پرداخت سفارش از کیف پول (تراکنش اتمیک) |
| POST | `/billing/iap/verify` | ✔ | `{ store: 'bazaar'\|'myket', sku, token }`؛ فقط توکن `mock-` در غیر production؛ در غیر این صورت 501 |
| GET | `/payments/callback` | عمومی | کال‌بک درگاه: `orderId`, `Authority`/`authority`, `Status` → verify → `fulfillOrder` → ریدایرکت به `/pay/result` |
| POST | `/payments/mock/complete` | عمومی (غیر production) | `{ authority, outcome: 'paid'\|'canceled' }` → ریدایرکت شبیه‌سازی‌شدهٔ کال‌بک |

> مبالغ در همهٔ پاسخ‌ها **ریال** هستند (`amountRial`, `payable_rial`, `balance_rial`, …). UI آن‌ها را به تومان تبدیل می‌کند.

## ۹. Family و Teacher

| متد | مسیر | توضیح |
| --- | --- | --- |
| POST | `/family/invite` | دانش‌آموز/کاربر کد دعوت والد می‌سازد؛ نقش کاربر به `parent` ارتقا می‌یابد (Audit ثبت می‌شود) |
| POST | `/family/join` | `{ code }` — والد با کد به فرزند متصل می‌شود |
| GET | `/family/children` | فهرست فرزندان متصل با خلاصهٔ وضعیت |
| GET | `/family/children/:id/report` | گزارش فعالیت فرزند (فقط در صورت پیوند فعال) |
| DELETE | `/family/links/:id` | لغو دسترسی والد |
| GET | `/teacher/status` | وضعیت درخواست معلمی |
| POST | `/teacher/apply` | `{ bio }` ثبت درخواست |
| POST | `/teacher/classes` | `{ title, subjectId? }` → کلاس با `joinCode` |
| GET | `/teacher/classes` | کلاس‌های معلم |
| GET | `/teacher/classes/:id` | جزئیات کلاس + دانش‌آموزان + درس‌ها |
| POST | `/teacher/classes/join` | `{ code }` عضویت دانش‌آموز در کلاس |
| GET | `/student/classes` | کلاس‌های دانش‌آموز |
| POST | `/teacher/lessons` | `{ title, kind: 'lesson_plan'\|'worksheet'\|'quiz', topic, materialId?, classId? }` تولید طرح درس |
| GET | `/teacher/lessons` | فهرست طرح درس‌ها |
| GET | `/teacher/lessons/:id` | جزئیات طرح درس |
| DELETE | `/teacher/lessons/:id` | حذف |

## ۱۰. Admin — `/admin/*`

همهٔ مسیرها نیازمند نقش کارکنان با مجوز مشخص هستند (جدول کامل در [`ADMIN_GUIDE.md`](ADMIN_GUIDE.md)). جزئیات پارامترها از طریق UI پنل مدیریت و کد `apps/api/src/modules/admin.ts` قابل مشاهده است.

| متد | مسیر | مجوز | توضیح |
| --- | --- | --- | --- |
| GET | `/admin/overview` | view | آمار کلی (کاربران، درآمد، مواد، گفتگوها، سفارش‌ها، نمودارها) |
| GET | `/admin/users` | users | جست‌وجوی کاربران با فیلتر و صفحه‌بندی |
| PATCH | `/admin/users/:id` | users | تغییر نام/نقش/وضعیت/پایه با ثبت Audit |
| POST | `/admin/users/:id/revoke-sessions` | users | ابطال نشست‌های کاربر |
| GET | `/admin/staff` | staff | فهرست کارکنان |
| POST | `/admin/staff` | staff | افزودن/تغییر نقش کارکنان |
| DELETE | `/admin/staff/:userId` | staff | حذف کارکنان |
| GET | `/admin/settings` | view | تنظیمات runtime + پرچم‌ها |
| PUT | `/admin/settings/:key` | settings | ذخیرهٔ تنظیم + تاریخچه؛ فیلدهای حاوی `key/secret/token/password/merchant` رد می‌شوند (۴۰۰) |
| GET | `/admin/settings-history` | view | تاریخچهٔ تغییر تنظیمات |
| GET | `/admin/plans` | view | همهٔ پلن‌ها |
| POST | `/admin/plans` | plans | ایجاد پلن |
| PATCH | `/admin/plans/:id` | plans | ویرایش پلن (قیمت ریال، محدودیت‌ها، فعال/غیرفعال) |
| GET | `/admin/coupons` | view | فهرست کوپن‌ها |
| POST | `/admin/coupons` | coupons | ایجاد کوپن |
| PATCH | `/admin/coupons/:id` | coupons | ویرایش/غیرفعال‌سازی کوپن |
| GET | `/admin/payments` | finance | سفارش‌ها و پرداخت‌ها |
| GET | `/admin/refunds` | finance | فهرست بازپرداخت‌ها |
| POST | `/admin/refunds` | finance | ثبت درخواست بازپرداخت |
| POST | `/admin/refunds/:id/decide` | finance | تأیید/رد بازپرداخت |
| GET | `/admin/audit` | audit | گزارش ممیزی با فیلتر `entity` و صفحه‌بندی |
| GET | `/admin/official-exams` | content | فهرست امتحانات آرشیو |
| GET | `/admin/official-exams/:id` | content | جزئیات امتحان |
| POST | `/admin/official-exams` | content | ایجاد امتحان + سؤال‌ها |
| PATCH | `/admin/official-exams/:id` | content | ویرایش/انتشار/آرشیو + نسخه‌بندی |
| DELETE | `/admin/official-exams/:id` | content | حذف |
| GET | `/admin/imports` | imports | تاریخچهٔ ورود دسته‌ای |
| POST | `/admin/imports` | imports | ورود دسته‌ای با بدنهٔ JSON: `{ kind: 'json'\|'markdown', filename, content }` (حداکثر ۵۰۰٬۰۰۰ کاراکتر؛ `content` برای JSON یک شیء با کلیدهای اختیاری `subjects`, `officialExams`, `plans`, `dailyChallenges` و برای Markdown رشته با عنوان `# …` و بلوک‌های `### …` است) → `{ job }` |
| GET | `/admin/teacher-requests` | teachers | درخواست‌های معلمی |
| POST | `/admin/teacher-requests/:userId/decide` | teachers | `{ approve, note? }` |
| POST | `/admin/notifications/broadcast` | broadcast | `{ title, body, role?, link? }` → `{ ok, recipients }` |
| GET | `/admin/challenges` | content | فهرست چالش‌های روزانه |
| POST | `/admin/challenges` | content | ایجاد/به‌روزرسانی چالش |

## ۱۱. نمونه‌های سریع

```bash
# سلامت
curl http://localhost:4000/api/v1/health

# درخواست کد (توسعه: debugCode در پاسخ)
curl -X POST http://localhost:4000/api/v1/auth/request-otp \
  -H "content-type: application/json" -d '{"phone":"09120000000"}'

# ورود
curl -X POST http://localhost:4000/api/v1/auth/verify-otp \
  -H "content-type: application/json" -d '{"phone":"09120000000","code":"123456"}'

# چت SSE
curl -N -X POST http://localhost:4000/api/v1/chat/ask \
  -H "authorization: Bearer <TOKEN>" -H "content-type: application/json" \
  -d '{"question":"توان چیست؟","mode":"step","materialIds":["<MATERIAL_ID>"]}'
```

## ۱۲. نسخه‌بندی

مسیرها با پیشوند `/api/v1` نسخه‌بندی شده‌اند. تغییرات ناسازگار باید در `/api/v2` یا با پرچم قابلیت ارائه شوند. `version` در پاسخ سلامت در حال حاضر `0.1.0` است.
