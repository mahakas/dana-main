import { createPublicKey, verify as cryptoVerify, type KeyObject } from "node:crypto";
import { z } from "zod";
import type { Env } from "../env.js";

/**
 * تأیید خرید درون‌برنامه‌ای بازار و مایکت (سند ۰۶ و ۰۹ §۹).
 *
 * هرگز به نتیجهٔ کلاینت اعتماد نمی‌شود: امضای RSA دادهٔ خرید با کلید عمومی
 * فروشگاه بررسی می‌شود و برای مایکت در صورت تنظیم توکن، API سرور-به-سرور
 * مایکت با هدر X-Access-Token صدا زده می‌شود. کلیدها/توکن‌ها فقط در env هستند.
 */

export type IapMarket = "bazaar" | "myket";

export interface IapVerifyInput {
  market: IapMarket;
  productId: string;
  purchaseToken: string;
  purchaseData?: string;
  signature?: string;
  developerPayload?: string;
  orderId?: string;
}

export interface IapVerifiedPurchase {
  market: IapMarket;
  productId: string;
  purchaseToken: string;
  developerPayload?: string;
  purchaseTime?: string;
  orderId?: string;
  /** مسیر تأیید برای ثبت در audit/raw_callback: server-api یا rsa-signature */
  verifiedVia: "server-api" | "rsa-signature";
}

export class IapVerificationError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 422) {
    super(message);
    this.name = "IapVerificationError";
    this.code = code;
    this.status = status;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const PurchaseDataSchema = z
  .object({
    packageName: z.string().min(1).optional(),
    productId: z.string().min(1).optional(),
    purchaseToken: z.string().min(1).optional(),
    purchaseState: z.union([z.number().int(), z.string()]).optional(),
    developerPayload: z.string().optional().nullable(),
    purchaseTime: z.union([z.number(), z.string()]).optional(),
    orderId: z.string().optional().nullable(),
  })
  .passthrough();

function parsePurchaseState(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

/** کلید عمومی ممکن است base64 خام (پنل بازار/مایکت) یا PEM کامل باشد. */
export function parseRsaPublicKey(raw: string): KeyObject {
  const trimmed = raw.trim().replace(/\\n/g, "\n");
  if (!trimmed) throw new IapVerificationError("IAP_NOT_CONFIGURED", "کلید عمومی فروشگاه تنظیم نشده است.", 503);
  const pem = trimmed.includes("-----BEGIN")
    ? trimmed
    : `-----BEGIN PUBLIC KEY-----\n${trimmed.replace(/\s+/g, "").match(/.{1,64}/g)?.join("\n") ?? ""}\n-----END PUBLIC KEY-----`;
  try {
    return createPublicKey(pem);
  } catch {
    throw new IapVerificationError("IAP_NOT_CONFIGURED", "کلید عمومی فروشگاه نامعتبر است.", 503);
  }
}

/**
 * بررسی امضای RSA روی رشتهٔ purchaseData (originalJson در بازار).
 * بازار/مایکت امضای SHA-1 با PKCS#1 v1.5 دارند؛ برای سازگاری آینده SHA-256
 * هم پذیرفته می‌شود. اگر امضا با هیچ‌کدام نخواند، INVALID_SIGNATURE است.
 */
export function verifyRsaSignature(
  purchaseData: string,
  signatureBase64: string,
  publicKey: KeyObject,
  algorithms: readonly string[] = ["sha1", "sha256"],
): boolean {
  const signature = Buffer.from(signatureBase64.replace(/\s+/g, ""), "base64");
  if (signature.length === 0) return false;
  const data = Buffer.from(purchaseData, "utf8");
  for (const algorithm of algorithms) {
    try {
      if (cryptoVerify(algorithm, data, publicKey, signature)) return true;
    } catch {
      // الگوریتم پشتیبانی‌نشده یا خطای کلید؛ الگوریتم بعدی امتحان می‌شود.
    }
  }
  return false;
}

function parsePurchaseData(raw: string): z.infer<typeof PurchaseDataSchema> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new IapVerificationError("INVALID_PURCHASE_DATA", "دادهٔ خرید JSON معتبر نیست.");
  }
  const result = PurchaseDataSchema.safeParse(parsed);
  if (!result.success) {
    throw new IapVerificationError("INVALID_PURCHASE_DATA", "دادهٔ خرید با قالب مورد انتظار هم‌خوانی ندارد.");
  }
  return result.data;
}

function assertPurchaseMatches(
  data: z.infer<typeof PurchaseDataSchema>,
  input: IapVerifyInput,
  expectedPackage: string,
  marketLabel: string,
): void {
  if (data.purchaseState !== undefined && parsePurchaseState(data.purchaseState) !== 0) {
    throw new IapVerificationError("PURCHASE_NOT_COMPLETED", "این خرید تکمیل یا پرداخت نشده یا بازپرداخت شده است.");
  }
  if (!data.packageName || data.packageName !== expectedPackage) {
    throw new IapVerificationError("PACKAGE_MISMATCH", `بستهٔ خرید با بستهٔ ${marketLabel} هم‌خوانی ندارد.`);
  }
  if (!data.productId || data.productId !== input.productId) {
    throw new IapVerificationError("PRODUCT_MISMATCH", "شناسهٔ محصول خرید با درخواست هم‌خوانی ندارد.");
  }
  if (!data.purchaseToken || data.purchaseToken !== input.purchaseToken) {
    throw new IapVerificationError("TOKEN_MISMATCH", "شناسهٔ خرید با دادهٔ امضاشده هم‌خوانی ندارد.");
  }
}

/** تأیید خرید بازار با امضای RSA روی originalJson (روش رسمی Poolakey/SecurityCheck). */
export function verifyBazaarPurchase(
  input: IapVerifyInput,
  options: { publicKey: KeyObject; expectedPackage: string },
): IapVerifiedPurchase {
  if (!input.purchaseData || !input.signature) {
    throw new IapVerificationError(
      "INVALID_SIGNATURE",
      "دادهٔ خرید و امضای بازار برای تأیید سروری لازم است.",
    );
  }
  if (!verifyRsaSignature(input.purchaseData, input.signature, options.publicKey, ["sha1", "sha256"])) {
    throw new IapVerificationError("INVALID_SIGNATURE", "امضای خرید بازار معتبر نیست.");
  }
  const data = parsePurchaseData(input.purchaseData);
  assertPurchaseMatches(data, input, options.expectedPackage, "بازار");
  const dataPayload = typeof data.developerPayload === "string" ? data.developerPayload : undefined;
  if (input.developerPayload && dataPayload && input.developerPayload !== dataPayload) {
    throw new IapVerificationError("DEVELOPER_PAYLOAD_MISMATCH", "developerPayload درخواست با دادهٔ خرید هم‌خوانی ندارد.");
  }
  return {
    market: "bazaar",
    productId: input.productId,
    purchaseToken: input.purchaseToken,
    developerPayload: dataPayload ?? input.developerPayload,
    purchaseTime: data.purchaseTime !== undefined ? String(data.purchaseTime) : undefined,
    orderId: typeof data.orderId === "string" ? data.orderId : undefined,
    verifiedVia: "rsa-signature",
  };
}

const MyketApiResponseSchema = z
  .object({
    purchaseState: z.union([z.number().int(), z.string()]).optional(),
    productId: z.string().optional(),
    packageName: z.string().optional(),
    developerPayload: z.string().optional().nullable(),
    purchaseToken: z.string().optional(),
    tokenId: z.string().optional(),
    purchaseTime: z.union([z.number(), z.string()]).optional(),
    orderId: z.string().optional().nullable(),
  })
  .passthrough();

/** آدرس رسمی بررسی خرید مایکت؛ با MYKET_API_BASE برای تست/پروکسی قابل تغییر است. */
export function myketVerifyUrl(apiBase: string, packageName: string, productId: string): string {
  const base = apiBase.replace(/\/+$/, "");
  return `${base}/api/partners/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/verify`;
}

export async function verifyMyketPurchase(
  input: IapVerifyInput,
  options: {
    accessToken: string;
    publicKey?: KeyObject;
    expectedPackage: string;
    apiBase: string;
    fetchImpl?: FetchLike;
    timeoutMs?: number;
  },
): Promise<IapVerifiedPurchase> {
  if (options.accessToken) {
    const fetchImpl = options.fetchImpl ?? fetch;
    let response: Response;
    try {
      response = await fetchImpl(myketVerifyUrl(options.apiBase, options.expectedPackage, input.productId), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "X-Access-Token": options.accessToken,
        },
        body: JSON.stringify({ tokenId: input.purchaseToken }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
      });
    } catch {
      throw new IapVerificationError(
        "IAP_VERIFY_UNAVAILABLE",
        "ارتباط با سرویس تأیید مایکت برقرار نشد؛ کمی بعد دوباره تلاش کنید.",
        503,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new IapVerificationError("IAP_NOT_CONFIGURED", "توکن دسترسی مایکت معتبر نیست.", 503);
    }
    if (!response.ok) {
      if (response.status === 404 || response.status === 400) {
        throw new IapVerificationError("PURCHASE_NOT_FOUND", "خرید در مایکت پیدا نشد یا تأیید نشد.");
      }
      throw new IapVerificationError("IAP_VERIFY_UNAVAILABLE", "سرویس تأیید مایکت پاسخ معتبر نداد.", 503);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new IapVerificationError("IAP_VERIFY_UNAVAILABLE", "پاسخ سرویس تأیید مایکت قابل خواندن نبود.", 503);
    }
    const parsed = MyketApiResponseSchema.safeParse(payload);
    if (!parsed.success || parsePurchaseState(parsed.data.purchaseState) !== 0) {
      throw new IapVerificationError("PURCHASE_NOT_COMPLETED", "مایکت این خرید را تأیید نکرد.");
    }
    const data = parsed.data;
    if (data.packageName && data.packageName !== options.expectedPackage) {
      throw new IapVerificationError("PACKAGE_MISMATCH", "بستهٔ خرید با بستهٔ مایکت هم‌خوانی ندارد.");
    }
    if (data.productId && data.productId !== input.productId) {
      throw new IapVerificationError("PRODUCT_MISMATCH", "شناسهٔ محصول خرید با درخواست هم‌خوانی ندارد.");
    }
    const returnedToken = data.purchaseToken ?? data.tokenId;
    if (returnedToken && returnedToken !== input.purchaseToken) {
      throw new IapVerificationError("TOKEN_MISMATCH", "شناسهٔ خرید با پاسخ مایکت هم‌خوانی ندارد.");
    }
    return {
      market: "myket",
      productId: input.productId,
      purchaseToken: input.purchaseToken,
      developerPayload:
        typeof data.developerPayload === "string" ? data.developerPayload : input.developerPayload,
      purchaseTime: data.purchaseTime !== undefined ? String(data.purchaseTime) : undefined,
      orderId: typeof data.orderId === "string" ? data.orderId : input.orderId,
      verifiedVia: "server-api",
    };
  }

  if (options.publicKey) {
    if (!input.purchaseData || !input.signature) {
      throw new IapVerificationError(
        "INVALID_SIGNATURE",
        "دادهٔ خرید و امضای مایکت برای تأیید سروری لازم است.",
      );
    }
    const ok = verifyRsaSignature(input.purchaseData, input.signature, options.publicKey, ["sha1", "sha256"]);
    if (!ok) {
      throw new IapVerificationError("INVALID_SIGNATURE", "امضای خرید مایکت معتبر نیست.");
    }
    const data = parsePurchaseData(input.purchaseData);
    assertPurchaseMatches(data, input, options.expectedPackage, "مایکت");
    const dataPayload = typeof data.developerPayload === "string" ? data.developerPayload : undefined;
    if (input.developerPayload && dataPayload && input.developerPayload !== dataPayload) {
      throw new IapVerificationError(
        "DEVELOPER_PAYLOAD_MISMATCH",
        "developerPayload درخواست با دادهٔ خرید هم‌خوانی ندارد.",
      );
    }
    return {
      market: "myket",
      productId: input.productId,
      purchaseToken: input.purchaseToken,
      developerPayload: dataPayload ?? input.developerPayload,
      purchaseTime: data.purchaseTime !== undefined ? String(data.purchaseTime) : undefined,
      orderId: typeof data.orderId === "string" ? data.orderId : undefined,
      verifiedVia: "rsa-signature",
    };
  }

  throw new IapVerificationError(
    "IAP_NOT_CONFIGURED",
    "تأیید خرید مایکت در سرور تنظیم نشده است؛ توکن دسترسی یا کلید عمومی را در env بگذارید.",
    503,
  );
}

export interface IapVerifier {
  verify(input: IapVerifyInput): Promise<IapVerifiedPurchase>;
}

/** سازندهٔ verifier از env؛ در تست‌ها می‌توان IapVerifier ساختگی تزریق کرد. */
export function createIapVerifier(env: Env, fetchImpl?: FetchLike): IapVerifier {
  let bazaarKey: KeyObject | null | undefined;
  let myketKey: KeyObject | null | undefined;
  return {
    async verify(input) {
      if (input.market === "bazaar") {
        if (bazaarKey === undefined) {
          bazaarKey = env.BAZAAR_RSA_PUBLIC_KEY ? parseRsaPublicKey(env.BAZAAR_RSA_PUBLIC_KEY) : null;
        }
        if (!bazaarKey) {
          throw new IapVerificationError(
            "IAP_NOT_CONFIGURED",
            "کلید عمومی بازار در سرور تنظیم نشده است.",
            503,
          );
        }
        return verifyBazaarPurchase(input, {
          publicKey: bazaarKey,
          expectedPackage: env.BAZAAR_PACKAGE_NAME,
        });
      }
      if (myketKey === undefined) {
        myketKey = env.MYKET_RSA_PUBLIC_KEY ? parseRsaPublicKey(env.MYKET_RSA_PUBLIC_KEY) : null;
      }
      return verifyMyketPurchase(input, {
        accessToken: env.MYKET_ACCESS_TOKEN,
        publicKey: myketKey ?? undefined,
        expectedPackage: env.MYKET_PACKAGE_NAME,
        apiBase: env.MYKET_API_BASE,
        fetchImpl,
      });
    },
  };
}

/** نگاشت SKU فروشگاه به پلن از تنظیم متنی ادمین؛ خطای قالب یعنی پیکربندی نادرست. */
export function parseIapProductMap(raw: string): Record<IapMarket, Record<string, string>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new IapVerificationError("IAP_CONFIG_INVALID", "نگاشت محصولات فروشگاه JSON معتبر نیست.", 503);
  }
  const schema = z.object({
    bazaar: z.record(z.string().min(1).max(120), z.string().min(1).max(120)).default({}),
    myket: z.record(z.string().min(1).max(120), z.string().min(1).max(120)).default({}),
  });
  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new IapVerificationError("IAP_CONFIG_INVALID", "نگاشت محصولات فروشگاه قالب درستی ندارد.", 503);
  }
  return result.data;
}

/** مقدار نگاشت می‌تواند «plus» یا «plus:year» باشد؛ پیش‌فرض interval ماه است. */
export function parsePlanTarget(target: string): { code: string; interval: "month" | "year" } {
  const [codePart, intervalPart] = target.split(":");
  const code = (codePart ?? "").trim();
  if (!code) throw new IapVerificationError("IAP_CONFIG_INVALID", "کد پلن در نگاشت محصول خالی است.", 503);
  const interval = intervalPart?.trim().toLowerCase();
  if (interval && interval !== "month" && interval !== "year" && interval !== "monthly" && interval !== "yearly") {
    throw new IapVerificationError("IAP_CONFIG_INVALID", "بازهٔ پلن در نگاشت محصول معتبر نیست.", 503);
  }
  return { code, interval: interval === "year" || interval === "yearly" ? "year" : "month" };
}
