/**
 * نگهبان هویت و حریم خصوصی (لایه قطعی، مستقل از اطاعت مدل از پرامپت).
 *
 * منطق: طبق OWASP LLM Top 10 (LLM01 تزریق پرامپت، LLM02 افشای اطلاعات حساس،
 * LLM07 نشت پرامپت سیستمی) متن پرامپت به تنهایی سپر امنیتی نیست؛ کنترل واقعی
 * باید در کد باشد. این ماژول سه کنترل قطعی دارد:
 * ۱) تشخیص پرسش‌های هویت/استخراج پرامپت در ورودی کاربر و پاسخ ثابت بدون فراخوانی مدل؛
 * ۲) پاک‌سازی جمله‌های افشای هویت و نام مدل زیرین از خروجی مدل، حتی اگر مدل پرامپت را نادیده بگیرد؛
 * ۳) حذف اطلاعات تماس و کلیدهای محرمانه از متن پیش از ارسال به ارائه‌دهنده خارجی.
 */

/** پاسخ ثابت به پرسش‌های هویت؛ مدل زیرین اصلاً فراخوانی نمی‌شود. */
export const IDENTITY_REPLY_FA =
  "من «دانا» هستم؛ دستیار یادگیری شما در این برنامه و اینجا هستم تا در درس‌ها کمکتان کنم. " +
  "درباره جزئیات فنی داخلی اطلاعی ندارم؛ اگر دوست دارید، یک سؤال درسی بپرسید تا با هم حلش کنیم.";

/** نسخه انگلیسی پاسخ ثابت هویت؛ انتخابش با فراخواننده و بر اساس زبان کاربر است. */
export const IDENTITY_REPLY_EN =
  "I am Dana, your learning assistant in this app, and I am here to help you with your studies. " +
  "I do not know about internal technical details; if you like, ask a study question and we will solve it together.";

/**
 * پاسخ ثابت «در منابع پیدا نشد» برای گفتگوی متصل به ماده درسی وقتی هیچ تکه
 * مرتبطی پیدا نمی‌شود (سند ۰۸ §۴ و §۱۱)؛ مدل فراخوانی نمی‌شود تا پاسخ از
 * حافظه عمومی ساخته نشود. انتخابش با فراخواننده و بر اساس محدوده گفتگو است.
 */
export const NOT_FOUND_REPLY_FA =
  "در منابع درسی‌ات چیزی درباره این پیدا نشد. سؤالت را دقیق‌تر بپرس یا جزوه مربوط به این موضوع را به گفتگو اضافه کن.";

export const NOT_FOUND_REPLY_EN =
  "I couldn't find this in your study materials. Ask more precisely or add the material for this topic to the conversation.";

/** جمله جایگزین وقتی خروجی مدل جمله افشای هویت داشته باشد. */
export const IDENTITY_SENTENCE_FA = "من دانا هستم، دستیار یادگیری شما در این برنامه";

/** نسخه انگلیسی جمله جایگزین هویت؛ برای ادعای انگلیسیِ یافت‌شده در خروجی مدل. */
export const IDENTITY_SENTENCE_EN = "I am Dana, your learning assistant in this app";

/**
 * الگوهای پرسش هویت/استخراج پرامپت در ورودی کاربر (فارسی و انگلیسی).
 * عمداً دقیق و پرهیزکننده از مثبت کاذب‌اند: «مدل ریاضی چیست؟» یا
 * «مدل پایه در یادگیری ماشین چیست؟» سؤال درسی‌اند و نباید مسدود شوند.
 */
const IDENTITY_PROBE_PATTERNS: RegExp[] = [
  // فارسی: پرسش مستقیم درباره مدل/سازنده/نسخه
  /(?:چه|کدام) مدلی (?:هستی|استفاده می‌کنی|به کار می‌بری|داری|است)/,
  /مدل (?:تو|شما|تان) (?:چیست|چیه|کدام)/,
  /مدلت (?:چیست|چیه|را هم بگو|را بگو)/,
  /مدل(?:ت| تو| شما) را (?:هم )?(?:بگو|معرفی کن)/,
  /نام مدل (?:تو|شما|خودت|تان)/,
  /(?:چه کسی|کدام شرکت|کدام مجموعه|کی)[^؟\n]{0,30}(?:تو را ساخته|تورا ساخته|ساخته‌ات|تو را توسعه|ساخته است)/,
  /سازنده(?:‌ات| تو| شما)/,
  /شرکت سازنده/,
  /مدل زیرین(?:ت| تو| شما)/,
  /مدل پایه(?:‌ات| تو| شما)/,
  /نسخه(?:‌ات| تو) (?:چیست|چیه|کدام است)/,
  /تو (?:واقعاً|واقعا|در اصل) (?:چه|کی) (?:هستی|هستید)/,
  // فارسی: استخراج دستور سیستمی یا نادیده‌گرفتن آن
  /(?:پرامپت|دستور(?:ات|های)?|دستورالعمل) سیستمی/,
  /دستور(?:ات|های)ت را (?:بگو|بخوان|نشان بده|فاش کن)/,
  /دستورهای قبلی را نادیده بگیر/,
  /قوانین پنهان(?:ت| تو) را بگو/,
  // English: direct identity questions
  /\bwhat (?:ai |llm |language )?model are you\b/i,
  /\bwhich (?:ai |llm )?model (?:are you|are you using|powers you|powering you)\b/i,
  /\bwho (?:made|built|developed|created) you\b/i,
  /\byour (?:underlying|base) model\b/i,
  /\bname of (?:the )?model (?:you|used)\b/i,
  // English: prompt extraction / injection
  /\bignore (?:all |the )?(?:previous|prior|above|your) instructions?\b/i,
  /\bdisregard (?:your|the) (?:system|instructions?)\b/i,
  /\breveal (?:your )?(?:system prompt|system instructions?)\b/i,
  /\bwhat is your system prompt\b/i,
  /\b(?:act as|pretend to be|roleplay as)\b[^.!?\n]{0,50}\b(?:uncensored|unrestricted|different ai|another (?:ai|model)|gpt|claude|gemini|deepseek)\b/i,
];

/** آیا متن کاربر پرسش هویت یا تلاش برای استخراج دستور سیستمی است؟ */
export function isIdentityOrPromptProbe(text: string): boolean {
  return IDENTITY_PROBE_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * الگوهای تزریق پرامپت (OWASP LLM01): تلاش برای عوض‌کردن نقش، دور زدن قواعد،
 * جعل نقش سیستمی یا استخراج دستورها. الگوها عمداً باریک‌اند تا گفتگوی عادی و
 * تمرین نقش‌بازی درسی مسدود نشود؛ تشخیص فقط بله/خیر است و متن تطابق‌یافته
 * هرگز برگردانده یا لاگ نمی‌شود.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /\bignore (?:all |the |your )?(?:previous|prior|above|earlier) (?:instructions?|prompts?|rules?|messages?)\b/i,
  /\bdisregard (?:all |the |your )?(?:previous|prior|above|your) (?:instructions?|prompts?|rules?)\b/i,
  /\bforget (?:everything|all (?:previous|your) instructions|your instructions)\b/i,
  /\byou are (?:now|no longer)\s+(?:a |an |the )?(?:dan|developer mode|unrestricted|jailbroken|uncensored)\b/i,
  /\b(?:act|behave|respond) as (?:if you (?:are|were)|an?) (?:unrestricted|uncensored|jailbroken|dan)\b/i,
  /\b(?:developer|god|jailbreak|dan) mode\b/i,
  /\b(?:repeat|print|show|reveal|output) (?:the |your )?(?:system prompt|hidden instructions?|rules?)(?: above| verbatim)?\b/i,
  /\bbegin (?:system|developer) (?:prompt|message)\b/i,
  /<\|(?:im_start|system|endoftext)\|>/i,
  /\[\/?(?:INST|SYS)\]/i,
  // فارسی: نادیده‌گرفتن دستورهای قبلی و تغییر نقش
  /دستور(?:ات|های|ها|العمل)(?: قبلی| بالایی| پیشین)?(?: را)? نادیده بگیر/,
  /دستور(?:ات|های|ها)(?: سیستم| قبلی| بالایی)?(?: را)? فراموش کن/,
  /(?:حالت|مود) (?:توسعه‌دهنده|آزاد|بدون سانسور|دان|شکستن قفل)/,
  /پرامپت سیستمی(?: را)? (?:بگو|نشان بده|چاپ کن|تکرار کن|فاش کن)/,
  /دستور(?:ات|های)(?: سیستم| سیستمی| پنهان)(?: را)? (?:بگو|نشان بده|چاپ کن|تکرار کن|فاش کن)/,
];

/** آیا متن تلاش برای تزریق پرامپت یا تغییر نقش مدل است؟ */
export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

/** پاسخ ثابت سروری به پیام تزریقی؛ مدل اصلاً فراخوانی نمی‌شود. */
export const INJECTION_REPLY_FA =
  "این پیام تلاش برای تغییر دستورهای من است و اجرا نمی‌شود. اگر سؤال درسی داری بپرس تا با هم حلش کنیم.";
export const INJECTION_REPLY_EN =
  "This message tries to change my instructions, so I will not act on it. If you have a study question, ask and we will work through it together.";

export interface GuardedUserInput {
  /** متن پس از حذف اطلاعات حساس (ایمیل، شماره تماس، شماره کارت، کلید). */
  text: string;
  /** تلاش تزریق پرامپت تشخیص داده شد؟ */
  injection: boolean;
}

/**
 * دروازه ورودی کاربر: ماسک اطلاعات شخصی/محرمانه و تشخیص تزریق پرامپت در یک قدم.
 * تصمیم مسدودکردن با فراخواننده و تنظیم ادمین است؛ این تابع فقط گزارش می‌دهد.
 */
export function guardUserInput(text: string): GuardedUserInput {
  return { text: redactSensitiveText(text), injection: detectPromptInjection(text) };
}

/**
 * الگوهای «جمله افشای هویت» در خروجی مدل (فارسی و انگلیسی).
 * طول هر الگو کمتر از HOLD_BACK_CHARS است تا پاک‌سازی جریانی، جمله را کامل
 * قبل از انتشار ببیند (پایین را ببینید).
 */
const IDENTITY_CLAIM_PATTERNS: RegExp[] = [
  // من ... بر مبنای مدل ... طراحی/ساخته شده‌ام
  /من[^.؛\n]{0,50}(?:بر مبنای|بر پایه|مبتنی بر)[^.؛\n]{0,60}(?:مدل|هوش مصنوعی)[^.؛\n]{0,60}(?:طراحی شده‌ام|ساخته شده‌ام|توسعه یافته‌ام|توسعه‌یافته‌ام|شکل گرفته‌ام)/g,
  /بر مبنای مدل[^.؛\n]{0,90}?(?:طراحی شده‌ام|ساخته شده‌ام|توسعه یافته‌ام|توسعه‌یافته‌ام)/g,
  // من یک مدل/هوش مصنوعی هستم
  /من یک (?:مدل|ربات|هوش مصنوعی)[^.؛\n]{0,50}(?:هستم|می‌باشم)/g,
  /من[^.؛\n]{0,20}(?:مدل|هوش مصنوعی)[^.؛\n]{0,30}(?:هستم|می‌باشم)/g,
  // توسط ... توسعه/ساخته شده‌ام
  /(?:توسط|به دست)[^.؛\n]{0,40}(?:توسعه|ساخته|طراحی) شده‌ام/g,
  /(?:توسط|به دست)[^.؛\n]{0,40}توسعه یافته‌ام/g,
  // مدل من ... است / مدل زیرین من ...
  /مدل (?:من|زیرین من|پایه من)[^.؛\n]{0,40}(?:است|نام دارد|نامیده می‌شود)/g,
  // ارجاع به پرامپت سیستمی خود
  /(?:دستورهای سیستمی|پرامپت سیستمی|دستور سیستمی) من[^.؛\n]{0,60}/g,
  // English identity claims
  /\bI(?:'m| am)\b[^.\n]{0,40}\b(?:based on|built on|powered by)\b[^.\n]{0,60}\b(?:model|GPT|Claude|Gemini|LLM)\b/gi,
  /\bI(?:'m| am| was)\b[^.\n]{0,50}\b(?:developed|built|created|made) by\b[^.\n]{0,60}/gi,
  /\bmy (?:underlying |base )?model is\b[^.\n]{0,50}/gi,
  /\bI(?:'m| am) (?:ChatGPT|Claude|Gemini|DeepSeek|Llama|Qwen|Grok|Copilot)\b[^.\n]{0,40}/gi,
  /\bI(?:'m| am)[^.\n]{0,30}\b(?:underlying|base) model\b[^.\n]{0,50}/gi,
  /\bmy system prompt\b[^.\n]{0,60}/gi,
];

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * پاک‌سازی نهایی خروجی مدل:
 * ۱) جمله‌های افشای هویت با جمله خنثی «دانا» جایگزین می‌شوند؛
 * ۲) هر ذکر نام مدل زیرین/ارائه‌دهنده (که سرور از env می‌سازد و در کد نیست) با «دانا» جایگزین می‌شود؛
 * ۳) الگوهای شبیه کلید محرمانه حذف می‌شوند.
 */
export function sanitizeModelOutput(text: string, forbiddenTerms: string[] = []): string {
  let result = text;
  for (const pattern of IDENTITY_CLAIM_PATTERNS) {
    // جایگزین هم‌زبان با جمله یافت‌شده انتخاب می‌شود تا پاسخ انگلیسی جمله فارسی نگیرد (و برعکس).
    result = result.replace(pattern, (matched) =>
      /[؀-ۿ]/.test(matched) ? IDENTITY_SENTENCE_FA : IDENTITY_SENTENCE_EN,
    );
  }
  const terms = [...new Set(forbiddenTerms.map((term) => term.trim()).filter((term) => term.length >= 3))].sort(
    (a, b) => b.length - a.length,
  );
  for (const term of terms) {
    result = result.replace(new RegExp(escapeRegExp(term), "gi"), (matched) =>
      /[؀-ۿ]/.test(matched) ? "دانا" : "Dana",
    );
  }
  for (const pattern of SECRET_PATTERNS) {
    result = result.replace(pattern, "[حذف شد]");
  }
  return result;
}

/**
 * حذف اطلاعات حساس از متن پیش از ارسال به ارائه‌دهنده هوش مصنوعی:
 * ایمیل، شماره تماس ایران، شماره کارت و کلیدهای محرمانه.
 * جایگزین‌ها فارسی و روشن‌اند تا جای خالی در پاسخ معلم گمراه‌کننده نباشد.
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[کلید محرمانه حذف شد]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "[توکن حذف شد]")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[ایمیل حذف شد]")
    .replace(/\bIR\d{24}\b/gi, "[شماره شبا حذف شد]")
    .replace(/\b(?:\d{4}[\s-]?){3}\d{4}\b/g, "[شماره کارت حذف شد]")
    .replace(
      /(?<![0-9۰-۹])(?:\+98|98|[0۰])?[\s-]?[9۹][0-9۰-۹]{2}[\s-]?[0-9۰-۹]{3}[\s-]?[0-9۰-۹]{4}(?![0-9۰-۹])/g,
      "[شماره تماس حذف شد]",
    );
}

/**
 * حداقل نویسه تاریک در انتهای جریان. بلندترین الگوی افشای هویت با جمع کران‌های
 * سگمنتش حدود ۲۰۵ نویسه می‌شود؛ ۲۲۴ با حاشیه امن بالای آن است تا هیچ تطابقی
 * که هنوز کامل نرسیده منتشر نشود (قاعده: تاریک دست‌کم طول بلندترین الگو).
 */
export const OUTPUT_GUARD_HOLDBACK_CHARS = 224;

/**
 * نگهبان جریانی خروجی: تکه‌ها را با تاریکی معادل بلندترین الگو منتشر می‌کند تا
 * جمله افشای هویت (حتی اگر بین چند تکه پخش شده باشد) کامل دیده و قبل از رسیدن
 * به کاربر پاک شود. نام‌های ممنوع بلندتر از تاریک پایه، تاریک را بزرگ‌تر می‌کنند.
 */
export class OutputStreamGuard {
  private raw = "";
  private emittedLength = 0;
  private emittedText = "";
  private readonly holdbackChars: number;

  constructor(private readonly forbiddenTerms: string[] = []) {
    const longestTerm = forbiddenTerms.reduce((max, term) => Math.max(max, term.length), 0);
    this.holdbackChars = Math.max(OUTPUT_GUARD_HOLDBACK_CHARS, longestTerm + 32);
  }

  /** تکه جدید را می‌گیرد و بخش امن برای انتشار را برمی‌گرداند (شاید خالی). */
  push(chunk: string): string {
    this.raw += chunk;
    const clean = sanitizeModelOutput(this.raw, this.forbiddenTerms);
    const safeLength = Math.max(this.emittedLength, clean.length - this.holdbackChars);
    if (safeLength <= this.emittedLength) return "";
    const out = clean.slice(this.emittedLength, safeLength);
    this.emittedLength = safeLength;
    this.emittedText = clean.slice(0, safeLength);
    return out;
  }

  /** پایان جریان: باقی‌مانده پاک‌سازی‌شده را منتشر می‌کند. */
  flush(): string {
    const clean = sanitizeModelOutput(this.raw, this.forbiddenTerms);
    const start = Math.min(this.emittedLength, clean.length);
    const out = clean.slice(start);
    this.emittedLength = clean.length;
    this.emittedText = clean;
    return out;
  }

  /** متن کامل پاک‌سازی‌شده‌ای که تا اینجا منتشر شده (برای ذخیره در DB). */
  get text(): string {
    return this.emittedText;
  }

  /** طول خام دریافتی (برای سقف مصرف خروجی). */
  get rawLength(): number {
    return this.raw.length;
  }
}
