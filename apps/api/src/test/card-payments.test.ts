import { describe, expect, it } from "vitest";
import {
  ORDER_ID,
  PAYMENT_ID,
  TARGET_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeTestApp,
  orderRow,
  paymentRow,
  userRow,
} from "./helpers.js";

const CARD_ID = "77777777-7777-4777-8777-777777777777";

const cardRow = (overrides: Record<string, unknown> = {}) => ({
  id: CARD_ID,
  card_number: "6037997591138911",
  holder_name: "سارا محمدی",
  bank_name: "ملی",
  iban: null,
  active: true,
  sort_order: 0,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (sql: string) =>
  sql.includes("FROM admin_members") ? { rows: [{ role: "owner" }] } : undefined;

const auditHandler = (sql: string) =>
  sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined;

function settingsHandler(values: Record<string, unknown> = {}) {
  const defaults: Record<string, unknown> = {
    payments_enabled: true,
    card_to_card_enabled: true,
    ...values,
  };
  return (sql: string, params: unknown[]) =>
    sql.includes("FROM app_settings")
      ? { rows: [{ value: defaults[String(params[0])], updated_by: null, updated_at: null }] }
      : undefined;
}

describe("پرداخت کارت‌به‌کارت", () => {
  it("فهرست کارت‌های فعال برای مشتری برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler(),
      (sql) => (sql.includes("FROM payment_cards WHERE active = true") ? { rows: [cardRow()] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/payments/card-to-card",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { enabled: boolean; cards: Array<{ cardNumber: string }> };
    expect(body.enabled).toBe(true);
    expect(body.cards[0]?.cardNumber).toBe("6037997591138911");
    await app.close();
  });

  it("با خاموش‌بودن کارت‌به‌کارت، initiate با gateway=card رد می‌شود", async () => {
    const db = fakeDb(settingsHandler({ card_to_card_enabled: false }), usersHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/payments/initiate",
      headers: bearer(app),
      payload: { orderId: ORDER_ID, gateway: "card" },
    });
    expect(response.statusCode).toBe(409);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO payments"))).toBe(false);
    await app.close();
  });

  it("initiate کارت‌به‌کارت پرداخت با کارت فعال می‌سازد و اطلاعات کارت را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler(),
      (sql) =>
        sql.includes("FROM orders WHERE id = $1 AND user_id = $2")
          ? { rows: [orderRow({ status: "created" })] }
          : undefined,
      (sql) =>
        sql.includes("FROM payments WHERE order_id = $1 AND status IN")
          ? { rows: [] }
          : undefined,
      (sql) => (sql.includes("FROM payment_cards WHERE active = true") ? { rows: [cardRow()] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO payments")
          ? { rows: [paymentRow({ provider: "card", status: "created", authority: null })] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE payments SET authority") ? { rows: [paymentRow({ provider: "card", status: "redirected", authority: `card-${PAYMENT_ID}` })] } : undefined,
      (sql) => (sql.includes("UPDATE orders SET status = 'pending'") ? { rows: [], rowCount: 1 } : undefined),
      (sql) =>
        sql.includes("SELECT * FROM payments WHERE id = $1")
          ? { rows: [paymentRow({ provider: "card", status: "redirected", authority: `card-${PAYMENT_ID}`, card_id: CARD_ID })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/payments/initiate",
      headers: bearer(app),
      payload: { orderId: ORDER_ID, gateway: "card" },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      paymentId: string;
      redirectUrl: string | null;
      card: { cardNumber: string };
      cards: unknown[];
    };
    expect(body.paymentId).toBe(PAYMENT_ID);
    expect(body.redirectUrl).toBeNull();
    expect(body.card.cardNumber).toBe("6037997591138911");
    expect(body.cards).toHaveLength(1);
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO payments"));
    expect(insert?.params[1]).toBe("card");
    await app.close();
  });

  it("ثبت شماره پیگیری واریز پرداخت را در انتظار بررسی ادمین می‌گذارد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM payments p JOIN orders o")
          ? {
              rows: [
                {
                  ...paymentRow({ provider: "card", status: "redirected", authority: `card-${PAYMENT_ID}` }),
                  user_id: USER_ID,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("SELECT id FROM payments WHERE receipt_ref_norm = $1")
          ? { rows: [] }
          : undefined,
      (sql) =>
        sql.includes("SELECT count(*)::int AS count FROM payments")
          ? { rows: [{ count: 0 }] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE payments SET status = 'callback_received'")
          ? {
              rows: [
                paymentRow({
                  provider: "card",
                  status: "callback_received",
                  receipt_ref: "123456789",
                  payer_card_last4: "4321",
                  receipt_note: "ساعت ۱۰",
                }),
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/card-receipt`,
      headers: bearer(app),
      payload: { trackingRef: "123456789", payerCardLast4: "4321", note: "ساعت ۱۰" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; receiptRef: string };
    expect(body.status).toBe("callback_received");
    expect(body.receiptRef).toBe("123456789");
    const update = db.queries.find((query) => query.sql.includes("UPDATE payments SET status = 'callback_received'"));
    expect(update?.params[1]).toBe("123456789");
    expect(update?.params[2]).toBe("123456789");
    expect(update?.params[3]).toBe("4321");
    await app.close();
  });

  it("شماره پیگیری تکراری (با ارقام فارسی و فاصله) برای پرداخت یا حساب دیگر رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM payments p JOIN orders o")
          ? {
              rows: [
                {
                  ...paymentRow({ provider: "card", status: "redirected", authority: `card-${PAYMENT_ID}` }),
                  user_id: USER_ID,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("SELECT id FROM payments WHERE receipt_ref_norm = $1")
          ? { rows: [{ id: "other-payment-id" }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/card-receipt`,
      headers: bearer(app),
      payload: { trackingRef: "۵۶۹۶ ۷۸۹۰" },
    });
    expect(response.statusCode).toBe(409);
    const duplicateQuery = db.queries.find((query) =>
      query.sql.includes("SELECT id FROM payments WHERE receipt_ref_norm = $1"),
    );
    expect(duplicateQuery?.params[0]).toBe("56967890");
    expect(db.queries.some((query) => query.sql.includes("UPDATE payments SET status = 'callback_received'"))).toBe(false);
    await app.close();
  });

  it("شماره پیگیری کوتاه یا بدون رقم/حرف معتبر رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM payments p JOIN orders o")
          ? {
              rows: [
                {
                  ...paymentRow({ provider: "card", status: "redirected", authority: `card-${PAYMENT_ID}` }),
                  user_id: USER_ID,
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/card-receipt`,
      headers: bearer(app),
      payload: { trackingRef: "۱۲۳" },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });

  it("سقف ثبت رسید در ۲۴ ساعت رعایت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT id FROM payments WHERE receipt_ref_norm = $1")
          ? { rows: [] }
          : undefined,
      (sql) =>
        sql.includes("SELECT count(*)::int AS count FROM payments")
          ? { rows: [{ count: 5 }] }
          : undefined,
      (sql) =>
        sql.includes("FROM payments p JOIN orders o")
          ? {
              rows: [
                {
                  ...paymentRow({ provider: "card", status: "redirected", authority: `card-${PAYMENT_ID}` }),
                  user_id: USER_ID,
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/payments/${PAYMENT_ID}/card-receipt`,
      headers: bearer(app),
      payload: { trackingRef: "99887766" },
    });
    expect(response.statusCode).toBe(429);
    await app.close();
  });

  it("ادمین واریز کارت‌به‌کارت را تأیید و سفارش را فعال می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler,
      (sql) =>
        sql.includes("FROM payments WHERE id = $1")
          ? {
              rows: [
                paymentRow({
                  provider: "card",
                  status: "callback_received",
                  authority: `card-${PAYMENT_ID}`,
                  receipt_ref: "123456789",
                  payer_card_last4: "4321",
                  receipt_submitted_at: "2026-01-01T00:00:00.000Z",
                }),
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM payments WHERE id <> $1 AND provider = 'card'") ? { rows: [] } : undefined,
      (sql) =>
        sql.includes("UPDATE payments SET status = 'verified'") ? { rows: [], rowCount: 1 } : undefined,
      (sql) => (sql.includes("FROM orders WHERE id = $1") ? { rows: [orderRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE orders SET status = 'fulfilled'") ? { rows: [{ id: ORDER_ID }] } : undefined,
      (sql) => (sql.includes("nextval('invoice_number_seq')") ? { rows: [{ nextval: 3 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO invoices") ? { rows: [] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/payments/${PAYMENT_ID}/manual-verify`,
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "بررسی گردش حساب بانک" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; refId: string | null };
    expect(body.status).toBe("verified");
    expect(body.refId).toBe("123456789");
    expect(db.queries.some((query) => query.sql.includes("UPDATE orders SET status = 'fulfilled'"))).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("admin.payment.card_verify"))).toBe(false);
    await app.close();
  });

  it("ادمین می‌تواند پرداخت کارت‌به‌کارت را رد کند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler,
      (sql) =>
        sql.includes("FROM payments WHERE id = $1")
          ? {
              rows: [
                paymentRow({
                  provider: "card",
                  status: "callback_received",
                  authority: `card-${PAYMENT_ID}`,
                  receipt_ref: "123456789",
                }),
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("UPDATE payments SET status = 'failed'")
          ? { rows: [paymentRow({ provider: "card", status: "failed" })], rowCount: 1 }
          : undefined,
      (sql) =>
        sql.includes("UPDATE orders SET status = 'failed'") ? { rows: [], rowCount: 1 } : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/payments/${PAYMENT_ID}/reject`,
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "واریزی در حساب دیده نشد" },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { status: string }).status).toBe("failed");
    expect(db.queries.some((query) => query.sql.includes("UPDATE orders SET status = 'failed'"))).toBe(true);
    await app.close();
  });

  it("ادمین کارت تازه ثبت می‌کند و کارت را غیرفعال می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler,
      (sql) => (sql.includes("FROM payment_cards WHERE id = $1") ? { rows: [cardRow()] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO payment_cards")
          ? { rows: [cardRow({ card_number: "6037997591138911", holder_name: "سارا" })] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE payment_cards SET active = false")
          ? { rows: [{ id: CARD_ID }], rowCount: 1 }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const created = await app.inject({
      method: "POST",
      url: "/v1/admin/payment-cards",
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "ثبت کارت اصلی" },
      payload: { cardNumber: "6037 9975 9113 8911", holderName: "سارا", bankName: "ملی", sortOrder: 0 },
    });
    expect(created.statusCode).toBe(201);
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO payment_cards"));
    expect(insert?.params[0]).toBe("6037997591138911");

    const removed = await app.inject({
      method: "DELETE",
      url: `/v1/admin/payment-cards/${CARD_ID}`,
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "تعویض شماره کارت" },
    });
    expect(removed.statusCode).toBe(204);
    expect(db.queries.some((query) => query.sql.includes("UPDATE payment_cards SET active = false"))).toBe(true);
    await app.close();
  });

  it("حداقل یکی از روش‌های ورود باید فعال بماند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler,
      settingsHandler({ auth_sms_enabled: true, auth_email_enabled: false }),
      (sql) => (sql.includes("FROM app_settings WHERE key = $1") ? { rows: [{ value: false }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/admin/settings/auth_sms_enabled",
      headers: { ...bearer(app, TARGET_USER_ID), "x-admin-reason": "خاموش کردن ورود پیامکی" },
      payload: { value: false },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO app_settings"))).toBe(false);
    await app.close();
  });
});
