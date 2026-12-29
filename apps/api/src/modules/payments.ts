import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { isUniqueViolation } from "../db.js";
import { currentUser } from "../lib/auth.js";
import { normalizeTrackingRef } from "../lib/cardTracking.js";
import { idempotencyKey } from "../lib/idempotency.js";
import { fulfillOrder } from "../lib/payments/fulfill.js";
import type { GatewayCode } from "../lib/payments/index.js";
import { conflict, notFound, problem } from "../lib/problem.js";
import type { OrderRow, PaymentRow } from "../lib/serialize.js";
import { toBigInt, toPayment } from "../lib/serialize.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه پرداخت معتبر نیست") });

const InitiateSchema = z.object({
  orderId: z.string().uuid("شناسه سفارش معتبر نیست"),
  gateway: z.enum(["zarinpal", "zibal", "card"]).optional(),
});

const CallbackSchema = z.object({
  authority: z.string().min(1).optional(),
  trackId: z.union([z.string().min(1), z.number()]).optional(),
  status: z.string().optional(),
  success: z.union([z.string(), z.number()]).optional(),
});

const CardReceiptSchema = z.object({
  trackingRef: z
    .string()
    .trim()
    .min(3, "شماره پیگیری باید حداقل ۳ نویسه باشد")
    .max(60, "شماره پیگیری حداکثر ۶۰ نویسه است"),
  payerCardLast4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "چهار رقم آخر کارت مبدأ باید ۴ رقم باشد")
    .optional(),
  note: z.string().trim().max(300, "یادداشت حداکثر ۳۰۰ نویسه است").optional(),
});

export interface PaymentCardRow {
  id: string;
  card_number: string;
  holder_name: string;
  bank_name: string | null;
  iban: string | null;
  active: boolean;
  sort_order: number;
  created_at: string | Date;
  updated_at?: string | Date;
}

export function toPaymentCard(row: PaymentCardRow) {
  return {
    id: row.id,
    cardNumber: row.card_number,
    holderName: row.holder_name,
    bankName: row.bank_name ?? null,
    iban: row.iban ?? null,
    active: row.active,
    sortOrder: row.sort_order,
  };
}

interface PaymentWithOwnerRow extends PaymentRow {
  user_id?: string;
}

async function loadOwnedPayment(deps: RouteDeps, id: string, userId: string): Promise<PaymentWithOwnerRow> {
  const result = await deps.db.query<PaymentWithOwnerRow>(
    `SELECT p.*, o.user_id FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row || row.user_id !== userId) throw notFound("پرداخت پیدا نشد.");
  return row;
}

function readCallback(request: FastifyRequest): { authority?: string; status?: string } {
  const body = request.method === "POST" ? parseInput(CallbackSchema, request.body ?? {}) : {};
  const query = request.query as Record<string, unknown>;
  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = query[key];
      if (typeof value === "string" && value) return value;
      if (typeof value === "number") return String(value);
    }
    return undefined;
  };
  const authority =
    body.authority ??
    (body.trackId !== undefined ? String(body.trackId) : undefined) ??
    pick("authority", "Authority", "trackId", "track_id");
  // زیبال هم‌زمان success=1 و status=2 (پرداخت‌شده ولی تأییدنشده) می‌فرستد؛
  // success معیار موفقیت بازگشت است و status فقط وضعیت داخلی درگاه است.
  const success = body.success !== undefined ? String(body.success) : pick("success");
  const status =
    success ??
    body.status ??
    pick("status", "Status");
  return { authority, status };
}

function isSuccessStatus(status: string | undefined): boolean {
  if (!status) return false;
  return ["OK", "ok", "1", "success", "SUCCESS"].includes(status);
}

/** اولین مبدأ وب برای برگشت مرورگر از درگاه به صفحه صورتحساب. */
function webOrigin(env: RouteDeps["env"]): string {
  return env.WEB_ORIGIN.split(",")[0]?.trim() || "http://localhost:3000";
}

function billingReturnUrl(
  env: RouteDeps["env"],
  orderId: string,
  outcome: "success" | "failed" | "pending",
  paymentId?: string,
): string {
  const pid = paymentId ? `&pid=${encodeURIComponent(paymentId)}` : "";
  return `${webOrigin(env)}/a/billing?order=${encodeURIComponent(orderId)}&payment=${outcome}${pid}`;
}

/**
 * verify سروری یک پرداخت و فعال‌سازی سفارش؛ مبلغ همیشه از DB خوانده می‌شود و
 * مبلغ برگشتی درگاه (اگر درگاه برگرداند) باید دقیقاً برابر باشد.
 * خطای شبکه درگاه استثنا پرتاب می‌کند و وضعیت پرداخت دست‌نخورده می‌ماند تا
 * چرخه تطبیق یا تلاش بعدی کاربر آن را ببندد.
 */
async function verifyAndFulfill(
  deps: RouteDeps,
  payment: PaymentRow,
): Promise<{ ok: boolean; amountMismatch?: boolean }> {
  const provider = deps.paymentProviders.forPayment(payment.provider);
  const expected = toBigInt(payment.amount_rial);
  const result = await provider.verify({ authority: payment.authority ?? "", amountRial: expected });

  if (result.ok && result.amountRial !== undefined && result.amountRial !== expected) {
    await deps.db.query(`UPDATE payments SET status = 'failed' WHERE id = $1 AND status <> 'verified'`, [
      payment.id,
    ]);
    return { ok: false, amountMismatch: true };
  }
  if (!result.ok) {
    await deps.db.query(`UPDATE payments SET status = 'failed' WHERE id = $1 AND status <> 'verified'`, [
      payment.id,
    ]);
    return { ok: false };
  }

  await deps.db.query(
    `UPDATE payments SET status = 'verified', ref_id = $2, card_pan = $3, verified_at = now()
     WHERE id = $1 AND status <> 'verified'`,
    [payment.id, result.refId ?? null, result.cardPan ?? null],
  );
  const orderResult = await deps.db.query<OrderRow>(`SELECT * FROM orders WHERE id = $1`, [payment.order_id]);
  const order = orderResult.rows[0];
  if (order) await fulfillOrder(deps.db, order, payment.provider);
  return { ok: true };
}

export async function registerPaymentRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env } = deps;

  // کارت‌های فعال کارت‌به‌کارت برای نمایش به مشتری (شماره کامل لازم است تا واریز کند).
  app.get("/v1/payments/card-to-card", { preHandler: [app.authenticate] }, async (_request, reply) => {
    const enabled =
      (await readSettingValue(db, "payments_enabled")) &&
      (await readSettingValue(db, "card_to_card_enabled"));
    if (!enabled) return reply.send({ enabled: false, cards: [] });
    const cards = await db.query<PaymentCardRow>(
      `SELECT * FROM payment_cards WHERE active = true ORDER BY sort_order ASC, created_at ASC`,
    );
    return reply.send({
      enabled: true,
      cards: cards.rows.map(toPaymentCard),
    });
  });

  app.post("/v1/payments/initiate", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(InitiateSchema, request.body);
    const key = idempotencyKey(request);

    if (!(await readSettingValue(db, "payments_enabled"))) {
      throw conflict("خرید و پرداخت در حال حاضر بسته است؛ کمی بعد دوباره تلاش کنید.");
    }

    const registry = deps.paymentProviders;
    const requestedCode: GatewayCode | "card" =
      body.gateway ?? (registry.defaultCode !== "mock" ? registry.defaultCode : "zarinpal");

    if (requestedCode === "card") {
      if (!(await readSettingValue(db, "card_to_card_enabled"))) {
        throw conflict("پرداخت کارت‌به‌کارت در حال حاضر بسته است؛ از درگاه دیگر استفاده کنید.");
      }
    } else {
      const provider = registry.get(requestedCode);
      if (!provider) {
        throw problem({
          status: 422,
          title: "درگاه تنظیم نشده است",
          detail: "این درگاه در این محیط فعال نیست؛ درگاه پیش‌فرض را انتخاب کنید یا با پشتیبانی تماس بگیرید.",
        });
      }
    }

    const orderResult = await db.query<OrderRow>(`SELECT * FROM orders WHERE id = $1 AND user_id = $2`, [
      body.orderId,
      user.id,
    ]);
    const order = orderResult.rows[0];
    if (!order) throw notFound("سفارش پیدا نشد.");
    if (!["created", "pending"].includes(order.status)) {
      throw conflict("این سفارش در وضعیت قابل پرداخت نیست.");
    }

    const loadActiveCards = async (): Promise<PaymentCardRow[]> => {
      const cards = await db.query<PaymentCardRow>(
        `SELECT * FROM payment_cards WHERE active = true ORDER BY sort_order ASC, created_at ASC`,
      );
      return cards.rows;
    };

    // اگر پرداخت فعالی برای سفارش با همین روش وجود دارد، همان را برگردان (ایدمپوتنسی طبیعی).
    const activeResult = await db.query<PaymentRow>(
      `SELECT * FROM payments WHERE order_id = $1 AND status IN ('created', 'redirected') AND provider = $2
       ORDER BY created_at DESC LIMIT 1`,
      [order.id, requestedCode],
    );
    let payment: PaymentRow | undefined = activeResult.rows[0];

    const findOwnedPaymentByKey = async (): Promise<PaymentRow | undefined> => {
      const byKey = await db.query<PaymentRow>(`SELECT * FROM payments WHERE idempotency_key = $1`, [key]);
      const found = byKey.rows[0];
      if (!found) return undefined;
      // کلید idempotency سراسری یکتاست؛ استفاده از کلید متعلق به سفارش دیگر (حتی
      // کاربر دیگر) نباید پرداخت یا authority او را برگرداند یا تغییر دهد.
      if (found.order_id !== order.id) {
        throw conflict("کلید تکرار درخواست متعلق به سفارش دیگری است.");
      }
      return found;
    };

    if (!payment && key) {
      payment = await findOwnedPaymentByKey();
    }

    let activeCards: PaymentCardRow[] | null = null;
    if (!payment && requestedCode === "card") {
      activeCards = await loadActiveCards();
      if (activeCards.length === 0) {
        throw conflict("هنوز هیچ کارت فعالی برای کارت‌به‌کارت ثبت نشده است؛ کمی بعد دوباره تلاش کنید.");
      }
    }

    if (!payment) {
      try {
        const inserted = await db.query<PaymentRow>(
          `INSERT INTO payments (order_id, provider, status, amount_rial, idempotency_key)
           VALUES ($1, $2, 'created', $3, $4) RETURNING *`,
          [order.id, requestedCode, order.total_rial, key],
        );
        payment = inserted.rows[0];
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        if (key) {
          payment = await findOwnedPaymentByKey();
        } else {
          // مسابقهٔ دو initiate هم‌زمان برای یک سفارش: همان پرداخت فعال برگردانده می‌شود.
          const active = await db.query<PaymentRow>(
            `SELECT * FROM payments WHERE order_id = $1 AND status IN ('created', 'redirected') AND provider = $2
             ORDER BY created_at DESC LIMIT 1`,
            [order.id, requestedCode],
          );
          payment = active.rows[0];
        }
        if (!payment) throw conflict("ساخت پرداخت هم‌زمان بود؛ دوباره تلاش کنید.");
      }
      if (!payment) throw problem({ status: 500, title: "خطای سرور", detail: "ساخت پرداخت ناموفق بود." });
    }

    if (requestedCode === "card") {
      const cards = activeCards ?? (await loadActiveCards());
      if (cards.length === 0) {
        throw conflict("هنوز هیچ کارت فعالی برای کارت‌به‌کارت ثبت نشده است؛ کمی بعد دوباره تلاش کنید.");
      }
      if (payment.provider !== "card") {
        throw conflict("این سفارش پرداخت فعال از روش دیگری دارد؛ کمی بعد دوباره تلاش کنید.");
      }
      const existingCard = payment.card_id ? cards.find((card) => card.id === payment.card_id) : undefined;
      const chosen = existingCard ?? cards[0]!;
      if (!payment.authority || payment.card_id !== chosen.id) {
        await db.query(
          `UPDATE payments SET authority = COALESCE(authority, $2), card_id = $3, status = 'redirected'
           WHERE id = $1 RETURNING *`,
          [payment.id, `card-${payment.id}`, chosen.id],
        );
        await db.query(`UPDATE orders SET status = 'pending' WHERE id = $1 AND status = 'created'`, [order.id]);
      }
      const fresh = await db.query<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [payment.id]);
      return reply.code(201).send({
        paymentId: payment.id,
        redirectUrl: null,
        amountRial: Number(toBigInt(order.total_rial)),
        card: toPaymentCard(chosen),
        cards: cards.map(toPaymentCard),
        payment: toPayment(fresh.rows[0] ?? payment),
      });
    }

    if (payment.authority) {
      const existingProvider = registry.forPayment(payment.provider);
      return reply.code(201).send({
        paymentId: payment.id,
        redirectUrl: existingProvider.redirectUrl(payment.authority),
      });
    }

    const provider = registry.get(requestedCode)!;
    const requested = await provider.request({
      paymentId: payment.id,
      orderId: order.id,
      amountRial: toBigInt(payment.amount_rial),
      callbackUrl: `${env.PUBLIC_URL}/v1/payments/callback`,
      description: `سفارش ${order.id}`,
    });

    const updated = await db.query<PaymentRow>(
      `UPDATE payments SET authority = $2, status = 'redirected' WHERE id = $1 RETURNING *`,
      [payment.id, requested.authority],
    );
    await db.query(`UPDATE orders SET status = 'pending' WHERE id = $1 AND status = 'created'`, [order.id]);

    return reply.code(201).send({
      paymentId: updated.rows[0]?.id ?? payment.id,
      redirectUrl: requested.redirectUrl,
    });
  });

  // ثبت مشخصات واریز کارت‌به‌کارت توسط مشتری: سفارش در انتظار بررسی ادمین می‌ماند.
  app.post("/v1/payments/:id/card-receipt", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(CardReceiptSchema, request.body);
    const payment = await loadOwnedPayment(deps, id, user.id);
    if (payment.provider !== "card") {
      throw conflict("این پرداخت کارت‌به‌کارت نیست.");
    }
    if (payment.status === "verified") return reply.send(toPayment(payment));
    if (["failed", "expired", "refunded"].includes(payment.status)) {
      throw conflict("این پرداخت بسته شده است و ثبت واریز روی آن ممکن نیست.");
    }
    if (payment.status === "callback_received") return reply.send(toPayment(payment));

    // ارقام فارسی/عربی، فاصله و خط‌تیره یکسان‌سازی می‌شوند تا یک رسید با شکل‌های
    // مختلف دوباره ثبت نشود.
    const normalizedRef = normalizeTrackingRef(body.trackingRef);
    if (normalizedRef.length < 5 || normalizedRef.length > 40) {
      throw problem({
        status: 422,
        title: "شماره پیگیری نامعتبر است",
        detail: "شماره پیگیری باید بین ۵ تا ۴۰ رقم یا حرف (بدون فاصله) باشد.",
      });
    }

    // یک شماره پیگیری فقط برای یک پرداخت در کل سامانه (حتی در حساب دیگر) قابل ثبت است.
    const duplicate = await db.query<{ id: string }>(
      `SELECT id FROM payments WHERE receipt_ref_norm = $1 AND id <> $2 LIMIT 1`,
      [normalizedRef, payment.id],
    );
    if (duplicate.rows[0]) {
      throw conflict(
        "این شماره پیگیری قبلاً برای پرداخت دیگری ثبت شده است؛ هر واریز فقط یک بار قابل ثبت است.",
      );
    }

    // سقف ثبت رسید در ۲۴ ساعت برای هر کاربر، برای جلوگیری از ارسال انبوه رسید.
    const recent = await db.query<{ count: number | string }>(
      `SELECT count(*)::int AS count FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE o.user_id = $1 AND p.provider = 'card' AND p.receipt_submitted_at IS NOT NULL
         AND p.receipt_submitted_at > now() - interval '24 hours'`,
      [user.id],
    );
    if (Number(recent.rows[0]?.count ?? 0) >= 5) {
      throw problem({
        status: 429,
        title: "سقف ثبت رسید",
        detail: "تعداد رسیدهای ثبت‌شده در ۲۴ ساعت گذشته به حد مجاز رسیده است؛ کمی بعد دوباره تلاش کن.",
      });
    }

    const receipt = {
      trackingRef: body.trackingRef,
      trackingRefNormalized: normalizedRef,
      payerCardLast4: body.payerCardLast4 ?? null,
      note: body.note ?? null,
      submittedAt: new Date().toISOString(),
    };
    try {
      const updated = await db.query<PaymentRow>(
        `UPDATE payments SET status = 'callback_received', receipt_ref = $2, receipt_ref_norm = $3,
           payer_card_last4 = $4, receipt_note = $5, receipt_submitted_at = now(), raw_callback = $6::jsonb
         WHERE id = $1 AND status IN ('created', 'redirected')
         RETURNING *`,
        [
          payment.id,
          body.trackingRef,
          normalizedRef,
          body.payerCardLast4 ?? null,
          body.note ?? null,
          JSON.stringify({ cardReceipt: receipt }),
        ],
      );
      return reply.send(toPayment(updated.rows[0] ?? { ...payment, status: "callback_received" }));
    } catch (error) {
      // مسابقهٔ دو ثبت هم‌زمان: ایندکس یکتا جلوی دوم را می‌گیرد.
      if (isUniqueViolation(error)) {
        throw conflict(
          "این شماره پیگیری قبلاً برای پرداخت دیگری ثبت شده است؛ هر واریز فقط یک بار قابل ثبت است.",
        );
      }
      throw error;
    }
  });

  // callback درگاه: هرگز به Status اعتماد نمی‌شود؛ فقط verify سروری با مبلغ DB
  // پرداخت را می‌بندد و مرورگر به صفحه صورتحساب وب برمی‌گردد (سند ۰۹ §۲).
  app.route({
    method: ["GET", "POST"],
    url: "/v1/payments/callback",
    handler: async (request, reply) => {
      const { authority, status } = readCallback(request);
      if (!authority) return reply.send({ ok: true });
      const result = await db.query<PaymentRow>(`SELECT * FROM payments WHERE authority = $1`, [authority]);
      const payment = result.rows[0];
      if (!payment) return reply.send({ ok: true });

      const rawCallback = JSON.stringify({ authority, status, receivedAt: new Date().toISOString() });
      const wantsRedirect = request.method === "GET";
      const respond = (outcome: "success" | "failed" | "pending") => {
        if (wantsRedirect) return reply.redirect(billingReturnUrl(env, payment.order_id, outcome, payment.id));
        return reply.send({ ok: outcome !== "failed" });
      };

      if (payment.status === "verified") return respond("success");
      if (["failed", "expired", "refunded"].includes(payment.status)) return respond("failed");

      if (!isSuccessStatus(status)) {
        // وضعیت بازگشتی از مرورگر قابل جعل است؛ فقط raw_callback ثبت می‌شود و
        // پرداخت pending می‌ماند تا verify/inquiry سروری یا انقضای زمانی آن را ببندد.
        await db.query(`UPDATE payments SET raw_callback = $2::jsonb WHERE id = $1`, [
          payment.id,
          rawCallback,
        ]);
        return respond("pending");
      }

      await db.query(
        `UPDATE payments SET raw_callback = $2::jsonb,
           status = CASE WHEN status IN ('created', 'redirected') THEN 'callback_received' ELSE status END
         WHERE id = $1`,
        [payment.id, rawCallback],
      );

      try {
        const outcome = await verifyAndFulfill(deps, { ...payment, status: "callback_received" });
        return respond(outcome.ok ? "success" : "failed");
      } catch {
        // خطای شبکه در verify: پرداخت در callback_received می‌ماند تا تطبیق ببندد.
        return respond("pending");
      }
    },
  });

  app.post("/v1/payments/:id/verify", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const payment = await loadOwnedPayment(deps, id, user.id);

    if (payment.provider === "card") {
      throw conflict("تأیید کارت‌به‌کارت فقط پس از بررسی واریز توسط ادمین انجام می‌شود.");
    }

    // ایدمپوتنت: نتیجه قبلی برگردانده می‌شود.
    if (payment.status === "verified") return reply.send(toPayment(payment));
    if (["failed", "expired", "refunded"].includes(payment.status)) {
      throw conflict("این پرداخت قبلاً ناموفق یا منقضی شده است.");
    }
    if (!payment.authority) throw conflict("این پرداخت هنوز به درگاه هدایت نشده است.");

    let outcome: Awaited<ReturnType<typeof verifyAndFulfill>>;
    try {
      outcome = await verifyAndFulfill(deps, payment);
    } catch {
      throw problem({
        status: 502,
        title: "درگاه پاسخ نداد",
        detail: "تأیید پرداخت در درگاه ناموفق بود؛ اگر مبلغی کسر شده دوباره تلاش کنید یا از درگاه استعلام کنید.",
      });
    }
    if (!outcome.ok) {
      if (outcome.amountMismatch) {
        throw conflict("مبلغ پرداخت با مبلغ سفارش برابر نیست؛ پرداخت رد شد و اگر مبلغی کسر شده از درگاه برگشت می‌خورد.");
      }
      throw conflict("تأیید پرداخت ناموفق بود؛ اگر مبلغی کسر شده، از درگاه استعلام کنید.");
    }

    const fresh = await db.query<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [payment.id]);
    return reply.send(toPayment(fresh.rows[0] ?? payment));
  });

  app.post("/v1/payments/:id/inquiry", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const payment = await loadOwnedPayment(deps, id, user.id);

    if (payment.provider === "card") {
      const gatewayStatus =
        payment.status === "verified" ? "paid" : ["failed", "expired"].includes(payment.status) ? "failed" : "pending";
      return reply.send({ ...toPayment(payment), gatewayStatus });
    }

    if (!payment.authority) {
      return reply.send({ ...toPayment(payment), gatewayStatus: "pending" });
    }

    const provider = deps.paymentProviders.forPayment(payment.provider);
    const result = await provider.inquiry({
      authority: payment.authority,
      amountRial: toBigInt(payment.amount_rial),
    });

    let current: PaymentWithOwnerRow = payment;
    if (result.status === "failed" && !["verified", "refunded"].includes(payment.status)) {
      const failed = await db.query<PaymentRow>(
        `UPDATE payments SET status = 'failed' WHERE id = $1 AND status NOT IN ('verified', 'refunded') RETURNING *`,
        [payment.id],
      );
      current = failed.rows[0] ?? payment;
    }

    return reply.send({ ...toPayment(current), gatewayStatus: result.status });
  });
}

// خروجی کمکی برای تطبیق دستی ادمین و تست‌ها بدون تکرار منطق verify.
export { verifyAndFulfill };
