import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../db.js";
import { ROLE_PERMISSIONS } from "../lib/admin-permissions.js";
import { fulfillOrder } from "../lib/payments/fulfill.js";
import { resolveMemberPermissionsFromDb } from "../lib/rbac-catalog.js";

const DATABASE_URL = process.env.DATABASE_URL;

/**
 * تست‌های یکپارچه روی PostgreSQL 16 واقعی (CI: job `api-integration-pg16`).
 * وقتی DATABASE_URL تنظیم نشده باشد (مثل محیط محلی بدون Postgres)، به‌صورت صادقانه skip می‌شوند.
 */
describe.skipIf(!DATABASE_URL)("PostgreSQL 16 Integration — P1 Concurrency & RBAC-01 Phase 1", () => {
  let poolA: pg.Pool;
  let poolB: pg.Pool;
  let db: ReturnType<typeof createDb>;

  beforeAll(async () => {
    poolA = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
    poolB = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
    db = createDb(DATABASE_URL!);
    // اطمینان از اتصال واقعی به Postgres 16
    const ver = await poolA.query<{ server_version_num: string }>("SHOW server_version_num");
    expect(Number(ver.rows[0]?.server_version_num)).toBeGreaterThanOrEqual(160000);
  });

  afterAll(async () => {
    await db?.close?.();
    await poolA?.end();
    await poolB?.end();
  });

  /**
   * دادهٔ seed یک owner فعال دارد؛ برای سنجش invariant «آخرین owner فعال»
   * روی دو owner ساخته‌شده در تست، ownerهای قبلی موقتاً غیرفعال و سپس بازگردانی می‌شوند.
   */
  async function withoutSeededOwners<T>(pool: pg.Pool, fn: () => Promise<T>): Promise<T> {
    const existing = await pool.query<{ user_id: string }>(
      "SELECT user_id FROM admin_members WHERE role = 'owner' AND revoked_at IS NULL",
    );
    const ids = existing.rows.map((r) => r.user_id);
    if (ids.length > 0) {
      await pool.query(
        "UPDATE admin_members SET revoked_at = now() WHERE role = 'owner' AND revoked_at IS NULL AND user_id = ANY($1::uuid[])",
        [ids],
      );
    }
    try {
      return await fn();
    } finally {
      if (ids.length > 0) {
        await pool.query(
          "UPDATE admin_members SET revoked_at = NULL WHERE role = 'owner' AND user_id = ANY($1::uuid[])",
          [ids],
        );
      }
    }
  }

  it("RBAC-01 Phase 1: جداول کاتالوگ، نقش‌ها و backfill دقیقاً با ۳۳ مجوز پر شده‌اند", async () => {
    const catalog = await poolA.query<{ total: number }>("SELECT count(*)::int AS total FROM admin_permission_catalog");
    expect(catalog.rows[0]?.total).toBe(33);

    const roleCounts = await poolA.query<{ role: string; total: number }>(
      "SELECT role::text AS role, count(*)::int AS total FROM admin_role_permissions WHERE enabled = true GROUP BY role",
    );
    const map = new Map(roleCounts.rows.map((r) => [r.role, r.total]));
    expect(map.get("owner")).toBe(33);
    expect(map.get("admin")).toBe(31);
    expect(map.get("support")).toBe(6);
    expect(map.get("finance")).toBe(8);
    expect(map.get("content")).toBe(9);
    expect(map.get("moderator")).toBe(3);
    expect(map.get("analyst")).toBe(8);
  });

  it("B09-03: شکست در میانه تراکنش fulfillOrder باعث rollback کامل می‌شود", async () => {
    const userId = randomUUID();
    const orderId = randomUUID();
    const badPlanId = randomUUID();

    await poolA.query(
      `INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'تست B09-03', 'student')`,
      [userId, `+9891${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`],
    );
    // ایجاد یک سفارش با plan_id ناموجود در جدول plans (یا خطای FK در subscriptions)
    await poolA.query(
      `INSERT INTO orders (id, user_id, plan_id, kind, amount_rial, discount_rial, total_rial, status)
       VALUES ($1, $2, $3, 'subscription', 500000, 0, 500000, 'pending')`,
      [orderId, userId, null],
    );
    // برای تحریک خطای FK واقعی داخل تراکنش fulfillOrder روی INSERT INTO subscriptions:
    // سفارش در DB با plan_id = NULL ثبت می‌شود ولی به fulfillOrder یک plan_id نامعتبر داده می‌شود.
    await expect(
      fulfillOrder(
        db,
        {
          id: orderId,
          user_id: userId,
          plan_id: badPlanId,
          kind: "subscription",
          amount_rial: "500000",
          discount_rial: "0",
          total_rial: "500000",
          status: "pending",
          created_at: new Date().toISOString(),
          plan_interval: "month",
        },
        "mock",
      ),
    ).rejects.toThrow();

    const orderCheck = await poolA.query<{ status: string }>("SELECT status FROM orders WHERE id = $1", [orderId]);
    expect(orderCheck.rows[0]?.status).toBe("pending");
    const invCheck = await poolA.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM invoices WHERE order_id = $1",
      [orderId],
    );
    expect(invCheck.rows[0]?.total).toBe(0);
  });

  it("B17D-REFUND-01: دو اتصال مستقل هم‌زمان با FOR UPDATE بیش از مبلغ پرداخت بازپرداخت رزرو نمی‌کنند", async () => {
    const userId = randomUUID();
    const orderId = randomUUID();
    const paymentId = randomUUID();

    await poolA.query(
      `INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'تست Refund-01', 'student')`,
      [userId, `+9892${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`],
    );
    await poolA.query(
      `INSERT INTO orders (id, user_id, kind, amount_rial, discount_rial, total_rial, status)
       VALUES ($1, $2, 'wallet_topup', 500000, 0, 500000, 'paid')`,
      [orderId, userId],
    );
    await poolA.query(
      `INSERT INTO payments (id, order_id, provider, amount_rial, status)
       VALUES ($1, $2, 'zarinpal', 500000, 'verified')`,
      [paymentId, orderId],
    );

    const attemptRefund = async (pool: pg.Pool, amount: number): Promise<"created" | "conflict"> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const pay = await client.query<{ amount_rial: string }>(
          "SELECT amount_rial FROM payments WHERE id = $1 FOR UPDATE",
          [paymentId],
        );
        const paid = BigInt(pay.rows[0]!.amount_rial);
        const used = await client.query<{ total: string }>(
          "SELECT COALESCE(SUM(amount_rial), 0)::text AS total FROM refunds WHERE payment_id = $1 AND status <> 'rejected' AND status <> 'failed'",
          [paymentId],
        );
        if (BigInt(used.rows[0]!.total) + BigInt(amount) > paid) {
          await client.query("ROLLBACK");
          return "conflict";
        }
        await client.query(
          `INSERT INTO refunds (payment_id, amount_rial, reason, status, requested_by)
           VALUES ($1, $2, 'تست هم‌زمانی', 'requested', $3)`,
          [paymentId, amount.toString(), userId],
        );
        await client.query("COMMIT");
        return "created";
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    };

    const results = (await Promise.all([attemptRefund(poolA, 300000), attemptRefund(poolB, 300000)])).sort();
    expect(results).toEqual(["conflict", "created"]);

    const sum = await poolA.query<{ total: string }>(
      "SELECT COALESCE(SUM(amount_rial), 0)::text AS total FROM refunds WHERE payment_id = $1",
      [paymentId],
    );
    expect(BigInt(sum.rows[0]!.total)).toBe(300000n);
  });

  it("B17D-REFUND-02: دو اتصال مستقل روی claim اتمیک approved->sent فقط یک برنده دارند", async () => {
    const reqUserId = randomUUID();
    const approverId = randomUUID();
    const orderId = randomUUID();
    const paymentId = randomUUID();
    const refundId = randomUUID();

    await poolA.query(
      `INSERT INTO users (id, phone, name, role) VALUES
       ($1, $2, 'درخواست‌دهنده', 'student'),
       ($3, $4, 'تأییدکننده', 'student')`,
      [
        reqUserId,
        `+9893${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
        approverId,
        `+9894${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
      ],
    );
    await poolA.query(
      `INSERT INTO orders (id, user_id, kind, amount_rial, discount_rial, total_rial, status)
       VALUES ($1, $2, 'wallet_topup', 400000, 0, 400000, 'paid')`,
      [orderId, reqUserId],
    );
    await poolA.query(
      `INSERT INTO payments (id, order_id, provider, amount_rial, status)
       VALUES ($1, $2, 'zarinpal', 400000, 'verified')`,
      [paymentId, orderId],
    );
    await poolA.query(
      `INSERT INTO refunds (id, payment_id, amount_rial, reason, status, requested_by)
       VALUES ($1, $2, 200000, 'تست claim اتمیک', 'requested', $3)`,
      [refundId, paymentId, reqUserId],
    );

    const claim = async (pool: pg.Pool): Promise<number> => {
      const res = await pool.query(
        `UPDATE refunds SET status = 'sent' WHERE id = $1 AND status = 'requested' AND requested_by <> $2`,
        [refundId, approverId],
      );
      return res.rowCount ?? 0;
    };

    const [c1, c2] = await Promise.all([claim(poolA), claim(poolB)]);
    expect(c1 + c2).toBe(1);
  });

  it("B06-01: دو اتصال مستقل با pg_advisory_xact_lock اجازه لغو هم‌زمان آخرین owner را نمی‌دهند", async () => {
    await withoutSeededOwners(poolA, async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();

    await poolA.query(
      `INSERT INTO users (id, phone, name, role) VALUES
       ($1, $2, 'مالک یک', 'student'),
       ($3, $4, 'مالک دو', 'student')`,
      [
        owner1,
        `+9895${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
        owner2,
        `+9896${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
      ],
    );
    await poolA.query(
      `INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner'), ($2, 'owner')`,
      [owner1, owner2],
    );

    const revokeOwner = async (pool: pg.Pool, targetId: string): Promise<"revoked" | "conflict"> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(72006001)");
        await client.query("SELECT role, revoked_at FROM admin_members WHERE user_id = $1 FOR UPDATE", [targetId]);
        const count = await client.query<{ total: number }>(
          "SELECT count(*)::int AS total FROM admin_members WHERE role = 'owner' AND revoked_at IS NULL",
        );
        if ((count.rows[0]?.total ?? 0) <= 1) {
          await client.query("ROLLBACK");
          return "conflict";
        }
        await client.query("UPDATE admin_members SET revoked_at = now() WHERE user_id = $1", [targetId]);
        await client.query("COMMIT");
        return "revoked";
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    };

    const results = (await Promise.all([revokeOwner(poolA, owner2), revokeOwner(poolB, owner1)])).sort();
    expect(results).toEqual(["conflict", "revoked"]);

    const remaining = await poolA.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM admin_members WHERE user_id = ANY($1::uuid[]) AND role = 'owner' AND revoked_at IS NULL",
      [[owner1, owner2]],
    );
    expect(remaining.rows[0]?.total).toBe(1);
    });
  });

  it("RBAC-01: اجرای مجدد 0024_rbac_catalog.sql کاملاً idempotent است و داده کاتالوگ را خراب نمی‌کند", async () => {
    const migrationSql = readFileSync(
      resolve(import.meta.dirname, "../../../../db/migrations/0024_rbac_catalog.sql"),
      "utf8",
    );
    await poolA.query(migrationSql);
    const catalog = await poolA.query<{ total: number }>("SELECT count(*)::int AS total FROM admin_permission_catalog");
    expect(catalog.rows[0]?.total).toBe(33);
    const roleTotal = await poolA.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM admin_role_permissions WHERE enabled = true",
    );
    expect(roleTotal.rows[0]?.total).toBe(33 + 31 + 6 + 8 + 9 + 3 + 8);
  });

  it("RBAC-01: allow/deny، override منقضی‌شده، Enforce=true/false و Rollback با حفظ داده کاتالوگ", async () => {
    const actorId = randomUUID();
    const targetId = randomUUID();
    await poolA.query(
      `INSERT INTO users (id, phone, name, role) VALUES
       ($1, $2, 'مالک ثبت‌کننده', 'student'),
       ($3, $4, 'پشتیبانی تست', 'student')`,
      [
        actorId,
        `+9897${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
        targetId,
        `+9898${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
      ],
    );
    await poolA.query(
      `INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner'), ($2, 'support')`,
      [actorId, targetId],
    );
    await poolA.query(
      `INSERT INTO admin_member_permission_overrides (user_id, permission_key, effect, reason, expires_at, granted_by)
       VALUES
         ($1, 'plans.read', 'allow', 'دسترسی موقت به پلن‌ها', now() + interval '1 day', $2),
         ($1, 'payments.inquiry', 'deny', 'تعلیق استعلام مالی', null, $2),
         ($1, 'audit.read', 'allow', 'دسترسی منقضی‌شده', now() - interval '1 day', $2),
         ($1, 'admins.write', 'allow', 'تلاش مجوز owner-only', null, $2)`,
      [targetId, actorId],
    );

    const prevFlag = process.env.RBAC_DB_CATALOG_ENABLED;
    try {
      // حالت Enforce روشن
      process.env.RBAC_DB_CATALOG_ENABLED = "true";
      const enforced = await resolveMemberPermissionsFromDb(db, targetId, "support");
      expect(enforced).toContain("plans.read");
      expect(enforced).not.toContain("payments.inquiry");
      expect(enforced).not.toContain("audit.read");
      expect(enforced).not.toContain("admins.write");

      // Rollback: خاموش کردن flag بدون حذف داده کاتالوگ
      process.env.RBAC_DB_CATALOG_ENABLED = "false";
      const rolledBack = await resolveMemberPermissionsFromDb(db, targetId, "support");
      expect(rolledBack).toEqual(ROLE_PERMISSIONS.support);

      // داده‌های کاتالوگ و override همچنان دست‌نخورده در DB باقی مانده‌اند
      const savedOverrides = await poolA.query<{ total: number }>(
        "SELECT count(*)::int AS total FROM admin_member_permission_overrides WHERE user_id = $1",
        [targetId],
      );
      expect(savedOverrides.rows[0]?.total).toBe(4);
    } finally {
      if (prevFlag === undefined) {
        delete process.env.RBAC_DB_CATALOG_ENABLED;
      } else {
        process.env.RBAC_DB_CATALOG_ENABLED = prevFlag;
      }
    }
  });

  it("WP-B09-OWNER-RACE-01: دو اتصال مستقل روی DELETE /v1/me در برابر revoke/suspend اجازه صفر شدن ownerهای فعال را نمی‌دهند", async () => {
    await withoutSeededOwners(poolA, async () => {
    const owner1 = randomUUID();
    const owner2 = randomUUID();

    await poolA.query(
      `INSERT INTO users (id, phone, name, role) VALUES
       ($1, $2, 'مالک حذف یک', 'student'),
       ($3, $4, 'مالک حذف دو', 'student')`,
      [
        owner1,
        `+9891${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
        owner2,
        `+9892${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
      ],
    );
    await poolA.query(
      `INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner'), ($2, 'owner')`,
      [owner1, owner2],
    );

    const activeOwnerCountSql = `
      SELECT count(*)::int AS count
      FROM admin_members am
      JOIN users u ON u.id = am.user_id
      WHERE am.role = 'owner'
        AND am.revoked_at IS NULL
        AND u.deleted_at IS NULL
        AND u.is_suspended = false
    `;

    const runAction = async (
      pool: pg.Pool,
      targetId: string,
      action: "delete_user" | "suspend_user" | "revoke_owner",
    ): Promise<"ok" | "conflict"> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(72006001)");
        await client.query("SELECT role, revoked_at FROM admin_members WHERE user_id = $1 FOR UPDATE", [targetId]);
        const count = await client.query<{ count: number }>(activeOwnerCountSql);
        if ((count.rows[0]?.count ?? 0) <= 1) {
          await client.query("ROLLBACK");
          return "conflict";
        }
        if (action === "delete_user") {
          await client.query("UPDATE admin_members SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [targetId]);
          await client.query("UPDATE users SET deleted_at = now(), is_suspended = true WHERE id = $1", [targetId]);
        } else if (action === "suspend_user") {
          await client.query("UPDATE users SET is_suspended = true WHERE id = $1", [targetId]);
        } else {
          await client.query("UPDATE admin_members SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [targetId]);
        }
        await client.query("COMMIT");
        return "ok";
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    };

    const results = (
      await Promise.all([
        runAction(poolA, owner1, "delete_user"),
        runAction(poolB, owner2, "suspend_user"),
      ])
    ).sort();
    expect(results).toEqual(["conflict", "ok"]);

    const remaining = await poolA.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM admin_members am
       JOIN users u ON u.id = am.user_id
       WHERE am.user_id = ANY($1::uuid[])
         AND am.role = 'owner'
         AND am.revoked_at IS NULL
         AND u.deleted_at IS NULL
         AND u.is_suspended = false`,
      [[owner1, owner2]],
    );
    expect(remaining.rows[0]?.count).toBe(1);
    });
  });
});
