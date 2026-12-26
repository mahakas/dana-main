import { describe, expect, it } from "vitest";
import { can } from "../lib/admin-permissions.js";
import { MockPaymentProvider } from "../lib/payments/mock.js";
import { ZarinpalPaymentProvider } from "../lib/payments/zarinpal.js";
import {
  MATERIAL_ID,
  ORDER_ID,
  OTHER_USER_ID,
  PAYMENT_ID,
  TARGET_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeQueue,
  makeTestApp,
  paymentRow,
  userRow,
} from "./helpers.js";

const PLAN_ID = "99999999-9999-4999-8999-999999999999";
const REFUND_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (role: string) => (sql: string, params: unknown[]) =>
  sql.includes("FROM admin_members") && String(params[0]) === USER_ID ? { rows: [{ role }] } : undefined;

const auditHandler = (sql: string) =>
  sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined;

function planRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: PLAN_ID,
    code: "plus",
    interval: "month",
    price_rial: "990000",
    active: true,
    limits: {
      titleFa: "پلاس",
      chatPerDay: 200,
      quizzesPerDay: 30,
      mockExamsPerMonth: 10,
      features: ["۲۰۰ پیام چت در روز"],
    },
    ...overrides,
  };
}

describe("مجوزهای تازه ادمین", () => {
  it("ماتریس مجوز پلن، بازپرداخت و تیم درست است", () => {
    expect(can("owner", "admins.write")).toBe(true);
    expect(can("admin", "admins.write")).toBe(false);
    expect(can("admin", "plans.write")).toBe(true);
    expect(can("finance", "payments.refund")).toBe(true);
    expect(can("finance", "payments.refund.approve")).toBe(false);
    expect(can("finance", "plans.write")).toBe(false);
    expect(can("analyst", "plans.read")).toBe(true);
    expect(can("support", "payments.refund")).toBe(false);
    expect(can("support", "plans.read")).toBe(false);
  });
});

describe("رفع تعلیق کاربر", () => {
  it("support با دلیل رفع تعلیق می‌کند و audit ثبت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("support"),
      (sql) =>
        sql.includes("UPDATE users SET is_suspended = false")
          ? { rows: [{ id: TARGET_USER_ID }] }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/unsuspend`,
      headers: { ...bearer(app), "x-admin-reason": "اشتباه برطرف شد" },
      payload: { reason: "تعلیق اشتباهی بود" },
    });
    expect(response.statusCode).toBe(204);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.user.unsuspend");
    await app.close();
  });

  it("کاربر ناموجود ۴۰۴ فارسی برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("UPDATE users SET is_suspended = false") ? { rows: [] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/unsuspend`,
      headers: { ...bearer(app), "x-admin-reason": "اشتباه برطرف شد" },
      payload: { reason: "تعلیق اشتباهی بود" },
    });
    expect(response.statusCode).toBe(404);
    expect((response.json() as { detail: string }).detail).toContain("کاربر پیدا نشد");
    await app.close();
  });
});

describe("بازپرداخت چهار چشم", () => {
  const verifiedPayment = () => paymentRow({ status: "verified", amount_rial: "500000", authority: "mock-auth" });

  it("finance درخواست بازپرداخت ثبت می‌کند و مبلغ باقی‌مانده رعایت می‌شود", async () => {
    const refundRow = {
      id: REFUND_ID,
      payment_id: PAYMENT_ID,
      amount_rial: "500000",
      reason: "پرداخت تکراری",
      status: "requested",
      gateway_ref: null,
      requested_by: USER_ID,
      approved_by: null,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const db = fakeDb(
      usersHandler,
      adminHandler("finance"),
      (sql) => (sql.includes("FROM payments WHERE id = $1") ? { rows: [verifiedPayment()] } : undefined),
      (sql) => (sql.includes("FROM refunds") && sql.includes("SUM") ? { rows: [{ total: "0" }] } : undefined),
      (sql) => (sql.includes("INSERT INTO refunds") ? { rows: [refundRow] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/refunds",
      headers: { ...bearer(app), "x-admin-reason": "پرداخت تکراری کاربر" },
      payload: { paymentId: PAYMENT_ID, amountRial: 500000, reason: "پرداخت دوبار انجام شده است" },
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { status: string }).status).toBe("requested");
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.refund.request");
    await app.close();
  });

  it("مبلغ بیشتر از باقی‌مانده پرداخت رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("finance"),
      (sql) => (sql.includes("FROM payments WHERE id = $1") ? { rows: [verifiedPayment()] } : undefined),
      (sql) => (sql.includes("FROM refunds") && sql.includes("SUM") ? { rows: [{ total: "400000" }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/refunds",
      headers: { ...bearer(app), "x-admin-reason": "تلاش بازپرداخت بیش از حد" },
      payload: { paymentId: PAYMENT_ID, amountRial: 200000, reason: "پرداخت دوبار انجام شده است" },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("پرداخت تأییدنشده قابل بازپرداخت نیست", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("finance"),
      (sql) =>
        sql.includes("FROM payments WHERE id = $1")
          ? { rows: [paymentRow({ status: "failed" })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/refunds",
      headers: { ...bearer(app), "x-admin-reason": "تلاش بازپرداخت ناموفق" },
      payload: { paymentId: PAYMENT_ID, amountRial: 100000, reason: "پرداخت دوبار انجام شده است" },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("درخواست‌کننده خودش نمی‌تواند تأیید کند (چهار چشم)", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("FROM refunds WHERE id = $1")
          ? {
              rows: [
                {
                  id: REFUND_ID,
                  payment_id: PAYMENT_ID,
                  amount_rial: "500000",
                  reason: "پرداخت تکراری",
                  status: "requested",
                  requested_by: USER_ID,
                  approved_by: null,
                  created_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/refunds/${REFUND_ID}/approve`,
      headers: { ...bearer(app), "x-admin-reason": "تأیید بازپرداخت خودم" },
    });
    expect(response.statusCode).toBe(409);
    expect((response.json() as { detail: string }).detail).toContain("یک نفر");
    await app.close();
  });

  it("تأیید شخص دیگر بازپرداخت کامل را در درگاه و سفارش اعمال می‌کند", async () => {
    const doneRow = {
      id: REFUND_ID,
      payment_id: PAYMENT_ID,
      amount_rial: "500000",
      reason: "پرداخت تکراری",
      status: "done",
      gateway_ref: "MOCK-REFUND-MOCKAUTH",
      requested_by: OTHER_USER_ID,
      approved_by: USER_ID,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("FROM refunds WHERE id = $1")
          ? { rows: [{ ...doneRow, status: "requested", gateway_ref: null, approved_by: null }] }
          : undefined,
      (sql) => (sql.includes("FROM payments WHERE id = $1") ? { rows: [verifiedPayment()] } : undefined),
      (sql) => (sql.includes("UPDATE refunds SET status = 'sent'") ? { rows: [{ ...doneRow, status: "sent" }] } : undefined),
      (sql) => (sql.includes("UPDATE refunds SET status = 'done'") ? { rows: [doneRow] } : undefined),
      (sql) => (sql.startsWith("UPDATE payments") || sql.startsWith("UPDATE orders") || sql.startsWith("UPDATE subscriptions") ? { rows: [], rowCount: 1 } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db, payment: new MockPaymentProvider("http://localhost:3001") });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/refunds/${REFUND_ID}/approve`,
      headers: { ...bearer(app), "x-admin-reason": "بررسی و تأیید بازپرداخت" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; gatewayRef: string };
    expect(body.status).toBe("done");
    expect(body.gatewayRef).toContain("MOCK-REFUND");
    expect(db.queries.some((query) => query.sql.startsWith("UPDATE payments SET status = 'refunded'"))).toBe(true);
    expect(db.queries.some((query) => query.sql.startsWith("UPDATE subscriptions SET status = 'cancelled'"))).toBe(true);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.refund.approve");
    await app.close();
  });

  it("خطای درگاه پرداخت را refunded نمی‌کند و وضعیت failed ثبت می‌شود", async () => {
    class FailingRefundProvider extends MockPaymentProvider {
      override async refund() {
        return { ok: false, raw: { code: "GATEWAY_DOWN" } };
      }
    }
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("FROM refunds WHERE id = $1")
          ? {
              rows: [
                {
                  id: REFUND_ID,
                  payment_id: PAYMENT_ID,
                  amount_rial: "500000",
                  reason: "پرداخت تکراری",
                  status: "requested",
                  requested_by: OTHER_USER_ID,
                  approved_by: null,
                  created_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM payments WHERE id = $1") ? { rows: [verifiedPayment()] } : undefined),
      (sql) => (sql.includes("UPDATE refunds SET status = 'sent'") ? { rows: [{ id: REFUND_ID, status: "sent" }] } : undefined),
      (sql) => (sql.includes("UPDATE refunds SET status = 'failed'") ? { rows: [], rowCount: 1 } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db, payment: new FailingRefundProvider("http://localhost:3001") });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/refunds/${REFUND_ID}/approve`,
      headers: { ...bearer(app), "x-admin-reason": "تأیید بازپرداخت با درگاه خراب" },
    });
    expect(response.statusCode).toBe(502);
    expect(db.queries.some((query) => query.sql.includes("status = 'refunded'"))).toBe(false);
    await app.close();
  });
});

describe("مدیریت پلن‌ها", () => {
  it("owner قیمت و سقف پلن را تغییر می‌دهد و audit ثبت می‌شود", async () => {
    const updated = planRow({ price_rial: "1290000", limits: { titleFa: "پلاس", chatPerDay: 300, quizzesPerDay: 30, mockExamsPerMonth: 10, features: ["۲۰۰ پیام چت در روز"] } });
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("FROM plans WHERE id = $1") ? { rows: [planRow()] } : undefined),
      (sql) => (sql.includes("UPDATE plans SET") ? { rows: [updated] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/plans/${PLAN_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "افزایش قیمت پلاس" },
      payload: { priceRial: 1290000, chatPerDay: 300 },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { priceRial: number; limits: { chatPerDay: number } };
    expect(body.priceRial).toBe(1290000);
    expect(body.limits.chatPerDay).toBe(300);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.plan.update");
    await app.close();
  });

  it("owner پلن تازه می‌سازد و audit ثبت می‌شود", async () => {
    const created = planRow({
      code: "vip",
      interval: "year",
      price_rial: "12000000",
      limits: { titleFa: "ویژه", features: ["پشتیبانی اختصاصی"], chatPerDay: 0 },
    });
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("INSERT INTO plans") ? { rows: [created] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/plans",
      headers: { ...bearer(app), "x-admin-reason": "ساخت پلن ویژه سالانه" },
      payload: {
        code: "vip",
        interval: "year",
        priceRial: 12000000,
        titleFa: "ویژه",
        features: ["پشتیبانی اختصاصی"],
        chatPerDay: 0,
      },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { code: string; titleFa: string };
    expect(body.code).toBe("vip");
    expect(body.titleFa).toBe("ویژه");
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.plan.create");
    await app.close();
  });

  it("کد تکراری پلن با ۴۰۹ رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => {
        if (sql.includes("INSERT INTO plans")) {
          const duplicate = new Error("duplicate key") as Error & { code: string };
          duplicate.code = "23505";
          throw duplicate;
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/plans",
      headers: { ...bearer(app), "x-admin-reason": "تلاش ساخت پلن تکراری" },
      payload: { code: "plus", interval: "month", priceRial: 1000 },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("owner کد و دورهٔ پلن را عوض می‌کند و کد نامعتبر رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("FROM plans WHERE id = $1") ? { rows: [planRow()] } : undefined),
      (sql) => (sql.includes("UPDATE plans SET") ? { rows: [planRow({ code: "vip-month" })] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const ok = await app.inject({
      method: "PATCH",
      url: `/v1/admin/plans/${PLAN_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "تغییر کد پلن به ویژه" },
      payload: { code: "vip-month", interval: "month" },
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { code: string }).code).toBe("vip-month");

    const invalid = await app.inject({
      method: "PATCH",
      url: `/v1/admin/plans/${PLAN_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "کد نامعتبر پلن" },
      payload: { code: "VIP Plan" },
    });
    expect(invalid.statusCode).toBe(422);
    await app.close();
  });

  it("analyst فقط خواندنی است و قیمت را نمی‌تواند تغییر دهد", async () => {
    const db = fakeDb(usersHandler, adminHandler("analyst"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/plans/${PLAN_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "تلاش تغییر قیمت" },
      payload: { priceRial: 1 },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("قیمت منفی با اعتبارسنجی رد می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/plans/${PLAN_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "تلاش قیمت منفی" },
      payload: { priceRial: -5 },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });
});

describe("مدیریت تیم ادمین", () => {
  it("فقط owner عضو تیم اضافه می‌کند؛ admin معمولی ۴۰۳ می‌گیرد", async () => {
    const db = fakeDb(usersHandler, adminHandler("admin"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/team",
      headers: { ...bearer(app), "x-admin-reason": "تلاش افزودن عضو تیم" },
      payload: { userId: TARGET_USER_ID, role: "support" },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("owner کاربر موجود را با نقش support عضو تیم می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql, params) =>
        sql.includes("SELECT role, revoked_at FROM admin_members") && String(params[0]) === TARGET_USER_ID
          ? { rows: [] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO admin_members")
          ? {
              rows: [
                {
                  user_id: TARGET_USER_ID,
                  role: "support",
                  totp_enabled: false,
                  created_at: "2026-01-01T00:00:00.000Z",
                  revoked_at: null,
                },
              ],
            }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/team",
      headers: { ...bearer(app), "x-admin-reason": "عضویت پشتیبانی جدید" },
      payload: { userId: TARGET_USER_ID, role: "support" },
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { role: string }).role).toBe("support");
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.team.upsert");
    await app.close();
  });

  it("آخرین مالک قابل لغو نیست", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql, params) =>
        sql.includes("SELECT role, revoked_at FROM admin_members") && String(params[0]) === TARGET_USER_ID
          ? { rows: [{ role: "owner", revoked_at: null }] }
          : undefined,
      (sql) => (sql.includes("count(*)") ? { rows: [{ total: 1 }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/team/${TARGET_USER_ID}/revoke`,
      headers: { ...bearer(app), "x-admin-reason": "تلاش لغو آخرین مالک" },
    });
    expect(response.statusCode).toBe(409);
    expect((response.json() as { detail: string }).detail).toContain("آخرین مالک");
    await app.close();
  });

  it("تغییر نقش خود کاربر از مسیر تیم رد می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/team",
      headers: { ...bearer(app), "x-admin-reason": "تلاش تغییر نقش خودم" },
      payload: { userId: USER_ID, role: "support" },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });
});

describe("آداپتور بازپرداخت زرین‌پال (مستند رسمی v4)", () => {
  it("بدون توکن دسترسی، بازپرداخت جعلی انجام نمی‌دهد و خطا می‌دهد", async () => {
    const provider = new ZarinpalPaymentProvider({
      merchantId: "11111111-1111-1111-1111-111111111111",
      sandbox: false,
      fetchImpl: async () => {
        throw new Error("نباید فراخوانی شود");
      },
    });
    await expect(provider.refund({ authority: "A0000000000000000000000001", amountRial: 500000n })).rejects.toThrow(
      "توکن دسترسی",
    );
  });

  it("refund را با Bearer و بدنه merchant_id/authority به api رسمی می‌فرستد", async () => {
    let seenUrl = "";
    let seenHeaders: Record<string, string> = {};
    let seenBody = "";
    const provider = new ZarinpalPaymentProvider({
      merchantId: "11111111-1111-1111-1111-111111111111",
      accessToken: "test-access-token",
      sandbox: false,
      fetchImpl: async (url, init) => {
        seenUrl = String(url);
        seenHeaders = (init?.headers ?? {}) as Record<string, string>;
        seenBody = String(init?.body ?? "");
        return {
          ok: true,
          json: async () => ({ data: { code: "100", message: "Success", ref_id: 467 } }),
        } as Response;
      },
    });
    const result = await provider.refund({ authority: "A0000000000000000000000001", amountRial: 500000n });
    expect(result.ok).toBe(true);
    expect(result.refId).toBe("467");
    expect(seenUrl).toBe("https://api.zarinpal.com/pg/v4/payment/refund.json");
    expect(seenHeaders.Authorization).toBe("Bearer test-access-token");
    expect(JSON.parse(seenBody)).toEqual({
      merchant_id: "11111111-1111-1111-1111-111111111111",
      authority: "A0000000000000000000000001",
    });
  });
});

describe("پرکردن بردار مواد از پنل ادمین", () => {
  it("owner پرکردن همه را در صف ثبت می‌کند و audit می‌نویسد", async () => {
    const queue = fakeQueue();
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("FROM materials m") && sql.includes("embedding IS NULL")
          ? { rows: [{ id: MATERIAL_ID, user_id: USER_ID }] }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db, queue });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/materials/backfill-embeddings",
      headers: { ...bearer(app), "x-admin-reason": "فعال‌سازی بردار فاز سه" },
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ materials: 1, mode: "queue" });
    expect(queue.backfills).toEqual([{ materialId: MATERIAL_ID, userId: USER_ID }]);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.materials.backfill_embeddings");
    await app.close();
  });
});

describe("تکه‌بندی دوباره مواد قدیمی از پنل ادمین", () => {
  it("owner تکه‌بندی دوباره همه مواد نویسه‌ای را در صف ثبت می‌کند و audit می‌نویسد", async () => {
    const queue = fakeQueue();
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("COALESCE(chunk_version, 1) < 2")
          ? { rows: [{ id: MATERIAL_ID, user_id: USER_ID, chunk_version: 1 }] }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db, queue });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/materials/rechunk",
      headers: { ...bearer(app), "x-admin-reason": "تکه‌بندی توکنی مواد قدیمی" },
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ materials: 1, skipped: 0, mode: "queue" });
    expect(queue.rechunks).toEqual([MATERIAL_ID]);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.materials.rechunk");
    await app.close();
  });
});

describe("مدیریت کامل کاربران از پنل ادمین", () => {
  it("فهرست کاربران شماره و ایمیل را کامل برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("SELECT * FROM users")
          ? { rows: [userRow({ email: "sara@example.com" })] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/admin/users?limit=20", headers: bearer(app) });
    expect(response.statusCode, response.body).toBe(200);
    const body = response.json() as { items: Array<{ phone: string; email: string }> };
    expect(body.items[0]?.phone).toBe("09999000001");
    expect(body.items[0]?.email).toBe("sara@example.com");
    await app.close();
  });

  it("owner نام و شماره کاربر را ویرایش می‌کند و audit ثبت می‌شود", async () => {
    const updated = userRow({ id: TARGET_USER_ID, name: "نام تازه", phone: "09120000000", birth_date_text: null });
    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT *, birth_date::text AS birth_date_text")
          ? { rows: [userRow({ id: TARGET_USER_ID, birth_date_text: null })] }
          : undefined,
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("UPDATE users SET") ? { rows: [updated] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/users/${TARGET_USER_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "اصلاح مشخصات کاربر" },
      payload: { name: "نام تازه", phone: "09120000000", reason: "کاربر شماره‌اش را عوض کرده بود" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { name: string; phone: string };
    expect(body.name).toBe("نام تازه");
    expect(body.phone).toBe("09120000000");
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.user.update");
    await app.close();
  });

  it("support بدون مجوز نقش، نقش کاربر را عوض نمی‌کند", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT *, birth_date::text AS birth_date_text")
          ? { rows: [userRow({ id: TARGET_USER_ID, birth_date_text: null })] }
          : undefined,
      usersHandler,
      adminHandler("support"),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/users/${TARGET_USER_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "تلاش تغییر نقش" },
      payload: { role: "teacher", reason: "درخواست کاربر بوده است" },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("حذف نرم، نشست‌ها را می‌بندد و audit ثبت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql, params) =>
        sql.includes("SELECT role, revoked_at FROM admin_members") && String(params[0]) === TARGET_USER_ID
          ? { rows: [] }
          : undefined,
      adminHandler("owner"),
      (sql) => (sql.includes("UPDATE users SET deleted_at") ? { rows: [{ id: TARGET_USER_ID }] } : undefined),
      (sql) => (sql.includes("UPDATE sessions SET revoked_at") ? { rows: [], rowCount: 2 } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${TARGET_USER_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "حذف به درخواست کاربر" },
      payload: { reason: "کاربر می‌خواست حسابش حذف شود" },
    });
    expect(response.statusCode).toBe(204);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.user.delete");
    expect(db.queries.some((query) => query.sql.includes("UPDATE sessions SET revoked_at"))).toBe(true);
    await app.close();
  });

  it("ادمین نمی‌تواند حساب خودش را حذف کند", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${USER_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "تلاش حذف خودم" },
      payload: { reason: "اشتباه در انتخاب کاربر" },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("بازگردانی حساب حذف‌شده انجام می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("UPDATE users SET deleted_at = NULL") ? { rows: [{ id: TARGET_USER_ID }] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/restore`,
      headers: { ...bearer(app), "x-admin-reason": "بازگردانی حساب کاربر" },
      payload: { reason: "حذف اشتباهی بود" },
    });
    expect(response.statusCode).toBe(204);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.user.restore");
    await app.close();
  });

  it("ابطال نشست‌ها تعداد بسته‌شده را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("SELECT id FROM users WHERE id = $1") ? { rows: [{ id: TARGET_USER_ID }] } : undefined),
      (sql) => (sql.includes("UPDATE sessions SET revoked_at") ? { rows: [], rowCount: 3 } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/revoke-sessions`,
      headers: { ...bearer(app), "x-admin-reason": "کاربر دستگاه گم کرده" },
      payload: { reason: "احتمال دسترسی غیرمجاز" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ revoked: 3 });
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.user.revoke_sessions");
    await app.close();
  });

  it("فهرست درخواست‌های نقش با جست‌وجو و شمارش وضعیت‌ها برمی‌گردد", async () => {
    const roleRequest = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      user_id: TARGET_USER_ID,
      role: "teacher",
      note: "معلم مدرسه هستم",
      status: "pending",
      review_note: null,
      created_at: "2026-01-02T00:00:00.000Z",
      reviewed_at: null,
      user_name: "سارا",
      user_phone: "09999000001",
      user_email: "sara@example.com",
      user_role: "student",
      reviewer_name: null,
    };
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("FROM role_requests r") ? { rows: [roleRequest] } : undefined),
      (sql) =>
        sql.includes("GROUP BY status")
          ? { rows: [{ status: "pending", total: 2 }, { status: "approved", total: 1 }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/role-requests?status=pending&q=سارا",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{ userPhone: string; userEmail: string; userRole: string }>;
      counts: { pending: number; approved: number; rejected: number };
    };
    expect(body.items[0]?.userPhone).toBe("09999000001");
    expect(body.items[0]?.userEmail).toBe("sara@example.com");
    expect(body.items[0]?.userRole).toBe("student");
    expect(body.counts).toEqual({ pending: 2, approved: 1, rejected: 0 });
    const listQuery = db.queries.find((query) => query.sql.includes("FROM role_requests r"));
    expect(listQuery?.params).toEqual(["pending", "سارا"]);
    await app.close();
  });
});

describe("صندوق بازپرداخت‌ها", () => {
  const refundJoinedRow = {
    id: REFUND_ID,
    payment_id: PAYMENT_ID,
    amount_rial: "500000",
    reason: "پرداخت تکراری",
    status: "requested",
    gateway_ref: null,
    requested_by: OTHER_USER_ID,
    approved_by: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    payment_amount_rial: "500000",
    payment_status: "verified",
    payment_provider: "zarinpal",
    payment_ref_id: "REF-1",
    payment_authority: "AUTH-1",
    payment_card_pan: "502229******1234",
    order_id: ORDER_ID,
    user_phone: "09999000001",
    user_email: "sara@example.com",
    requested_by_name: "ادمین درخواست‌دهنده",
    approved_by_name: null,
  };

  it("فهرست با فیلترها، اطلاعات پرداخت و خلاصه برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("finance"),
      (sql) =>
        sql.includes("requested_amount")
          ? {
              rows: [
                {
                  total_count: 2,
                  requested_count: 1,
                  requested_amount: "500000",
                  done_count: 1,
                  done_amount: "300000",
                  failed_count: 0,
                  rejected_count: 0,
                  approved_count: 0,
                  sent_count: 0,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM refunds r") && sql.includes("ORDER BY r.created_at")
          ? { rows: [refundJoinedRow] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/refunds?status=requested&q=REF-1&from=2026-01-01&to=2026-02-01&limit=10",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{ payment: { refId: string; orderId: string }; userPhone: string; requestedByName: string }>;
      summary: { requestedAmountRial: number; statusCounts: Record<string, number> };
    };
    expect(body.items[0]?.payment.refId).toBe("REF-1");
    expect(body.items[0]?.payment.orderId).toBe(ORDER_ID);
    expect(body.items[0]?.userPhone).toBe("09999000001");
    expect(body.items[0]?.requestedByName).toBe("ادمین درخواست‌دهنده");
    expect(body.summary.requestedAmountRial).toBe(500000);
    expect(body.summary.statusCounts).toEqual({
      requested: 1,
      approved: 0,
      sent: 0,
      done: 1,
      failed: 0,
      rejected: 0,
    });
    const list = db.queries.find(
      (query) => query.sql.includes("FROM refunds r") && query.sql.includes("ORDER BY r.created_at"),
    );
    expect(list?.params[0]).toBe("requested");
    expect(list?.params[1]).toBe("REF-1");
    expect(list?.params[2]).toBeInstanceOf(Date);
    expect(list?.params[3]).toBeInstanceOf(Date);
    expect(list?.params[5]).toBeNull();
    expect(list?.params[6]).toBe(10);
    await app.close();
  });

  it("رد درخواست بازپرداخت وضعیت را rejected می‌کند و audit می‌نویسد", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("FROM refunds WHERE id = $1")
          ? { rows: [{ ...refundJoinedRow, requested_by: OTHER_USER_ID }] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE refunds SET status = 'rejected'")
          ? { rows: [{ ...refundJoinedRow, status: "rejected" }] }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/refunds/${REFUND_ID}/reject`,
      headers: { ...bearer(app), "x-admin-reason": "درخواست تکراری است" },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as { status: string }).status).toBe("rejected");
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.refund.reject");
    await app.close();
  });
});

describe("فهرست پلن‌ها برای ادمین", () => {
  it("شمارش مشترکین فعال و MRR هر پلن را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("finance"),
      (sql) =>
        sql.includes("FROM plans p") && sql.includes("LEFT JOIN subscriptions s")
          ? {
              rows: [
                {
                  ...planRow(),
                  active_subscribers: 3,
                  total_subscribers: 5,
                  mrr_rial: "2970000",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/admin/plans", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as Array<{
      activeSubscribers: number;
      totalSubscribers: number;
      mrrRial: number;
      priceRial: number;
    }>;
    expect(body[0]).toMatchObject({
      activeSubscribers: 3,
      totalSubscribers: 5,
      mrrRial: 2970000,
      priceRial: 990000,
    });
    await app.close();
  });

  it("تغییر پلن قبل و بعدِ limits را در audit ثبت می‌کند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("FROM plans WHERE id = $1") ? { rows: [planRow()] } : undefined),
      (sql) => (sql.includes("UPDATE plans SET") ? { rows: [planRow({ price_rial: "1290000" })] } : undefined),
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/plans/${PLAN_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "افزایش سقف چت" },
      payload: { chatPerDay: 300 },
    });
    expect(response.statusCode).toBe(200);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    const diff = JSON.parse(String(audit?.params[4])) as {
      before: { limits: Record<string, unknown> };
      after: { limits: Record<string, unknown> };
    };
    expect(diff.before.limits.chatPerDay).toBe(200);
    expect(diff.after.limits.chatPerDay).toBe(300);
    await app.close();
  });
});

describe("کدهای تخفیف", () => {
  const COUPON_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const couponRow = (overrides: Record<string, unknown> = {}) => ({
    id: COUPON_ID,
    code: "OFF50",
    percent: 50,
    max_uses: 10,
    used: 5,
    expires_at: "2026-06-01T00:00:00.000Z",
    active: true,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  });

  it("فهرست با جست‌وجو و فیلتر وضعیت، مصرف و تخفیف داده‌شده را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("discount_total_rial")
          ? {
              rows: [
                {
                  total_count: 2,
                  active_count: 1,
                  inactive_count: 0,
                  expired_count: 1,
                  exhausted_count: 0,
                  total_uses: 7,
                  discount_total_rial: "250000",
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM base") && sql.includes("ORDER BY CASE WHEN $3 = 'uses'")
          ? {
              rows: [
                couponRow({
                  status: "active",
                  discount_rial: "250000",
                  paid_orders: 3,
                }),
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/coupons?q=OFF&status=active&sort=uses",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{ status: string; discountRial: number; paidOrders: number; remainingUses: number }>;
      summary: { totalUses: number; discountTotalRial: number; statusCounts: Record<string, number> };
    };
    expect(body.items[0]).toMatchObject({
      status: "active",
      discountRial: 250000,
      paidOrders: 3,
      remainingUses: 5,
    });
    expect(body.summary.totalUses).toBe(7);
    expect(body.summary.discountTotalRial).toBe(250000);
    expect(body.summary.statusCounts).toEqual({ active: 1, inactive: 0, expired: 1, exhausted: 0 });
    const list = db.queries.find((query) => query.sql.includes("ORDER BY CASE WHEN $3 = 'uses'"));
    expect(list?.params).toEqual(["OFF", "active", "uses"]);
    const summary = db.queries.find((query) => query.sql.includes("discount_total_rial"));
    expect(summary?.params).toEqual(["OFF"]);
    await app.close();
  });

  it("سقف استفاده کمتر از مصرف فعلی رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("FROM coupons WHERE id = $1") ? { rows: [couponRow()] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/coupons/${COUPON_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "کاهش سقف" },
      payload: { maxUses: 3 },
    });
    expect(response.statusCode).toBe(409);
    expect(db.queries.some((query) => query.sql.includes("UPDATE coupons SET"))).toBe(false);
    await app.close();
  });

  it("پاک‌کردن انقضا و غیرفعال‌سازی در audit ثبت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("FROM coupons WHERE id = $1") ? { rows: [couponRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE coupons SET")
          ? { rows: [couponRow({ active: false, expires_at: null })] }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/coupons/${COUPON_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "پایان کمپین" },
      payload: { active: false, expiresAt: null },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; active: boolean };
    expect(body.active).toBe(false);
    expect(body.status).toBe("inactive");
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    const diff = JSON.parse(String(audit?.params[4])) as {
      before: { expiresAt: string | null };
      after: { expiresAt: string | null; active: boolean | null };
    };
    expect(diff.before.expiresAt).toBe("2026-06-01T00:00:00.000Z");
    expect(diff.after.expiresAt).toBeNull();
    expect(diff.after.active).toBe(false);
    await app.close();
  });
});

describe("فلگ‌های قابلیت", () => {
  const flagRow = (overrides: Record<string, unknown> = {}) => ({
    key: "ai.chat",
    description: "چت هوشمند",
    enabled: true,
    rollout: { percent: 10, plans: ["plus"] },
    updated_by: OTHER_USER_ID,
    updated_by_name: "ادمین نگهبان",
    updated_at: "2026-01-02T00:00:00.000Z",
    ...overrides,
  });

  it("فهرست فلگ‌ها نام آخرین تغییردهنده را برمی‌گرداند", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("FROM feature_flags f") && sql.includes("LEFT JOIN users u")
          ? { rows: [flagRow()] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/admin/flags", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as Array<{ updatedByName: string; rollout: { percent: number } }>;
    expect(body[0]?.updatedByName).toBe("ادمین نگهبان");
    expect(body[0]?.rollout.percent).toBe(10);
    await app.close();
  });

  it("ویرایش توضیح و rollout با ثبت قبل و بعد در audit", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) => (sql.includes("FROM feature_flags WHERE key = $1") ? { rows: [flagRow()] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO feature_flags")
          ? { rows: [flagRow({ description: "چت با سقف تازه", rollout: { percent: 25 } })] }
          : undefined,
      auditHandler,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/admin/flags/ai.chat",
      headers: { ...bearer(app), "x-admin-reason": "افزایش تدریجی انتشار" },
      payload: { description: "چت با سقف تازه", rollout: { percent: 25 } },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { description: string; rollout: { percent: number } };
    expect(body.description).toBe("چت با سقف تازه");
    expect(body.rollout.percent).toBe(25);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    const diff = JSON.parse(String(audit?.params[4])) as {
      before: { enabled: boolean; rollout: { percent: number } };
      after: { description: string; rollout: { percent: number } };
    };
    expect(diff.before.rollout.percent).toBe(10);
    expect(diff.after.description).toBe("چت با سقف تازه");
    expect(diff.after.rollout.percent).toBe(25);
    await app.close();
  });

  it("درصد rollout خارج از بازه رد می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/admin/flags/ai.chat",
      headers: { ...bearer(app), "x-admin-reason": "تست درصد نامعتبر" },
      payload: { rollout: { percent: 140 } },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });
});
