import { config as loadDotenv } from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";

loadDotenv();
// وقتی API از پوشه apps/api اجرا می‌شود، .env ریشه مخزن هم خوانده شود.
loadDotenv({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

/** مقدار پیش‌فرض فقط برای توسعه؛ در production باید JWT_SECRET واقعی تنظیم شود. */
export const DEV_JWT_SECRET = "dev-only-secret-change-me-please";

const boolFromString = (fallback: "true" | "false") =>
  z
    .string()
    .default(fallback)
    .transform((value) => value === "true" || value === "1");

/**
 * تفسیر TRUST_PROXY برای Fastify: پیش‌فرض امن false است تا هدر جعلی
 * X-Forwarded-For نتواند سقف نرخ IP را دور بزند. پشت پراکسی معتبر، نشانی
 * پراکسی (مثلاً loopback یا IP/CIDR یا فهرست جدا با کاما) تنظیم شود؛
 * true فقط وقتی API مستقیماً از بیرون در دسترس نیست.
 */
export function parseTrustProxy(raw: string): boolean | string | string[] {
  const value = raw.trim();
  const lower = value.toLowerCase();
  if (lower === "" || lower === "0" || lower === "false" || lower === "off" || lower === "no") {
    return false;
  }
  if (lower === "1" || lower === "true" || lower === "on" || lower === "yes") {
    return true;
  }
  const entries = value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) return false;
  return entries.length === 1 ? (entries[0] as string) : entries;
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(3001),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  /** پراکسی معتبر برای X-Forwarded-For؛ false پیش‌فرض امن، یا true / IP / CIDR / فهرست با کاما. */
  TRUST_PROXY: z.string().default("false"),
  DATABASE_URL: z.string().default("postgres://dana:dana@localhost:5432/dana"),
  JWT_SECRET: z
    .string()
    .min(16, "JWT_SECRET باید حداقل ۱۶ نویسه باشد")
    .default(DEV_JWT_SECRET),
  ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),
  OTP_DEV_CODE: z
    .string()
    .regex(/^\d{6}$/, "OTP_DEV_CODE باید ۶ رقم باشد")
    .default("123456"),
  AI_PROVIDER: z.string().default("mock"),
  AI_BASE_URL: z.string().default("http://localhost:8000/v1"),
  AI_API_KEY: z.string().default(""),
  AI_CHAT_MODEL: z.string().default("dana-tutor"),
  AI_EMBED_MODEL: z.string().default("dana-embed"),
  /** سرویس بردار جدا از چت (مثلاً TEI محلی BGE-M3)؛ خالی یعنی همان AI_BASE_URL. */
  EMBEDDING_BASE_URL: z.string().default(""),
  EMBEDDING_API_KEY: z.string().default(""),
  EMBEDDING_MODEL: z.string().default(""),
  /** سرویس رتبه‌بندی دوبارهٔ TEI برای کراس‌انکودر (مثلاً http://localhost:8082)؛ خالی یعنی بدون rerank. */
  RERANK_BASE_URL: z.string().default(""),
  RERANK_API_KEY: z.string().default(""),
  /** دروازهٔ LiteLLM برای مدیریت مدل/کلید/بودجه از پنل ادمین. */
  LITELLM_BASE_URL: z.string().default("http://localhost:4000"),
  LITELLM_MASTER_KEY: z.string().default(""),
  /** دیتابیس مصرف دروازه (همان لیتLM در Postgres)؛ خالی یعنی گزارش مصرف خاموش. */
  LITELLM_DATABASE_URL: z.string().default(""),
  /** نرخ نمایشی برای گزارش تومانی مصرف. */
  TOMAN_PER_1K_TOKENS: z.coerce.number().nonnegative().default(700),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  PAYMENT_PROVIDER: z.enum(["mock", "zarinpal", "zibal"]).default("mock"),
  ZARINPAL_MERCHANT_ID: z.string().default(""),
  /** merchant زیبال؛ حساب تست رسمی رشته «zibal» است. راز نیست ولی فقط از env می‌آید. */
  ZIBAL_MERCHANT: z.string().default(""),
  /** توکن دسترسی بازپرداخت زرین‌پال (نشست شخصی در پنل زرین‌پال)؛ راز است، فقط env. */
  ZARINPAL_ACCESS_TOKEN: z.string().default(""),
  ZARINPAL_SANDBOX: boolFromString("true"),
  PUBLIC_URL: z.string().default("http://localhost:3001"),
  STORAGE_DIR: z.string().default("./.data/uploads"),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(20),
  /** فضای ذخیره‌سازی سازگار با S3 (RustFS/MinIO در dev، هر S3 دیگر در production)؛ خالی یعنی دیسک محلی. رازها فقط env. */
  S3_ENDPOINT: z.string().default(""),
  /** نشانی عمومی که مرورگر کاربر به آن presigned PUT می‌کند؛ خالی یعنی presigned فعال نیست و آپلود multipart می‌ماند. */
  S3_PUBLIC_ENDPOINT: z.string().default(""),
  S3_BUCKET: z.string().default("dana-files"),
  S3_REGION: z.string().default("us-east-1"),
  S3_ACCESS_KEY: z.string().default(""),
  S3_SECRET_KEY: z.string().default(""),
  S3_FORCE_PATH_STYLE: boolFromString("true"),
  /**
   * رونویسی گفتار سمت سرور (فاز ۶، سند ۰۸ §۷): اگر STT_BASE_URL تنظیم باشد صدا به
   * endpoint سازگار با OpenAI یعنی POST {base}/audio/transcriptions می‌رود؛ وگرنه
   * اسکریپت محلی faster-whisper با WHISPER_PYTHON اجرا می‌شود. این‌ها تنظیم
   * زیرساختی‌اند (مدل باید روی سرور دانلود شود) و عمداً در پنل ادمین نیستند؛
   * روشن/خاموش و سقف‌هایش از media_* در رجیستری تنظیمات کنترل می‌شود.
   */
  STT_BASE_URL: z.string().default(""),
  STT_API_KEY: z.string().default(""),
  STT_MODEL: z.string().default("whisper-1"),
  WHISPER_PYTHON: z.string().default("python3"),
  WHISPER_MODEL: z.string().default("large-v3"),
  /**
   * صداسازی متن (TTS) پادکست (فاز ۶): اگر TTS_BASE_URL تنظیم باشد POST
   * {base}/audio/speech فراخوانی می‌شود؛ وگرنه Piper محلی با PIPER_BIN اجرا
   * می‌شود و صداها با PIPER_VOICE_A/B (نام صدا یا مسیر فایل onnx) می‌آیند.
   * دو صدای محلی فارسی روی میزبان برای گویندگان A و B استفاده می‌شوند.
   */
  TTS_BASE_URL: z.string().default(""),
  TTS_API_KEY: z.string().default(""),
  TTS_MODEL: z.string().default("tts-1"),
  /** نام صدای HTTP برای گوینده A و B (فقط وقتی TTS_BASE_URL تنظیم است). */
  TTS_VOICE_A: z.string().default("alloy"),
  TTS_VOICE_B: z.string().default("echo"),
  /** OCR خارجی اختیاری: endpoint سازگار با OpenAI با ورودی تصویر. خالی یعنی OCR محلی. */
  OCR_BASE_URL: z.string().default(""),
  OCR_API_KEY: z.string().default(""),
  OCR_MODEL: z.string().default(""),
  PIPER_BIN: z.string().default("piper"),
  PIPER_VOICE_A: z.string().default("fa_IR-amir-medium"),
  PIPER_VOICE_B: z.string().default("fa_IR-ganji-medium"),
  /** صدای Piper برای متن انگلیسی؛ اگر متن حرف فارسی نداشته باشد این صدا استفاده می‌شود. */
  PIPER_VOICE_EN: z.string().default("en_US-lessac-medium"),
  /** باینری‌های FFmpeg برای تبدیل/چسباندن صدا (سند ۰۸ §۷)؛ پیش‌فرض از PATH. */
  FFMPEG_BIN: z.string().default("ffmpeg"),
  FFPROBE_BIN: z.string().default("ffprobe"),
  /**
   * ایمیل رضایت والد (فاز ۷ تکمیل، سند ۱۱): SMTP فقط از env؛ خالی یعنی ارسال
   * ایمیل تنظیم نشده و رضایت فقط با والد لینک‌شده و تأیید کد ثبت می‌شود.
   * روشن/خاموش تلاش ارسال از تنظیم parent_consent_email_enabled در پنل ادمین است.
   */
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: boolFromString("false"),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  SMTP_FROM: z.string().default(""),
  /**
   * ارسال پیامک OTP: console فقط توسعه است؛ kavenegar درگاه ایرانی واقعی.
   * در production با console، درخواست کد با ۵۰۳ رد می‌شود (کد بی‌صدا ساخته نمی‌شود).
   */
  SMS_PROVIDER: z.enum(["console", "kavenegar"]).default("console"),
  KAVENEGAR_API_KEY: z.string().default(""),
  KAVENEGAR_SENDER: z.string().default(""),
  KAVENEGAR_BASE_URL: z.string().default("https://api.kavenegar.com/v1"),
  /**
   * بستهٔ اندروید TWA و IAP (سند ۰۶): نام بسته عمومی است و در assetlinks و
   * بررسی مالکیت خرید فروشگاه استفاده می‌شود. کلیدهای RSA و توکن دسترسی
   * فروشگاه راز هستند و فقط از env می‌آیند، هرگز در app_settings یا مخزن نیستند.
   */
  ANDROID_PACKAGE_NAME: z.string().default("ir.dana.app"),
  BAZAAR_PACKAGE_NAME: z.string().default("ir.dana.app"),
  BAZAAR_RSA_PUBLIC_KEY: z.string().default(""),
  MYKET_PACKAGE_NAME: z.string().default("ir.dana.app"),
  MYKET_RSA_PUBLIC_KEY: z.string().default(""),
  MYKET_ACCESS_TOKEN: z.string().default(""),
  MYKET_API_BASE: z.string().default("https://developer.myket.ir"),
  /** توکن خواندن /metrics؛ خالی یعنی metrics فقط در توسعه روی loopback باز است. */
  METRICS_TOKEN: z.string().default(""),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("؛ ");
    throw new Error(`پیکربندی محیط نامعتبر است: ${details}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production" && env.JWT_SECRET === DEV_JWT_SECRET) {
    throw new Error("JWT_SECRET در محیط production باید مقدار امن و یکتا داشته باشد.");
  }
  return env;
}
