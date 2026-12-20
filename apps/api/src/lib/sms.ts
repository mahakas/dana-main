import type { Env } from "../env.js";

/**
 * ارسال پیامک کد ورود.
 *
 * - `console`: فقط توسعه؛ متن در لاگ نمی‌رود (کد OTP راز است).
 * - `kavenegar`: درگاه ایرانی کاوه‌نگار با REST API؛ کلید فقط از env می‌آید.
 *
 * در production اگر ارائه‌دهندهٔ واقعی تنظیم نشده باشد، درخواست OTP باید با
 * خطای صریح ۵۰۳ رد شود، نه اینکه کد ساخته و ذخیره شود ولی هرگز به کاربر نرسد.
 */
export interface SmsSender {
  readonly name: string;
  /** در production بودن ارسال واقعی؛ `console` در production مجاز نیست. */
  readonly isReal: boolean;
  send(phone: string, message: string): Promise<void>;
}

export const SMS_TIMEOUT_MS = 10_000;

export function createSmsSender(env: Env, fetchImpl: typeof fetch = fetch): SmsSender {
  if (env.SMS_PROVIDER === "kavenegar") {
    if (!env.KAVENEGAR_API_KEY) {
      throw new Error("SMS_PROVIDER=kavenegar است ولی KAVENEGAR_API_KEY تنظیم نشده است.");
    }
    const base = env.KAVENEGAR_BASE_URL.replace(/\/+$/, "");
    const apiKey = env.KAVENEGAR_API_KEY;
    return {
      name: "kavenegar",
      isReal: true,
      async send(phone, message) {
        const params = new URLSearchParams({ receptor: phone, message });
        if (env.KAVENEGAR_SENDER) params.set("sender", env.KAVENEGAR_SENDER);
        let response: Response;
        try {
          response = await fetchImpl(`${base}/${encodeURIComponent(apiKey)}/sms/send.json`, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: params.toString(),
            signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
          });
        } catch {
          // جزئیات شبکه ممکن است کلید را در URL داشته باشد؛ فقط پیام عمومی.
          throw new Error("ارتباط با سرویس پیامک برقرار نشد.");
        }
        if (!response.ok) {
          throw new Error(`سرویس پیامک پاسخ ${response.status} داد.`);
        }
        const body = (await response.json().catch(() => null)) as
          | { return?: { status?: number } }
          | null;
        if (body?.return?.status !== 200) {
          throw new Error("سرویس پیامک ارسال را نپذیرفت.");
        }
      },
    };
  }
  return {
    name: "console",
    isReal: false,
    async send() {
      // توسعه: کد در پاسخ devCode برمی‌گردد؛ هیچ چیز حساسی لاگ نمی‌شود.
    },
  };
}
