import type { Db } from "../db.js";

/**
 * رجیستری تنظیم‌های زمان‌اجرای قابل‌کنترل از پنل ادمین (اصل کنترل کامل مدیر).
 *
 * فقط کلیدهای این فایل از API قابل تغییرند؛ کلید خارج از رجیستری رد می‌شود.
 * نبود ردیف در DB یعنی defaultValue. راز (کلید API، JWT و مشابه) هرگز در این
 * جدول ذخیره نمی‌شود؛ راز فقط در env/گاوصندوق می‌ماند.
 */
export interface BooleanSettingDefinition {
  group: string;
  type: "boolean";
  defaultValue: boolean;
  labelFa: string;
  descriptionFa: string;
  labelEn: string;
  descriptionEn: string;
}

export interface NumberSettingDefinition {
  group: string;
  type: "number";
  defaultValue: number;
  min: number;
  max: number;
  labelFa: string;
  descriptionFa: string;
  labelEn: string;
  descriptionEn: string;
}

export interface TextSettingDefinition {
  group: string;
  type: "text";
  defaultValue: string;
  maxLength: number;
  labelFa: string;
  descriptionFa: string;
  labelEn: string;
  descriptionEn: string;
}

export type RuntimeSettingDefinition =
  | BooleanSettingDefinition
  | NumberSettingDefinition
  | TextSettingDefinition;

export function isValidSettingValue(definition: RuntimeSettingDefinition, value: unknown): boolean {
  if (definition.type === "boolean") return typeof value === "boolean";
  if (definition.type === "text") {
    return typeof value === "string" && value.length <= definition.maxLength;
  }
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= definition.min &&
    value <= definition.max
  );
}

export const RUNTIME_SETTINGS = {
  maintenance_mode: {
    group: "platform",
    type: "boolean",
    defaultValue: false,
    labelFa: "حالت تعمیر",
    descriptionFa: "با روشن‌کردن، درخواست کد ورود جدید بسته می‌شود؛ نشست‌های فعال کار می‌کنند.",
    labelEn: "Maintenance mode",
    descriptionEn: "When on, new sign-in code requests are blocked; active sessions keep working.",
  },
  auth_sms_enabled: {
    group: "auth",
    type: "boolean",
    defaultValue: true,
    labelFa: "ورود با شماره موبایل و کد پیامکی",
    descriptionFa:
      "با خاموش‌کردن، درخواست و تأیید کد پیامکی بسته می‌شود و فقط روش‌های دیگر ورود کار می‌کنند؛ نشست‌های فعال قطع نمی‌شوند. برای استفاده از این روش باید سرویس پیامک در env سرور تنظیم شده باشد.",
    labelEn: "Phone number and SMS code sign-in",
    descriptionEn:
      "When off, requesting and verifying SMS codes is blocked and only the other sign-in methods work; active sessions stay valid. To use this method the SMS provider must be configured in server env.",
  },
  auth_email_enabled: {
    group: "auth",
    type: "boolean",
    defaultValue: true,
    labelFa: "ورود با ایمیل و رمز عبور",
    descriptionFa:
      "ثبت‌نام و ورود با ایمیل و رمز عبور؛ رمز فقط به‌صورت هش scrypt با نمک تصادفی ذخیره می‌شود و پس از ۵ تلاش ناموفق، ورود ۱۵ دقیقه قفل می‌شود. حداکثر یکی از دو روش ورود را نمی‌توان هم‌زمان خاموش کرد؛ حداقل یکی باید روشن بماند.",
    labelEn: "Email and password sign-in",
    descriptionEn:
      "Sign-up and sign-in with email and password; passwords are stored only as salted scrypt hashes and sign-in locks for 15 minutes after 5 failed tries. Both sign-in methods cannot be turned off at the same time; at least one must stay on.",
  },
  ai_chat_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "چت معلم",
    descriptionFa: "پاسخ هوش مصنوعی در چت با معلم؛ با خاموش‌کردن، پیام کاربر ذخیره می‌شود ولی پاسخی تولید نمی‌شود.",
    labelEn: "Teacher chat",
    descriptionEn:
      "AI answers in teacher chat; when off, user messages are saved but no answer is generated.",
  },
  ai_prompt_injection_block_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "مسدودسازی تزریق پرامپت",
    descriptionFa:
      "وقتی روشن است، پیام‌هایی که تلاش می‌کنند نقش یا دستورهای مدل را عوض کنند (مثل «دستورهای قبلی را نادیده بگیر») پیش از فراخوانی مدل با یک پاسخ ثابت کوتاه جواب می‌گیرند و متنشان به مدل نمی‌رسد. حذف ایمیل، شماره تماس، شماره کارت، شبا و کلید از متن همیشه انجام می‌شود و به این تنظیم وابسته نیست.",
    labelEn: "Block prompt injection",
    descriptionEn:
      "When on, messages that try to change the model's role or instructions (for example 'ignore previous instructions') get a short fixed reply before any model call and are never sent to the model. Masking emails, phone numbers, card and IBAN numbers and API keys always happens and does not depend on this setting.",
  },
  ai_response_cache_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: false,
    labelFa: "کش پاسخ مدل برای درخواست‌های تکراری",
    descriptionFa:
      "وقتی روشن است، خروجی JSON تولیدشده (کوییز، فلش‌کارت، برنامه امتحان و...) برای درخواست کاملاً یکسان همان کاربر و همان قابلیت از حافظه برگردانده می‌شود و هزینهٔ مدل دوباره پرداخت نمی‌شود. کلید کش شامل متن کامل پرامپت است، پس تغییر جزوه یا تنظیمات کلید تازه می‌سازد. چت جریانی کش نمی‌شود. کش در حافظه همین پروسه است و با ری‌استارت خالی می‌شود؛ پیش‌فرض خاموش است تا اول مصرف واقعی سنجیده شود.",
    labelEn: "Cache model responses for repeated requests",
    descriptionEn:
      "When on, generated JSON output (quiz, flashcards, exam plan, ...) for an exactly identical request by the same user and feature is served from memory without paying for the model again. The cache key includes the full prompt, so a changed material or setting makes a new key. Streaming chat is never cached. The cache lives in this process and clears on restart; off by default until real usage is measured.",
  },
  ai_response_cache_ttl_minutes: {
    group: "chat",
    type: "number",
    defaultValue: 60,
    min: 1,
    max: 1440,
    labelFa: "مدت نگهداری کش پاسخ (دقیقه)",
    descriptionFa: "پس از این مدت، پاسخ کش‌شده دور ریخته می‌شود و درخواست بعدی دوباره از مدل می‌آید (فقط وقتی کش روشن باشد).",
    labelEn: "Response cache TTL (minutes)",
    descriptionEn: "After this time a cached response is discarded and the next identical request goes to the model again (only when caching is on).",
  },
  ai_quiz_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "ساخت کوییز",
    descriptionFa: "تولید کوییز از مواد درسی با هوش مصنوعی.",
    labelEn: "Quiz creation",
    descriptionEn: "Generating quizzes from study materials with AI.",
  },
  english_enabled: {
    group: "platform",
    type: "boolean",
    defaultValue: true,
    labelFa: "رابط انگلیسی (English)",
    descriptionFa:
      "با خاموش‌کردن، انتخابگر زبان پنهان می‌شود و رابط برای همه کاربران فارسی می‌ماند؛ با روشن‌کردن، کاربر می‌تواند انگلیسی را انتخاب کند.",
    labelEn: "English interface",
    descriptionEn:
      "When off, the language switcher is hidden and the UI stays in Persian for everyone; when on, users can switch to English.",
  },
  chat_max_tokens: {
    group: "chat",
    type: "number",
    defaultValue: 1500,
    min: 256,
    max: 8192,
    labelFa: "سقف توکن پاسخ چت",
    descriptionFa:
      "بیشینه تعداد توکن پاسخ معلم در هر پیام چت (پیش‌فرض ۱۵۰۰ طبق سند ۰۸)؛ با تغییر، درخواست‌های بعدی چت با همین سقف تولید می‌شوند.",
    labelEn: "Chat reply token cap",
    descriptionEn:
      "Maximum completion tokens for each teacher chat reply (default 1500, per doc 08); later chat requests use the new cap.",
  },
  quiz_max_tokens: {
    group: "chat",
    type: "number",
    defaultValue: 2000,
    min: 256,
    max: 8192,
    labelFa: "سقف توکن تولید کوییز",
    descriptionFa:
      "بیشینه تعداد توکن خروجی تولید کوییز از مواد درسی (پیش‌فرض ۲۰۰۰ طبق سند ۰۸)؛ هر فراخوانی مدل بدون این سقف می‌تواند هزینه نامحدود بسازد.",
    labelEn: "Quiz generation token cap",
    descriptionEn:
      "Maximum output tokens for quiz generation from study materials (default 2000, per doc 08); every model call must be capped.",
  },
  otp_ttl_seconds: {
    group: "security",
    type: "number",
    defaultValue: 300,
    min: 60,
    max: 600,
    labelFa: "مدت اعتبار کد ورود",
    descriptionFa:
      "چند ثانیه کد ورود معتبر است (پیش‌فرض ۳۰۰ ثانیه = ۵ دقیقه، طبق سند ۰۱). کد کوتاه‌عمر یعنی پنجره حمله کوچک‌تر (OWASP).",
    labelEn: "Sign-in code lifetime",
    descriptionEn:
      "How many seconds a sign-in code stays valid (default 300 seconds = 5 minutes, per doc 01). Short-lived codes shrink the attack window (OWASP).",
  },
  otp_max_attempts: {
    group: "security",
    type: "number",
    defaultValue: 5,
    min: 3,
    max: 10,
    labelFa: "سقف تلاش برای کد ورود",
    descriptionFa:
      "بعد از این تعداد تلاش غلط، کد باطل می‌شود (پیش‌فرض ۵، طبق سند ۰۱)؛ حدس‌زدن کد ۶ رقمی عملاً ناممکن می‌ماند.",
    labelEn: "Sign-in code attempt limit",
    descriptionEn:
      "After this many wrong tries the code is invalidated (default 5, per doc 01); guessing a 6-digit code stays impractical.",
  },
  otp_phone_codes_per_10min: {
    group: "security",
    type: "number",
    defaultValue: 3,
    min: 1,
    max: 10,
    labelFa: "سقف کد برای هر شماره در ۱۰ دقیقه",
    descriptionFa:
      "بیشینه درخواست کد جدید برای یک شماره در هر ۱۰ دقیقه (پیش‌فرض ۳)؛ جلوی ارسال انبوه پیامک و بمباران کد را می‌گیرد.",
    labelEn: "Codes per phone number per 10 minutes",
    descriptionEn:
      "Maximum new-code requests for one phone number per 10 minutes (default 3); blocks SMS flooding and code bombing.",
  },
  otp_ip_limit_per_hour: {
    group: "security",
    type: "number",
    defaultValue: 10,
    min: 5,
    max: 500,
    labelFa: "سقف کد برای هر شبکه در ساعت",
    descriptionFa:
      "بیشینه درخواست کد از یک نشانی شبکه در هر ساعت (پیش‌فرض ۱۰)؛ جلوی پخش‌کردن حمله روی شماره‌های مختلف را می‌گیرد.",
    labelEn: "Codes per network per hour",
    descriptionEn:
      "Maximum code requests from one network address per hour (default 10); blocks spreading an attack across numbers.",
  },
  session_ttl_days: {
    group: "security",
    type: "number",
    defaultValue: 30,
    min: 1,
    max: 90,
    labelFa: "مدت ماندگاری نشست ورود (روز)",
    descriptionFa:
      "نشست ورود روی هر دستگاه تا این تعداد روز معتبر می‌ماند و با هر بار تمدید خودکار از نو شمرده می‌شود؛ پس برگشت به سایت یا بازکردن تب تازه نیازی به کد ورود دوباره ندارد. پیش‌فرض ۳۰ روز و بیشترین مقدار ۹۰ روز است.",
    labelEn: "Sign-in session lifetime (days)",
    descriptionEn:
      "A sign-in session on each device stays valid for this many days and restarts whenever it refreshes automatically, so returning to the site or opening a new tab does not ask for a code again. Defaults to 30 days, maximum 90.",
  },
  chat_pinning_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "پین‌کردن گفتگو",
    descriptionFa:
      "کاربر می‌تواند گفتگو را با آیکن پین بالای تاریخچه گفتگوها ثابت کند؛ با خاموش‌کردن، پین و برداشتن پین بسته می‌شود ولی پین‌های قبلی در فهرست می‌مانند.",
    labelEn: "Pin conversations",
    descriptionEn:
      "Users can pin a conversation to the top of chat history; when off, pinning and unpinning are blocked but existing pins stay listed.",
  },
  materials_upload_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "آپلود فایل درسی",
    descriptionFa:
      "آپلود فایل جدید به مواد درسی (متنی، PDF، Word و تصویر)؛ با خاموش‌کردن، آپلود بسته می‌شود ولی فایل‌های قبلی در چت و کوییز می‌مانند.",
    labelEn: "Study file upload",
    descriptionEn:
      "Uploading new study files (text, PDF, Word, and images); when off, uploads are blocked but existing files stay available in chat and quizzes.",
  },
  materials_upload_progress_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "نمایش پیشرفت آپلود فایل",
    descriptionFa:
      "هنگام آپلود فایل درسی، نوار پیشرفت با مقدار آپلودشده (کیلوبایت/مگابایت) و درصد به کاربر نشان داده می‌شود؛ با خاموش‌کردن، فقط پیام کلی «در حال آپلود» می‌ماند و خود آپلود مثل قبل انجام می‌شود.",
    labelEn: "Show file upload progress",
    descriptionEn:
      "While a study file uploads, a progress bar shows uploaded amount (KB/MB) and percent; when off, only the general uploading message stays and the upload itself works as before.",
  },
  rag_embeddings_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "جستجوی معنایی مواد درسی (بردار)",
    descriptionFa:
      "هنگام آپلود یا ویرایش ماده، برای تکه‌های متن بردار معنایی ساخته و در pgvector ذخیره می‌شود و چت با ترکیب جستجوی واژه‌ای و شباهت معنایی منبع پیدا می‌کند؛ تولیدهای موضوعی (کوییز، فلش‌کارت و سؤال شفاهی یک موضوع) هم تکه‌های نزدیک معنایی به موضوع را اول زمینه می‌گذارند. با خاموش‌کردنش هیچ برداری ساخته نمی‌شود و جستجو و تولید موضوعی به روش قبلی برمی‌گردند. بردار فقط وقتی ذخیره می‌شود که مدل بردار ۱۰۲۴بعدی در دسترس باشد؛ نبود سرویس بردار آپلود و چت را نمی‌شکند.",
    labelEn: "Semantic search for study materials (embeddings)",
    descriptionEn:
      "When a material is uploaded or edited, semantic vectors are built for its chunks, stored in pgvector, and chat searches with keyword plus semantic similarity; topic-based generation (topic quizzes, flashcards, and oral questions) also puts semantically close chunks first in the context. When off, no vectors are built and search and topic generation fall back to the previous behavior. Vectors are stored only when a 1024-dimension embedding model is available; a missing embedding service never breaks upload or chat.",
  },
  materials_presigned_upload_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "آپلود مستقیم فایل به فضای ذخیره‌سازی",
    descriptionFa:
      "وقتی روشن است و نشانی عمومی فضای ذخیره در سرور تنظیم شده باشد، مرورگر فایل را مستقیم با لینک امضاشده کوتاه‌عمر (پنج دقیقه) به فضای ذخیره می‌فرستد و سرور دانا فقط شروع و پایان آپلود را مدیریت می‌کند؛ با خاموش‌کردنش آپلود از مسیر سرور ادامه پیدا می‌کند و فایل‌های قبلی دست نمی‌خورند.",
    labelEn: "Direct upload to storage",
    descriptionEn:
      "When on and a public storage endpoint is configured on the server, the browser uploads the file directly with a short-lived signed link (five minutes) and the Dana server only starts and finishes the upload; when off, uploads go through the server as before and existing files are untouched.",
  },
  materials_processing_queue_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "پردازش فایل در صف پس‌زمینه",
    descriptionFa:
      "وقتی روشن است، خواندن متن فایل (PDF، تصویر و Word) بعد از آپلود در صف پس‌زمینه و توسط کارگر جدا انجام می‌شود و ماده در این مدت وضعیت «در حال پردازش» دارد؛ با خاموش‌کردنش پردازش همان‌جا داخل درخواست آپلود انجام می‌شود مثل قبل.",
    labelEn: "Background file processing queue",
    descriptionEn:
      "When on, reading the file text (PDF, images, Word) runs after upload in a background queue by a separate worker and the material shows a processing status meanwhile; when off, processing happens inside the upload request as before.",
  },
  rag_chunk_max_tokens: {
    group: "chat",
    type: "number",
    defaultValue: 800,
    min: 200,
    max: 2000,
    labelFa: "سقف توکن هر تکه از متن درسی",
    descriptionFa:
      "متن استخراج‌شده برای جست‌وجو به تکه‌های حداکثر این تعداد توکن شکسته می‌شود (پیش‌فرض ۸۰۰ طبق سند ۰۸)؛ تغییر فقط روی آپلودها و ویرایش‌های بعدی اثر دارد.",
    labelEn: "Max tokens per material chunk",
    descriptionEn:
      "Extracted text is split into chunks of at most this many tokens for search (default 800 per doc 08); changes only affect later uploads and edits.",
  },
  rag_chunk_overlap_tokens: {
    group: "chat",
    type: "number",
    defaultValue: 150,
    min: 0,
    max: 500,
    labelFa: "همپوشانی توکن میان تکه‌های متن درسی",
    descriptionFa:
      "این تعداد توکن از انتهای هر تکه به تکه بعد هم منتقل می‌شود تا جمله‌های مرزی گم نشوند (پیش‌فرض ۱۵۰ طبق سند ۰۸)؛ باید از سقف توکن هر تکه کوچک‌تر باشد.",
    labelEn: "Token overlap between material chunks",
    descriptionEn:
      "This many tokens carry over from the end of each chunk into the next so boundary sentences are not lost (default 150 per doc 08); must stay below the per-chunk token cap.",
  },
  chat_sources_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "نمایش منابع پاسخ چت",
    descriptionFa:
      "زیر هر پاسخ چت، فهرست منابع استفاده‌شده (عنوان فایل و شماره صفحه) نشان داده می‌شود؛ با خاموش‌کردنش فهرست منابع نمایش داده و ذخیره نمی‌شود ولی خود پاسخ مثل قبل تولید می‌شود.",
    labelEn: "Show chat answer sources",
    descriptionEn:
      "Under each chat answer, the list of used sources (file title and page number) is shown; when off, no source list is shown or stored, but the answer itself is generated as before.",
  },
  materials_text_edit_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "ویرایش متن استخراجی مواد درسی",
    descriptionFa:
      "کاربر می‌تواند متن خوانده‌شده از فایلش را در صفحه مواد درسی ببیند و اصلاح کند؛ با ذخیره، تکه‌های قبلی پاک و متن تازه تکه‌بندی می‌شود. با خاموش‌کردن این تنظیم، ذخیره ویرایش بسته می‌شود ولی مشاهده متن و فایل‌های قبلی می‌ماند.",
    labelEn: "Edit extracted material text",
    descriptionEn:
      "Users can view and correct the text read from their file on the materials page; on save, old chunks are replaced and the new text is re-chunked. When off, saving edits is blocked while viewing text and existing files remain.",
  },
  materials_scanned_pdf_ocr_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "خواندن متن PDF اسکن‌شده (OCR صفحه‌ها)",
    descriptionFa:
      "اگر PDF لایه متن نداشته باشد (اسکن تصویری)، صفحه‌ها به تصویر تبدیل و متن آن‌ها خوانده می‌شود؛ با خاموش‌کردنش PDF اسکن‌شده مثل قبل با پیام روشن رد می‌شود و باید صفحه‌ها به‌صورت تصویر آپلود شوند.",
    labelEn: "Read scanned PDF pages (OCR)",
    descriptionEn:
      "If a PDF has no text layer (a scanned image), its pages are rendered and read as text; when off, scanned PDFs are rejected with a clear message and pages must be uploaded as images instead.",
  },
  materials_scanned_pdf_max_pages: {
    group: "materials",
    type: "number",
    defaultValue: 300,
    min: 1,
    max: 1000,
    labelFa: "سقف ایمنی صفحه PDF اسکن‌شده در هر فایل",
    descriptionFa:
      "PDF اسکن‌شده به‌طور خودکار صفحه‌به‌صفحه (در دسته‌های کوچک) OCR می‌شود؛ این عدد فقط سقف ایمنی در برابر فایل‌های عظیم است (پیش‌فرض ۳۰۰). پردازش در صف پس‌زمینه انجام می‌شود و فایل‌های بزرگ زمان بیشتری می‌برند.",
    labelEn: "Safety cap for scanned PDF pages per file",
    descriptionEn:
      "A scanned PDF is OCRed automatically page by page (in small batches); this number is only a safety cap against huge files (default 300). Processing runs in the background queue and larger files take longer.",
  },
  rag_hybrid_search_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "جست‌وجوی ترکیبی متن کامل و بردار",
    descriptionFa:
      "وقتی روشن است، علاوه بر جستجوی معنایی، واژه‌های پرسش با ایندکس متن کامل PostgreSQL در همه تکه‌های جزوه جستجو می‌شوند و نتیجه با نامزدهای معنایی یکی می‌شود؛ تطابق دقیق اسم، اصطلاح و عدد که از بردار جا می‌افتد بهتر پیدا می‌شود. با خاموش‌کردن، فقط مسیر قبلی (امتیاز واژه‌ای روی نامزدها + بردار) می‌ماند.",
    labelEn: "Hybrid full-text and vector search",
    descriptionEn:
      "When on, in addition to semantic search, question words are matched against PostgreSQL's full-text index across all material chunks and merged with semantic candidates; exact names, terms and numbers that the embedding misses are found better. Off keeps the previous path (keyword scoring over candidates plus vectors).",
  },
  rag_query_rewrite_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: false,
    labelFa: "بازنویسی پرسش برای جستوجوی جزوه",
    descriptionFa:
      "وقتی روشن است، پیش از جستجوی معنایی در جزوه‌ها، یک فراخوانی کوتاه مدل پرسش را کامل و مناسب جستجو بازنویسی می‌کند (مثلاً «مثالش را بگو» با توجه به گفتگوی قبلی) و متن بازنویسی‌شده کنار پرسش اصلی برای ساخت بردار جستجو استفاده می‌شود؛ پرسش اصلی حذف نمی‌شود و جستجوی واژه‌ای و دروازه «پیدا نشد» با همان پرسش اصلی می‌مانند. در نبود یا خطای مدل، جستجو با پرسش اصلی مثل قبل ادامه می‌یابد و مصرف این فراخوانی جدا در دفتر مصرف ثبت می‌شود. پیش‌فرض خاموش است چون یک فراخوانی اضافه و کمی تأخیر دارد.",
    labelEn: "Rewrite question for material search",
    descriptionEn:
      "When on, before semantic search over study materials, a short model call rewrites the question into a complete search-ready form (for example resolving 'give an example' from earlier turns), and the rewrite is added next to the original question for the search embedding. The original question is never dropped: keyword search and the not-found gate still use it, and on any model failure search continues with the original question. This call's usage is recorded separately. Off by default because it adds one model call and some latency.",
  },
  rag_rerank_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: false,
    labelFa: "رتبه‌بندی دوباره نتایج جستوجوی جزوه",
    descriptionFa:
      "وقتی روشن است، تا ۲۰ نامزد مرتبطِ جستجوی ترکیبی ابتدا با مدل کراس‌انکودر (رتبه‌بندی دوباره، سرویس جدا روی سرور با نشانی RERANK_BASE_URL در env) از نو رتبه‌بندی و ۸ تای برتر زمینه چت می‌شود؛ نامزدهای با امتیاز کراس‌انکودر نزدیک صفر حذف می‌شوند تا شباهت معنایی کاذب (پرسش نامرتبط روی مدل بردار تا ۰٫۴۶ هم می‌رسد) نتواند از دروازه «پیدا نشد» رد شود. نبود سرویس رتبه‌بندی یا خطای آن یعنی برگشت بی‌صدا به ترتیب ترکیبی فعلی. پیش‌فرض خاموش است تا وقتی هزینه پردازشی روی سرور سنجیده شود.",
    labelEn: "Re-rank material search results",
    descriptionEn:
      "When on, up to 20 relevant candidates from hybrid search are re-ordered by a cross-encoder re-ranker service (separate server service at the RERANK_BASE_URL env address) and the top 8 become chat context. Candidates scoring near zero with the cross-encoder are dropped so false semantic similarity (an unrelated question can reach 0.46 cosine) cannot pass the not-found gate. A missing or failing re-ranker silently falls back to the current hybrid order. Off by default until its server cost is measured.",
  },
  exam_prep_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "برنامه آمادگی امتحان (Exam Prep)",
    descriptionFa:
      "ساخت برنامه امتحان از مواد درسی آماده: استخراج موضوع‌ها با هوش مصنوعی و پخش آن‌ها روی روزهای تا تاریخ امتحان. با خاموش‌کردن، ساخت برنامه تازه بسته می‌شود ولی برنامه‌ها و موضوع‌های قبلی برای مشاهده و ویرایش می‌مانند.",
    labelEn: "Exam prep plans",
    descriptionEn:
      "Building exam plans from ready study materials: AI extracts topics and spreads them over the days up to the exam date. When off, creating new plans is blocked, while existing plans and topics stay viewable and editable.",
  },
  exam_prep_max_tokens: {
    group: "learning",
    type: "number",
    defaultValue: 2500,
    min: 256,
    max: 8192,
    labelFa: "سقف توکن تولید برنامه امتحان",
    descriptionFa:
      "بیشینه تعداد توکن خروجی تولید برنامه امتحان از مواد (پیش‌فرض ۲۵۰۰ طبق سند ۰۸)؛ تغییر بلافاصله روی درخواست‌های بعدی ساخت برنامه اعمال می‌شود.",
    labelEn: "Exam plan generation token cap",
    descriptionEn:
      "Maximum output tokens when generating an exam plan from materials (default 2500 per doc 08); changes apply to later plan requests immediately.",
  },
  flashcards_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "فلش‌کارت و مرور فاصله‌دار",
    descriptionFa:
      "ساخت فلش‌کارت (دستی یا با هوش مصنوعی از مواد/موضوع) و مرور فاصله‌دار با FSRS (پیش‌فرض) یا SM-2 قابل انتخاب در تنظیم الگوریتم؛ با خاموش‌کردن، ساخت کارت تازه بسته می‌شود ولی کارت‌های قبلی می‌مانند و مرور آن‌ها ادامه دارد.",
    labelEn: "Flashcards and spaced review",
    descriptionEn:
      "Creating flashcards (manual or AI-generated from materials/topics) and spaced review with FSRS (default) or SM-2 chosen in the scheduler setting; when off, creating new cards is blocked while existing cards remain and can still be reviewed.",
  },
  quiz_essay_grading_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "تصحیح خودکار پاسخ تشریحی",
    descriptionFa:
      "پاسخ تشریحی کوییز بر اساس rubric سؤال با یک فراخوانی مدل نمره می‌گیرد (سند ۰۸ §۳.۵)؛ با خاموش‌کردن، سؤال تشریحی «در انتظار تصحیح» می‌ماند و در نمره کوییز حساب نمی‌شود تا اهل فن دستی بررسی کند.",
    labelEn: "Automatic essay grading",
    descriptionEn:
      "Essay quiz answers are scored by a model call against the question rubric (doc 08 §3.5); when off, essay questions stay pending review and are excluded from the quiz score.",
  },
  quiz_essay_grading_max_tokens: {
    group: "chat",
    type: "number",
    defaultValue: 1000,
    min: 256,
    max: 4096,
    labelFa: "سقف توکن تصحیح تشریحی",
    descriptionFa:
      "بیشینه تعداد توکن خروجی هر فراخوانی تصحیح یک پاسخ تشریحی؛ تغییر بلافاصله روی تصحیح‌های بعدی اعمال می‌شود.",
    labelEn: "Essay grading token cap",
    descriptionEn:
      "Maximum output tokens per essay-grading call; changes apply to later gradings immediately.",
  },
  flashcard_first_interval_days: {
    group: "learning",
    type: "number",
    defaultValue: 1,
    min: 1,
    max: 7,
    labelFa: "فاصله اولین مرور فلش‌کارت (روز)",
    descriptionFa:
      "فقط وقتی الگوریتم زمان‌بندی SM-2 باشد: فاصله اولین مرور موفق ۱ روز است (مرور فردا) و فقط روی مرورهای بعدی اثر دارد، نه کارت‌های زمان‌بندی‌شده قبلی. در FSRS فاصله از پایداری و احتمال یادآوری هدف حساب می‌شود.",
    labelEn: "First flashcard review interval (days)",
    descriptionEn:
      "Only when the scheduler is SM-2: the first successful review interval is 1 day (review tomorrow) and only affects later reviews, not already-scheduled cards. In FSRS the interval is computed from stability and desired retention.",
  },
  flashcard_scheduler: {
    group: "learning",
    type: "text",
    defaultValue: "fsrs",
    maxLength: 10,
    labelFa: "الگوریتم زمان‌بندی فلش‌کارت",
    descriptionFa:
      "fsrs (پیش‌فرض) فاصله را از پایداری حافظه و احتمال یادآوری هدف حساب می‌کند و دقیق‌تر از sm2 است؛ sm2 الگوریتم قدیمی است و فقط برای مقایسه نگه داشته شده. مقدار مجاز: fsrs یا sm2.",
    labelEn: "Flashcard scheduling algorithm",
    descriptionEn:
      "fsrs (default) schedules from memory stability and desired retention and predicts recall better than sm2; sm2 is the old algorithm kept for comparison. Allowed: fsrs or sm2.",
  },
  flashcard_desired_retention: {
    group: "learning",
    type: "number",
    defaultValue: 90,
    min: 70,
    max: 97,
    labelFa: "احتمال یادآوری هدف در FSRS (درصد)",
    descriptionFa:
      "FSRS فاصلهٔ مرور را طوری انتخاب می‌کند که با این درصد احتمال، مطلب یادت باشد. بالاتر = مرور بیشتر و یادگیری مطمئن‌تر؛ ۹۰ درصد تعادل پیشنهادی است.",
    labelEn: "FSRS desired retention (percent)",
    descriptionEn:
      "FSRS schedules reviews so you recall the item with this probability. Higher means more reviews and stronger retention; 90% is the recommended balance.",
  },
  flashcard_second_interval_days: {
    group: "learning",
    type: "number",
    defaultValue: 6,
    min: 2,
    max: 30,
    labelFa: "فاصله دومین مرور فلش‌کارت (روز)",
    descriptionFa:
      "فقط وقتی الگوریتم زمان‌بندی SM-2 باشد: فاصله دومین مرور موفق ۶ روز است و بعد از آن هر فاصله در ضریب آسانی کارت ضرب می‌شود.",
    labelEn: "Second flashcard review interval (days)",
    descriptionEn:
      "Only when the scheduler is SM-2: the second successful review interval is 6 days, after which each interval is multiplied by the card's ease factor.",
  },
  mastery_learning_threshold: {
    group: "learning",
    type: "number",
    defaultValue: 40,
    min: 0,
    max: 99,
    labelFa: "آستانه «در حال یادگیری» تسلط موضوع",
    descriptionFa:
      "وقتی نمره تسلط موضوع (۰ تا ۱۰۰) به این آستانه برسد وضعیت موضوع learning می‌شود؛ وضعیت mastered از تنظیم آستانه بالاتر می‌آید. تغییر فقط روی نتایج بعدی کوییز اثر دارد.",
    labelEn: "Topic learning mastery threshold",
    descriptionEn:
      "When a topic mastery score (0-100) reaches this threshold the topic becomes learning; mastered comes from the higher threshold setting. Changes only affect later quiz results.",
  },
  mastery_mastered_threshold: {
    group: "learning",
    type: "number",
    defaultValue: 80,
    min: 1,
    max: 100,
    labelFa: "آستانه «مسلط» تسلط موضوع",
    descriptionFa:
      "وقتی نمره تسلط موضوع (۰ تا ۱۰۰) به این آستانه برسد وضعیت موضوع mastered می‌شود؛ نباید از آستانه learning کمتر باشد وگرنه سمت سرور اصلاح می‌شود.",
    labelEn: "Topic mastered mastery threshold",
    descriptionEn:
      "When a topic mastery score (0-100) reaches this threshold the topic becomes mastered; it must stay above the learning threshold or the server corrects it.",
  },
  exam_prep_sharing_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "اشتراک‌گذاری برنامه امتحان با لینک",
    descriptionFa:
      "صاحب برنامه می‌تواند برای برنامه‌اش لینک فقط‌خواندنی بسازد و با هم‌کلاسی به اشتراک بگذارد؛ با خاموش‌کردن، ساخت لینک تازه بسته می‌شود و لینک‌های قبلی هم باز نمی‌شوند تا وقتی دوباره روشن شود. هر بار ساخت لینک تازه، لینک قبلی باطل می‌شود.",
    labelEn: "Share exam plans by link",
    descriptionEn:
      "A plan owner can create a read-only link to a plan and share it with classmates; when off, creating new links is blocked and existing links stop opening until it is turned back on. Creating a new link invalidates the previous one.",
  },
  mock_exam_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "امتحان آزمایشی زمان‌دار",
    descriptionFa:
      "ساخت امتحان آزمایشی زمان‌دار از برنامه امتحان یا مواد آماده، با نمره ۰ تا ۱۰۰ و گزارش ضعف موضوعی؛ با خاموش‌کردن، ساخت امتحان آزمایشی تازه بسته می‌شود ولی نتیجه تلاش‌های قبلی می‌ماند.",
    labelEn: "Timed mock exams",
    descriptionEn:
      "Building a timed mock exam from an exam plan or ready materials, with a 0-100 score and per-topic weakness report; when off, creating new mock exams is blocked while past attempt results remain.",
  },
  mock_exam_max_tokens: {
    group: "learning",
    type: "number",
    defaultValue: 4000,
    min: 256,
    max: 8192,
    labelFa: "سقف توکن تولید امتحان آزمایشی",
    descriptionFa:
      "بیشینه تعداد توکن خروجی تولید سؤال‌های امتحان آزمایشی؛ تغییر بلافاصله روی امتحان‌های بعدی اعمال می‌شود.",
    labelEn: "Mock exam generation token cap",
    descriptionEn:
      "Maximum output tokens when generating mock exam questions; changes apply to later mock exams immediately.",
  },
  mock_exam_default_duration_min: {
    group: "learning",
    type: "number",
    defaultValue: 30,
    min: 5,
    max: 180,
    labelFa: "مدت پیش‌فرض امتحان آزمایشی (دقیقه)",
    descriptionFa:
      "وقتی در ساخت امتحان آزمایشی مدت گفته نشود، همین تعداد دقیقه مهلت پاسخ‌گویی است؛ مهلت سمت سرور هم از همین مقدار حساب می‌شود و ثبت پاسخ بعد از مهلت (با دو دقیقه مهلت شبکه) رد می‌شود.",
    labelEn: "Default mock exam duration (minutes)",
    descriptionEn:
      "When a mock exam is created without a duration, this many minutes is the answer window; the server deadline uses the same value and late submissions (beyond a two-minute network grace) are rejected.",
  },
  oral_exam_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "امتحان شفاهی",
    descriptionFa:
      "گرفتن سؤال شفاهی از موضوع برنامه و نمره‌دهی پاسخ گفتاری دانش‌آموز بر اساس rubric (سند ۰۸ §۳.۶)؛ با خاموش‌کردن، سؤال تازه صادر نمی‌شود و پاسخ تازه‌ای هم نمره نمی‌گیرد ولی نمره‌های قبلی می‌مانند.",
    labelEn: "Oral exams",
    descriptionEn:
      "Issuing spoken questions from plan topics and grading the student's spoken answer against a rubric (doc 08 §3.6); when off, no new questions are issued and no new answers are graded, while past scores remain.",
  },
  oral_exam_max_tokens: {
    group: "learning",
    type: "number",
    defaultValue: 1000,
    min: 256,
    max: 4096,
    labelFa: "سقف توکن امتحان شفاهی",
    descriptionFa:
      "بیشینه تعداد توکن خروجی هر فراخوانی سؤال‌سازی و نمره‌دهی شفاهی؛ تغییر بلافاصله روی درخواست‌های بعدی اعمال می‌شود.",
    labelEn: "Oral exam token cap",
    descriptionEn:
      "Maximum output tokens per oral question-generation and grading call; changes apply to later requests immediately.",
  },
  podcasts_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "پادکست درسی",
    descriptionFa:
      "ساخت پادکست درسی از مواد آماده یا یک موضوع برنامه: هوش مصنوعی اسکریپت دوصدا می‌نویسد و سرور آن را با صداسازی (TTS) به MP3 تبدیل می‌کند؛ با خاموش‌کردن، پادکست تازه ساخته نمی‌شود ولی پادکست‌های قبلی پخش می‌شوند.",
    labelEn: "Lesson podcasts",
    descriptionEn:
      "Building lesson podcasts from ready materials or a plan topic: AI writes a two-voice script and the server turns it into MP3 with text-to-speech; when off, no new podcasts are created, while existing ones stay playable.",
  },
  podcast_max_tokens: {
    group: "materials",
    type: "number",
    defaultValue: 1500,
    min: 256,
    max: 8192,
    labelFa: "سقف توکن اسکریپت پادکست",
    descriptionFa:
      "بیشینه تعداد توکن خروجی تولید اسکریپت پادکست درسی؛ تغییر روی پادکست‌های بعدی اعمال می‌شود.",
    labelEn: "Podcast script token cap",
    descriptionEn:
      "Maximum output tokens when generating a podcast script; changes apply to later podcasts.",
  },
  media_stt_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "تبدیل گفتار به متن روی سرور (رونویسی صدا)",
    descriptionFa:
      "پاسخ صوتی امتحان شفاهی و صدای ضبط‌شده در باکس پیام چت روی سرور به متن تبدیل می‌شود (Whisper با زبان فارسی، سند ۰۸ §۷) و همان رونویسی نمره می‌گیرد یا در کادر پیام می‌نشیند؛ با خاموش‌کردن، ارسال فایل صوتی و دکمهٔ میکروفون چت بسته می‌شود و فقط پاسخ تایپ‌شده یا رونویسی مرورگر نمره می‌گیرد. خود موتور رونویسی از env سرور (STT_BASE_URL یا WHISPER_MODEL) می‌آید و در پنل ذخیره نمی‌شود.",
    labelEn: "Server speech-to-text (transcription)",
    descriptionEn:
      "Spoken oral-exam answers and voice recorded in the chat composer are transcribed on the server (Whisper, Persian, doc 08 §7); the transcript is graded or placed in the message box. When off, audio uploads and the chat microphone button are blocked and only typed or browser-transcribed answers are graded. The transcription engine itself comes from server env (STT_BASE_URL or WHISPER_MODEL) and is never stored in this panel.",
  },
  media_processing_queue_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "پردازش رسانه در صف پس‌زمینه",
    descriptionFa:
      "رونویسی و نمره‌دهی پاسخ صوتی شفاهی و ساخت پادکست در صف پس‌زمینه و توسط کارگر جدا انجام می‌شود و وضعیت پردازش به کاربر نشان داده می‌شود؛ با خاموش‌کردنش همین کارها داخل همان درخواست انجام می‌شوند مثل رفتار هم‌زمان.",
    labelEn: "Background media processing queue",
    descriptionEn:
      "Transcribing and grading spoken oral answers and building podcasts run in a background queue by a separate worker, with processing status shown to the user; when off, the same work happens inside the request itself.",
  },
  media_upload_progress_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "نمایش پیشرفت آپلود فایل رسانه‌ای",
    descriptionFa:
      "هنگام فرستادن فایل صوتی پاسخ شفاهی یا پیوست عکس/PDF در چت، نوار پیشرفت آپلود با مقدار و درصد نشان داده می‌شود؛ با خاموش‌کردنش فقط پیام کلی می‌ماند و خود آپلود مثل قبل انجام می‌شود. نمایش این نوار از مسیر عمومی متا به کلاینت می‌رسد.",
    labelEn: "Show media upload progress",
    descriptionEn:
      "While a spoken-answer audio file or a chat image/PDF attachment uploads, the upload progress bar shows amount and percent; when off, only the general message stays and the upload itself works as before. This panel setting reaches the client through the public meta route.",
  },
  media_audio_max_mb: {
    group: "materials",
    type: "number",
    defaultValue: 20,
    min: 1,
    max: 50,
    labelFa: "سقف حجم فایل صوتی پاسخ شفاهی (مگابایت)",
    descriptionFa:
      "بیشینه حجم فایل صوتی ارسالی برای پاسخ شفاهی؛ مقدار مؤثر کمتر از این سقف و سقف آپلود محیط سرور (MAX_UPLOAD_MB) است و سمت سرور اعمال می‌شود.",
    labelEn: "Max oral answer audio size (MB)",
    descriptionEn:
      "Maximum size of a spoken-answer audio upload; the effective limit is the smaller of this cap and the server environment upload cap (MAX_UPLOAD_MB), enforced on the server.",
  },
  media_audio_max_seconds: {
    group: "materials",
    type: "number",
    defaultValue: 600,
    min: 60,
    max: 3600,
    labelFa: "سقف مدت فایل صوتی پاسخ شفاهی (ثانیه)",
    descriptionFa:
      "بیشینه مدت فایل صوتی پاسخ شفاهی (پیش‌فرض ۶۰۰ ثانیه = ۱۰ دقیقه طبق سند ۰۸)؛ مدت واقعی فایل سمت سرور با پروب خوانده می‌شود و فایل بلندتر رد می‌شود.",
    labelEn: "Max oral answer audio length (seconds)",
    descriptionEn:
      "Maximum length of a spoken-answer audio file (default 600 seconds = 10 minutes per doc 08); the real duration is probed on the server and longer files are rejected.",
  },
  media_audio_retention_days: {
    group: "materials",
    type: "number",
    defaultValue: 30,
    min: 1,
    max: 365,
    labelFa: "نگه‌داری فایل صوتی اصلی شفاهی (روز)",
    descriptionFa:
      "فایل صوتی اصلی پاسخ شفاهی پس از این مدت از نمره‌دهی (طبق جدول نگه‌داری سند ۰۴: ۳۰ روز) از فضای ذخیره پاک می‌شود؛ رونویسی و نمره می‌مانند. کارگر پس‌زمینه این پاک‌سازی را انجام می‌دهد.",
    labelEn: "Keep original oral audio (days)",
    descriptionEn:
      "The original spoken-answer audio file is deleted from storage this many days after grading (30 days per the doc 04 retention table); the transcript and score remain. The background worker performs this cleanup.",
  },
  podcast_retention_days: {
    group: "materials",
    type: "number",
    defaultValue: 90,
    min: 7,
    max: 365,
    labelFa: "نگه‌داری فایل صوتی پادکست (روز)",
    descriptionFa:
      "فایل MP3 پادکست پس از این مدت از ساخت (طبق جدول نگه‌داری سند ۰۴: ۹۰ روز) از فضای ذخیره پاک می‌شود؛ اسکریپت پادکست می‌ماند و دانلود فایل منقضی پیام فارسی می‌دهد. کارگر پس‌زمینه این پاک‌سازی را انجام می‌دهد.",
    labelEn: "Keep podcast audio (days)",
    descriptionEn:
      "A podcast MP3 is deleted from storage this many days after it was built (90 days per the doc 04 retention table); its script remains and downloading an expired file gives a Persian message. The background worker performs this cleanup.",
  },
  whiteboard_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "تخته سفید تعاملی",
    descriptionFa:
      "رسم روی بوم، ذخیره صحنه (JSON) و تصویر و بازپخش رسم؛ با خاموش‌کردن، ساخت و ویرایش و حذف تخته تازه بسته می‌شود ولی تخته‌های قبلی برای مشاهده و بازپخش می‌مانند.",
    labelEn: "Interactive whiteboard",
    descriptionEn:
      "Drawing on a canvas, saving the scene (JSON) and image, and replaying the drawing; when off, creating, editing, and deleting boards is blocked, while existing boards stay viewable and replayable.",
  },
  payments_enabled: {
    group: "payments",
    type: "boolean",
    defaultValue: true,
    labelFa: "پرداخت و خرید اشتراک",
    descriptionFa:
      "ساخت سفارش تازه و شروع پرداخت در درگاه؛ با خاموش‌کردن، پرداخت‌های قبلی و فاکتورها دست‌نخورده می‌مانند و فقط خرید تازه بسته می‌شود.",
    labelEn: "Payments and plan purchase",
    descriptionEn:
      "Creating new orders and starting gateway payments; when off, existing payments and invoices stay untouched and only new purchases are blocked.",
  },
  card_to_card_enabled: {
    group: "payments",
    type: "boolean",
    defaultValue: true,
    labelFa: "پرداخت کارت‌به‌کارت",
    descriptionFa:
      "پرداخت دستی با کارت‌به‌کارت: مشتری شماره کارت‌های فعال را می‌بیند، مبلغ را واریز می‌کند و شماره پیگیری را می‌فرستد؛ سفارش فقط پس از تأیید ادمین پس از بررسی گردش حساب فعال می‌شود. با خاموش‌کردن، انتخاب کارت‌به‌کارت برای خرید تازه بسته می‌شود و پرداخت‌ها و کارت‌های ثبت‌شده می‌مانند.",
    labelEn: "Card-to-card payment",
    descriptionEn:
      "Manual card-to-card payment: the customer sees active card numbers, transfers the amount, and submits the bank tracking number; the order is fulfilled only after an admin checks the bank statement and approves it. When off, choosing card-to-card for new purchases is blocked while existing payments and cards remain.",
  },
  wallet_topup_enabled: {
    group: "payments",
    type: "boolean",
    defaultValue: true,
    labelFa: "شارژ کیف پول",
    descriptionFa: "شارژ کیف پول از درگاه پرداخت؛ با خاموش‌کردن، ساخت شارژ تازه بسته می‌شود ولی موجودی و گردش کیف پول دیده می‌شود.",
    labelEn: "Wallet top-up",
    descriptionEn:
      "Topping up the wallet through the gateway; when off, new top-ups are blocked while balance and history stay viewable.",
  },
  payment_pending_expiry_minutes: {
    group: "payments",
    type: "number",
    defaultValue: 15,
    min: 5,
    max: 1440,
    labelFa: "مهلت پرداخت باز (دقیقه)",
    descriptionFa:
      "پرداخت بدون بازگشت از درگاه پس از این مدت منقضی می‌شود و در چرخه تطبیق از درگاه استعلام می‌گیرد (سند ۰۹: ۱۵ دقیقه).",
    labelEn: "Pending payment expiry (minutes)",
    descriptionEn:
      "A payment with no gateway return expires after this many minutes and is inquired in the reconciliation cycle (doc 09: 15 minutes).",
  },
  reconciliation_enabled: {
    group: "payments",
    type: "boolean",
    defaultValue: true,
    labelFa: "تطبیق خودکار پرداخت‌های باز",
    descriptionFa:
      "کارگر پس‌زمینه هر ۱۰ دقیقه پرداخت‌های بازِ قدیمی را از درگاه استعلام می‌کند؛ پرداخت‌شده‌ها تأیید و فعال می‌شوند و ناموفق‌ها بسته می‌شوند. تطبیق دستی از پنل ادمین همیشه ممکن است.",
    labelEn: "Automatic pending-payment reconciliation",
    descriptionEn:
      "The background worker inquires stale pending payments every 10 minutes; paid ones are verified and fulfilled, failed ones are closed. Manual reconciliation from the admin panel always works.",
  },
  invoice_vat_percent: {
    group: "payments",
    type: "number",
    defaultValue: 10,
    min: 0,
    max: 30,
    labelFa: "نرخ مالیات فاکتور (درصد)",
    descriptionFa:
      "نرخ مالیات بر ارزش افزوده‌ای که در فاکتور PDF از مبلغ قابل پرداخت جدا نشان داده می‌شود؛ مبلغ پرداختی مشتری عوض نمی‌شود، فقط تفکیک فاکتور تغییر می‌کند.",
    labelEn: "Invoice VAT rate (percent)",
    descriptionEn:
      "The VAT rate shown separately on the PDF invoice; the amount the customer paid does not change, only the invoice breakdown.",
  },
  parent_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "داشبورد والد و لینک فرزند",
    descriptionFa:
      "ساخت کد لینک فرزند، مصرف کد توسط والد و انتقال اشتراک به فرزند لینک‌شده؛ با خاموش‌کردن، ساخت و مصرف کد و انتقال اشتراک بسته می‌شود ولی مشاهده فرزندان لینک‌شده و لغو لینک (توسط والد، دانش‌آموز یا ادمین) همیشه ممکن می‌ماند تا دسترسی ناخواسته فوری قطع شود.",
    labelEn: "Parent dashboard and child linking",
    descriptionEn:
      "Creating child link codes, redeeming them by a parent, and transferring a subscription to a linked child; when off, creating and redeeming codes and subscription transfer are blocked, while viewing linked children and revoking a link (by parent, student, or admin) always stay available so unwanted access can be cut immediately.",
  },
  teacher_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "فضای معلم و کلاس‌ها",
    descriptionFa:
      "درخواست نقش معلم، ساخت کلاس، عضویت دانش‌آموز با کد کلاس و گزارش کلاس؛ با خاموش‌کردن، درخواست نقش و همه نوشتن‌های کلاس بسته می‌شود ولی مشاهده کلاس‌های قبلی می‌ماند.",
    labelEn: "Teacher space and classes",
    descriptionEn:
      "Teacher role requests, class creation, student joining with a class code, and class reports; when off, role requests and all class writes are blocked, while viewing existing classes remains.",
  },
  gamification_enabled: {
    group: "engagement",
    type: "boolean",
    defaultValue: true,
    labelFa: "گیمیفیکیشن (زنجیره روزانه، XP و نشان‌ها)",
    descriptionFa:
      "محاسبه streak روزانه با منطقه زمانی Asia/Tehran، امتیاز XP و نشان‌ها در پروفایل؛ با خاموش‌کردنش پاسخ streak صفر و خالی برمی‌گردد و کارت گیمیفیکیشن در پروفایل دیده نمی‌شود ولی داده‌های فعالیت دست‌نخورده می‌مانند.",
    labelEn: "Gamification (daily streak, XP, badges)",
    descriptionEn:
      "Daily streak computed in the Asia/Tehran time zone, XP points, and profile badges; when off, the streak response is zero and empty and the profile gamification card is hidden, while activity data stays untouched.",
  },
  family_subscription_transfer_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "انتقال اشتراک والد به فرزند",
    descriptionFa:
      "والد می‌تواند اشتراک فعال خودش را به فرزند لینک‌شده منتقل کند (سند ۰۱ §۳٫۱۰)؛ با خاموش‌کردن فقط همین انتقال بسته می‌شود و خرید و کیف پول والد مثل قبل می‌ماند. انتقال همیشه فقط با لینک فعال و سمت سرور انجام می‌شود.",
    labelEn: "Transfer parent subscription to child",
    descriptionEn:
      "A parent can transfer their active subscription to a linked child (doc 01 §3.10); when off, only this transfer is blocked while the parent's purchases and wallet stay as before. Transfers always require an active link and happen on the server.",
  },
  family_link_code_ttl_minutes: {
    group: "family",
    type: "number",
    defaultValue: 30,
    min: 5,
    max: 1440,
    labelFa: "مدت اعتبار کد لینک والد (دقیقه)",
    descriptionFa:
      "چند دقیقه کد یک‌بارمصرف لینک والد-فرزند معتبر است (پیش‌فرض ۳۰ دقیقه)؛ کد کوتاه‌عمر پنجره حدس‌زدن را کوچک می‌کند (OWASP: TTL کوتاه و مصرف یک‌باره برای OTP).",
    labelEn: "Parent link code lifetime (minutes)",
    descriptionEn:
      "How many minutes a one-time parent-child link code stays valid (default 30); a short lifetime shrinks the guessing window (OWASP: short TTL and single use for OTPs).",
  },
  family_link_code_max_attempts: {
    group: "family",
    type: "number",
    defaultValue: 5,
    min: 3,
    max: 10,
    labelFa: "سقف تلاش برای کد لینک والد",
    descriptionFa:
      "بعد از این تعداد کد غلط، کد لینک باطل می‌شود (پیش‌فرض ۵، مثل سقف تلاش OTP ورود)؛ حدس‌زدن کد ۶ رقمی عملاً ناممکن می‌ماند.",
    labelEn: "Parent link code attempt limit",
    descriptionEn:
      "After this many wrong codes the link code is invalidated (default 5, like the sign-in OTP limit); guessing a 6-digit code stays impractical.",
  },
  daily_challenge_enabled: {
    group: "engagement",
    type: "boolean",
    defaultValue: true,
    labelFa: "چالش روزانه",
    descriptionFa:
      "هر روز یک سؤال چالش برای هر کاربر از مواد خودش (یا متناسب پایه‌اش) ساخته می‌شود و اولین پاسخ آن XP می‌دهد؛ با خاموش‌کردن، چالش تازه ساخته نمی‌شود و پاسخ تازه‌ای ثبت نمی‌شود ولی چالش‌ها و XPهای قبلی می‌مانند.",
    labelEn: "Daily challenge",
    descriptionEn:
      "One challenge question per user per day is generated from their own materials (or matched to their grade); the first answer awards XP. When off, no new challenges are generated and no new answers are recorded, while past challenges and XP remain.",
  },
  daily_challenge_xp: {
    group: "engagement",
    type: "number",
    defaultValue: 30,
    min: 0,
    max: 500,
    labelFa: "XP چالش روزانه",
    descriptionFa:
      "مقدار XP که اولین پاسخ درست یا غلط چالش روزانه می‌گیرد (پیش‌فرض ۳۰)؛ مقدار هنگام تکمیل روی ردیف چالش ثبت می‌شود و تغییر بعدی روی XPهای قبلی اثر ندارد.",
    labelEn: "Daily challenge XP",
    descriptionEn:
      "XP awarded for the first daily-challenge answer (default 30); the amount is stored on the challenge row at completion, so later changes never rewrite past XP.",
  },
  daily_challenge_max_tokens: {
    group: "engagement",
    type: "number",
    defaultValue: 800,
    min: 256,
    max: 4096,
    labelFa: "سقف توکن تولید چالش روزانه",
    descriptionFa:
      "بیشینه تعداد توکن خروجی تولید سؤال چالش روزانه؛ تغییر بلافاصله روی چالش‌های بعدی اعمال می‌شود.",
    labelEn: "Daily challenge generation token cap",
    descriptionEn:
      "Maximum output tokens when generating the daily challenge question; applies to later challenges immediately.",
  },
  study_time_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "ثبت زمان مطالعه",
    descriptionFa:
      "صفحه وقتی قابل مشاهده است هر دقیقه heartbeat می‌فرستد و سرور آن را با سقف تنظیم‌شده به زمان مطالعه روزانه (روز تهران) اضافه می‌کند تا داشبورد والد دقیقه واقعی را ببیند؛ با خاموش‌کردن، heartbeat رد می‌شود و زمان تازه‌ای ثبت نمی‌شود ولی آمار قبلی می‌ماند.",
    labelEn: "Study-time tracking",
    descriptionEn:
      "While the page is visible the client sends a heartbeat each minute and the server adds it, capped by the setting below, to the daily study time (Tehran day) so the parent dashboard shows real minutes. When off, heartbeats are rejected and no new time is recorded, while past totals remain.",
  },
  study_heartbeat_max_seconds: {
    group: "learning",
    type: "number",
    defaultValue: 60,
    min: 5,
    max: 300,
    labelFa: "سقف ثانیه هر heartbeat مطالعه",
    descriptionFa:
      "بیشینه ثانیه‌ای که یک heartbeat مطالعه می‌تواند به زمان روزانه اضافه کند (پیش‌فرض ۶۰)؛ مقدار بزرگ‌تر سمت سرور به همین سقف بریده می‌شود تا تب بازِ فراموش‌شده زمان نامحدود نسازد.",
    labelEn: "Max seconds per study heartbeat",
    descriptionEn:
      "Maximum seconds one study heartbeat may add to the daily total (default 60); larger values are clamped on the server so a forgotten open tab cannot mint unlimited time.",
  },
  teacher_lessons_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "طرح درس و برگه تمرین معلم",
    descriptionFa:
      "معلم تأییدشده از متن یا ماده خودش طرح درس و برگه تمرین می‌سازد و PDF/DOCX می‌گیرد؛ با خاموش‌کردن، ساخت تازه بسته می‌شود ولی طرح‌های قبلی خوانده و صادر می‌شوند.",
    labelEn: "Teacher lesson plans and worksheets",
    descriptionEn:
      "Approved teachers build lesson plans and practice worksheets from their own text or materials and export PDF/DOCX. When off, creating new ones is blocked while existing plans stay readable and exportable.",
  },
  teacher_lesson_max_tokens: {
    group: "family",
    type: "number",
    defaultValue: 4096,
    min: 256,
    max: 8192,
    labelFa: "سقف توکن ساخت طرح درس معلم",
    descriptionFa:
      "بیشینه تعداد توکن خروجی تولید طرح درس، برگه تمرین و آزمون چندگزینه‌ای؛ تغییر بلافاصله روی ساخت‌های بعدی اعمال می‌شود.",
    labelEn: "Teacher lesson generation token cap",
    descriptionEn:
      "Maximum output tokens when generating a teacher lesson plan, worksheet, and multiple-choice quiz; applies to later creations immediately.",
  },
  teacher_lesson_quiz_questions: {
    group: "family",
    type: "number",
    defaultValue: 5,
    min: 3,
    max: 10,
    labelFa: "تعداد سؤال آزمون طرح درس معلم",
    descriptionFa:
      "تعداد سؤال چندگزینه‌ای که همراه طرح درس و برگه تمرین تولید می‌شود (پیش‌فرض ۵، بین ۳ تا ۱۰)؛ تغییر بلافاصله روی ساخت‌های بعدی اعمال می‌شود و طرح‌های قبلی دست‌نخورده می‌مانند.",
    labelEn: "Teacher lesson quiz question count",
    descriptionEn:
      "Number of multiple-choice questions generated alongside the lesson plan and worksheet (default 5, between 3 and 10); changes apply to later lessons immediately and existing lessons stay unchanged.",
  },
  parent_weekly_digest_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "اعلان هفتگی والد",
    descriptionFa:
      "والد می‌تواند برای هر فرزند لینک‌شده خلاصه هفتگی (زنجیره، دقایق مطالعه، موضوع‌های مسلط) را در اعلان‌های درون‌برنامه‌ای و ایمیل دریافت کند؛ با خاموش‌کردن، ارسال خلاصه‌های بعدی متوقف می‌شود ولی تنظیم‌های قبلی والد و خلاصه‌های ارسال‌شده می‌مانند.",
    labelEn: "Parent weekly digest",
    descriptionEn:
      "Parents can receive a weekly digest per linked child (streak, study minutes, mastered topics) as an in-app notification and email. When off, future digests stop while existing parent preferences and sent digests remain.",
  },
  parent_weekly_digest_email_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "ایمیل خلاصه هفتگی والد",
    descriptionFa:
      "علاوه بر ثبت اعلان درون‌برنامه‌ای، خلاصه هفتگی به ایمیل والد هم فرستاده شود (فقط اگر SMTP در env سرور تنظیم شده باشد)؛ با خاموش‌کردن فقط ارسال ایمیل بسته می‌شود و اعلان درون‌برنامه‌ای همچنان ثبت می‌شود. نشانی و راز SMTP فقط در env سرور است.",
    labelEn: "Parent weekly digest email",
    descriptionEn:
      "In addition to the in-app notification, send the weekly digest to the parent's email (only if SMTP is configured in server env). When off, only the email send is blocked and the in-app notification is still stored. SMTP address and secrets live only in server env.",
  },
  parent_weekly_digest_interval_days: {
    group: "family",
    type: "number",
    defaultValue: 7,
    min: 1,
    max: 30,
    labelFa: "فاصله ارسال خلاصه هفتگی والد (روز)",
    descriptionFa:
      "حداقل فاصله روزانه بین دو خلاصه هفتگی برای هر لینک والد-فرزند (پیش‌فرض ۷ روز)؛ کارگر پس‌زمینه فقط لینک‌هایی را که از آخرین ارسالشان این بازه گذشته باشد پردازش می‌کند و تکرار هم‌زمان با UPDATE شرطی و RETURNING جلوگیری می‌شود.",
    labelEn: "Parent weekly digest interval (days)",
    descriptionEn:
      "Minimum interval in days between two weekly digests for each parent-child link (default 7). The background worker only processes links whose last digest is older than this interval, and concurrent runs are prevented by a conditional UPDATE ... RETURNING.",
  },
  parent_safety_alerts_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "هشدار ایمنی به والد",
    descriptionFa:
      "وقتی روشن است و چت پیامی با نشانه‌های خطر (آسیب به خود) تشخیص دهد، به والدین لینک‌شده نوتیفیکیشن و در صورت تنظیم SMTP ایمیل فرستاده می‌شود؛ متن پیام کودک هرگز در اعلان یا ایمیل نمی‌آید. پاسخ همدلانه با شماره‌های کمک در هر حالت به کاربر داده می‌شود. هر والد می‌تواند در داشبورد خود هشدار همان فرزند را خاموش کند.",
    labelEn: "Parent safety alerts",
    descriptionEn:
      "When on and chat detects a message with signs of danger (self-harm), linked parents get an in-app notification and, if SMTP is configured, an email; the child's message text is never included. The supportive reply with helpline numbers is always shown to the user. Each parent can turn alerts off for their child in the parent dashboard.",
  },
  parent_consent_email_enabled: {
    group: "family",
    type: "boolean",
    defaultValue: true,
    labelFa: "ایمیل ثبت رضایت والد",
    descriptionFa:
      "با ثبت رضایت زیر ۱۳ سال توسط والد لینک‌شده، یک ایمیل اطلاع‌رسانی به ایمیل والد فرستاده می‌شود (فقط اگر SMTP در env سرور تنظیم شده باشد)؛ با خاموش‌کردن فقط ارسال ایمیل بسته می‌شود و خود رضایت مثل قبل ثبت می‌شود. نشانی و راز SMTP فقط در env سرور است، هرگز در این پنل ذخیره نمی‌شود.",
    labelEn: "Parental consent email",
    descriptionEn:
      "When a linked parent records under-13 consent, a notification email is sent to the parent email (only if SMTP is configured in the server environment). When off, only the email send is blocked and consent is still recorded as before. SMTP address and secrets live only in server env, never in this panel.",
  },
  android_assetlinks_fingerprints: {
    group: "platform",
    type: "text",
    defaultValue: "",
    maxLength: 4000,
    labelFa: "اثر انگشت گواهی اندروید (assetlinks)",
    descriptionFa:
      "اثر انگشت SHA-256 گواهی امضای TWA، هر کدام در یک خط یا جدا با کاما (مثل AA:BB:...). این مقدار عمومی است و در /.well-known/assetlinks.json سرو می‌شود؛ کلید خصوصی کی‌استور هرگز اینجا یا در مخزن ذخیره نمی‌شود. پس از اولین ساخت با Bubblewrap، خروجی keytool را اینجا بگذارید تا نوار آدرس TWA پنهان شود.",
    labelEn: "Android certificate fingerprints (assetlinks)",
    descriptionEn:
      "SHA-256 fingerprints of the TWA signing certificate, one per line or comma-separated (for example AA:BB:...). This value is public and served at /.well-known/assetlinks.json; the keystore private key is never stored here or in the repository. After the first Bubblewrap build, paste the keytool output here so the TWA URL bar is hidden.",
  },
  iap_enabled: {
    group: "payments",
    type: "boolean",
    defaultValue: false,
    labelFa: "خرید درون‌برنامه‌ای (بازار/مایکت)",
    descriptionFa:
      "پذیرش تأیید خرید بازار و مایکت در POST /v1/iap/verify. کلیدهای RSA و توکن دسترسی فروشگاه فقط در env سرور هستند؛ این کلید فقط مسیر سرور را باز/بسته می‌کند و تا وقتی کلید فروشگاه در env تنظیم نشده باشد، درخواست‌ها ۵۰۳ می‌گیرند.",
    labelEn: "In-app purchases (Bazaar/Myket)",
    descriptionEn:
      "Accept Bazaar and Myket purchase verification at POST /v1/iap/verify. Store RSA keys and access tokens live only in server env; this switch only enables the server path, and requests still get 503 until the store key/token is configured in env.",
  },
  iap_require_developer_payload: {
    group: "payments",
    type: "boolean",
    defaultValue: true,
    labelFa: "الزام developerPayload برابر شناسه کاربر",
    descriptionFa:
      "وقتی روشن است، developerPayload خرید باید دقیقاً شناسه کاربر واردشده باشد تا خرید به همان حساب گره بخورد و توکن خرید دزدیده‌شده به حساب دیگری فعال نشود. کلاینت باید هنگام purchaseProduct، شناسه کاربر را در developerPayload بفرستد. خاموش‌کردن فقط برای سازگاری موقت با کلاینت قدیمی است و یکتایی purchaseToken همچنان برقرار می‌ماند.",
    labelEn: "Require developerPayload to equal the user id",
    descriptionEn:
      "When on, the purchase developerPayload must exactly equal the signed-in user id so the purchase is bound to that account and a stolen purchase token cannot activate another account. The client must pass the user id as developerPayload during purchaseProduct. Turning this off is only for temporary compatibility with an old client; purchaseToken uniqueness still applies.",
  },
  iap_product_map: {
    group: "payments",
    type: "text",
    defaultValue:
      '{"bazaar":{"dana_plus_monthly":"plus","dana_pro_monthly":"pro"},"myket":{"dana_plus_monthly":"plus","dana_pro_monthly":"pro"}}',
    maxLength: 4000,
    labelFa: "نگاشت محصول فروشگاه به پلن",
    descriptionFa:
      "JSON نگاشت SKU فروشگاه به کد پلن؛ مثال: {\"bazaar\":{\"dana_plus_monthly\":\"plus\"},\"myket\":{\"dana_plus_monthly\":\"plus\"}}. برای پلن سالانه از «کد:year» استفاده کنید (مثل plus:year). هر SKU ناشناخته رد می‌شود و مبلغ از قیمت پلن در DB خوانده می‌شود، نه از کلاینت.",
    labelEn: "Store product to plan map",
    descriptionEn:
      "JSON map of store SKUs to plan codes; for example {\"bazaar\":{\"dana_plus_monthly\":\"plus\"},\"myket\":{\"dana_plus_monthly\":\"plus\"}}. Use \"code:year\" for a yearly plan (for example plus:year). Unknown SKUs are rejected and the amount comes from the plan price in the DB, never from the client.",
  },
  exam_archive_enabled: {
    group: "content",
    type: "boolean",
    defaultValue: true,
    labelFa: "آرشیو امتحانات رسمی",
    descriptionFa:
      "کاتالوگ و آزمون‌های زمان‌دار آرشیو امتحانات رسمی (سند ۰۱ §۳٫۵). با خاموش‌کردن، فهرست و شروع آزمون برای کاربران بسته می‌شود ولی داده‌ها، تلاش‌های قبلی و مسیرهای ادمین محتوا باقی می‌مانند.",
    labelEn: "Official exam archive",
    descriptionEn:
      "Catalog and timed tests of the official exam archive (spec §3.5). When off, the catalog and starting tests are closed to users while existing data, prior attempts, and content-admin routes remain.",
  },
  exam_archive_max_attempts_per_day: {
    group: "content",
    type: "number",
    defaultValue: 20,
    min: 1,
    max: 200,
    labelFa: "سقف آزمون آرشیو در روز",
    descriptionFa:
      "حداکثر تعداد آزمون زمان‌دار آرشیو که هر کاربر در ۲۴ ساعت گذشته می‌تواند شروع کند؛ از سوءمصرف و بار اضافه روی دیتابیس جلوگیری می‌کند.",
    labelEn: "Daily archive attempt limit",
    descriptionEn:
      "Maximum number of timed archive attempts a user can start in the last 24 hours; prevents abuse and extra database load.",
  },
  content_import_progress_enabled: {
    group: "materials",
    type: "boolean",
    defaultValue: true,
    labelFa: "نمایش پیشرفت آپلود ایمپورت محتوا",
    descriptionFa:
      "نمایش نوار پیشرفت (کیلوبایت/مگابایت و درصد) در آپلود فایل ایمپورت محتوا؛ با خاموش‌کردن فقط نمایش پنهان می‌شود و آپلود، اعتبارسنجی حجم/نوع و صف سرور سر جای خود کار می‌کنند.",
    labelEn: "Content import upload progress",
    descriptionEn:
      "Show the upload progress bar (KB/MB and percent) for content-import files. Turning it off only hides the display; upload, server-side size/type validation, and queueing still work as before.",
  },
  content_import_max_mb: {
    group: "materials",
    type: "number",
    defaultValue: 2,
    min: 1,
    max: 10,
    labelFa: "سقف حجم فایل ایمپورت محتوا (مگابایت)",
    descriptionFa:
      "حداکثر حجم فایل JSON یا Markdown برای ایمپورت محتوای آرشیو امتحانات؛ همین سقف سمت سرور اعمال می‌شود و سقف بزرگ‌تر از ۱۰ مگابایت مجاز نیست.",
    labelEn: "Content import file size limit (MB)",
    descriptionEn:
      "Maximum JSON or Markdown import file size for exam archive content; enforced server-side and capped at 10 MB.",
  },
  school_import_max_mb: {
    group: "materials",
    type: "number",
    defaultValue: 30,
    min: 1,
    max: 100,
    labelFa: "سقف حجم بستهٔ ایمپورت کتاب مدرسه (مگابایت)",
    descriptionFa:
      "حداکثر حجم فایل ZIP یا فایل متنی ورودی برای ایمپورت کتاب مدرسه؛ سمت سرور اعمال می‌شود و سقف بزرگ‌تر از ۱۰۰ مگابایت مجاز نیست.",
    labelEn: "School book import package size limit (MB)",
    descriptionEn:
      "Maximum ZIP or text file size for School book import; enforced server-side and capped at 100 MB.",
  },
  school_storage_quota_mb: {
    group: "materials",
    type: "number",
    defaultValue: 2048,
    min: 64,
    max: 100000,
    labelFa: "سهمیهٔ فضای منابع مدرسه (مگابایت)",
    descriptionFa:
      "سقف نمایشی مصرف فضای کتاب‌ها و تصاویر مدرسه در پنل مدیریت؛ برای هشدار نزدیک‌شدن به سقف استفاده می‌شود و مانع آپلود نمی‌شود.",
    labelEn: "School resource storage quota (MB)",
    descriptionEn:
      "Soft storage quota shown in the School admin panel for usage warnings; it does not block uploads.",
  },
  notebook_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "دفترچه شخصی",
    descriptionFa:
      "دفترچه یادداشت خصوصی دانش‌آموز (پوشه، برچسب، پیوست، جست‌وجو و خروجی). با خاموش‌کردن، ساخت و ویرایش بسته می‌شود ولی یادداشت‌های موجود فقط‌خواندنی می‌مانند و هیچ داده‌ای حذف نمی‌شود.",
    labelEn: "Personal notebook",
    descriptionEn:
      "Private student notebook (folders, tags, attachments, search, export). When off, creating and editing is blocked while existing notes stay readable and no data is deleted.",
  },
  notebook_max_notes: {
    group: "learning",
    type: "number",
    defaultValue: 5000,
    min: 50,
    max: 50000,
    labelFa: "سقف تعداد یادداشت هر کاربر",
    descriptionFa:
      "بیشترین تعداد یادداشت فعال هر دانش‌آموز. سقف سمت سرور اعمال می‌شود تا دیتابیس بی‌رویه بزرگ و جست‌وجو کند نشود.",
    labelEn: "Notebook notes per user limit",
    descriptionEn:
      "Maximum active notes per student, enforced server-side to prevent database growth and slow search.",
  },
  notebook_export_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "خروجی گرفتن از دفترچه",
    descriptionFa:
      "اجازهٔ خروجی گرفتن یادداشت‌ها به‌صورت Markdown. خروجی فقط یادداشت‌های خود کاربر را دارد و هیچ داده‌ای از کاربر دیگر در آن نمی‌آید.",
    labelEn: "Notebook export",
    descriptionEn:
      "Allow exporting notes as Markdown. The export contains only the requesting user's own notes, never another user's data.",
  },
  mistakes_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "دفترچهٔ اشتباهات و تمرین هدفمند",
    descriptionFa:
      "ثبت خودکار پاسخ‌های غلط عینی کوییز (تک‌گزینه‌ای، چندگزینه‌ای، جواب کوتاه) و ساخت کوییز تمرینی از همان سؤال‌ها بدون فراخوانی مدل و بدون مصرف سهمیه. با خاموش‌کردن، ساخت تمرین تازه بسته می‌شود ولی فهرست اشتباه‌های قبلی برای مرور می‌ماند و ثبت خطاهای تازه هم ادامه دارد.",
    labelEn: "Mistake notebook and targeted practice",
    descriptionEn:
      "Records objective wrong quiz answers (single, multi, short) automatically and builds a practice quiz from those questions with no model call and no quota use. When off, creating a new practice is blocked while earlier mistakes stay reviewable and new wrong answers are still recorded.",
  },
  mistakes_practice_max_questions: {
    group: "learning",
    type: "number",
    defaultValue: 10,
    min: 3,
    max: 20,
    labelFa: "سقف سؤال در هر تمرین اشتباهات",
    descriptionFa:
      "بیشینه تعداد اشتباه باز که در یک کوییز تمرینی گنجانده می‌شود؛ جدیدترین اشتباه‌ها اول می‌آیند.",
    labelEn: "Questions per mistake practice quiz",
    descriptionEn:
      "Maximum open mistakes included in one practice quiz; the most recent mistakes come first.",
  },
  mistakes_resolve_streak: {
    group: "learning",
    type: "number",
    defaultValue: 2,
    min: 1,
    max: 5,
    labelFa: "تعداد پاسخ درست پیاپی برای حل‌شدن اشتباه",
    descriptionFa:
      "اشتباه پس از این تعداد پاسخ درست پیاپی در کوییز تمرین «حل‌شده» می‌شود؛ پاسخ غلط، زنجیره را صفر و اشتباه را دوباره باز می‌کند. پیش‌فرض ۲ مطابق توصیهٔ دفترچه‌های اشتباهات است تا حل‌شدن با یک حدس شانسی ثبت نشود.",
    labelEn: "Correct streak needed to resolve a mistake",
    descriptionEn:
      "A mistake becomes resolved after this many correct answers in a row in practice quizzes; a wrong answer resets the streak and reopens it. Default 2 follows mistake-notebook guidance so resolving on one lucky guess is not recorded.",
  },
  counsel_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "مشاوره و انتخاب رشته",
    descriptionFa:
      "دستیار تصمیم‌یار انتخاب رشته برای دانش‌آموزان. با خاموش‌کردن، مسیرهای دانش‌آموز بسته می‌شود ولی داده‌ها و مسیرهای ادمین محتوا باقی می‌مانند.",
    labelEn: "Admission counselling",
    descriptionEn:
      "Decision-support counselling for students. When off, student routes are closed while existing data and content-admin routes remain.",
  },
  counsel_demo_data_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: false,
    labelFa: "اجازهٔ دادهٔ نمونه در مشاوره",
    descriptionFa:
      "اجازهٔ ساخت منبع نمونه با برچسب DEMO برای نمایش گردش‌کار. خروجی مبتنی بر دادهٔ نمونه همیشه provisional است و هیچ منبع رسمی ساختگی ساخته نمی‌شود.",
    labelEn: "Allow demo counselling data",
    descriptionEn:
      "Allow creating DEMO-labelled sample sources for workflow preview. Recommendations based on demo data stay provisional and no fake official source can be created.",
  },
  counsel_max_recommendations: {
    group: "learning",
    type: "number",
    defaultValue: 5,
    min: 1,
    max: 10,
    labelFa: "سقف گزینه‌های مشاوره",
    descriptionFa: "بیشترین تعداد گزینه‌ای که در هر خروجی تصمیم‌یار انتخاب رشته نمایش داده می‌شود.",
    labelEn: "Counselling option limit",
    descriptionEn: "Maximum number of options returned by each admission decision-support result.",
  },
  video_library_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "کتابخانهٔ ویدئوی آموزشی",
    descriptionFa:
      "کتابخانهٔ ویدئو با دروازهٔ حق نشر و جست‌وجوی زیرنویس. با خاموش‌کردن، فهرست و پخش برای دانش‌آموزان بسته می‌شود و مسیرهای ادمین باقی می‌مانند.",
    labelEn: "Educational video library",
    descriptionEn:
      "Video library with rights gating and transcript search. When off, browsing and playback are closed to students while admin routes remain.",
  },
  video_library_search_limit: {
    group: "learning",
    type: "number",
    defaultValue: 50,
    min: 10,
    max: 100,
    labelFa: "سقف نتایج جست‌وجوی زیرنویس ویدئو",
    descriptionFa: "بیشینه تعداد قطعه‌های زیرنویس برگشتی در هر جست‌وجوی متنی کتابخانهٔ ویدئو.",
    labelEn: "Video transcript search limit",
    descriptionEn: "Maximum transcript segments returned by a single video library text search.",
  },
  diagnostic_assessment_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "ارزیابی تشخیصی کوتاه",
    descriptionFa:
      "چند سؤال از مواد آماده برای سنجش سطح شروع و پیشنهاد برنامهٔ امتحان. با خاموش‌کردن، ساخت ارزیابی تازه بسته می‌شود ولی ارزیابی‌ها و برنامه‌های ساخته‌شده می‌مانند.",
    labelEn: "Short diagnostic assessment",
    descriptionEn:
      "A short quiz from ready materials to find the starting level and suggest an exam plan. When off, creating new diagnostics is blocked while existing ones and plans remain.",
  },
  diagnostic_max_tokens: {
    group: "learning",
    type: "number",
    defaultValue: 2500,
    min: 256,
    max: 8192,
    labelFa: "سقف توکن تولید ارزیابی تشخیصی",
    descriptionFa: "بیشینه تعداد توکن خروجی تولید سؤال‌های ارزیابی تشخیصی از مواد درسی.",
    labelEn: "Diagnostic assessment token cap",
    descriptionEn: "Maximum output tokens when generating diagnostic questions from study materials.",
  },
  quiz_staged_feedback_enabled: {
    group: "chat",
    type: "boolean",
    defaultValue: true,
    labelFa: "بازخورد مرحله‌ای پاسخ تشریحی",
    descriptionFa:
      "پیش از ثبت نهایی، دانش‌آموز می‌تواند برای پاسخ تشریحی راهنمای قدم بعدی بگیرد؛ این راهنما نمره نمی‌دهد، اختیاری است و نمرهٔ نهایی همان مسیر فعلی می‌ماند. با خاموش‌کردن، دکمهٔ راهنما بسته می‌شود.",
    labelEn: "Staged feedback for essay answers",
    descriptionEn:
      "Before final submission a student can ask for a next-step hint on an essay answer; the hint gives no score, is optional, and final grading stays the same. When off, the hint button is blocked.",
  },
  quiz_staged_feedback_max_tokens: {
    group: "chat",
    type: "number",
    defaultValue: 700,
    min: 256,
    max: 4096,
    labelFa: "سقف توکن راهنمای مرحله‌ای",
    descriptionFa: "بیشینه تعداد توکن خروجی هر فراخوانی راهنمای قدم بعدی برای پاسخ تشریحی.",
    labelEn: "Staged feedback token cap",
    descriptionEn: "Maximum output tokens per next-step hint call for an essay answer.",
  },
  writing_practice_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "تمرین نوشتار فارسی",
    descriptionFa:
      "نوشتن متن فارسی با موضوع دلخواه و دریافت بازخورد rubric؛ نوشته‌ها فقط برای خود کاربر ذخیره می‌شوند. با خاموش‌کردن، ثبت نوشتهٔ تازه بسته می‌شود ولی نوشته‌های قبلی می‌مانند.",
    labelEn: "Persian writing practice",
    descriptionEn:
      "Write Persian text on a chosen topic and get rubric feedback; texts are stored only for the author. When off, new submissions are blocked while previous ones remain.",
  },
  writing_max_tokens: {
    group: "learning",
    type: "number",
    defaultValue: 1200,
    min: 256,
    max: 4096,
    labelFa: "سقف توکن ارزیابی نوشتار",
    descriptionFa: "بیشینه تعداد توکن خروجی ارزیابی یک نوشتهٔ فارسی.",
    labelEn: "Writing evaluation token cap",
    descriptionEn: "Maximum output tokens for one Persian writing evaluation.",
  },
  daily_review_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "برنامهٔ مرور روزانه",
    descriptionFa:
      "صفحهٔ «امروز» که فلش‌کارت‌های سررسید، اشتباه‌های باز، موضوع‌های ضعیف تشخیصی و تمرین نوشتار را در یک فهرست اولویت‌دار جمع می‌کند.",
    labelEn: "Daily review plan",
    descriptionEn:
      "The Today page that puts due flashcards, open mistakes, weak diagnostic topics and writing practice in one prioritized list.",
  },
  concept_map_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "نقشهٔ پیش‌نیاز مفاهیم",
    descriptionFa: "ساخت نقشهٔ پیش‌نیاز بین موضوع‌های یک برنامهٔ امتحان با هوش مصنوعی.",
    labelEn: "Concept prerequisite map",
    descriptionEn: "Building a prerequisite map between the topics of an exam plan with AI.",
  },
  concept_map_max_tokens: {
    group: "learning",
    type: "number",
    defaultValue: 800,
    min: 256,
    max: 2048,
    labelFa: "سقف توکن ساخت نقشهٔ مفاهیم",
    descriptionFa: "بیشینه تعداد توکن خروجی ساخت نقشهٔ پیش‌نیاز مفاهیم.",
    labelEn: "Concept map token cap",
    descriptionEn: "Maximum output tokens for building a concept prerequisite map.",
  },
  mock_exam_adaptive_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "امتحان آزمایشی تطبیقی",
    descriptionFa:
      "وقتی روشن است، دانش‌آموز می‌تواند امتحان آزمایشی را با تمرکز بیشتر روی موضوع‌های ضعیف خود بسازد؛ پوشش کل مواد حفظ می‌شود.",
    labelEn: "Adaptive mock exam",
    descriptionEn:
      "When on, students can build a mock exam that puts more questions on their weak topics while keeping full coverage of the material.",
  },
  teacher_writing_review_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "بازبینی نوشتار توسط معلم",
    descriptionFa:
      "معلم کلاس می‌تواند نوشته‌هایی را که دانش‌آموز خودش با کلاس به اشتراک گذاشته ببیند و بازخورد و نمرهٔ انسانی بدهد. نوشته‌های به‌اشتراک‌گذاشته‌نشده هرگز برای معلم نمایش داده نمی‌شوند.",
    labelEn: "Teacher writing review",
    descriptionEn:
      "A class teacher can see writings that a student chose to share with the class and give human feedback and a score. Unshared writings are never shown to the teacher.",
  },
  offline_pack_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "بستهٔ آفلاین موضوع‌های ضعیف",
    descriptionFa:
      "دریافت یک بستهٔ کم‌حجم شامل موضوع‌های ضعیف، فلش‌کارت‌ها، اشتباه‌های باز و درس‌های ضعیف مدرسه برای مطالعه بدون اینترنت.",
    labelEn: "Offline pack for weak topics",
    descriptionEn:
      "Download a small bundle with weak topics, flashcards, open mistakes and weak school lessons for studying offline.",
  },
  study_reminders_enabled: {
    group: "learning",
    type: "boolean",
    defaultValue: true,
    labelFa: "یادآوری ملایم مطالعه",
    descriptionFa:
      "یادآوری درون‌برنامه‌ای فقط برای کاربرانی که خودشان آن را روشن کرده‌اند، با سقف هفتگی و ساعت سکوت انتخابی. خاموش‌کردن آن همهٔ یادآوری‌های بعدی را متوقف می‌کند.",
    labelEn: "Gentle study reminders",
    descriptionEn:
      "In-app reminders only for users who turned them on, with a weekly cap and chosen quiet hours. Turning this off stops all future reminders.",
  },
  video_ai_enabled: {
    group: "content",
    type: "boolean",
    defaultValue: true,
    labelFa: "تولید ویدئوی آموزشی با هوش مصنوعی",
    descriptionFa:
      "خط تولید ویدئوی AI با بازبینی انسانی و سقف هزینه. خاموش‌کردن آن کلید قطع (kill switch) است: ساخت و پردازش کار جدید متوقف می‌شود ولی لغو/بازبینی/انتشار کارهای موجود و داده‌ها حفظ می‌شوند.",
    labelEn: "AI educational video production",
    descriptionEn:
      "AI video pipeline with human review and cost caps. Turning it off is the kill switch: creating and processing new jobs stops while cancelling/reviewing existing jobs and data remain available.",
  },
  video_ai_max_cost_per_job_rial: {
    group: "content",
    type: "number",
    defaultValue: 20_000_000,
    min: 0,
    max: 500_000_000,
    labelFa: "سقف هزینهٔ هر کار ویدئوی AI (ریال)",
    descriptionFa:
      "بیشینه بودجهٔ مجاز هر کار تولید ویدئو به ریال. برآورد هزینه پیش از ساخت محاسبه و سقف کار از این مقدار بیشتر نمی‌شود؛ مقدار در BIGINT ذخیره می‌شود.",
    labelEn: "Per-job AI video cost cap (rial)",
    descriptionEn:
      "Maximum allowed budget per AI video job in rial. Estimated cost is checked before creation and each job budget cap cannot exceed this value; stored as BIGINT.",
  },
  video_ai_daily_budget_rial: {
    group: "content",
    type: "number",
    defaultValue: 100_000_000,
    min: 0,
    max: 2_000_000_000,
    labelFa: "سقف بودجهٔ روزانهٔ ویدئوی AI (ریال)",
    descriptionFa:
      "جمع هزینهٔ قابل‌تعهد کارهای تولید ویدئوی AI در هر روز به ریال؛ ساخت کار تازه‌ای که از این سقف بگذرد رد می‌شود.",
    labelEn: "Daily AI video budget cap (rial)",
    descriptionEn:
      "Total committable cost of AI video jobs per day in rial; creating a job that exceeds this cap is rejected.",
  },
  video_ai_max_daily_jobs_per_user: {
    group: "content",
    type: "number",
    defaultValue: 5,
    min: 1,
    max: 50,
    labelFa: "سقف کار روزانهٔ هر کاربر ویدئوی AI",
    descriptionFa: "بیشترین تعداد کار تولید ویدئوی AI که هر کاربر در یک روز می‌تواند بسازد.",
    labelEn: "Daily AI video jobs per user",
    descriptionEn: "Maximum number of AI video jobs a user may create in one day.",
  },
  video_ai_max_concurrent_jobs: {
    group: "content",
    type: "number",
    defaultValue: 2,
    min: 1,
    max: 20,
    labelFa: "سقف کارهای هم‌زمان ویدئوی AI",
    descriptionFa:
      "بیشترین تعداد کار فعال (از صف تا تأیید) که هم‌زمان می‌توانند در خط تولید ویدئوی AI باشند؛ از هدررفت بودجه و بار اضافه جلوگیری می‌کند.",
    labelEn: "Concurrent AI video job limit",
    descriptionEn:
      "Maximum active jobs (queued through approved) allowed in the AI video pipeline at once; prevents wasted budget and overload.",
  },
  video_ai_provider_allowlist: {
    group: "content",
    type: "text",
    defaultValue: "local",
    maxLength: 200,
    labelFa: "فهرست مجاز ارائه‌دهندهٔ ویدئوی AI",
    descriptionFa:
      "نام ارائه‌دهنده‌های مجاز جداشده با ویرگول (پیش‌فرض local). درخواست کار با ارائه‌دهندهٔ خارج از این فهرست رد می‌شود.",
    labelEn: "AI video provider allowlist",
    descriptionEn:
      "Comma-separated allowed video providers (default local). A job using a provider outside this list is rejected.",
  },
  video_ai_model_allowlist: {
    group: "content",
    type: "text",
    defaultValue: "template-v1",
    maxLength: 200,
    labelFa: "فهرست مجاز مدل ویدئوی AI",
    descriptionFa:
      "نام مدل‌های مجاز جداشده با ویرگول (پیش‌فرض template-v1). درخواست کار با مدل خارج از این فهرست رد می‌شود.",
    labelEn: "AI video model allowlist",
    descriptionEn:
      "Comma-separated allowed video models (default template-v1). A job using a model outside this list is rejected.",
  },
} as const satisfies Record<string, RuntimeSettingDefinition>;

export type RuntimeSettingKey = keyof typeof RUNTIME_SETTINGS;

export type BooleanSettingKey = {
  [K in RuntimeSettingKey]: (typeof RUNTIME_SETTINGS)[K]["type"] extends "boolean" ? K : never;
}[RuntimeSettingKey];

export type NumberSettingKey = {
  [K in RuntimeSettingKey]: (typeof RUNTIME_SETTINGS)[K]["type"] extends "number" ? K : never;
}[RuntimeSettingKey];

export type TextSettingKey = {
  [K in RuntimeSettingKey]: (typeof RUNTIME_SETTINGS)[K]["type"] extends "text" ? K : never;
}[RuntimeSettingKey];

export interface RuntimeSettingView {
  key: RuntimeSettingKey;
  group: string;
  labelFa: string;
  descriptionFa: string;
  labelEn: string;
  descriptionEn: string;
  type: "boolean" | "number" | "text";
  value: boolean | number | string;
  min?: number;
  max?: number;
  maxLength?: number;
  updatedBy: string | null;
  updatedAt: string | Date | null;
}

interface SettingRow {
  value: unknown;
  updated_by: string | null;
  updated_at: string | Date;
}

export function isRuntimeSettingKey(key: string): key is RuntimeSettingKey {
  return Object.prototype.hasOwnProperty.call(RUNTIME_SETTINGS, key);
}

/**
 * مقدار فعلی یک تنظیم؛ نبود ردیف یا خطای DB یعنی پیش‌فرض تعریف‌شده در رجیستری
 * (همان رفتار فعلی برنامه) تا خرابی جدول تنظیم‌ها سرویس را از کار نیندازد.
 */
export function readSettingValue(db: Db, key: BooleanSettingKey): Promise<boolean>;
export function readSettingValue(db: Db, key: NumberSettingKey): Promise<number>;
export function readSettingValue(db: Db, key: TextSettingKey): Promise<string>;
export async function readSettingValue(
  db: Db,
  key: RuntimeSettingKey,
): Promise<boolean | number | string> {
  const definition = RUNTIME_SETTINGS[key];
  try {
    const result = await db.query<SettingRow>(`SELECT value, updated_by, updated_at FROM app_settings WHERE key = $1`, [
      key,
    ]);
    const value = result.rows[0]?.value;
    return isValidSettingValue(definition, value)
      ? (value as boolean | number | string)
      : definition.defaultValue;
  } catch {
    return definition.defaultValue;
  }
}

/** همه تنظیم‌های رجیستری با مقدار فعلی DB (یا پیش‌فرض) برای پنل ادمین. */
export async function listSettings(db: Db): Promise<RuntimeSettingView[]> {
  let rows: SettingRow[] = [];
  try {
    const result = await db.query<SettingRow & { key: string }>(`SELECT key, value, updated_by, updated_at FROM app_settings`);
    rows = result.rows;
  } catch {
    rows = [];
  }
  const byKey = new Map(rows.map((row) => [(row as SettingRow & { key: string }).key, row]));
  return (Object.keys(RUNTIME_SETTINGS) as RuntimeSettingKey[]).map((key) => {
    const definition = RUNTIME_SETTINGS[key];
    const row = byKey.get(key);
    return {
      key,
      group: definition.group,
      labelFa: definition.labelFa,
      descriptionFa: definition.descriptionFa,
      labelEn: definition.labelEn,
      descriptionEn: definition.descriptionEn,
      type: definition.type,
      ...(definition.type === "number" ? { min: definition.min, max: definition.max } : {}),
      ...(definition.type === "text" ? { maxLength: definition.maxLength } : {}),
      value: isValidSettingValue(definition, row?.value)
        ? (row?.value as boolean | number | string)
        : definition.defaultValue,
      updatedBy: row?.updated_by ?? null,
      updatedAt: row?.updated_at ?? null,
    };
  });
}
