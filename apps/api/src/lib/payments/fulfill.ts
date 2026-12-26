import type { Db } from "../../db.js";
import type { OrderRow } from "../serialize.js";

/** سال جلالی جاری برای شماره فاکتور (سند ۰۹ §۱۰: مثل 1405-000123). */
export function jalaliYear(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-u-ca-persian", { year: "numeric" }).formatToParts(date);
  return parts.find((part) => part.type === "year")?.value ?? String(date.getFullYear());
}

/**
 * صدور فاکتور سفارش فعال‌شده: شماره یکتا از دنباله DB (بدون تکرار هم‌زمان) و
 * سال جلالی. PDF هنگام دانلود ساخته می‌شود؛ این ردیف یعنی فاکتور صادر شده است.
 */
export async function issueInvoice(db: Db, orderId: string): Promise<void> {
  const seq = await db.query<{ nextval: string | number }>(`SELECT nextval('invoice_number_seq') AS nextval`);
  const num = Number(seq.rows[0]?.nextval ?? 1);
  const number = `${jalaliYear()}-${String(num).padStart(6, "0")}`;
  await db.query(`INSERT INTO invoices (order_id, number) VALUES ($1, $2) ON CONFLICT (order_id) DO NOTHING`, [
    orderId,
    number,
  ]);
}

/**
 * فعال‌سازی سفارش پس از verify موفق: اشتراک یا شارژ کیف پول، به‌همراه صدور فاکتور.
 * با قید وضعیت، دوباره اجرا نمی‌شود (ایدمپوتنت).
 * تمدید اشتراک فعال از پایان همان اشتراک حساب می‌شود تا روزهای باقی‌مانده نسوزد.
 */
export async function fulfillOrder(db: Db, order: OrderRow, providerLabel: string): Promise<void> {
  const run = async (tx: Db): Promise<void> => {
    const updated = await tx.query<{ id: string }>(
      `UPDATE orders SET status = 'fulfilled', paid_at = now()
       WHERE id = $1 AND status <> 'fulfilled' RETURNING id`,
      [order.id],
    );
    if (!updated.rows[0]) return; // قبلاً فعال شده است

    if (order.plan_id && order.kind === "subscription") {
      let interval = order.plan_interval ?? null;
      if (!interval) {
        const plan = await tx.query<{ interval: string }>(`SELECT interval FROM plans WHERE id = $1`, [order.plan_id]);
        interval = plan.rows[0]?.interval ?? "month";
      }
      const days = interval === "year" || interval === "yearly" ? 365 : 30;
      await tx.query(
        `INSERT INTO subscriptions (user_id, plan_id, status, starts_at, ends_at, source, order_id)
         SELECT $1, $2, 'active',
                COALESCE((SELECT max(ends_at) FROM subscriptions
                          WHERE user_id = $1 AND status = 'active' AND ends_at > now()), now()),
                COALESCE((SELECT max(ends_at) FROM subscriptions
                          WHERE user_id = $1 AND status = 'active' AND ends_at > now()), now()) + make_interval(days => $3),
                $4, $5`,
        [order.user_id, order.plan_id, days, providerLabel, order.id],
      );
    }

    if (order.kind === "wallet_topup") {
      await tx.query(
        `INSERT INTO wallets (user_id, balance_rial) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET balance_rial = wallets.balance_rial + EXCLUDED.balance_rial`,
        [order.user_id, order.total_rial],
      );
      await tx.query(
        `INSERT INTO wallet_transactions (user_id, delta_rial, reason, order_id)
         VALUES ($1, $2, 'شارژ کیف پول', $3)`,
        [order.user_id, order.total_rial, order.id],
      );
    }

    await issueInvoice(tx, order.id);
  };

  if (db.transaction) {
    await db.transaction(run);
  } else {
    await run(db);
  }
}
