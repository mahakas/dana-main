import type { Db } from "../../db.js";
import { readSettingValue } from "../settings.js";
import type { OrderRow, PaymentRow } from "../serialize.js";
import { toBigInt } from "../serialize.js";
import { fulfillOrder } from "./fulfill.js";
import type { PaymentProviderRegistry } from "./index.js";

export interface ReconcileSummary {
  checked: number;
  verified: number;
  failed: number;
  expired: number;
  stillPending: number;
}

/**
 * چرخه تطبیق پرداخت‌های باز (سند ۰۹ §۲ و سند ۲۰ §۱۶٫۱):
 * پرداخت‌های بدون خاتمه که از مهلت بازماندن گذشته‌اند از درگاه استعلام می‌شوند؛
 * پرداخت‌شده‌ها با verify سروری و تطبیق مبلغ فعال می‌شوند، ناموفق‌ها بسته و
 * پرداخت‌های خیلی قدیمی بدون authority منقضی می‌شوند.
 * با reconciliation_enabled خاموش از پنل ادمین، کارگر پس‌زمینه این چرخه را اجرا نمی‌کند.
 */
export async function reconcilePendingPayments(deps: {
  db: Db;
  payments: PaymentProviderRegistry;
  now?: Date;
}): Promise<ReconcileSummary> {
  const { db } = deps;
  const summary: ReconcileSummary = { checked: 0, verified: 0, failed: 0, expired: 0, stillPending: 0 };
  const expiryMinutes = await readSettingValue(db, "payment_pending_expiry_minutes");

  const result = await db.query<PaymentRow>(
    `SELECT * FROM payments
     WHERE status IN ('created', 'redirected', 'callback_received')
       AND created_at < now() - make_interval(mins => $1)
     ORDER BY created_at ASC LIMIT 50`,
    [expiryMinutes],
  );

  for (const payment of result.rows) {
    summary.checked += 1;
    // کارت‌به‌کارت دستی است و درگاه پیگیری ندارد؛ فقط ادمین آن را تأیید یا رد می‌کند.
    if (payment.provider === "card") {
      summary.stillPending += 1;
      continue;
    }
    const provider = deps.payments.forPayment(payment.provider);

    if (!payment.authority) {
      await db.query(`UPDATE payments SET status = 'expired' WHERE id = $1 AND status = 'created'`, [payment.id]);
      await db.query(
        `UPDATE orders SET status = 'expired' WHERE id = $1 AND status IN ('created', 'pending')`,
        [payment.order_id],
      );
      summary.expired += 1;
      continue;
    }

    let inquiry;
    try {
      inquiry = await provider.inquiry({ authority: payment.authority, amountRial: toBigInt(payment.amount_rial) });
    } catch {
      summary.stillPending += 1;
      continue;
    }

    if (inquiry.status === "pending") {
      summary.stillPending += 1;
      continue;
    }

    if (inquiry.status === "failed") {
      await db.query(
        `UPDATE payments SET status = 'failed' WHERE id = $1 AND status <> 'verified'`,
        [payment.id],
      );
      summary.failed += 1;
      continue;
    }

    // پرداخت‌شده در درگاه: verify سروری با مبلغ DB و فقط بعد از آن فعال‌سازی.
    const expected = toBigInt(payment.amount_rial);
    if (inquiry.amountRial !== undefined && inquiry.amountRial !== expected) {
      await db.query(`UPDATE payments SET status = 'failed' WHERE id = $1 AND status <> 'verified'`, [payment.id]);
      summary.failed += 1;
      continue;
    }
    const verified = await provider.verify({ authority: payment.authority, amountRial: expected });
    if (!verified.ok || (verified.amountRial !== undefined && verified.amountRial !== expected)) {
      await db.query(`UPDATE payments SET status = 'failed' WHERE id = $1 AND status <> 'verified'`, [payment.id]);
      summary.failed += 1;
      continue;
    }

    await db.query(
      `UPDATE payments SET status = 'verified', ref_id = $2, card_pan = $3, verified_at = now()
       WHERE id = $1 AND status <> 'verified'`,
      [payment.id, verified.refId ?? null, verified.cardPan ?? null],
    );
    const orderResult = await db.query<OrderRow>(`SELECT * FROM orders WHERE id = $1`, [payment.order_id]);
    const order = orderResult.rows[0];
    if (order) await fulfillOrder(db, order, payment.provider);
    summary.verified += 1;
  }

  return summary;
}
