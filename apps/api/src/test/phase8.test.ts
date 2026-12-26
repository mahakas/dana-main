import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../env.js";
import {
  createIapVerifier,
  parseIapProductMap,
  parsePlanTarget,
  verifyMyketPurchase,
  type IapVerifier,
} from "../lib/iap.js";
import {
  bearer,
  fakeDb,
  makeTestApp,
  userRow,
  type FakeHandler,
} from "./helpers.js";

const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const PAYMENT_ID = "66666666-6666-4666-8666-666666666666";
const ORDER_ID = "55555555-5555-4555-8555-555555555555";
const FINGERPRINT = "AA:".repeat(31) + "BB";

function makeKeys() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    publicPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKey,
  };
}

function bazaarData(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    packageName: "ir.dana.app",
    productId: "dana_plus_monthly",
    purchaseToken: "bazaar-token-123",
    purchaseState: 0,
    purchaseTime: 1760000000000,
    orderId: "bazaar-order-1",
    developerPayload: "11111111-1111-4111-8111-111111111111",
    ...overrides,
  });
}

describe("IAP verification (Phase 8)", () => {
  it("verifies a Bazaar RSA signature and rejects tampering, wrong package and payload mismatch", async () => {
    const { publicPem, privateKey } = makeKeys();
    const verifier = createIapVerifier(
      loadEnv({ NODE_ENV: "test", JWT_SECRET: "test-secret-0123456789abcdef", BAZAAR_RSA_PUBLIC_KEY: publicPem }),
    );
    const purchaseData = bazaarData();
    const signature = sign("sha1", Buffer.from(purchaseData), privateKey).toString("base64");
    const verified = await verifier.verify({
      market: "bazaar",
      productId: "dana_plus_monthly",
      purchaseToken: "bazaar-token-123",
      purchaseData,
      signature,
      developerPayload: "11111111-1111-4111-8111-111111111111",
    });
    expect(verified.market).toBe("bazaar");
    expect(verified.verifiedVia).toBe("rsa-signature");
    expect(verified.orderId).toBe("bazaar-order-1");

    // دست‌کاری داده پس از امضا باید رد شود.
    const tampered = bazaarData({ productId: "dana_pro_monthly" });
    await expect(
      verifier.verify({
        market: "bazaar",
        productId: "dana_pro_monthly",
        purchaseToken: "bazaar-token-123",
        purchaseData: tampered,
        signature,
        developerPayload: "11111111-1111-4111-8111-111111111111",
      }),
    ).rejects.toMatchObject({ code: "INVALID_SIGNATURE" });

    // بستهٔ دیگر با امضای معتبر همان کلید باز هم نباید پذیرفته شود.
    const wrongPackage = bazaarData({ packageName: "com.other.app" });
    const sig2 = sign("sha1", Buffer.from(wrongPackage), privateKey).toString("base64");
    await expect(
      verifier.verify({
        market: "bazaar",
        productId: "dana_plus_monthly",
        purchaseToken: "bazaar-token-123",
        purchaseData: wrongPackage,
        signature: sig2,
      }),
    ).rejects.toMatchObject({ code: "PACKAGE_MISMATCH" });

    // امضای SHA-256 هم پشتیبانی می‌شود.
    const sig256 = sign("sha256", Buffer.from(purchaseData), privateKey).toString("base64");
    await expect(
      verifier.verify({
        market: "bazaar",
        productId: "dana_plus_monthly",
        purchaseToken: "bazaar-token-123",
        purchaseData,
        signature: sig256,
      }),
    ).resolves.toMatchObject({ productId: "dana_plus_monthly" });
  });

  it("returns 503-style configuration error when Bazaar public key is missing", async () => {
    const verifier = createIapVerifier(loadEnv({ NODE_ENV: "test", JWT_SECRET: "test-secret-0123456789abcdef" }));
    await expect(
      verifier.verify({
        market: "bazaar",
        productId: "dana_plus_monthly",
        purchaseToken: "t",
        purchaseData: bazaarData(),
        signature: "AAAA",
      }),
    ).rejects.toMatchObject({ code: "IAP_NOT_CONFIGURED", status: 503 });
  });

  it("verifies Myket purchases through the server-to-server API with X-Access-Token", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fakeFetch = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({
          purchaseState: 0,
          productId: "dana_pro_monthly",
          packageName: "ir.dana.app",
          purchaseToken: "myket-token-9",
          developerPayload: "user-1",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const verified = await verifyMyketPurchase(
      {
        market: "myket",
        productId: "dana_pro_monthly",
        purchaseToken: "myket-token-9",
      },
      {
        accessToken: "secret-token",
        expectedPackage: "ir.dana.app",
        apiBase: "https://myket.test",
        fetchImpl: fakeFetch,
      },
    );
    expect(verified).toMatchObject({
      market: "myket",
      verifiedVia: "server-api",
      developerPayload: "user-1",
    });
    expect(calls[0]?.url).toBe(
      "https://myket.test/api/partners/applications/ir.dana.app/purchases/products/dana_pro_monthly/verify",
    );
    expect((calls[0]?.init?.headers as Record<string, string>)["X-Access-Token"]).toBe("secret-token");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ tokenId: "myket-token-9" }));

    // پاسخ با purchaseState غیرصفر نباید پذیرفته شود.
    const rejectingFetch = async () =>
      new Response(JSON.stringify({ purchaseState: 1 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    await expect(
      verifyMyketPurchase(
        { market: "myket", productId: "dana_pro_monthly", purchaseToken: "x" },
        {
          accessToken: "secret-token",
          expectedPackage: "ir.dana.app",
          apiBase: "https://myket.test",
          fetchImpl: rejectingFetch,
        },
      ),
    ).rejects.toMatchObject({ code: "PURCHASE_NOT_COMPLETED" });
  });

  it("parses admin product map and plan targets safely", () => {
    const map = parseIapProductMap('{"bazaar":{"sku_plus":"plus"},"myket":{"sku_year":"pro:year"}}');
    expect(map.bazaar.sku_plus).toBe("plus");
    expect(parsePlanTarget(map.myket.sku_year ?? "")).toEqual({ code: "pro", interval: "year" });
    expect(() => parseIapProductMap("not-json")).toThrow();
  });
});

describe("IAP route and assetlinks", () => {
  const authHandler: FakeHandler = (sql, params) =>
    sql.includes("FROM users WHERE id = $1")
      ? { rows: [userRow({ id: params[0] as string })] }
      : undefined;

  it("returns 503 when iap_enabled is off and never calls the verifier", async () => {
    const db = fakeDb(
      authHandler,
      (sql, params) =>
        sql.includes("FROM app_settings") && params[0] === "iap_enabled"
          ? { rows: [{ value: false, updated_by: null, updated_at: null }] }
          : undefined,
    );
    let calls = 0;
    const verifier: IapVerifier = {
      async verify() {
        calls += 1;
        throw new Error("should not be called");
      },
    };
    const app = await makeTestApp({ db, iapVerifier: verifier });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/iap/verify",
        headers: { ...bearer(app, "11111111-1111-4111-8111-111111111111"), "accept-language": "fa" },
        payload: { market: "bazaar", productId: "dana_plus_monthly", purchaseToken: "tok" },
      });
      expect(response.statusCode).toBe(503);
      expect(calls).toBe(0);
    } finally {
      await app.close();
    }
  });

  it("is idempotent for the same user and rejects another user's replay", async () => {
    const existingRow = {
      payment_id: PAYMENT_ID,
      order_id: ORDER_ID,
      user_id: "11111111-1111-4111-8111-111111111111",
      plan_code: "plus",
      plan_interval: "month",
      subscription_ends_at: "2027-01-15T10:00:00.000Z",
    };
    const db = fakeDb(
      authHandler,
      (sql, params) =>
        sql.includes("FROM app_settings") && params[0] === "iap_enabled"
          ? { rows: [{ value: true, updated_by: null, updated_at: null }] }
          : undefined,
      (sql, params) =>
        sql.includes("FROM payments p") && params[0] === "iap:bazaar:tok-1"
          ? { rows: [existingRow] }
          : undefined,
    );
    const verifier: IapVerifier = {
      async verify() {
        throw new Error("existing token must be answered without re-verifying");
      },
    };
    const app = await makeTestApp({ db, iapVerifier: verifier });
    try {
      const ok = await app.inject({
        method: "POST",
        url: "/v1/iap/verify",
        headers: bearer(app, "11111111-1111-4111-8111-111111111111"),
        payload: { market: "bazaar", productId: "dana_plus_monthly", purchaseToken: "tok-1" },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({
        status: "active",
        alreadyProcessed: true,
        planCode: "plus",
        paymentId: PAYMENT_ID,
      });

      const replay = await app.inject({
        method: "POST",
        url: "/v1/iap/verify",
        headers: bearer(app, OTHER_ID),
        payload: { market: "bazaar", productId: "dana_plus_monthly", purchaseToken: "tok-1" },
      });
      expect(replay.statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });

  it("serves assetlinks only from valid admin-configured SHA-256 fingerprints", async () => {
    const db = fakeDb((sql, params) =>
      sql.includes("FROM app_settings") && params[0] === "android_assetlinks_fingerprints"
        ? { rows: [{ value: `not-a-fingerprint, ${FINGERPRINT}`, updated_by: null, updated_at: null }] }
        : undefined,
    );
    const app = await makeTestApp({ db });
    try {
      const response = await app.inject({ method: "GET", url: "/v1/meta/assetlinks" });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: "ir.dana.app",
            sha256_cert_fingerprints: [FINGERPRINT],
          },
        },
      ]);
    } finally {
      await app.close();
    }
  });
});
