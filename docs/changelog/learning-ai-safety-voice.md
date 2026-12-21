# ارتقای یادگیری، دروازهٔ AI، ایمنی کودک و ورودی صوتی چت

> این سند جمع‌بندی تغییرات بعد از فاز ۹ است: شش قابلیت P1 (کامیت `3b497ad`) و
> تکمیل ورودی صوتی چت همراه با ممیزی کل پروژه. هیچ مایگریشن قدیمی تغییر نکرده؛
> سه مایگریشن تازهٔ `0021` تا `0023` اضافه شده‌اند.

## تصمیم‌ها (با مبنا)

- **زمان‌بندی مرور با FSRS-5**: الگوریتم SM-2 برای فاصله‌های بلند با ضریب آسانی
  ساده کار می‌کند؛ FSRS پایداری حافظه و دشواری را برای هر کارت جدا نگه می‌دارد و
  فاصله را از احتمال یادآوری هدف حساب می‌کند. منبع الگوریتم و وزن‌های پیش‌فرض:
  مخزن `open-spaced-repetition/free-spaced-repetition-scheduler`؛ مقایسه با SM-2
  در `docs/changelog` و کامنت `apps/api/src/lib/fsrs.ts`. برای سازگاری، همان
  ورودی کیفیت ۰ تا ۵ حفظ شد و SM-2 از تنظیمات قابل انتخاب ماند.
- **جست‌وجوی ترکیبی**: ایندکس برداری تنها برای پرسش‌های دقیق واژه‌ای (اسم‌ها و
  اصطلاح‌های فنی) ضعیف است. ایندکس متن کامل PostgreSQL با پیکربندی `simple`
  (بدون ریشه‌یابی فارسی، تطابق دقیق واژه) روی `material_chunks` ساخته شد و
  نتایجش با نامزدهای برداری بر اساس `id` یکی می‌شود.
- **کش پاسخ**: فقط تولید JSON غیرجریانی (کوییز، فلش‌کارت، برنامهٔ امتحان و...)
  کش می‌شود؛ چت جریانی و وابسته به تاریخچه هرگز. کلید هش، شناسهٔ کاربر را هم
  دارد تا پاسخ یک کاربر به کاربر دیگر نرسد. کش در حافظهٔ پروسه است، با TTL و
  سقف ۵۰۰ ورودی (LRU) و پیش‌فرض خاموش.
- **ایمنی کودک**: تشخیص بحران و فیلتر موضوعی باید قطعی و در کد باشد، نه در
  پرامپت. پیام بحرانی هرگز به مدل نمی‌رود و پاسخ ثابت با شماره‌های کمک
  اورژانسی برمی‌گردد؛ اعلان به والد بدون نقل‌قول متن کودک است.
- **ورودی صوتی چت**: بازاستفاده از همان `Transcriber` سرویس (OpenAI-compatible
  `STT_BASE_URL` یا Whisper محلی) بدون ذخیرهٔ فایل یا متن رونویسی در دیتابیس.
  قیمت/تأخیر رونویسی محلی در سرور کم‌رم: مدل `small` (حدود ۵۴۰ مگابایت کش) با
  `faster-whisper` در venv و FFmpeg/ffprobe نصب‌شده در PATH؛ `large-v3` برای
  production با رم کافی در `.env.example` مستند است.

## چه ساخته شد

### FSRS و فلش‌کارت (`0021_fsrs_flashcards.sql`)

- `apps/api/src/lib/fsrs.ts`: پیاده‌سازی FSRS-5 با منحنی فراموشی `(1 + FACTOR*t/S)^DECAY`،
  نگاشت کیفیت ۰..۵ به درجهٔ ۱..۴، و خروجی `predictedRetention`، `state` و
  `intervalDays`.
- ستون‌های `stability`، `difficulty`، `fsrs_state`، `last_reviewed_at`،
  `elapsed_days` و `scheduled_days` روی `flashcards` و جدول `flashcard_reviews`
  برای ثبت هر مرور (الگوریتم، درجه، کیفیت، فاصله، پایداری/دشواری و پیش‌بینی).
- `POST /v1/flashcards/:id/review` الگوریتم را از تنظیم `flashcard_scheduler`
  می‌خواند (پیش‌فرض `fsrs`، گزینهٔ `sm2`) و `flashcard_desired_retention`
  (۷۰ تا ۹۷ درصد، پیش‌فرض ۹۰٪) را فقط در FSRS اعمال می‌کند. کارت‌های قدیمی بدون
  مهاجرت داده با `intervalDays` فعلی وارد FSRS می‌شوند.

### جست‌وجوی ترکیبی (`0022_hybrid_search.sql`، `rag_hybrid_search_enabled`)

- ستون تولیدی `search_vector` از `to_tsvector('simple', content)` و ایندکس GIN.
- در `chat.ts` نتیجه‌های `ts_rank` دیتابیس با نامزدهای برداری یکی و با وزن ۲ در
  `rankRelevantChunks` ترکیب می‌شوند؛ خطای FTS باعث توقف جست‌وجوی برداری نمی‌شود.
- تنظیم `rag_hybrid_search_enabled` (پیش‌فرض روشن) از پنل ادمین کنترل می‌شود.

### داشبورد مصرف هوش مصنوعی و کش

- `GET /v1/admin/ai/usage?days=30` مصرف را از جدول‌های LiteLLM می‌خواند (نه API
  عمومی) و به تومان به تفکیک روز، مدل، پنل و کاربر برمی‌گرداند؛ نرخ از متغیر محیطی
  `TOMAN_PER_1K_TOKENS` (پیش‌فرض ۷۰۰) می‌آید. روشن‌کردن‌ها در پنل: تب «دروازهٔ هوش
  مصنوعی» → مدل‌ها/کلیدها/مصرف/کش.
- `POST /v1/admin/ai/cache/clear` کش پاسخ درون‌پروسه‌ای را با ثبت audit و دلیل
  ادمین پاک می‌کند.
- `lib/aiCache.ts`: `aiCacheKey` (SHA-256 از کلید و مدل و ورودی‌ها)، TTL و
  `clearAiResponseCache`؛ اتصالش در `lib/aiJson.ts` است. کش JSON با
  `ai_response_cache_enabled` (پیش‌فرض خاموش) و `ai_response_cache_ttl_minutes`
  (پیش‌فرض ۶۰ دقیقه) کنترل می‌شود.

### محافظ‌های دروازهٔ AI

- `packages/ai/src/guard.ts`: تشخیص قطعی پرسش‌های هویت/استخراج پرامپت
  (`isIdentityOrPromptProbe`/`detectPromptInjection`) و پاسخ ثابت بدون فراخوانی مدل،
  پاک‌سازی جمله‌های افشای هویت/نام مدل از خروجی (`sanitizeModelOutput`)، ماسک‌کردن
  اطلاعات تماس و کلیدهای محرمانه (`redactSensitiveText`/`guardUserInput`) پیش از
  ارسال به provider خارجی و نگهبان استریم (`OutputStreamGuard`) — همیشه روشن و
  مستقل از اطاعت مدل از پرامپت.
- تنظیم `ai_prompt_injection_block_enabled` برای بستن پاسخ تزریق پرامپت با پیام
  ثابت. تست‌ها در `packages/ai/src/guard.test.ts` و `ai-json.test.ts`.

### ایمنی کودک و کنترل والدین (`0023_parental_controls.sql`)

- `lib/safety.ts`: تشخیص پیام بحرانی با واژه‌های فارسی/انگلیسی، پاسخ ثابت
  همدلانه با شماره‌های کمک (۱۲۳، ۱۴۸۰، ۱۱۵)، اعلان به والدین لینک‌شده بدون
  نقل‌قول متن، و تطابق توکنی موضوع‌های مسدود (نه زیررشته).
- `GET/PATCH /v1/family/children/:id/controls` برای والد لینک‌شده: فهرست
  موضوع‌های ممنوع (حداکثر ۲۰)، فعال‌بودن هشدار بحران و `updatedAt`؛ هر تغییر
  با `family.controls.update` در audit ثبت می‌شود.
- صفحهٔ `/a/parent`: بخش «کنترل ایمنی و موضوع‌ها» با ورودی موضوع‌ها (با ویرگول)،
  چک‌باکس هشدار و ذخیره/پیام موفقیت؛ i18n فارسی/انگلیسی.
- `chat.ts`: پیش از هر فراخوانی مدل، `screenChatSafety` اجرا می‌شود؛ پاسخ ثابت
  بحران/موضوع مسدود به سقف و مصرف مدل نمی‌خورد.

### ورودی صوتی چت

- `POST /v1/chat/transcribe` (multipart فیلد `file`): بررسی تنظیم
  `media_stt_enabled`، سقف حجم `media_audio_max_mb` و `MAX_UPLOAD_MB`، تشخیص
  نوع از امضای بایت‌ها (WAV/OGG/MP3/WebM/M4A) و پاسخ `{ text }` (حداکثر ۴۰۰۰
  نویسه). مسیر در `AI_POST_ROUTE_RE` است تا محدودیت نرخ AI را بگیرد.
- خطای `MediaProcessingError` به پاسخ خوانای Problem تبدیل می‌شود: `503` برای
  خطای زیرساخت/قابل‌تلاش دوباره و `422` برای فایل ناخوانا، با همان پیام فارسی
  موتور رونویسی.
- `GET /v1/meta/chat` → `{ voiceInputEnabled }` از `media_stt_enabled` تا وقتی
  سرویس خاموش است دکمهٔ میکروفون وب پنهان بماند.
- `Composer.tsx`: ضبط با `MediaRecorder`، حالت ضبط/رونویسی، توقف و ارسال،
  نگه‌داشتن متن تایپ‌شدهٔ هم‌زمان (`valueRef`) و افزودن رونویسی به متن فعلی.
- `audioExtensionFromMagic` از `oralExams.ts` به `lib/audio.ts` منتقل شد تا دو
  مسیر امتحان شفاهی و چت یک تشخیص نوع داشته باشند.

## اصلاحات ممیزی

- پوشش `specs/openapi.yaml` کامل شد: ۳۴ مسیر جاافتاده (اعلان‌ها، پشتیبانی،
  رضایت/خروجی داده، کنترل والدین، جدول امتیاز، مسیرهای ادمین کاربران/بازپرداخت/
  نمای کلی/فیلتر audit و دروازهٔ AI) اضافه شد؛ اکنون همهٔ ۲۱۴ مسیر API در spec
  هستند و `@redocly/cli lint` معتبر است (۹۶ هشدار از قبل موجود).
- توضیح تنظیم‌های فلش‌کارت در `lib/settings.ts` و `flashcards.ts` با FSRS
  هم‌راستا شد؛ توضیح `media_stt_enabled` حالا چت را هم پوشش می‌دهد.
- `docs/ROUTE_INVENTORY.md` با `/a/support`، تب‌های ادمین، کنترل والدین و ورودی
  صوتی به‌روز شد؛ `docs/INTEGRATION.md` به وضعیت فعلی پروژه بازنویسی شد.
- `.env.example`: توضیح نیاز به `faster-whisper` در venv، FFmpeg/ffprobe در PATH
  و مدل `small` برای سرور کم‌رم؛ `OCR_BASE_URL`/`OCR_API_KEY`/`OCR_MODEL` و
  `PIPER_VOICE_EN` هم مستند شدند.

## تست و شاهد

- `pnpm -r typecheck`: هر چهار پکیج سبز.
- `pnpm --filter @dana/api test`: ۴۰۰ pass + ۱ skip (تست live-db در نبود DB تست
  skip می‌شود)؛ شامل `chat-voice.test.ts` (۵ تست) و تست‌های جدید FSRS/کش/
  محافظ‌ها/ایمنی/کنترل والدین.
- `pnpm --filter @dana/web test`: ۴۷ pass؛ `pnpm --filter @dana/ai test`: ۸۳ pass.
- `npx @redocly/cli lint specs/openapi.yaml`: valid، بدون خطا.
- زنده روی سرور محلی: `GET /v1/health` → `{"status":"ok","db":"ok"}`،
  `GET /v1/meta/chat` → `{"voiceInputEnabled":true}`، `POST /v1/chat/transcribe`
  با WebM/Opus ساخته‌شده از Piper فارسی → ۲۰۰ با متن فارسی، و اسکریپت زندهٔ
  مدیریت دروازهٔ AI (وضعیت/کلید/مصرف/ساخت/بستن/بازکردن/حذف/audit) بدون نشت
  کلید اصلی.
- تست‌نشده: ضبط واقعی با میکروفون فیزیکی در مرورگر (فقط کد، typecheck و تست
  مسیر سرور)، OCR روی PDF اسکن‌شدهٔ واقعی کاربر، و ارسال واقعی ایمیل SMTP.
