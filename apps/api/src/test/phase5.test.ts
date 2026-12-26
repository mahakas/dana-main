import { describe, expect, it } from "vitest";
import { MockPaymentProvider } from "../lib/payments/mock.js";
import type {
  PaymentInquiryInput,
  PaymentInquiryResult,
  PaymentVerifyInput,
  PaymentVerifyResult,
} from "../lib/payments/types.js";
import { ZarinpalPaymentProvider } from "../lib/payments/zarinpal.js";
import { ZibalPaymentProvider } from "../lib/payments/zibal.js";
import { reconcilePendingPayments } from "../lib/payments/reconcile.js";
import type { PaymentProviderRegistry } from "../lib/payments/index.js";
import {
  ORDER_ID,
  PAYMENT_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeTestApp,
  orderRow,
  paymentRow,
  userRow,
} from "./helpers.js";

const INVOICE_ID = "77777777-7777-4777-8777-777777777777";

function registryFor(provider: MockPaymentProvider): PaymentProviderRegistry {
  return {
    defaultProvider: provider,
    defaultCode: "mock",
    get: () => provider,
    forPayment: () => provider,
  };
}

class PaidInquiryProvider extends MockPaymentProvider {
  override async inquiry(input: PaymentInquiryInput): Promise<PaymentInquiryResult> {
    return { status: "paid", amountRial: input.amountRial, raw: { status: 2 } };
  }
}

class AmountMismatchProvider extends MockPaymentProvider {
  override async verify(_input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    return { ok: true, amountRial: 1n, refId: "BAD", raw: { code: 100 } };
  }
}

const authHandlers = [
  (sql: string) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
  (sql: string) => (sql.includes("FROM admin_members") ? { rows: [{ role: "owner" }] } : undefined),
];

function settingsHandler(values: Record<string, unknown>) {
  return (sql: string, params: unknown[]) =>
    sql.includes("FROM app_settings") && typeof params[0] === "string" && params[0] in values
      ? { rows: [{ value: values[params[0] as string] }] }
      : undefined;
}

describe("فاز ۵: درگاه زیبال", () => {
  it("درخواست پرداخت trackId و لینک شروع می‌دهد", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const provider = new ZibalPaymentProvider({
      merchant: "zibal",
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify({ trackId: 4979982435, result: 100, message: "success" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    const requested = await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 990000n,
      callbackUrl: "https://example.com/callback",
      description: "سفارش تست",
    });
    expect(requested.authority).toBe("4979982435");
    expect(requested.redirectUrl).toBe("https://gateway.zibal.ir/start/4979982435");
    expect(calls[0]?.body).toMatchObject({ merchant: "zibal", amount: 990000, orderId: ORDER_ID });
  });

  it("verify با مبلغ متفاوت را رد می‌کند و مبلغ برابر را تأیید می‌کند", async () => {
    let gatewayAmount = 1;
    const provider = new ZibalPaymentProvider({
      merchant: "zibal",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ result: 100, status: 1, amount: gatewayAmount, refNumber: 12312, cardNumber: "62741****44" }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const mismatch = await provider.verify({ authority: "4979982435", amountRial: 990000n });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.amountRial).toBe(1n);

    gatewayAmount = 990000;
    const ok = await provider.verify({ authority: "4979982435", amountRial: 990000n });
    expect(ok.ok).toBe(true);
    expect(ok.refId).toBe("12312");
    expect(ok.cardPan).toBe("62741****44");
  });

  it("verify پاسخ درگاه تست با refNumber و cardNumber خالی (null) را تأیید می‌کند (رگرسیون سندباکس واقعی)", async () => {
    const provider = new ZibalPaymentProvider({
      merchant: "zibal",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ message: "success", result: 100, refNumber: null, status: 1, amount: 990000, cardNumber: null }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const ok = await provider.verify({ authority: "4980033300", amountRial: 990000n });
    expect(ok.ok).toBe(true);
    expect(ok.amountRial).toBe(990000n);
  });

  it("inquiry وضعیت ۲ را پرداخت‌شده و ‎-۱ را در انتظار می‌خواند", async () => {
    let status = 2;
    const provider = new ZibalPaymentProvider({
      merchant: "zibal",
      fetchImpl: async () =>
        new Response(JSON.stringify({ result: 100, status, amount: 990000 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    expect((await provider.inquiry({ authority: "1", amountRial: 990000n })).status).toBe("paid");
    status = -1;
    expect((await provider.inquiry({ authority: "1" })).status).toBe("pending");
  });
});

describe("فاز ۵: استعلام زرین‌پال", () => {
  it("وضعیت PAID را پرداخت‌شده و IN_BANK را در انتظار می‌خواند", async () => {
    let gatewayStatus = "PAID";
    const provider = new ZarinpalPaymentProvider({
      merchantId: "11111111-1111-4111-8111-111111111111",
      sandbox: true,
      fetchImpl: async () =>
        new Response(JSON.stringify({ data: { status: gatewayStatus, code: 100, message: "Success" }, errors: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    expect((await provider.inquiry({ authority: "S123" })).status).toBe("paid");
    gatewayStatus = "IN_BANK";
    expect((await provider.inquiry({ authority: "S123" })).status).toBe("pending");
  });
});

describe("فاز ۵: بازگشت از درگاه", () => {
  it("callback موفق verify سروری می‌زند، سفارش را فعال و مرورگر را به صورتحساب برمی‌گرداند", async () => {
    const provider = new MockPaymentProvider("http://localhost:3001");
    const requested = await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 500000n,
      callbackUrl: "http://localhost:3001/v1/payments/callback",
      description: "تست",
    });
    const db = fakeDb(
      (sql) => (sql.includes("FROM payments WHERE authority = $1") ? { rows: [paymentRow({ authority: requested.authority, status: "redirected" })] } : undefined),
      (sql) => (sql.includes("raw_callback") ? { rows: [] } : undefined),
      (sql) => (sql.includes("UPDATE payments SET status = 'verified'") ? { rows: [paymentRow({ status: "verified", authority: requested.authority })] } : undefined),
      (sql) => (sql.includes("FROM orders WHERE id = $1") ? { rows: [orderRow()] } : undefined),
      (sql) => (sql.includes("UPDATE orders SET status = 'fulfilled'") ? { rows: [{ id: ORDER_ID }] } : undefined),
      (sql) => (sql.includes("nextval('invoice_number_seq')") ? { rows: [{ nextval: 3 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO invoices") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "GET",
      url: `/v1/payments/callback?authority=${requested.authority}&status=OK`,
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toContain(`/a/billing?order=${ORDER_ID}&payment=success`);
    expect(db.queries.some((q) => q.sql.includes("INSERT INTO invoices"))).toBe(true);
    await app.close();
  });

  it("callback زیبال با success=1 و status=2 را موفق می‌خواند (رگرسیون سندباکس واقعی)", async () => {
    const provider = new MockPaymentProvider("http://localhost:3001");
    const requested = await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 500000n,
      callbackUrl: "http://localhost:3001/v1/payments/callback",
      description: "تست",
    });
    const db = fakeDb(
      (sql) => (sql.includes("FROM payments WHERE authority = $1") ? { rows: [paymentRow({ authority: requested.authority, status: "redirected" })] } : undefined),
      (sql) => (sql.includes("raw_callback") ? { rows: [] } : undefined),
      (sql) => (sql.includes("UPDATE payments SET status = 'verified'") ? { rows: [paymentRow({ status: "verified", authority: requested.authority })] } : undefined),
      (sql) => (sql.includes("FROM orders WHERE id = $1") ? { rows: [orderRow()] } : undefined),
      (sql) => (sql.includes("UPDATE orders SET status = 'fulfilled'") ? { rows: [{ id: ORDER_ID }] } : undefined),
      (sql) => (sql.includes("nextval('invoice_number_seq')") ? { rows: [{ nextval: 5 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO invoices") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "GET",
      url: `/v1/payments/callback?trackId=${requested.authority}&success=1&status=2&orderId=${ORDER_ID}`,
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toContain("payment=success");
    await app.close();
  });

  it("رگرسیون: callback ناموفق قابل جعل، پرداخت را failed نمی‌کند و در انتظار تأیید سروری می‌ماند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM payments WHERE authority = $1") ? { rows: [paymentRow({ status: "redirected" })] } : undefined),
      (sql) => (sql.includes("raw_callback") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/payments/callback?Authority=mock-authority&Status=NOK",
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toContain("payment=pending");
    expect(db.queries.some((q) => q.sql.includes("THEN 'failed'"))).toBe(false);
    expect(
      db.queries.some(
        (q) => q.sql.includes("raw_callback") && q.sql.includes("UPDATE payments SET raw_callback = $2::jsonb WHERE id = $1"),
      ),
    ).toBe(true);
    await app.close();
  });

  it("verify با مبلغ برگشتی متفاوت پرداخت را رد می‌کند و سفارش فعال نمی‌شود", async () => {
    const provider = new AmountMismatchProvider();
    const db = fakeDb(
      ...authHandlers,
      (sql) => (sql.includes("FROM payments p JOIN orders o") ? { rows: [{ ...paymentRow({ status: "callback_received" }), user_id: USER_ID }] } : undefined),
      (sql) => (sql.includes("UPDATE payments SET status = 'failed'") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/verify`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(409);
    expect(db.queries.some((q) => q.sql.includes("fulfilled"))).toBe(false);
    await app.close();
  });
});

describe("فاز ۵: شروع پرداخت و کیف پول", () => {
  it("با payments_enabled خاموش، initiate بسته است", async () => {
    const db = fakeDb(...authHandlers, settingsHandler({ payments_enabled: false }));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/payments/initiate",
      headers: bearer(app),
      payload: { orderId: ORDER_ID },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("initiate با درگاه زیبال همان کد را در پرداخت ذخیره می‌کند", async () => {
    const db = fakeDb(
      ...authHandlers,
      settingsHandler({ payments_enabled: true }),
      (sql) => (sql.includes("FROM orders WHERE id = $1 AND user_id = $2") ? { rows: [orderRow({ status: "created" })] } : undefined),
      (sql) => (sql.includes("FROM payments WHERE order_id = $1 AND status IN") ? { rows: [] } : undefined),
      (sql) => (sql.includes("INSERT INTO payments") ? { rows: [paymentRow({ provider: "zibal", authority: null, status: "created" })] } : undefined),
      (sql) => (sql.includes("UPDATE payments SET authority") ? { rows: [paymentRow({ provider: "zibal", authority: "mock-x" })] } : undefined),
      (sql) => (sql.includes("UPDATE orders SET status = 'pending'") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/payments/initiate",
      headers: bearer(app),
      payload: { orderId: ORDER_ID, gateway: "zibal" },
    });
    expect(response.statusCode).toBe(201);
    const insert = db.queries.find((q) => q.sql.includes("INSERT INTO payments"));
    expect(insert?.params[1]).toBe("zibal");
    await app.close();
  });

  it("شارژ کیف پول سفارش wallet_topup می‌سازد", async () => {
    const db = fakeDb(
      ...authHandlers,
      settingsHandler({ payments_enabled: true, wallet_topup_enabled: true }),
      (sql) =>
        sql.includes("INSERT INTO orders") && sql.includes("'wallet_topup'")
          ? { rows: [orderRow({ kind: "wallet_topup", plan_id: null, amount_rial: "500000", total_rial: "500000", status: "created" })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/billing/wallet/topups",
      headers: bearer(app),
      payload: { amountRial: "500000" },
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { kind: string }).kind).toBe("wallet_topup");
    await app.close();
  });
});

describe("فاز ۵: فاکتور PDF", () => {
  const invoiceRow = {
    number: "1405-000003",
    issued_at: "2026-06-22T00:00:00.000Z",
    total_rial: "990000",
    amount_rial: "990000",
    discount_rial: "0",
    order_id: ORDER_ID,
    user_id: USER_ID,
    name: "سارا",
    plan_title: "پلاس",
    kind: "subscription",
    ref_id: "REF-1",
  };

  it("دانلود فاکتور با توکن ورود PDF برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM invoices i") ? { rows: [invoiceRow] } : undefined),
      (sql) => (sql.includes("SELECT id FROM users") ? { rows: [{ id: USER_ID }] } : undefined),
      settingsHandler({ invoice_vat_percent: 10 }),
    );
    const app = await makeTestApp({ db, invoicePdf: async () => Buffer.from("%PDF-stub") });
    const response = await app.inject({
      method: "GET",
      url: `/v1/billing/invoices/${INVOICE_ID}`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/pdf");
    expect(response.rawPayload.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    await app.close();
  });

  it("دانلود فاکتور با توکن امضاشده همان فاکتور هم کار می‌کند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM invoices i") ? { rows: [invoiceRow] } : undefined),
      (sql) => (sql.includes("SELECT id FROM users") ? { rows: [{ id: USER_ID }] } : undefined),
      settingsHandler({ invoice_vat_percent: 10 }),
    );
    const app = await makeTestApp({ db, invoicePdf: async () => Buffer.from("%PDF-stub") });
    const token = app.jwt.sign(
      { sub: USER_ID, inv: INVOICE_ID },
      { expiresIn: "10m", header: { alg: "HS256", typ: "dana-invoice+jwt" } },
    );
    const response = await app.inject({ method: "GET", url: `/v1/billing/invoices/${INVOICE_ID}?t=${token}` });
    expect(response.statusCode).toBe(200);

    // رگرسیون نشت توکن: توکن دانلود فاکتور نباید توکن دسترسی API باشد.
    const asAccess = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(asAccess.statusCode).toBe(401);

    // و توکن دسترسی عادی هم نباید از مسیر ?t= فاکتور را باز کند.
    const accessToken = app.jwt.sign(
      { sub: USER_ID, role: "student", jti: "invoice-test" },
      { header: { alg: "HS256", typ: "at+jwt" } },
    );
    const asDownload = await app.inject({
      method: "GET",
      url: `/v1/billing/invoices/${INVOICE_ID}?t=${accessToken}`,
    });
    expect(asDownload.statusCode).toBe(404);
    await app.close();
  });

  it("رگرسیون: توکن دانلود فاکتور برای مالک تعلیق‌شده هم رد می‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM invoices i") ? { rows: [invoiceRow] } : undefined),
      (sql) => (sql.includes("SELECT id FROM users") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db, invoicePdf: async () => Buffer.from("%PDF-stub") });
    const token = app.jwt.sign(
      { sub: USER_ID, inv: INVOICE_ID },
      { expiresIn: "10m", header: { alg: "HS256", typ: "dana-invoice+jwt" } },
    );
    const response = await app.inject({ method: "GET", url: `/v1/billing/invoices/${INVOICE_ID}?t=${token}` });
    expect(response.statusCode).toBe(404);
    await app.close();
  });
});

describe("فاز ۵: ادمین پرداخت", () => {
  it("تأیید دستی پرداخت پرداخت‌شده در درگاه را فعال می‌کند و audit می‌نویسد", async () => {
    const provider = new PaidInquiryProvider();
    const requested = await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 500000n,
      callbackUrl: "http://localhost:3001/v1/payments/callback",
      description: "تست",
    });
    const db = fakeDb(
      ...authHandlers,
      (sql) => (sql.includes("SELECT * FROM payments WHERE id = $1") ? { rows: [paymentRow({ authority: requested.authority, status: "callback_received" })] } : undefined),
      (sql) => (sql.includes("UPDATE payments SET status = 'verified'") ? { rows: [paymentRow({ status: "verified", authority: requested.authority })] } : undefined),
      (sql) => (sql.includes("FROM orders WHERE id = $1") ? { rows: [orderRow()] } : undefined),
      (sql) => (sql.includes("UPDATE orders SET status = 'fulfilled'") ? { rows: [{ id: ORDER_ID }] } : undefined),
      (sql) => (sql.includes("nextval('invoice_number_seq')") ? { rows: [{ nextval: 9 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO invoices") ? { rows: [] } : undefined),
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/payments/${PAYMENT_ID}/manual-verify`,
      headers: { ...bearer(app), "x-admin-reason": "پرداخت در درگاه تأیید شد" },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { status: string }).status).toBe("verified");
    expect(db.queries.some((q) => q.sql.includes("admin.payment.manual_verify") || q.params.includes("admin.payment.manual_verify"))).toBe(true);
    await app.close();
  });

  it("فهرست سفارش‌های ادمین موبایل را کامل نشان می‌دهد", async () => {
    const db = fakeDb(
      ...authHandlers,
      (sql) =>
        sql.includes("count(*)::int AS total_count")
          ? {
              rows: [
                {
                  total_count: 1,
                  total_amount: "500000",
                  paid_count: 0,
                  paid_amount: "0",
                  pending_count: 1,
                  failed_count: 0,
                  refunded_count: 0,
                  created_count: 0,
                  pending_status_count: 1,
                  paid_status_count: 0,
                  fulfilled_count: 0,
                  failed_status_count: 0,
                  refunded_status_count: 0,
                  expired_count: 0,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM orders o") && sql.includes("ORDER BY o.created_at")
          ? { rows: [{ ...orderRow(), phone: "09999000001" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/admin/orders?limit=5", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ phone: string }>; summary: { pendingCount: number } };
    expect(body.items[0]?.phone).toBe("09999000001");
    expect(body.summary.pendingCount).toBe(1);
    await app.close();
  });

  it("ساخت کد تخفیف از پنل ادمین", async () => {
    const db = fakeDb(
      ...authHandlers,
      (sql) => (sql.includes("SELECT id FROM coupons") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO coupons")
          ? { rows: [{ id: PAYMENT_ID, code: "TEST10", percent: 10, max_uses: null, used: 0, expires_at: null, active: true }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/coupons",
      headers: { ...bearer(app), "x-admin-reason": "کمپین تابستانی" },
      payload: { code: "test10", percent: 10 },
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { code: string }).code).toBe("TEST10");
    await app.close();
  });

  it("تطبیق پرداخت باز پرداخت‌شده را فعال می‌کند", async () => {
    const provider = new PaidInquiryProvider();
    const requested = await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 500000n,
      callbackUrl: "http://localhost:3001/v1/payments/callback",
      description: "تست",
    });
    const db = fakeDb(
      settingsHandler({ payment_pending_expiry_minutes: 15 }),
      (sql) => (sql.includes("FROM payments") && sql.includes("ORDER BY created_at ASC") ? { rows: [paymentRow({ authority: requested.authority, status: "callback_received" })] } : undefined),
      (sql) => (sql.includes("UPDATE payments SET status = 'verified'") ? { rows: [paymentRow({ status: "verified", authority: requested.authority })] } : undefined),
      (sql) => (sql.includes("FROM orders WHERE id = $1") ? { rows: [orderRow()] } : undefined),
      (sql) => (sql.includes("UPDATE orders SET status = 'fulfilled'") ? { rows: [{ id: ORDER_ID }] } : undefined),
      (sql) => (sql.includes("nextval('invoice_number_seq')") ? { rows: [{ nextval: 11 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO invoices") ? { rows: [] } : undefined),
    );
    const summary = await reconcilePendingPayments({ db, payments: registryFor(provider) });
    expect(summary).toMatchObject({ checked: 1, verified: 1 });
    await db.close?.();
  });
});
