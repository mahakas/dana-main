import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { isUniqueViolation } from "../db.js";
import { currentUser } from "../lib/auth.js";
import {
  IapVerificationError,
  parseIapProductMap,
  parsePlanTarget,
  type IapMarket,
} from "../lib/iap.js";
import { fulfillOrder } from "../lib/payments/fulfill.js";
import { badRequest, conflict, problem, tooManyRequests } from "../lib/problem.js";
import type { OrderRow, PlanRow } from "../lib/serialize.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

const IapVerifySchema = z.object({
  market: z.enum(["bazaar", "myket"]),
  productId: z.string().trim().min(1).max(120),
  purchaseToken: z.string().trim().min(1).max(4000),
  purchaseData: z.string().max(20_000).optional(),
  signature: z.string().max(8_000).optional(),
  developerPayload: z.string().max(800).optional(),
  orderId: z.string().max(200).optional(),
});

interface ExistingIapRow {
  payment_id: string;
  order_id: string;
  user_id: string;
  plan_code: string | null;
  plan_interval: string | null;
  subscription_ends_at: string | Date | null;
}

interface IapResult {
  status: "active";
  market: IapMarket;
  productId: string;
  planCode: string;
  subscriptionEndsAt: string | null;
  paymentId: string;
  orderId: string;
  alreadyProcessed: boolean;
}

function toIsoOrNull(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function iapKey(market: IapMarket, token: string): string {
  return `iap:${market}:${token}`;
}

async function findExistingIap(deps: RouteDeps, key: string): Promise<ExistingIapRow | undefined> {
  const result = await deps.db.query<ExistingIapRow>(
    `SELECT p.id AS payment_id, p.order_id, o.user_id, pl.code AS plan_code, pl.interval AS plan_interval,
            (SELECT max(s.ends_at) FROM subscriptions s WHERE s.order_id = o.id) AS subscription_ends_at
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN plans pl ON pl.id = o.plan_id
      WHERE p.idempotency_key = $1
      LIMIT 1`,
    [key],
  );
  return result.rows[0];
}

function toExistingResult(row: ExistingIapRow, body: { market: IapMarket; productId: string }): IapResult {
  return {
    status: "active",
    market: body.market,
    productId: body.productId,
    planCode: row.plan_code ?? "",
    subscriptionEndsAt: toIsoOrNull(row.subscription_ends_at),
    paymentId: row.payment_id,
    orderId: row.order_id,
    alreadyProcessed: true,
  };
}

/**
 * POST /v1/iap/verify (سند ۰۶ و ۰۹ §۹)
 * - احراز هویت کاربر الزامی است.
 * - تأیید امضا/سرور فروشگاه پیش از هر تغییر مالی.
 * - purchaseToken یکتا در payments.idempotency_key = iap:<market>:<token>؛
 *   تکرار همان کاربر همان نتیجه را برمی‌گرداند و توکن کاربر دیگر رد می‌شود.
 * - مبلغ از قیمت پلن در DB خوانده می‌شود، نه از کلاینت.
 */
export async function registerIapRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const hits = new Map<string, number[]>();

  app.post("/v1/iap/verify", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(IapVerifySchema, request.body);

    // سقف سادهٔ تلاش تأیید خرید برای هر کاربر (جلوگیری از سوءاستفاده/brute-force توکن).
    const now = Date.now();
    const windowMs = 60_000;
    const recent = (hits.get(user.id) ?? []).filter((stamp) => now - stamp < windowMs);
    if (recent.length >= 20) {
      hits.set(user.id, recent);
      throw tooManyRequests("تعداد تلاش‌های تأیید خرید زیاد است؛ کمی بعد دوباره تلاش کنید.");
    }
    recent.push(now);
    hits.set(user.id, recent);
    if (hits.size > 5000) {
      for (const [key, stamps] of hits) {
        const last = stamps[stamps.length - 1];
        if (last === undefined || now - last >= windowMs) hits.delete(key);
      }
    }

    if (!(await readSettingValue(deps.db, "iap_enabled"))) {
      throw problem({
        status: 503,
        title: "خرید درون‌برنامه‌ای غیرفعال است",
        detail: "خرید درون‌برنامه‌ای در حال حاضر توسط مدیریت غیرفعال است.",
        code: "iap-disabled",
      });
    }

    const key = iapKey(body.market, body.purchaseToken);
    const existing = await findExistingIap(deps, key);
    if (existing) {
      if (existing.user_id !== user.id) {
        throw conflict("این خرید قبلاً برای حساب دیگری ثبت شده است.");
      }
      return reply.send(toExistingResult(existing, body));
    }

    let productMap: Record<IapMarket, Record<string, string>>;
    try {
      productMap = parseIapProductMap(await readSettingValue(deps.db, "iap_product_map"));
    } catch (error) {
      if (error instanceof IapVerificationError) {
        throw problem({ status: error.status, title: "پیکربندی خرید نامعتبر است", detail: error.message, code: error.code.toLowerCase() });
      }
      throw error;
    }
    const target = productMap[body.market][body.productId];
    if (!target) {
      throw badRequest("این محصول در نگاشت محصولات فروشگاه تعریف نشده است.");
    }
    let planTarget: { code: string; interval: "month" | "year" };
    try {
      planTarget = parsePlanTarget(target);
    } catch (error) {
      if (error instanceof IapVerificationError) {
        throw problem({ status: error.status, title: "پیکربندی خرید نامعتبر است", detail: error.message, code: error.code.toLowerCase() });
      }
      throw error;
    }

    const planResult = await deps.db.query<PlanRow>(
      `SELECT * FROM plans WHERE code = $1 AND interval = $2 AND active = true LIMIT 1`,
      [planTarget.code, planTarget.interval],
    );
    const plan = planResult.rows[0];
    if (!plan) {
      throw problem({
        status: 422,
        title: "پلن خرید پیدا نشد",
        detail: "پلن فعالی برای این محصول تعریف نشده است؛ با پشتیبانی تماس بگیرید.",
        code: "iap-plan-missing",
      });
    }

    let verified;
    try {
      verified = await deps.iapVerifier.verify({
        market: body.market,
        productId: body.productId,
        purchaseToken: body.purchaseToken,
        purchaseData: body.purchaseData,
        signature: body.signature,
        developerPayload: body.developerPayload,
        orderId: body.orderId,
      });
    } catch (error) {
      if (error instanceof IapVerificationError) {
        throw problem({
          status: error.status,
          title: error.status === 503 ? "تأیید خرید در دسترس نیست" : "تأیید خرید ناموفق بود",
          detail: error.message,
          code: error.code.toLowerCase(),
        });
      }
      throw error;
    }
    if (verified.productId !== body.productId || verified.purchaseToken !== body.purchaseToken) {
      throw badRequest("شناسهٔ محصول یا خرید تأییدشده با درخواست هم‌خوانی ندارد.");
    }

    const requirePayload = await readSettingValue(deps.db, "iap_require_developer_payload");
    const effectivePayload = verified.developerPayload ?? body.developerPayload;
    if (requirePayload && effectivePayload !== user.id) {
      throw problem({
        status: 422,
        title: "مالکیت خرید تأیید نشد",
        detail: "developerPayload خرید باید برابر شناسهٔ کاربر واردشده باشد.",
        code: "iap-payload-mismatch",
      });
    }
    if (!requirePayload && effectivePayload && effectivePayload !== user.id) {
      throw problem({
        status: 422,
        title: "مالکیت خرید تأیید نشد",
        detail: "developerPayload خرید با کاربر واردشده هم‌خوانی ندارد.",
        code: "iap-payload-mismatch",
      });
    }

    const amount = String(plan.price_rial);
    const rawCallback = {
      market: body.market,
      productId: body.productId,
      verifiedVia: verified.verifiedVia,
      purchaseTime: verified.purchaseTime ?? null,
      orderId: verified.orderId ?? body.orderId ?? null,
      developerPayload: effectivePayload ?? null,
    };

    try {
      const created = await (deps.db.transaction ?? ((work) => work(deps.db)))(async (tx) => {
        const orderInsert = await tx.query<OrderRow>(
          `INSERT INTO orders (user_id, plan_id, kind, amount_rial, discount_rial, total_rial, status, meta)
           VALUES ($1, $2, 'subscription', $3, 0, $3, 'created', $4::jsonb)
           RETURNING *`,
          [
            user.id,
            plan.id,
            amount,
            JSON.stringify({
              market: body.market,
              productId: body.productId,
              purchaseToken: body.purchaseToken,
              purchaseTime: verified.purchaseTime ?? null,
            }),
          ],
        );
        const order = orderInsert.rows[0];
        if (!order) throw problem({ status: 500, title: "خطای سرور", detail: "ساخت سفارش خرید ناموفق بود." });

        const paymentInsert = await tx.query<{ id: string }>(
          `INSERT INTO payments
             (order_id, provider, status, amount_rial, authority, ref_id, raw_callback, idempotency_key, verified_at)
           VALUES ($1, $2, 'verified', $3, $4, $5, $6::jsonb, $7, now())
           RETURNING id`,
          [
            order.id,
            body.market,
            amount,
            body.purchaseToken,
            verified.orderId ?? body.orderId ?? null,
            JSON.stringify(rawCallback),
            key,
          ],
        );
        const paymentId = paymentInsert.rows[0]?.id;
        if (!paymentId) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت پرداخت خرید ناموفق بود." });

        await fulfillOrder(tx, order, body.market);
        const ends = await tx.query<{ ends_at: string | Date | null }>(
          `SELECT max(ends_at) AS ends_at FROM subscriptions WHERE order_id = $1`,
          [order.id],
        );
        return {
          status: "active" as const,
          market: body.market,
          productId: body.productId,
          planCode: plan.code,
          subscriptionEndsAt: toIsoOrNull(ends.rows[0]?.ends_at),
          paymentId,
          orderId: order.id,
          alreadyProcessed: false,
        } satisfies IapResult;
      });
      return reply.code(200).send(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await findExistingIap(deps, key);
        if (raced) {
          if (raced.user_id !== user.id) throw conflict("این خرید قبلاً برای حساب دیگری ثبت شده است.");
          return reply.send(toExistingResult(raced, body));
        }
      }
      throw error;
    }
  });

  // مسیر کمکی برای کلاینت‌ها: نگاشت عمومی محصولات فعال (بدون راز) تا بدانند چه SKUهایی تعریف شده‌اند.
  app.get("/v1/iap/products", async (_request, reply) => {
    const enabled = await readSettingValue(deps.db, "iap_enabled");
    if (!enabled) return reply.send({ enabled: false, products: [] });
    try {
      const map = parseIapProductMap(await readSettingValue(deps.db, "iap_product_map"));
      const products = (["bazaar", "myket"] as const).flatMap((market) =>
        Object.entries(map[market]).map(([productId, target]) => ({
          market,
          productId,
          planCode: parsePlanTarget(target).code,
          interval: parsePlanTarget(target).interval,
        })),
      );
      return reply.send({ enabled: true, products });
    } catch {
      return reply.send({ enabled: true, products: [] });
    }
  });

}
