import { describe, expect, it } from "vitest";
import { MockPaymentProvider } from "../lib/payments/mock.js";
import type {
  PaymentRequestInput,
  PaymentRequestResult,
  PaymentVerifyInput,
  PaymentVerifyResult,
} from "../lib/payments/types.js";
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

class SpyPaymentProvider extends MockPaymentProvider {
  verifyCalls = 0;
  requestCalls = 0;

  override async verify(input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    this.verifyCalls += 1;
    return super.verify(input);
  }

  override async request(input: PaymentRequestInput): Promise<PaymentRequestResult> {
    this.requestCalls += 1;
    return super.request(input);
  }
}

describe("پرداخت", () => {
  it("verify درگاه mock ایدمپوتنت است و همان refId را برمی‌گرداند", async () => {
    const provider = new MockPaymentProvider("http://localhost:3001");
    const requested = await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 500000n,
      callbackUrl: "http://localhost:3001/v1/payments/callback",
      description: "تست",
    });
    const first = await provider.verify({ authority: requested.authority, amountRial: 500000n });
    const second = await provider.verify({ authority: requested.authority, amountRial: 500000n });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(second.refId).toBe(first.refId);
  });

  it("verify با مبلغ متفاوت را تأیید نمی‌کند", async () => {
    const provider = new MockPaymentProvider();
    const requested = await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 500000n,
      callbackUrl: "http://localhost:3001/v1/payments/callback",
      description: "تست",
    });
    const result = await provider.verify({ authority: requested.authority, amountRial: 1n });
    expect(result.ok).toBe(false);
  });

  it("verify پرداخت قبلاً تأییدشده، درگاه را دوباره صدا نمی‌زند", async () => {
    const provider = new SpyPaymentProvider();
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("FROM payments p JOIN orders o")
          ? { rows: [{ ...paymentRow({ status: "verified" }), user_id: USER_ID }] }
          : undefined,
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/verify`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string };
    expect(body.status).toBe("verified");
    expect(provider.verifyCalls).toBe(0);
    await app.close();
  });

  it("verify ناموفق، پرداخت را failed می‌کند و ۴۰۹ می‌دهد", async () => {
    const provider = new SpyPaymentProvider();
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("FROM payments p JOIN orders o")
          ? { rows: [{ ...paymentRow({ authority: "unknown-authority" }), user_id: USER_ID }] }
          : undefined,
      (sql) => (sql.includes("FROM orders WHERE id = $1") ? { rows: [orderRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE payments SET status = 'failed'") ? { rows: [], rowCount: 1 } : undefined,
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/verify`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("verify موفق، سفارش را fulfilled می‌کند", async () => {
    const provider = new SpyPaymentProvider();
    const authority = `mock-${PAYMENT_ID}`;
    await provider.request({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      amountRial: 500000n,
      callbackUrl: "http://localhost:3001/v1/payments/callback",
      description: "تست",
    });
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("FROM payments p JOIN orders o")
          ? { rows: [{ ...paymentRow({ authority }), user_id: USER_ID }] }
          : undefined,
      (sql) => (sql.includes("FROM orders WHERE id = $1") ? { rows: [orderRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE payments SET status = 'verified'")
          ? { rows: [paymentRow({ status: "verified", ref_id: "MOCK-REF" })] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE orders SET status = 'fulfilled'") ? { rows: [{ id: ORDER_ID }] } : undefined,
      (sql) => (sql.includes("nextval('invoice_number_seq')") ? { rows: [{ nextval: 7 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO invoices") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("SELECT * FROM payments WHERE id = $1")
          ? { rows: [paymentRow({ status: "verified", ref_id: "MOCK-REF" })] }
          : undefined,
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/verify`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect(provider.verifyCalls).toBe(1);
    expect(db.queries.some((query) => query.sql.includes("UPDATE orders SET status = 'fulfilled'"))).toBe(true);
    await app.close();
  });

  it("initiate برای پرداخت فعال موجود همان لینک را برمی‌گرداند", async () => {
    const provider = new SpyPaymentProvider();
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("FROM orders WHERE id = $1 AND user_id = $2") ? { rows: [orderRow()] } : undefined,
      (sql) =>
        sql.includes("FROM payments WHERE order_id = $1 AND status IN")
          ? { rows: [paymentRow({ status: "redirected", authority: "existing-authority" })] }
          : undefined,
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "POST",
      url: "/v1/payments/initiate",
      headers: bearer(app),
      payload: { orderId: ORDER_ID },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { paymentId: string; redirectUrl: string };
    expect(body.paymentId).toBe(PAYMENT_ID);
    expect(body.redirectUrl).toContain("existing-authority");
    expect(provider.requestCalls).toBe(0);
    await app.close();
  });

  it("رگرسیون: کلید تکرار متعلق به سفارش دیگر authority یا پرداخت او را افشا/تغییر نمی‌دهد", async () => {
    const provider = new SpyPaymentProvider();
    const victimPayment = {
      ...paymentRow({ status: "created", authority: "victim-authority" }),
      order_id: "99999999-9999-4999-8999-999999999999",
    };
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("FROM orders WHERE id = $1 AND user_id = $2") ? { rows: [orderRow()] } : undefined,
      (sql) =>
        sql.includes("FROM payments WHERE order_id = $1 AND status IN")
          ? { rows: [] }
          : undefined,
      (sql) =>
        sql.includes("FROM payments WHERE idempotency_key = $1")
          ? { rows: [victimPayment] }
          : undefined,
    );
    const app = await makeTestApp({ db, payment: provider });
    const response = await app.inject({
      method: "POST",
      url: "/v1/payments/initiate",
      headers: { ...bearer(app), "idempotency-key": "shared-key" },
      payload: { orderId: ORDER_ID },
    });
    expect(response.statusCode).toBe(409);
    expect(provider.requestCalls).toBe(0);
    expect(db.queries.some((q) => q.sql.includes("UPDATE payments SET authority"))).toBe(false);
    expect(db.queries.some((q) => q.sql.includes("victim-authority"))).toBe(false);
    await app.close();
  });

  it("رگرسیون: سهمیه کد تخفیف اتمیک مصرف می‌شود و در خطای ساخت سفارش آزاد می‌گردد", async () => {
    const planId = "55555555-5555-4555-8555-555555555555";
    const couponId = "66666666-6666-4666-8666-666666666666";
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("FROM app_settings")
          ? { rows: [{ value: true, updated_by: null, updated_at: null }] }
          : undefined,
      (sql) =>
        sql.includes("FROM plans WHERE id = $1")
          ? {
              rows: [
                {
                  id: planId,
                  code: "gold",
                  title: "طلایی",
                  price_rial: "1000000",
                  duration_days: 30,
                  limits: {},
                  active: true,
                },
              ],
            }
          : undefined,
      (sql, params) =>
        sql.includes("UPDATE coupons SET used = used + 1")
          ? {
              rows: [
                {
                  id: couponId,
                  code: params[0],
                  percent: 50,
                  max_uses: 1,
                  used: 1,
                  expires_at: null,
                  active: true,
                },
              ],
            }
          : undefined,
      (sql) => {
        if (sql.includes("INSERT INTO orders")) throw Object.assign(new Error("boom"), { code: "23505" });
        return undefined;
      },
      (() => {
        let lookups = 0;
        return (sql: string, params: unknown[]) => {
          if (!sql.includes("meta->>'idempotencyKey'") || params[1] !== "order-retry") return undefined;
          lookups += 1;
          return lookups === 1
            ? { rows: [] }
            : { rows: [orderRow({ id: ORDER_ID, plan_id: planId, meta: { idempotencyKey: "order-retry" } })] };
        };
      })(),
      (sql) => (sql.includes("UPDATE coupons SET used = GREATEST") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/billing/orders",
      headers: { ...bearer(app), "idempotency-key": "order-retry" },
      payload: { planId, couponCode: "OFF50" },
    });
    expect(response.statusCode).toBe(201);
    expect(db.queries.some((q) => q.sql.includes("UPDATE coupons SET used = used + 1"))).toBe(true);
    expect(db.queries.some((q) => q.sql.includes("UPDATE coupons SET used = GREATEST"))).toBe(true);
    await app.close();
  });

  it("فهرست پلن‌ها از DB خوانده و به ریال برمی‌گردد", async () => {
    const db = fakeDb((sql) =>
      sql.includes("FROM plans") ? { rows: [{ id: PAYMENT_ID, code: "plus", interval: "month", price_rial: "990000", active: true }] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/billing/plans" });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: { code: string; priceRial: number; title: string; interval: string }[] };
    expect(body.items[0]?.code).toBe("plus");
    expect(body.items[0]?.priceRial).toBe(990000);
    expect(body.items[0]?.title).toContain("پلاس");
    expect(body.items[0]?.interval).toBe("monthly");

    const meta = await app.inject({ method: "GET", url: "/v1/meta/plans" });
    expect(meta.statusCode).toBe(200);
    expect((meta.json() as unknown[]).length).toBe(1);
    await app.close();
  });

  it("کیف پول و گردش آن برمی‌گردد", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM wallets") ? { rows: [{ balance_rial: "12345" }] } : undefined),
      (sql) =>
        sql.includes("FROM wallet_transactions")
          ? {
              rows: [
                {
                  id: PAYMENT_ID,
                  delta_rial: "5000",
                  reason: "شارژ کیف پول",
                  created_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/billing/wallet", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      balanceRial: number;
      transactions: { amountRial: number; reason: string }[];
    };
    expect(body.balanceRial).toBe(12345);
    expect(body.transactions[0]?.amountRial).toBe(5000);
    await app.close();
  });

  it("خروج ۲۰۴ برمی‌گرداند", async () => {
    const db = fakeDb((sql) =>
      sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "POST", url: "/v1/auth/logout", headers: bearer(app) });
    expect(response.statusCode).toBe(204);
    await app.close();
  });
});
