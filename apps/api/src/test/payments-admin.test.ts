import { describe, expect, it } from "vitest";
import { TARGET_USER_ID, bearer, fakeDb, makeTestApp, paymentRow, userRow } from "./helpers.js";

describe("پنل ادمین: فهرست پرداخت‌ها", () => {
  it("فیلترها، صفحه‌بندی و خلاصهٔ مبالغ را برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "finance" }] } : undefined),
      (sql) =>
        sql.includes("count(*)::int AS total_count")
          ? {
              rows: [
                {
                  total_count: 3,
                  total_amount: "1500000",
                  verified_count: 2,
                  verified_amount: "1000000",
                  pending_count: 1,
                  pending_amount: "500000",
                  failed_count: 0,
                  refunded_amount: "0",
                  created_count: 0,
                  redirected_count: 1,
                  callback_count: 0,
                  failed_status_count: 0,
                  expired_count: 0,
                  refunded_count: 0,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM payments p") && sql.includes("ORDER BY p.created_at DESC")
          ? {
              rows: [
                {
                  ...paymentRow({ status: "verified", card_pan: "502229******1234" }),
                  user_id: TARGET_USER_ID,
                  phone: "09999000001",
                  email: "sara@example.com",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/payments?status=verified&gateway=zarinpal&q=500000&from=2026-01-01&to=2026-02-01&staleMinutes=60&limit=10",
      headers: bearer(app, TARGET_USER_ID),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      items: Array<{ email: string; cardPan: string }>;
      summary: { verifiedAmountRial: number; statusCounts: { verified: number; redirected: number } };
    };
    expect(body.items[0]?.email).toBe("sara@example.com");
    expect(body.items[0]?.cardPan).toBe("502229******1234");
    expect(body.summary.verifiedAmountRial).toBe(1000000);
    expect(body.summary.statusCounts).toEqual({
      created: 0,
      redirected: 1,
      callback_received: 0,
      verified: 2,
      failed: 0,
      expired: 0,
      refunded: 0,
    });

    const list = db.queries.find(
      (query) => query.sql.includes("FROM payments p") && query.sql.includes("ORDER BY p.created_at DESC"),
    );
    expect(list?.params[0]).toBe("verified");
    expect(list?.params[1]).toBe("zarinpal");
    expect(list?.params[2]).toBe("500000");
    expect(list?.params[3]).toBeInstanceOf(Date);
    expect(list?.params[4]).toBeInstanceOf(Date);
    expect(list?.params[5]).toBe(60);
    expect(list?.params[8]).toBe(10);
    await app.close();
  });
});
