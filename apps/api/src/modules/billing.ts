import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { isUniqueViolation } from "../db.js";
import {
  ACCESS_TOKEN_TYP,
  INVOICE_DOWNLOAD_TOKEN_TYP,
  currentUser,
} from "../lib/auth.js";
import { idempotencyKey } from "../lib/idempotency.js";
import { encodeCursor, decodeCursor } from "../lib/pagination.js";
import { conflict, notFound } from "../lib/problem.js";
import type { OrderRow, PlanRow } from "../lib/serialize.js";
import { rialToJson, toBigInt, toIso, toOrder, toPlan } from "../lib/serialize.js";
import { readSettingValue } from "../lib/settings.js";
import { problem } from "../lib/problem.js";
import { parseInput } from "../lib/validate.js";

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه سفارش معتبر نیست") });

const CreateOrderSchema = z.object({
  planId: z.string().uuid("شناسه پلن معتبر نیست"),
  couponCode: z.string().trim().min(1).max(50).optional(),
});

const ListQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const WalletTopupSchema = z.object({
  amountRial: z
    .string()
    .regex(/^\d+$/, "مبلغ شارژ معتبر نیست")
    .refine((value) => {
      const amount = BigInt(value);
      return amount >= 10_000n && amount <= 100_000_000n;
    }, "مبلغ شارژ باید بین ۱۰۰۰ تا ۱۰٬۰۰۰٬۰۰۰ تومان باشد."),
});

interface CouponRow {
  id: string;
  code: string;
  percent: number | null;
  max_uses: number | null;
  used: number;
  expires_at: string | Date | null;
  active: boolean;
}

export interface PlanListResult {
  items: ReturnType<typeof toPlan>[];
}

export async function listPlans(db: RouteDeps["db"]): Promise<PlanListResult> {
  const result = await db.query<PlanRow>(`SELECT * FROM plans WHERE active IS NOT FALSE ORDER BY price_rial ASC`);
  return { items: result.rows.map(toPlan) };
}

export async function registerBillingRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.get("/v1/billing/plans", async (_request, reply) => {
    return reply.send(await listPlans(db));
  });

  app.post("/v1/billing/orders", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateOrderSchema, request.body);
    const key = idempotencyKey(request);

    if (!(await readSettingValue(db, "payments_enabled"))) {
      throw conflict("خرید و پرداخت در حال حاضر بسته است؛ کمی بعد دوباره تلاش کنید.");
    }

    if (key) {
      const existing = await db.query<OrderRow>(
        `SELECT * FROM orders WHERE user_id = $1 AND meta->>'idempotencyKey' = $2 LIMIT 1`,
        [user.id, key],
      );
      const row = existing.rows[0];
      if (row) return reply.code(201).send(toOrder(row));
    }

    const planResult = await db.query<PlanRow>(`SELECT * FROM plans WHERE id = $1 AND active IS NOT FALSE`, [body.planId]);
    const plan = planResult.rows[0];
    if (!plan) throw notFound("پلن پیدا نشد یا غیرفعال است.");

    let coupon: CouponRow | undefined;
    if (body.couponCode) {
      // مصرف سهمیه کد تخفیف اتمیک است: دو خرید هم‌زمان نمی‌توانند از سقف max_uses عبور کنند.
      const couponResult = await db.query<CouponRow>(
        `UPDATE coupons SET used = used + 1
         WHERE lower(code) = lower($1) AND active
           AND (expires_at IS NULL OR expires_at > now())
           AND (max_uses IS NULL OR used < max_uses)
         RETURNING *`,
        [body.couponCode],
      );
      coupon = couponResult.rows[0];
      if (!coupon) throw conflict("کد تخفیف معتبر نیست یا منقضی شده است.");
    }

    const releaseCoupon = async () => {
      if (!coupon) return;
      await db
        .query(`UPDATE coupons SET used = GREATEST(used - 1, 0) WHERE id = $1`, [coupon.id])
        .catch(() => undefined);
    };

    const amount = toBigInt(plan.price_rial);
    const percent = coupon?.percent ?? 0;
    const discount = (amount * BigInt(Math.min(Math.max(percent, 0), 100))) / 100n;
    const total = amount - discount;

    let order: OrderRow | undefined;
    try {
      const orderResult = await db.query<OrderRow>(
        `INSERT INTO orders (user_id, plan_id, kind, amount_rial, discount_rial, total_rial, coupon_id, status, meta)
         VALUES ($1, $2, 'subscription', $3, $4, $5, $6, 'created', $7::jsonb)
         RETURNING *`,
        [
          user.id,
          plan.id,
          amount.toString(),
          discount.toString(),
          total.toString(),
          coupon?.id ?? null,
          JSON.stringify(key ? { idempotencyKey: key } : {}),
        ],
      );
      order = orderResult.rows[0];
    } catch (error) {
      await releaseCoupon();
      if (isUniqueViolation(error) && key) {
        // مسابقهٔ دو درخواست با یک کلید تکرار: ایندکس یکتای جزئی مانع سفارش دوم شد؛
        // همان سفارش اول برگردانده می‌شود.
        const existing = await db.query<OrderRow>(
          `SELECT * FROM orders WHERE user_id = $1 AND meta->>'idempotencyKey' = $2 LIMIT 1`,
          [user.id, key],
        );
        const raced = existing.rows[0];
        if (raced) return reply.code(201).send(toOrder(raced));
      }
      throw error;
    }
    if (!order) {
      await releaseCoupon();
      throw notFound("ساخت سفارش ناموفق بود.");
    }
    return reply.code(201).send(toOrder(order));
  });

  app.get("/v1/billing/orders/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const result = await db.query<OrderRow>(`SELECT * FROM orders WHERE id = $1 AND user_id = $2`, [id, user.id]);
    const order = result.rows[0];
    if (!order) throw notFound("سفارش پیدا نشد.");
    return reply.send(toOrder(order));
  });

  app.get("/v1/billing/orders", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(ListQuerySchema, request.query);
    const cursor = decodeCursor(query.cursor);
    const result = await db.query<OrderRow>(
      `SELECT * FROM orders
       WHERE user_id = $1
         AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
       ORDER BY created_at DESC, id DESC LIMIT $4`,
      [user.id, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit],
    );
    const last = result.rows[result.rows.length - 1];
    return reply.send({
      items: result.rows.map(toOrder),
      nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
    });
  });

  app.get("/v1/billing/wallet", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const wallet = await db.query<{ balance_rial: string }>(
      `SELECT balance_rial FROM wallets WHERE user_id = $1`,
      [user.id],
    );
    const transactions = await db.query<{
      id: string;
      delta_rial: string;
      reason: string;
      created_at: string | Date;
    }>(
      `SELECT id, delta_rial, reason, created_at FROM wallet_transactions
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    return reply.send({
      balanceRial: rialToJson(wallet.rows[0]?.balance_rial ?? 0),
      transactions: transactions.rows.map((row) => ({
        id: row.id,
        amountRial: rialToJson(row.delta_rial),
        reason: row.reason,
        createdAt: toIso(row.created_at),
      })),
    });
  });

  app.post("/v1/billing/wallet/topups", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(WalletTopupSchema, request.body);
    const key = idempotencyKey(request);

    if (!(await readSettingValue(db, "payments_enabled")) || !(await readSettingValue(db, "wallet_topup_enabled"))) {
      throw conflict("شارژ کیف پول در حال حاضر بسته است؛ کمی بعد دوباره تلاش کنید.");
    }

    if (key) {
      const existing = await db.query<OrderRow>(
        `SELECT * FROM orders WHERE user_id = $1 AND meta->>'idempotencyKey' = $2 LIMIT 1`,
        [user.id, key],
      );
      const row = existing.rows[0];
      if (row) return reply.code(201).send(toOrder(row));
    }

    const amount = BigInt(body.amountRial);
    const orderResult = await db.query<OrderRow>(
      `INSERT INTO orders (user_id, plan_id, kind, amount_rial, discount_rial, total_rial, coupon_id, status, meta)
       VALUES ($1, NULL, 'wallet_topup', $2, 0, $2, NULL, 'created', $3::jsonb)
       RETURNING *`,
      [user.id, amount.toString(), JSON.stringify(key ? { idempotencyKey: key } : {})],
    );
    const order = orderResult.rows[0];
    if (!order) throw notFound("ساخت سفارش شارژ ناموفق بود.");
    return reply.code(201).send(toOrder(order));
  });

  app.get("/v1/billing/invoices", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<{
      id: string;
      number: string;
      issued_at: string | Date;
      total_rial: string;
    }>(
      `SELECT i.id, i.number, i.issued_at, o.total_rial
       FROM invoices i JOIN orders o ON o.id = i.order_id
       WHERE o.user_id = $1 ORDER BY i.issued_at DESC LIMIT 100`,
      [user.id],
    );
    return reply.send(
      result.rows.map((row) => {
        // لینک دانلود مستقیم مرورگر هدر Authorization ندارد؛ توکن امضاشده کوتاه‌مدت
        // فقط همین فاکتور و فقط برای مالک آن معتبر است.
        const token = request.server.jwt.sign(
          { sub: user.id, inv: row.id },
          { expiresIn: "10m", header: { alg: "HS256", typ: INVOICE_DOWNLOAD_TOKEN_TYP } },
        );
        return {
          id: row.id,
          number: row.number,
          amountRial: rialToJson(row.total_rial),
          issuedAt: toIso(row.issued_at),
          downloadUrl: `${deps.env.PUBLIC_URL}/v1/billing/invoices/${row.id}?t=${token}`,
        };
      }),
    );
  });

  // فاکتور PDF فارسی RTL (سند ۰۹ §۱۰)؛ دسترسی با توکن کاربر یا توکن دانلود امضاشده.
  app.get("/v1/billing/invoices/:id", async (request, reply) => {
    const { id } = parseInput(IdParamsSchema, request.params);
    const result = await db.query<{
      number: string;
      issued_at: string | Date;
      total_rial: string;
      amount_rial: string;
      discount_rial: string;
      order_id: string;
      user_id: string;
      name: string;
      plan_title: string | null;
      kind: string;
      ref_id: string | null;
    }>(
      `SELECT i.number, i.issued_at, o.total_rial, o.amount_rial, o.discount_rial, o.id AS order_id,
              o.user_id, u.name, o.kind,
              p.limits->>'titleFa' AS plan_title,
              (SELECT ref_id FROM payments WHERE order_id = o.id AND status = 'verified'
               ORDER BY verified_at DESC LIMIT 1) AS ref_id
       FROM invoices i
       JOIN orders o ON o.id = i.order_id
       JOIN users u ON u.id = o.user_id
       LEFT JOIN plans p ON p.id = o.plan_id
       WHERE i.id = $1`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw notFound("فاکتور پیدا نشد.");

    const query = request.query as Record<string, unknown>;
    const downloadToken = typeof query.t === "string" ? query.t : undefined;
    let tokenOwnerId: string | null = null;
    if (downloadToken) {
      try {
        const payload = request.server.jwt.verify<{ sub: string; inv?: string }>(downloadToken, {
          checkTyp: INVOICE_DOWNLOAD_TOKEN_TYP,
        });
        if (payload.inv === id && payload.sub === row.user_id) tokenOwnerId = payload.sub;
      } catch {
        tokenOwnerId = null;
      }
    }
    if (!tokenOwnerId) {
      const header = request.headers.authorization;
      const bearer = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
      if (bearer) {
        try {
          const payload = request.server.jwt.verify<{ sub: string }>(bearer, { checkTyp: ACCESS_TOKEN_TYP });
          if (payload.sub === row.user_id) tokenOwnerId = payload.sub;
        } catch {
          tokenOwnerId = null;
        }
      }
    }
    // هر دو مسیر توکن باید مالک فعال باشند؛ تعلیق/حذف فوراً دانلود را هم می‌بندد.
    let authorized = false;
    if (tokenOwnerId) {
      const owner = await db.query<{ id: string }>(
        `SELECT id FROM users WHERE id = $1 AND is_suspended = false AND deleted_at IS NULL`,
        [row.user_id],
      );
      authorized = Boolean(owner.rows[0]);
    }
    if (!authorized) throw notFound("فاکتور پیدا نشد.");

    const vatPercent = await readSettingValue(db, "invoice_vat_percent");
    const issuedAt = row.issued_at instanceof Date ? row.issued_at : new Date(row.issued_at);
    let pdf: Buffer;
    try {
      pdf = await deps.invoicePdf({
        number: row.number,
        buyerName: row.name,
        title: row.plan_title ?? (row.kind === "wallet_topup" ? "شارژ کیف پول دانا" : "سفارش دانا"),
        totalRial: toBigInt(row.total_rial),
        amountRial: toBigInt(row.amount_rial),
        discountRial: toBigInt(row.discount_rial),
        vatPercent,
        refId: row.ref_id,
        issuedAtLabel: new Intl.DateTimeFormat("fa-IR", { dateStyle: "full" }).format(issuedAt),
      });
    } catch {
      throw problem({
        status: 502,
        title: "ساخت PDF فاکتور ناموفق بود",
        detail: "در حال حاضر ساخت PDF فاکتور ممکن نیست؛ کمی بعد دوباره تلاش کنید.",
      });
    }
    return reply
      .type("application/pdf")
      .header("Content-Disposition", `attachment; filename="invoice-${row.number}.pdf"`)
      .send(pdf);
  });
}
