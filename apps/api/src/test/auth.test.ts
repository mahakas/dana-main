import { describe, expect, it } from "vitest";
import { hashOtp } from "../lib/otp.js";
import { OTP_ID, USER_ID, fakeDb, makeTestApp, userRow } from "./helpers.js";

const PHONE = "09999000001";
const SESSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("auth: توکن و OTP", () => {
  it("بدون توکن ۴۰۱ با problem+json فارسی برمی‌گرداند", async () => {
    const app = await makeTestApp({ db: fakeDb() });
    const response = await app.inject({ method: "GET", url: "/v1/me" });
    expect(response.statusCode).toBe(401);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    const body = response.json() as { status: number; title: string; type: string };
    expect(body.status).toBe(401);
    expect(body.title).toBe("احراز هویت نامعتبر");
    expect(body.type).toContain("dana.example/problems");
    await app.close();
  });

  it("توکن نامعتبر ۴۰۱ می‌دهد", async () => {
    const app = await makeTestApp({ db: fakeDb() });
    const response = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: "Bearer not-a-jwt" },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("توکن معتبر و کاربر فعال پروفایل را برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("FROM subscriptions") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    // توکن را مستقیم می‌سازیم تا تست فقط مسیر احراز هویت را بسنجد.
    const token = app.jwt.sign({ sub: USER_ID, role: "student", jti: "test-jti" }, { header: { alg: "HS256", typ: "at+jwt" } });
    const response = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { id: string; phone: string; role: string; status: string; plan: string | null };
    expect(body.id).toBe(USER_ID);
    expect(body.phone).toBe(PHONE);
    expect(body.role).toBe("student");
    expect(body.status).toBe("active");
    expect(body.plan).toBeNull();
    await app.close();
  });

  it("کاربر معلق حتی با توکن معتبر رد می‌شود", async () => {
    const db = fakeDb((sql) =>
      sql.includes("FROM users WHERE id = $1") ? { rows: [userRow({ is_suspended: true })] } : undefined,
    );
    const app = await makeTestApp({ db });
    const token = app.jwt.sign({ sub: USER_ID, role: "student", jti: "test-jti" }, { header: { alg: "HS256", typ: "at+jwt" } });
    const response = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("درخواست OTP با شماره نامعتبر ۴۲۲ می‌دهد و به DB نمی‌رسد", async () => {
    const db = fakeDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phone: "12345" },
    });
    expect(response.statusCode).toBe(422);
    expect(db.queries).toHaveLength(0);
    await app.close();
  });

  it("درخواست OTP در محیط توسعه کد ثابت را برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("count(*)::int AS count FROM otp_codes") ? { rows: [{ count: 0 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO otp_codes") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phone: PHONE },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { expiresIn: number; devCode?: string };
    expect(body.expiresIn).toBe(300);
    expect(body.devCode).toBe("123456");
    await app.close();
  });

  it("مدت اعتبار OTP از تنظیم زمان‌اجرای ادمین می‌آید، نه env", async () => {
    const settingsByKey: Record<string, unknown> = {
      maintenance_mode: false,
      otp_ttl_seconds: 120,
      otp_ip_limit_per_hour: 10,
      otp_phone_codes_per_10min: 3,
    };
    const db = fakeDb(
      (sql, params) =>
        sql.includes("FROM app_settings")
          ? { rows: [{ value: settingsByKey[String(params[0])], updated_by: null, updated_at: null }] }
          : undefined,
      (sql) => (sql.includes("count(*)::int AS count FROM otp_codes") ? { rows: [{ count: 0 }] } : undefined),
      (sql) => (sql.includes("INSERT INTO otp_codes") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phone: PHONE },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { expiresIn: number };
    expect(body.expiresIn).toBe(120);
    const inserted = db.queries.find((query) => query.sql.includes("INSERT INTO otp_codes"));
    expect(inserted?.params[3]).toBe(120);
    await app.close();
  });

  it("سقف تلاش OTP از تنظیم ادمین می‌آید", async () => {
    const db = fakeDb(
      (sql, params) =>
        sql.includes("FROM app_settings")
          ? {
              rows: [
                {
                  value:
                    String(params[0]) === "otp_max_attempts"
                      ? 3
                      : String(params[0]) === "auth_sms_enabled"
                        ? true
                        : false,
                  updated_by: null,
                  updated_at: null,
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("FROM otp_codes")
          ? {
              rows: [
                {
                  id: OTP_ID,
                  code_hash: hashOtp("123456"),
                  attempts: 3,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("consumed_at = now()") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone: PHONE, code: "123456" },
    });
    expect(response.statusCode).toBe(401);
    expect(response.payload).toContain("تعداد تلاش‌های ناموفق زیاد است");
    expect(db.queries.some((query) => query.sql.includes("UPDATE otp_codes SET consumed_at"))).toBe(true);
    await app.close();
  });

  it("تأیید OTP با کد اشتباه ۴۰۱ می‌دهد و شمارنده تلاش را افزایش می‌دهد", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("FROM otp_codes")
          ? {
              rows: [
                {
                  id: OTP_ID,
                  code_hash: hashOtp("123456"),
                  attempts: 0,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("attempts = attempts + 1") ? { rows: [{ attempts: 1 }] } : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone: PHONE, code: "000000" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("attempts = attempts + 1"))).toBe(true);
    await app.close();
  });

  it("تأیید OTP درست توکن و کاربر برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("FROM otp_codes")
          ? {
              rows: [
                {
                  id: OTP_ID,
                  code_hash: hashOtp("123456"),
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
      payload: { phone: PHONE, code: "123456" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { accessToken: string; expiresIn: number; user: { id: string } };
    expect(body.accessToken.length).toBeGreaterThan(20);
    expect(body.expiresIn).toBe(900);
    expect(body.user.id).toBe(USER_ID);
    // نشست refresh فقط به‌صورت کوکی httpOnly صادر می‌شود و خام آن در DB نیست.
    const setCookie = response.headers["set-cookie"];
    expect(String(setCookie)).toContain("dana_refresh=");
    expect(String(setCookie)).toContain("HttpOnly");
    expect(String(setCookie)).toContain("Path=/v1/auth");
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO sessions"))).toBe(true);
    const sessionInsert = db.queries.find((query) => query.sql.includes("INSERT INTO sessions"));
    expect(String(sessionInsert?.params[1])).toMatch(/^[0-9a-f]{64}$/);
    await app.close();
  });

  it("مدت ماندگاری نشست از تنظیم ادمین می‌آید و در DB و کوکی اعمال می‌شود", async () => {
    const settingsByKey: Record<string, unknown> = { session_ttl_days: 7 };
    const db = fakeDb(
      (sql, params) =>
        sql.includes("FROM otp_codes")
          ? {
              rows: [
                {
                  id: OTP_ID,
                  code_hash: hashOtp("123456"),
                  attempts: 0,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
              ],
            }
          : sql.includes("FROM app_settings")
            ? { rows: [{ value: settingsByKey[String(params[0])], updated_by: null, updated_at: null }] }
            : undefined,
      (sql) => (sql.includes("consumed_at = now()") ? { rows: [{ id: OTP_ID }] } : undefined),
      (sql) => (sql.includes("INSERT INTO users") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("INSERT INTO sessions") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone: PHONE, code: "123456" },
    });
    expect(response.statusCode).toBe(200);
    const sessionInsert = db.queries.find((query) => query.sql.includes("INSERT INTO sessions"));
    expect(sessionInsert?.params[4]).toBe(7 * 86_400);
    expect(String(response.headers["set-cookie"])).toContain("Max-Age=604800");
    await app.close();
  });

  it("OTP منقضی ۴۰۱ می‌دهد و تلاش را دست نمی‌زند", async () => {
    const db = fakeDb((sql) =>
      sql.includes("FROM otp_codes")
        ? {
            rows: [
              {
                id: OTP_ID,
                code_hash: hashOtp("123456"),
                attempts: 0,
                expires_at: new Date(Date.now() - 60_000).toISOString(),
              },
            ],
          }
        : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone: PHONE, code: "123456" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("attempts = attempts + 1"))).toBe(false);
    await app.close();
  });

  it("پس از سقف تلاش، کد حتی درست هم قفل و باطل می‌شود", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("FROM otp_codes")
          ? {
              rows: [
                {
                  id: OTP_ID,
                  code_hash: hashOtp("123456"),
                  attempts: 5,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("consumed_at = now()") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone: PHONE, code: "123456" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("consumed_at = now()"))).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO users"))).toBe(false);
    await app.close();
  });

  it("سقف ۳ کد در ۱۰ دقیقه برای شماره با ۴۲۹ و Retry-After برمی‌گردد", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("WHERE ip =") ? { rows: [{ count: 0 }] } : undefined),
      (sql) => (sql.includes("WHERE target =") ? { rows: [{ count: 3 }] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phone: PHONE },
    });
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBe("600");
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO otp_codes"))).toBe(false);
    await app.close();
  });

  it("سقف IP در ساعت با ۴۲۹ و Retry-After یک ساعت برمی‌گردد", async () => {
    const db = fakeDb((sql) => (sql.includes("WHERE ip =") ? { rows: [{ count: 10 }] } : undefined));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phone: PHONE },
    });
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBe("3600");
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO otp_codes"))).toBe(false);
    await app.close();
  });

  const refreshSessionRow = (overrides: Record<string, unknown> = {}) => ({
    id: SESSION_ID,
    user_id: USER_ID,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    revoked_at: null,
    role: "student",
    is_suspended: false,
    deleted_at: null,
    ...overrides,
  });

  it("refresh: توکن معتبر می‌چرخد؛ قبلی باطل و تازه با کوکی صادر می‌شود", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM sessions s JOIN users") ? { rows: [refreshSessionRow()] } : undefined),
      (sql) =>
        sql.includes("UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL")
          ? { rows: [{ id: SESSION_ID }], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("INSERT INTO sessions") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: "dana_refresh=valid-refresh-token" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { accessToken: string; expiresIn: number };
    expect(body.accessToken.length).toBeGreaterThan(20);
    expect(body.expiresIn).toBe(900);
    expect(String(response.headers["set-cookie"])).toContain("dana_refresh=");
    expect(db.queries.some((query) => query.sql.includes("WHERE id = $1") && query.sql.includes("UPDATE sessions"))).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO sessions"))).toBe(true);
    await app.close();
  });

  it("refresh بدون کوکی ۴۰۱ می‌دهد و به DB نمی‌رسد", async () => {
    const db = fakeDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "POST", url: "/v1/auth/refresh" });
    expect(response.statusCode).toBe(401);
    expect(db.queries).toHaveLength(0);
    await app.close();
  });

  it("refresh بی‌بدنه با Transfer-Encoding: chunked (پروکسی/تونل) ۴۰۱ می‌دهد نه ۴۱۵", async () => {
    const db = fakeDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { "transfer-encoding": "chunked" },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("بدنه غیرخالی با Content-Type ناشناخته همچنان ۴۱۵ می‌ماند", async () => {
    const db = fakeDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { "content-type": "application/x-unknown" },
      payload: '{"x":1}',
    });
    expect(response.statusCode).toBe(415);
    await app.close();
  });

  it("refresh با توکن چرخیده قدیمی، پس از مهلت مسابقه همه نشست‌ها را باطل می‌کند", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("FROM sessions s JOIN users")
          ? { rows: [refreshSessionRow({ revoked_at: new Date(Date.now() - 7_200_000).toISOString() })] }
          : undefined,
      (sql) => (sql.includes("UPDATE sessions SET revoked_at = now() WHERE user_id = $1") ? { rows: [], rowCount: 2 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: "dana_refresh=stolen-old-token" },
    });
    expect(response.statusCode).toBe(401);
    expect(
      db.queries.some((query) => query.sql.includes("UPDATE sessions SET revoked_at = now() WHERE user_id = $1")),
    ).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO sessions"))).toBe(false);
    await app.close();
  });

  it("refresh با توکن تازه‌ابطال‌شده در مهلت مسابقه همه نشست‌ها را باطل نمی‌کند", async () => {
    const db = fakeDb((sql) =>
      sql.includes("FROM sessions s JOIN users")
        ? { rows: [refreshSessionRow({ revoked_at: new Date(Date.now() - 5_000).toISOString() })] }
        : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: "dana_refresh=just-rotated-token" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("WHERE user_id = $1 AND revoked_at IS NULL"))).toBe(false);
    await app.close();
  });

  it("refresh منقضی نشست را باطل و ۴۰۱ می‌دهد", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("FROM sessions s JOIN users")
          ? { rows: [refreshSessionRow({ expires_at: new Date(Date.now() - 60_000).toISOString() })] }
          : undefined,
      (sql) => (sql.includes("UPDATE sessions SET revoked_at = now() WHERE id = $1") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: "dana_refresh=expired-token" },
    });
    expect(response.statusCode).toBe(401);
    expect(db.queries.some((query) => query.sql.includes("UPDATE sessions SET revoked_at = now() WHERE id = $1"))).toBe(true);
    await app.close();
  });

  it("logout نشست کوکی را باطل و کوکی را پاک می‌کند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("UPDATE sessions SET revoked_at = now() WHERE refresh_hash = $1") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: { cookie: "dana_refresh=some-token" },
    });
    expect(response.statusCode).toBe(204);
    expect(String(response.headers["set-cookie"])).toContain("dana_refresh=");
    expect(db.queries.some((query) => query.sql.includes("WHERE refresh_hash = $1"))).toBe(true);
    await app.close();
  });

  it("logout-all همه نشست‌های کاربر را باطل می‌کند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined),
      (sql) => (sql.includes("UPDATE sessions SET revoked_at = now() WHERE user_id = $1") ? { rows: [], rowCount: 3 } : undefined),
    );
    const app = await makeTestApp({ db });
    const token = app.jwt.sign({ sub: USER_ID, role: "student", jti: "test-jti" }, { header: { alg: "HS256", typ: "at+jwt" } });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/logout-all",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(204);
    const mass = db.queries.find((query) => query.sql.includes("UPDATE sessions SET revoked_at = now() WHERE user_id = $1"));
    expect(mass?.params[0]).toBe(USER_ID);
    await app.close();
  });
});
