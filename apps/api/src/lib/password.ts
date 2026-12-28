import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * هش رمز عبور با scrypt و نمک تصادفی (OWASP Password Storage Cheat Sheet:
 * الگوریتم کند حافظه‌سخت، نمک یکتا برای هر رمز، مقایسهٔ زمان‌ثابت).
 * قالب ذخیره: scrypt$<salt hex>$<hash hex>؛ رمز خام هرگز ذخیره یا لاگ نمی‌شود.
 */
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES).toString("hex");
  const hash = scryptSync(password, salt, KEY_LENGTH).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  if (expected.length === 0) return false;
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** هش ساختگی برای هم‌زمان‌سازی زمان پاسخ وقتی کاربر پیدا نشد (جلوگیری از شمارش ایمیل). */
export function burnPasswordTime(password: string): void {
  scryptSync(password, "dana-dummy-salt-0000", KEY_LENGTH);
}
