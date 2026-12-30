import { promisify } from "node:util";
import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

/** نسخهٔ async scrypt (promisified) تا event loop بلاک نشود. */
const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: { cost?: number; blockSize?: number; parallelization?: number; maxmem?: number },
) => Promise<Buffer>;

/** OTP هرگز خام ذخیره نمی‌شود؛ scrypt با نمک تصادفی. */
export async function hashOtp(code: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(code, salt, 32)).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export async function verifyOtpHash(code: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  if (expected.length === 0) return false;
  const actual = await scryptAsync(code, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * کلید جست‌وجوی کد کلاس (فاز ۷ تکمیل): HMAC-SHA256 قطعی با pepper مشتق از
 * JWT_SECRET محیط سرور (OWASP Password Storage: pepper هرگز در دیتابیس نیست).
 * کد خام و pepper ذخیره نمی‌شوند؛ با این کلید عضویت با یک جست‌وجوی ایندکس‌دار
 * انجام می‌شود و دیگر لازم نیست برای هر تلاش، scrypt همه کلاس‌ها سنجیده شود.
 * چرخش JWT_SECRET یعنی کدهای قبلی باطل و باید بازسازی شوند.
 */
export function classJoinCodeLookup(code: string, jwtSecret: string): string {
  const pepper = createHash("sha256").update(`dana:class-join-code:v1:${jwtSecret}`).digest();
  return createHmac("sha256", pepper).update(code.trim().toUpperCase()).digest("hex");
}
