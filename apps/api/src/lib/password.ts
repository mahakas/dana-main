import { promisify } from "node:util";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** نسخهٔ async scrypt (promisified) تا event loop بلاک نشود. */
const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: { cost?: number; blockSize?: number; parallelization?: number; maxmem?: number },
) => Promise<Buffer>;

/**
 * هش رمز عبور با scrypt و نمک تصادفی (OWASP Password Storage Cheat Sheet:
 * الگوریتم کند حافظه‌سخت، نمک یکتا برای هر رمز، مقایسهٔ زمان‌ثابت).
 * قالب ذخیره: scrypt$<salt hex>$<hash hex>؛ رمز خام هرگز ذخیره یا لاگ نمی‌شود.
 */
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES).toString("hex");
  const hash = (await scryptAsync(password, salt, KEY_LENGTH)).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  if (expected.length === 0) return false;
  const actual = await scryptAsync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** هش ساختگی برای هم‌زمان‌سازی زمان پاسخ وقتی کاربر پیدا نشد (جلوگیری از شمارش ایمیل). */
export async function burnPasswordTime(password: string): Promise<void> {
  await scryptAsync(password, "dana-dummy-salt-0000", KEY_LENGTH);
}
