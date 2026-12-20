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

const ZarinpalEnvelope = z.object({
  data: z
    .union([
      z.object({
        // مستند refund کد را رشته‌ای («100») مثال می‌زند؛ هر دو شکل عددی/رشته‌ای پذیرفته می‌شود.
        code: z.union([z.number(), z.string()]),
        authority: z.string().optional(),
        ref_id: z.union([z.number(), z.string()]).optional(),
        card_pan: z.string().optional(),
        amount: z.union([z.number(), z.string()]).optional(),
        status: z.string().optional(),
        message: z.string().optional(),
      }),
      z.array(z.unknown()),
      z.null(),
    ])
    .optional(),
  errors: z.unknown().optional(),
});

interface ZarinpalOptions {
  merchantId: string;
  /** توکن دسترسی (نشست شخصی) فقط برای refund لازم است؛ از env می‌آید، هرگز در کد نیست. */
  accessToken?: string;
  sandbox: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * آداپتور زرین‌پال API v4. هیچ کلیدی در کد نیست؛ merchant id از env می‌آید.
 * sandbox/real از env انتخاب می‌شود.
 */
export class ZarinpalPaymentProvider implements PaymentProvider {
  readonly code = "zarinpal" as const;
  private readonly merchantId: string;
  private readonly accessToken: string;
  private readonly sandbox: boolean;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ZarinpalOptions) {
    if (!options.merchantId) {
      throw new Error("ZARINPAL_MERCHANT_ID برای درگاه زرین‌پال لازم است.");
    }
    this.merchantId = options.merchantId;
    this.accessToken = options.accessToken ?? "";
    this.sandbox = options.sandbox;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private get apiBase(): string {
    return this.sandbox ? "https://sandbox.zarinpal.com" : "https://payment.zarinpal.com";
  }

  /** میزبان refund در مستند رسمی جدا است: api.zarinpal.com (sandbox همان میزبان sandbox). */
  private get refundBase(): string {
    return this.sandbox ? "https://sandbox.zarinpal.com" : "https://api.zarinpal.com";
  }

  redirectUrl(authority: string): string {
    const origin = this.sandbox ? "https://sandbox.zarinpal.com" : "https://www.zarinpal.com";
    return `${origin}/pg/StartPay/${encodeURIComponent(authority)}`;
  }

  private async post(
    path: string,
    body: Record<string, unknown>,
    options: { base?: string; headers?: Record<string, string> } = {},
  ): Promise<unknown> {
    const response = await this.fetchImpl(`${options.base ?? this.apiBase}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...(options.headers ?? {}) },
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
    const raw = await this.post("/pg/v4/payment/request.json", {
      merchant_id: this.merchantId,
      amount: safeAmount,
      callback_url: input.callbackUrl,
      description: input.description,
      ...(input.mobile ? { metadata: { mobile: input.mobile } } : {}),
    });
    const parsed = ZarinpalEnvelope.safeParse(raw);
    const data = parsed.success ? parsed.data.data : undefined;
    if (!data || Array.isArray(data) || Number(data.code) !== 100 || !data.authority) {
      throw new PaymentProviderError("ایجاد تراکنش در درگاه ناموفق بود.", raw);
    }
    return { authority: data.authority, redirectUrl: this.redirectUrl(data.authority) };
  }

  async verify(input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const safeAmount = Number(input.amountRial);
    if (!Number.isSafeInteger(safeAmount) || safeAmount <= 0) {
      return { ok: false, raw: { code: "INVALID_AMOUNT" } };
    }
    const raw = await this.post("/pg/v4/payment/verify.json", {
      merchant_id: this.merchantId,
      amount: safeAmount,
      authority: input.authority,
    });
    const parsed = ZarinpalEnvelope.safeParse(raw);
    const data = parsed.success ? parsed.data.data : undefined;
    if (!data || Array.isArray(data)) {
      return { ok: false, raw };
    }
    // 100 = تأیید شد؛ 101 = قبلاً تأیید شده (ایدمپوتنت)
    if (Number(data.code) === 100 || Number(data.code) === 101) {
      const returnedAmount =
        data.amount !== undefined && /^\d+$/.test(String(data.amount)) ? BigInt(String(data.amount)) : undefined;
      return {
        ok: true,
        refId: data.ref_id !== undefined ? String(data.ref_id) : undefined,
        cardPan: data.card_pan,
        amountRial: returnedAmount,
        raw,
      };
    }
    return { ok: false, raw };
  }

  /**
   * بازپرداخت رسمی v4: POST /pg/v4/payment/refund.json روی api.zarinpal.com با
   * هدر Authorization: Bearer {ACCESS_TOKEN} و بدنه {merchant_id, authority}.
   * این متد مبلغ ورودی ندارد، یعنی بازپرداخت کامل همان authority به حساب پرداخت‌کننده است؛
   * بازپرداخت جزئی با این متد ممکن نیست و در مسیر ادمین برای زرین‌پال رد می‌شود.
   * بدون توکن دسترسی عمداً خطا می‌دهد تا هیچ بازپرداخت جعلی «موفق» ثبت نشود.
   */
  async refund(input: PaymentRefundInput): Promise<PaymentRefundResult> {
    if (!input.authority) {
      return { ok: false, raw: { code: "REFUND_NO_AUTHORITY" } };
    }
    if (!this.accessToken) {
      throw new PaymentProviderError("توکن دسترسی بازپرداخت زرین‌پال تنظیم نشده است.", {
        code: "REFUND_TOKEN_MISSING",
      });
    }
    const raw = await this.post(
      "/pg/v4/payment/refund.json",
      { merchant_id: this.merchantId, authority: input.authority },
      { base: this.refundBase, headers: { Authorization: `Bearer ${this.accessToken}` } },
    );
    const parsed = ZarinpalEnvelope.safeParse(raw);
    const data = parsed.success ? parsed.data.data : undefined;
    if (!data || Array.isArray(data)) {
      return { ok: false, raw };
    }
    if (Number(data.code) === 100) {
      return {
        ok: true,
        refId: data.ref_id !== undefined ? String(data.ref_id) : undefined,
        raw,
      };
    }
    return { ok: false, raw };
  }

  /**
   * استعلام وضعیت مستقل v4: POST /pg/v4/payment/inquiry.json با {merchant_id, authority}.
   * این متد پرداخت را تأیید نمی‌کند (مستند رسمی)؛ وضعیت‌های PAID/VERIFIED هر دو یعنی
   * پرداخت انجام شده و برای فعال‌سازی باید verify جداگانه زده شود.
   */
  async inquiry(input: PaymentInquiryInput): Promise<PaymentInquiryResult> {
    const raw = await this.post("/pg/v4/payment/inquiry.json", {
      merchant_id: this.merchantId,
      authority: input.authority,
    });
    const parsed = ZarinpalEnvelope.safeParse(raw);
    const data = parsed.success ? parsed.data.data : undefined;
    if (!data || Array.isArray(data) || Number(data.code) !== 100 || !data.status) {
      return { status: "failed", raw };
    }
    if (data.status === "PAID" || data.status === "VERIFIED") {
      return { status: "paid", amountRial: input.amountRial, raw };
    }
    if (data.status === "IN_BANK") {
      return { status: "pending", raw };
    }
    return { status: "failed", raw };
  }
}
