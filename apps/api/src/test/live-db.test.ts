import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db.js";
import { MockPaymentProvider } from "../lib/payments/mock.js";
import { fakeProviders, makeTestApp, makeTestEnv } from "./helpers.js";

const RUN_DB_TESTS = process.env["RUN_DB_TESTS"] === "1";
const DATABASE_URL = process.env["DATABASE_URL"];

/**
 * تست ادغام اختیاری با Postgres زنده.
 *
 * به صورت پیش‌فرض skip می‌شود چون به دیتابیس واقعی با مایگریشن‌های db/migrations
 * نیاز دارد و در محیط unit-test در دسترس نیست.
 * اجرا: RUN_DB_TESTS=1 DATABASE_URL=postgres://... pnpm --filter @dana/api test
 */
describe.skipIf(!RUN_DB_TESTS || !DATABASE_URL)("ادغام با Postgres واقعی (اختیاری)", () => {
  let app: FastifyInstance | undefined;
  let db: Db | undefined;
  let phone = "";

  afterAll(async () => {
    if (app) await app.close();
    if (db && phone) {
      await db.query(`DELETE FROM users WHERE phone = $1`, [phone]).catch(() => undefined);
      await db.query(`DELETE FROM otp_codes WHERE target = $1`, [phone]).catch(() => undefined);
    }
    await db?.close?.();
  });

  it("چرخه OTP تا /me روی دیتابیس زنده", async () => {
    const env = makeTestEnv({ DATABASE_URL: String(DATABASE_URL) });
    db = createDb(env.DATABASE_URL);
    app = await makeTestApp({
      env,
      db,
      providers: fakeProviders(),
      payment: new MockPaymentProvider(env.PUBLIC_URL),
    });
    phone = `0999${String(randomInt(0, 10_000_000)).padStart(7, "0")}`;

    const requested = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phone },
    });
    expect(requested.statusCode).toBe(200);

    const verified = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      payload: { phone, code: "123456" },
    });
    expect(verified.statusCode).toBe(200);
    const { accessToken } = verified.json() as { accessToken: string };

    const me = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { phone: string }).phone).toBe(phone);
  }, 30_000);
});
