import type { Db } from "../db.js";
import { conflict } from "./problem.js";

/**
 * قرارداد قفل مشترک B06-01 برای سریال‌سازی تمام تغییرات روی عضویت/وضعیت آخرین owner فعال.
 * شناسه قفل نباید بدون بررسی کامل تمام مسیرهای مرتبط تغییر کند.
 */
export const ADMIN_OWNER_ADVISORY_LOCK_ID = 72006001;

export interface LockedAdminMember {
  role: string;
  revoked_at: string | Date | null;
}

/**
 * اجرای یک عملیات داخل تراکنش PostgreSQL (با fallback برای mockهایی که `db.transaction` ندارند).
 */
export function runInOwnerTx<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction ? db.transaction(work) : work(db);
}

/**
 * دریافت قفل advisory تراکنشی مشترک پیش از خواندن و شمارش آخرین owner فعال.
 */
export async function lockAdminOwnerState(tx: Db): Promise<void> {
  await tx.query(`SELECT pg_advisory_xact_lock(${ADMIN_OWNER_ADVISORY_LOCK_ID})`);
}

/**
 * قفل ردیف عضویت ادمین کاربر در همان تراکنش.
 */
export async function lockAdminMember(tx: Db, userId: string): Promise<LockedAdminMember | undefined> {
  const result = await tx.query<LockedAdminMember>(
    `SELECT role, revoked_at FROM admin_members WHERE user_id = $1 FOR UPDATE`,
    [userId],
  );
  return result.rows[0];
}

/**
 * شمارش ownerهای فعال سیستم پس از گرفتن قفل 72006001.
 * فقط کاربرانی که لغو نشده‌اند، حذف نشده‌اند و تعلیق نیستند فعال محسوب می‌شوند.
 */
export async function countActiveOwners(tx: Db): Promise<number> {
  const result = await tx.query<{ count?: number | string; total?: number | string }>(
    `SELECT count(*)::int AS count
     FROM admin_members am
     JOIN users u ON u.id = am.user_id
     WHERE am.role = 'owner'
       AND am.revoked_at IS NULL
       AND u.deleted_at IS NULL
       AND u.is_suspended = false`,
  );
  return Number(result.rows[0]?.count ?? result.rows[0]?.total ?? 0);
}

/**
 * تضمین این‌که عملیات در حال اجرا تعداد ownerهای فعال را به صفر نمی‌رساند.
 * باید فقط داخل تراکنش و پس از فراخوانی lockAdminOwnerState استفاده شود.
 */
export async function assertNotLastActiveOwner(
  tx: Db,
  userId: string,
  conflictMessage: string,
): Promise<LockedAdminMember | undefined> {
  const member = await lockAdminMember(tx, userId);
  if (member?.role === "owner" && !member.revoked_at) {
    const activeOwners = await countActiveOwners(tx);
    if (activeOwners <= 1) {
      throw conflict(conflictMessage);
    }
  }
  return member;
}
