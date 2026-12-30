import { describe, expect, it } from "vitest";
import { parseTrustProxy } from "../env.js";
import { hashOtp } from "../lib/otp.js";
import {
  OTP_ID,
  TARGET_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeTestApp,
  userRow,
  type FakeHandler,
} from "./helpers.js";

const PHONE = "09999000001";
const OTP_HASH_123456 = await hashOtp("123456");
const LINK_CODE_ID = "12121212-1212-4121-8121-121212121212";

describe("TRUST_PROXY", () => {
  it("پیش‌فرض امن false است و مقدارهای پراکسی را می‌فهمد", () => {
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy("loopback")).toBe("loopback");
    expect(parseTrustProxy("127.0.0.1, 10.0.0.0/8")).toEqual(["127.0.0.1", "10.0.0.0/8"]);
  });

  it("رگرسیون: با TRUST_PROXY=false هدر جعلی X-Forwarded-For سقف نرخ AI را دور نمی‌زند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) =>
        sql.includes("FROM app_settings")
          ? { rows: [{ value: false, updated_by: null, updated_at: null }] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const auth = bearer(app, USER_ID);
    for (let index = 0; index < 30; index += 1) {
      const response = await app.inject({
        method: "GET",
        url: "/v1/gamification/daily-challenge/today",
        headers: { ...auth, "x-forwarded-for": `10.0.0.${index + 1}` },
      });
      expect(response.statusCode).toBe(200);
    }
    const blocked = await app.inject({
      method: "GET",
      url: "/v1/gamification/daily-challenge/today",
      headers: { ...auth, "x-forwarded-for": "10.0.0.200" },
    });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers["content-type"]).toContain("application/problem+json");
    expect(blocked.headers["retry-after"]).toBe("60");
    await app.close();
  });
});

describe("ضد جعل و افشا", () => {
  it("رگرسیون: X-Forwarded-For جعلی IP ثبت‌شده در audit ادمین را عوض نمی‌کند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM admin_members") ? { rows: [{ role: "support" }] } : undefined),
      (sql) =>
        sql.includes("UPDATE users SET is_suspended = true")
          ? { rows: [{ id: TARGET_USER_ID }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/users/${TARGET_USER_ID}/suspend`,
      headers: {
        ...bearer(app),
        "x-admin-reason": "بررسی گزارش تخلف",
        "x-forwarded-for": "203.0.113.9",
      },
      payload: { reason: "تخلف از قوانین", kind: "temporary" },
    });
    expect(response.statusCode).toBe(204);
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[5]).toBe("127.0.0.1");
    expect(audit?.params[5]).not.toBe("203.0.113.9");
    await app.close();
  });

  it("رگرسیون: شماره ثبت‌نشده و کد نامعتبر پیام و کد یکسان می‌دهند (ضد شمارش شماره)", async () => {
    const settingsHandler: FakeHandler = (sql, params) =>
      sql.includes("FROM app_settings") && params[0] === "parent_enabled"
        ? { rows: [{ value: true, updated_by: null, updated_at: null }] }
        : undefined;
    const db = fakeDb(
      settingsHandler,
      (sql, params) =>
        sql.includes("FROM users WHERE id = $1")
          ? { rows: [userRow({ id: params[0] as string, role: "parent" })] }
          : undefined,
      (sql) => (sql.includes("FROM users WHERE phone = $1") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/family/link-codes/redeem",
      headers: bearer(app, "67676767-6767-4676-8676-676767676767"),
      payload: { phone: "09999000002", code: "123456" },
    });
    expect(response.statusCode).toBe(409);
    expect((response.json() as { detail: string }).detail).toBe(
      "شماره یا کد لینک نامعتبر است؛ از فرزندتان کد تازه بخواهید.",
    );
    expect(db.queries.some((query) => query.sql.includes("FROM family_link_codes"))).toBe(false);
    await app.close();
  });

  it("رگرسیون: پاسخ ۴۰۴ آدرس و query حساس را بازتاب نمی‌دهد", async () => {
    const db = fakeDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/does-not-exist?t=secret-token-value",
    });
    expect(response.statusCode).toBe(404);
    const text = response.body;
    expect(text).not.toContain("secret-token-value");
    expect(text).not.toContain("?t=");
    const body = response.json() as { detail: string; instance?: string };
    expect(body.detail).toBe("این مسیر وجود ندارد.");
    expect(body.instance).toBe("/v1/does-not-exist");
    await app.close();
  });
});

describe("هم‌زمانی اتمیک", () => {
  it("رگرسیون OTP: اگر مصرف اتمیک کد شکست بخورد نشست ساخته نمی‌شود", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("FROM app_settings")
          ? { rows: [{ value: 5, updated_by: null, updated_at: null }] }
          : undefined,
      (sql) =>
        sql.includes("FROM otp_codes")
          ? {
              rows: [
                {
                  id: OTP_ID,
                  code_hash: OTP_HASH_123456,
                  attempts: 0,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("UPDATE otp_codes SET consumed_at = now()")
          ? { rows: [], rowCount: 0 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone: PHONE, code: "123456" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO users"))).toBe(false);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO sessions"))).toBe(false);
    await app.close();
  });

  it("رگرسیون refresh: اگر claim اتمیک شکست بخورد نشست تازه ساخته نمی‌شود", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("FROM sessions s JOIN users")
          ? {
              rows: [
                {
                  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                  user_id: USER_ID,
                  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
                  revoked_at: null,
                  role: "student",
                  is_suspended: false,
                  deleted_at: null,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL")
          ? { rows: [], rowCount: 0 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: "dana_refresh=valid-refresh-token" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO sessions"))).toBe(false);
    await app.close();
  });

  it("رگرسیون کد لینک والد: مصرف هم‌زمان کد فقط یک لینک می‌سازد", async () => {
    const parentId = "67676767-6767-4676-8676-676767676767";
    const settingsHandler: FakeHandler = (sql, params) =>
      sql.includes("FROM app_settings")
        ? {
            rows: [
              {
                value: params[0] === "parent_enabled" ? true : 5,
                updated_by: null,
                updated_at: "2026-12-15T10:00:00.000Z",
              },
            ],
          }
        : undefined;
    const db = fakeDb(
      settingsHandler,
      (sql, params) =>
        sql.includes("FROM users WHERE id = $1")
          ? { rows: [userRow({ id: params[0] as string, role: "parent" })] }
          : undefined,
      (sql) =>
        sql.includes("FROM users WHERE phone = $1")
          ? { rows: [userRow({ id: TARGET_USER_ID, phone: "09999000002" })] }
          : undefined,
      (sql) =>
        sql.includes("child_user_id = $1 AND consumed_at IS NULL AND expires_at > now()")
          ? {
              rows: [
                {
                  id: LINK_CODE_ID,
                  child_user_id: TARGET_USER_ID,
                  code_hash: OTP_HASH_123456,
                  attempts: 0,
                  expires_at: "2027-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("SELECT id FROM parent_links WHERE parent_user_id")
          ? { rows: [] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE family_link_codes SET consumed_at = now(), consumed_by = $2\n")
          ? { rows: [], rowCount: 0 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/family/link-codes/redeem",
      headers: bearer(app, parentId),
      payload: { phone: "09999000002", code: "123456" },
    });
    expect(response.statusCode).toBe(409);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO parent_links"))).toBe(false);
    await app.close();
  });
});
