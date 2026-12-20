import type { Env } from "../../env.js";
import { MockPaymentProvider } from "./mock.js";
import { ZarinpalPaymentProvider } from "./zarinpal.js";
import { ZibalPaymentProvider } from "./zibal.js";
import type { PaymentProvider } from "./types.js";

export type GatewayCode = "zarinpal" | "zibal";

/**
 * رجیستری درگاه‌ها: درگاه پیش‌فرض از env (PAYMENT_PROVIDER) می‌آید و هر درگاه
 * واقعی فقط وقتی در دسترس است که merchant آن در env تنظیم شده باشد. در محیط
 * mock، درگاه شبیه‌سازی‌شده هر دو کد را سرویس می‌دهد تا مسیر مرورگر تست شود.
 */
export interface PaymentProviderRegistry {
  /** ارائه‌دهنده پیش‌فرض محیط (mock یا درگاه env). */
  defaultProvider: PaymentProvider;
  defaultCode: "mock" | GatewayCode;
  /** ارائه‌دهنده یک درگاه واقعی؛ undefined یعنی آن درگاه در این محیط تنظیم نشده است. */
  get(code: GatewayCode): PaymentProvider | undefined;
  /** ارائه‌دهنده مناسب یک پرداخت ذخیره‌شده بر اساس ستون provider در DB. */
  forPayment(provider: string): PaymentProvider;
}

export function createPaymentProviders(env: Env): PaymentProviderRegistry {
  const mock = new MockPaymentProvider(env.PUBLIC_URL);
  const zarinpal = env.ZARINPAL_MERCHANT_ID
    ? new ZarinpalPaymentProvider({
        merchantId: env.ZARINPAL_MERCHANT_ID,
        accessToken: env.ZARINPAL_ACCESS_TOKEN,
        sandbox: env.ZARINPAL_SANDBOX,
      })
    : undefined;
  const zibal = env.ZIBAL_MERCHANT ? new ZibalPaymentProvider({ merchant: env.ZIBAL_MERCHANT }) : undefined;

  const defaultCode = env.PAYMENT_PROVIDER;
  const defaultProvider =
    defaultCode === "zarinpal" ? (zarinpal ?? mock) : defaultCode === "zibal" ? (zibal ?? mock) : mock;

  const registry: PaymentProviderRegistry = {
    defaultProvider,
    defaultCode,
    get(code) {
      if (defaultCode === "mock") return mock;
      return code === "zarinpal" ? zarinpal : zibal;
    },
    forPayment(provider) {
      if (provider === "zibal") return registry.get("zibal") ?? defaultProvider;
      if (provider === "zarinpal") return registry.get("zarinpal") ?? defaultProvider;
      return defaultProvider;
    },
  };
  return registry;
}

/** برای سازگاری با فراخوانی‌های قدیمی: فقط ارائه‌دهنده پیش‌فرض محیط. */
export function createPaymentProvider(env: Env): PaymentProvider {
  return createPaymentProviders(env).defaultProvider;
}

export type { PaymentProvider } from "./types.js";
export { MockPaymentProvider } from "./mock.js";
export { ZarinpalPaymentProvider } from "./zarinpal.js";
export { ZibalPaymentProvider } from "./zibal.js";
export { PaymentProviderError } from "./types.js";
