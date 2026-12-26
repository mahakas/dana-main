import { z } from "zod";
import {
  PaymentProviderError,
  type PaymentInquiryInput,
  type PaymentInquiryResult,
  type PaymentProvider,
  type PaymentRefundInput,
  type PaymentRefundResult,
  type PaymentRequestInput,
  type PaymentRequestResult,
  type PaymentVerifyInput,
  type PaymentVerifyResult,
} from "./types.js";

const ZibalRequestResponse = z.object({
  trackId: z.number().optional(),
  result: z.number(),
  message: z.string().optional(),
});

const ZibalVerifyResponse = z.object({
  result: z.number(),
  status: z.number().optional(),
  amount: z.number().optional(),
  // درگاه تست زیبال refNumber و cardNumber را null برمی‌گرداند؛ null معتبر است.
  refNumber: z.union([z.number(), z.null()]).optional(),
  cardNumber: z.union([z.string(), z.null()]).optional(),
  message: z.string().optional(),
});

const ZibalInquiryResponse = z.object({
  result: z.number(),
  status: z.number().optional(),
  amount: z.number().optional(),
  message: z.string().optional(),
});

interface ZibalOptions {
  merchant: string;
  fetchImpl?: typeof fetch;
}

/**
 * آداپتور زیبال (IPG) بر اساس مستند رسمی OpenAPI در help.zibal.ir.
 * حساب تست رسمی با merchant رشته «zibal» کار می‌کند؛ در production مقدار
 * واقعی merchant از env می‌آید و هیچ رازی در کد نیست.
 * مبلغ‌ها ریال‌اند و پاسخ verify مبلغ را برمی‌گرداند؛ عدم تطابق یعنی رد قطعی.
 */
export class ZibalPaymentProvider implements PaymentProvider {
  readonly code = "zibal" as const;
  private readonly merchant: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ZibalOptions) {
    if (!options.merchant) {
      throw new Error("ZIBAL_MERCHANT برای درگاه زیبال لازم است.");
    }
    this.merchant = options.merchant;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  redirectUrl(authority: string): string {
    return `https://gateway.zibal.ir/start/${encodeURIComponent(authority)}`;
  }

  private async post(path: string, body: Record<string, unknown>): Promise<unknown> {
    const response = await this.fetchImpl(`https://gateway.zibal.ir${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new PaymentProviderError("درگاه پرداخت پاسخ معتبر نداد.", { status: response.status });
    }
    return response.json();
  }

  async request(input: PaymentRequestInput): Promise<PaymentRequestResult> {
    const safeAmount = Number(input.amountRial);
    if (!Number.isSafeInteger(safeAmount) || safeAmount <= 0) {
      throw new PaymentProviderError("مبلغ پرداخت نامعتبر است.");
    }
    const raw = await this.post("/v1/request", {
      merchant: this.merchant,
      amount: safeAmount,
      callbackUrl: input.callbackUrl,
      orderId: input.orderId,
      description: input.description,
      ...(input.mobile ? { mobile: input.mobile } : {}),
    });
    const parsed = ZibalRequestResponse.safeParse(raw);
    if (!parsed.success || parsed.data.result !== 100 || parsed.data.trackId === undefined) {
      throw new PaymentProviderError("ایجاد تراکنش در درگاه زیبال ناموفق بود.", raw);
    }
    const authority = String(parsed.data.trackId);
    return { authority, redirectUrl: this.redirectUrl(authority) };
  }

  async verify(input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const trackId = Number(input.authority);
    if (!Number.isSafeInteger(trackId) || trackId <= 0) {
      return { ok: false, raw: { code: "ZIBAL_INVALID_TRACK" } };
    }
    const raw = await this.post("/v1/verify", { merchant: this.merchant, trackId });
    const parsed = ZibalVerifyResponse.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, raw };
    }
    // 100 = تأیید شد؛ 201 = قبلاً تأیید شده (ایدمپوتنت)
    if (parsed.data.result !== 100 && parsed.data.result !== 201) {
      return { ok: false, raw };
    }
    const amountRial = parsed.data.amount !== undefined ? BigInt(parsed.data.amount) : undefined;
    if (amountRial !== undefined && amountRial !== input.amountRial) {
      return { ok: false, amountRial, raw: { code: "AMOUNT_MISMATCH", gateway: raw } };
    }
    return {
      ok: true,
      refId:
        parsed.data.refNumber !== undefined && parsed.data.refNumber !== null
          ? String(parsed.data.refNumber)
          : undefined,
      cardPan: parsed.data.cardNumber ?? undefined,
      amountRial,
      raw,
    };
  }

  async inquiry(input: PaymentInquiryInput): Promise<PaymentInquiryResult> {
    const trackId = Number(input.authority);
    if (!Number.isSafeInteger(trackId) || trackId <= 0) {
      return { status: "failed" };
    }
    const raw = await this.post("/v1/inquiry", { merchant: this.merchant, trackId });
    const parsed = ZibalInquiryResponse.safeParse(raw);
    if (!parsed.success || parsed.data.result !== 100 || parsed.data.status === undefined) {
      return { status: "failed", raw };
    }
    // جدول وضعیت زیبال: ۱ پرداخت‌شده و تأییدشده؛ ۲ پرداخت‌شده و تأییدنشده؛ ‎-۱ در انتظار پرداخت.
    if (parsed.data.status === 1 || parsed.data.status === 2) {
      return {
        status: "paid",
        amountRial: parsed.data.amount !== undefined ? BigInt(parsed.data.amount) : input.amountRial,
        raw,
      };
    }
    if (parsed.data.status === -1) {
      return { status: "pending", raw };
    }
    return { status: "failed", raw };
  }

  /**
   * زیبال در مستند IPG متد refund ندارد (بازپرداخت از پنل/پلتفرم انجام می‌شود)؛
   * عمداً خطا می‌دهد تا هیچ بازپرداخت جعلی «موفق» ثبت نشود و ادمین از پنل درگاه
   * با ثبت دستی پیگیری کند.
   */
  async refund(_input: PaymentRefundInput): Promise<PaymentRefundResult> {
    throw new PaymentProviderError("بازپرداخت خودکار با درگاه زیبال در دسترس نیست؛ از پنل زیبال پیگیری کنید.", {
      code: "ZIBAL_REFUND_UNSUPPORTED",
    });
  }
}
