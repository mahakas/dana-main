import { describe, expect, it } from "vitest";
import { hashPassword } from "../lib/password.js";
import { hashOtp } from "../lib/otp.js";
import { OTP_ID, USER_ID, fakeDb, makeTestApp, userRow } from "./helpers.js";

const EMAIL = "sara@example.com";
const PASSWORD = "correct horse battery";
const PASSWORD_HASH = await hashPassword(PASSWORD);
const OTP_HASH = await hashOtp("123456");
const SESSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

function settingsHandler(overrides: Record<string, unknown> = {}) {
  const defaults: Record<string, unknown> = {
    auth_sms_enabled: true,
    auth_email_enabled: true,
    session_ttl_days: 30,
    ...overrides,
  };
  return (sql: string, params: unknown[]) =>
    sql.includes("FROM app_settings")
      ? { rows: [{ value: defaults[String(params[0])], updated_by: null, updated_at: null }] }
      : undefined;
}

describe("auth: ورود با ایمیل و رمز و روش‌های ورود", () => {
  it("روش‌های ورود فعال از تنظیمات ادمین خوانده می‌شود", async () => {
    const db = fakeDb(settingsHandler({ auth_sms_enabled: false, auth_email_enabled: true }), () => ({
      rows: [],
    }));
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/auth/methods" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ sms: false, email: true });
    await app.close();
  });

  it("ثبت‌نام با ایمیل رمز را هش می‌کند و نشست می‌سازد", async () => {
    const db = fakeDb(
      settingsHandler(),
      (sql) =>
        sql.includes("INSERT INTO users")
          ? { rows: [userRow({ phone: null, email: EMAIL, name: "سارا" })] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO sessions") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/email/register",
      payload: { name: "سارا", email: EMAIL, password: PASSWORD },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { accessToken: string; user: { id: string } };
    expect(body.accessToken.length).toBeGreaterThan(20);
    expect(body.user.id).toBe(USER_ID);
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO users"));
    expect(insert?.params[0]).toBe(EMAIL);
    expect(String(insert?.params[1])).toMatch(/^scrypt\$/);
    expect(String(insert?.params[1])).not.toContain(PASSWORD);
    expect(String(response.headers["set-cookie"])).toContain("dana_refresh=");
    await app.close();
  });

  it("ورود با رمز اشتباه ۴۰۱ می‌دهد و شمارنده تلاش را زیاد می‌کند", async () => {
    const db = fakeDb(
      settingsHandler(),
      (sql) =>
        sql.includes("FROM users WHERE email = $1")
          ? {
              rows: [
                userRow({
                  email: EMAIL,
                  password_hash: PASSWORD_HASH,
                  password_failed_attempts: 0,
                  password_locked_until: null,
                }),
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("password_failed_attempts = CASE")
          ? { rows: [], rowCount: 1 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/email/login",
      payload: { email: EMAIL, password: "wrong-password" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("password_failed_attempts = CASE"))).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO sessions"))).toBe(false);
    await app.close();
  });

  it("ورود با رمز درست نشست و توکن می‌دهد", async () => {
    const db = fakeDb(
      settingsHandler(),
      (sql) =>
        sql.includes("FROM users WHERE email = $1")
          ? {
              rows: [
                userRow({
                  email: EMAIL,
                  password_hash: PASSWORD_HASH,
                  password_failed_attempts: 0,
                  password_locked_until: null,
                }),
              ],
            }
          : undefined,
      (sql) => (sql.includes("INSERT INTO sessions") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/email/login",
      payload: { email: EMAIL, password: PASSWORD },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { accessToken: string; user: { id: string } };
    expect(body.user.id).toBe(USER_ID);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO sessions"))).toBe(true);
    await app.close();
  });

  it("حساب قفل‌شده پس از تلاش‌های ناموفق با ۴۲۹ و Retry-After رد می‌شود", async () => {
    const db = fakeDb(
      settingsHandler(),
      (sql) =>
        sql.includes("FROM users WHERE email = $1")
          ? {
              rows: [
                userRow({
                  email: EMAIL,
                  password_hash: PASSWORD_HASH,
                  password_locked_until: new Date(Date.now() + 10 * 60_000).toISOString(),
                }),
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/email/login",
      payload: { email: EMAIL, password: PASSWORD },
    });
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBe("900");
    await app.close();
  });

  it("با خاموش‌بودن روش ایمیل، ورود ۴۰۳ می‌دهد", async () => {
    const db = fakeDb(settingsHandler({ auth_email_enabled: false }), () => ({ rows: [] }));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/email/login",
      payload: { email: EMAIL, password: PASSWORD },
    });
    expect(response.statusCode).toBe(403);
    expect(db.queries.some((query) => query.sql.includes("FROM users WHERE email"))).toBe(false);
    await app.close();
  });

  it("با خاموش‌بودن روش پیامکی، درخواست کد ۴۰۳ می‌دهد", async () => {
    const db = fakeDb(settingsHandler({ auth_sms_enabled: false }), usersHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phone: "09999000001" },
    });
    expect(response.statusCode).toBe(403);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO otp_codes"))).toBe(false);
    await app.close();
  });

  it("رگرسیون: تأیید OTP با کد درست پس از تغییرات همچنان نشست می‌سازد", async () => {
    const { hashOtp } = await import("../lib/otp.js");
    const db = fakeDb(
      settingsHandler(),
      (sql) =>
        sql.includes("FROM otp_codes")
          ? {
              rows: [
                {
                  id: OTP_ID,
                  code_hash: OTP_HASH,
                  attempts: 0,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("consumed_at = now()") ? { rows: [{ id: OTP_ID }] } : undefined),
      (sql) => (sql.includes("INSERT INTO users") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("INSERT INTO sessions") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone: "09999000001", code: "123456" },
    });
    expect(response.statusCode).toBe(200);
    await app.close();
  });
});

void SESSION_ID;
