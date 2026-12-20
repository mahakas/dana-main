/** قرارداد درگاه پرداخت: همه پیاده‌سازی‌ها سرور به سرور هستند. */

export interface PaymentRequestInput {
  paymentId: string;
  orderId: string;
  amountRial: bigint;
  callbackUrl: string;
  description: string;
  mobile?: string;
}

export interface PaymentRequestResult {
  redirectUrl: string;
  authority: string;
}

export interface PaymentVerifyInput {
  authority: string;
  amountRial: bigint;
}

export interface PaymentVerifyResult {
  ok: boolean;
  refId?: string;
  cardPan?: string;
  /** مبلغی که درگاه در پاسخ verify برگردانده است؛ اگر موجود باشد باید دقیقاً با مبلغ سفارش برابر باشد. */
  amountRial?: bigint;
  raw: unknown;
}

export interface PaymentInquiryInput {
  authority: string;
  amountRial?: bigint;
}

export interface PaymentInquiryResult {
  status: "paid" | "pending" | "failed";
  amountRial?: bigint;
  raw?: unknown;
}

export interface PaymentRefundInput {
  authority: string;
  amountRial: bigint;
}

export interface PaymentRefundResult {
  ok: boolean;
  refId?: string;
  raw: unknown;
}

export interface PaymentProvider {
  readonly code: "mock" | "zarinpal" | "zibal";
  request(input: PaymentRequestInput): Promise<PaymentRequestResult>;
  verify(input: PaymentVerifyInput): Promise<PaymentVerifyResult>;
  inquiry(input: PaymentInquiryInput): Promise<PaymentInquiryResult>;
  refund(input: PaymentRefundInput): Promise<PaymentRefundResult>;
  /** لینک هدایت کاربر برای یک authority موجود (برای تکرار ایدمپوتنت). */
  redirectUrl(authority: string): string;
}

export class PaymentProviderError extends Error {
  readonly raw: unknown;

  constructor(message: string, raw?: unknown) {
    super(message);
    this.name = "PaymentProviderError";
    this.raw = raw;
  }
}
