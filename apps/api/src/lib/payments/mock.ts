import type {
  PaymentInquiryInput,
  PaymentInquiryResult,
  PaymentProvider,
  PaymentRefundInput,
  PaymentRefundResult,
  PaymentRequestInput,
  PaymentRequestResult,
  PaymentVerifyInput,
  PaymentVerifyResult,
} from "./types.js";

interface MockPaymentState {
  amountRial: bigint;
  status: "pending" | "paid" | "failed";
  refId: string;
}

/**
 * درگاه شبیه‌سازی‌شده برای توسعه/تست. وضعیت در حافظه نگه داشته می‌شود و
 * verify دوباره همان refId را برمی‌گرداند (ایدمپوتنت).
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly code = "mock" as const;
  private readonly state = new Map<string, MockPaymentState>();

  constructor(private readonly publicUrl: string = "http://localhost:3001") {}

  async request(input: PaymentRequestInput): Promise<PaymentRequestResult> {
    const authority = `mock-${input.paymentId}`;
    this.state.set(authority, {
      amountRial: input.amountRial,
      status: "pending",
      refId: `MOCK-${input.paymentId.replace(/-/g, "").slice(0, 10).toUpperCase()}`,
    });
    return { authority, redirectUrl: this.redirectUrl(authority) };
  }

  redirectUrl(authority: string): string {
    const query = new URLSearchParams({ authority, status: "OK" });
    return `${this.publicUrl}/v1/payments/callback?${query.toString()}`;
  }

  async verify(input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const state = this.state.get(input.authority);
    if (!state) {
      return { ok: false, raw: { code: "MOCK_NOT_FOUND" } };
    }
    if (state.amountRial !== input.amountRial) {
      return { ok: false, raw: { code: "MOCK_AMOUNT_MISMATCH" } };
    }
    state.status = "paid";
    return { ok: true, refId: state.refId, amountRial: state.amountRial, raw: { code: 100, ref_id: state.refId } };
  }

  /** بازپرداخت آزمایشی: بدون شبکه، مرجع قطعی بر اساس authority (ایدمپوتنت نسبت به همان authority). */
  async refund(input: PaymentRefundInput): Promise<PaymentRefundResult> {
    if (!input.authority || input.amountRial <= 0n) {
      return { ok: false, raw: { code: "MOCK_REFUND_INVALID" } };
    }
    const suffix = input.authority.replace(/[^A-Za-z0-9]/g, "").slice(-10).toUpperCase();
    return { ok: true, refId: `MOCK-REFUND-${suffix}`, raw: { code: 100, authority: input.authority } };
  }

  async inquiry(input: PaymentInquiryInput): Promise<PaymentInquiryResult> {
    const state = this.state.get(input.authority);
    if (!state) return { status: "pending" };
    return { status: state.status === "paid" ? "paid" : state.status === "failed" ? "failed" : "pending", amountRial: state.amountRial };
  }
}
