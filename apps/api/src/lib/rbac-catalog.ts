import type { AdminRole } from "@dana/shared";
import type { Db } from "../db.js";
import {
  ADMIN_PERMISSIONS,
  type AdminPermission,
  type PermissionOverride,
  resolveEffectivePermissions,
} from "./admin-permissions.js";

const KNOWN_PERMISSIONS: ReadonlySet<string> = new Set<string>(ADMIN_PERMISSIONS);

export interface ShadowMismatchEvent {
  event: "rbac.shadow.mismatch";
  userId: string;
  role: AdminRole;
  permission: AdminPermission;
  legacyAllowed: boolean;
  catalogAllowed: boolean;
  method?: string;
  path?: string;
}

export interface ShadowEvaluatorOptions {
  userId: string;
  role: AdminRole;
  permission: AdminPermission;
  legacyAllowed: boolean;
  method?: string;
  path?: string;
  onMismatch?: (event: ShadowMismatchEvent) => void;
  now?: Date;
}

export function isRbacShadowModeEnabled(): boolean {
  return process.env.RBAC_SHADOW_MODE === "true";
}

/**
 * سوئیچ فاز ۴ (RBAC-01 Enforce).
 * پیش‌فرض false است تا رفتار فعلی مجوزها بدون تغییر بماند و Rollback آنی باشد.
 */
export function isRbacDbCatalogEnabled(): boolean {
  return process.env.RBAC_DB_CATALOG_ENABLED === "true";
}

/**
 * محاسبه مجوزهای مؤثر عضو از دیتابیس برای حالت Enforce (فاز ۴).
 * - owner همیشه غیرقابل‌محدود است.
 * - اگر flag خاموش باشد، دقیقاً ROLE_PERMISSIONS فعلی برمی‌گردد (Rollback آنی).
 * - در صورت خطای DB در حالت Enforce، خطا پرتاب می‌شود (fail-closed).
 */
export async function resolveMemberPermissionsFromDb(
  db: Db,
  userId: string,
  role: AdminRole,
  now?: Date,
): Promise<readonly AdminPermission[]> {
  if (role === "owner") {
    return ADMIN_PERMISSIONS;
  }
  if (!isRbacDbCatalogEnabled()) {
    return resolveEffectivePermissions(role, { dbCatalogEnabled: false });
  }
  const { rolePermissions, overrides } = await loadMemberCatalogState(db, userId, role);
  return resolveEffectivePermissions(role, {
    dbCatalogEnabled: true,
    rolePermissions,
    overrides,
    now,
  });
}

function asAdminPermission(key: string): AdminPermission | null {
  return KNOWN_PERMISSIONS.has(key) ? (key as AdminPermission) : null;
}

/**
 * خواندن مجوزهای فعال نقش و overrideهای کاربر از جداول افزایشی کاتالوگ RBAC.
 */
export async function loadMemberCatalogState(
  db: Db,
  userId: string,
  role: AdminRole,
): Promise<{
  rolePermissions: AdminPermission[];
  overrides: PermissionOverride[];
}> {
  const [roleResult, overrideResult] = await Promise.all([
    db.query<{ permission_key: string }>(
      `SELECT permission_key FROM admin_role_permissions WHERE role = $1::admin_role AND enabled = true`,
      [role],
    ),
    db.query<{ permission_key: string; effect: string; expires_at: string | Date | null }>(
      `SELECT permission_key, effect, expires_at FROM admin_member_permission_overrides WHERE user_id = $1`,
      [userId],
    ),
  ]);

  const rolePermissions: AdminPermission[] = [];
  for (const row of roleResult.rows) {
    const key = asAdminPermission(row.permission_key);
    if (key) rolePermissions.push(key);
  }

  const overrides: PermissionOverride[] = [];
  for (const row of overrideResult.rows) {
    const key = asAdminPermission(row.permission_key);
    if (!key) continue;
    if (row.effect !== "allow" && row.effect !== "deny") continue;
    overrides.push({
      permissionKey: key,
      effect: row.effect,
      expiresAt: row.expires_at,
    });
  }

  return { rolePermissions, overrides };
}

/**
 * ارزیابی حالت Shadow / Report-Only (فاز ۲ RBAC-01).
 * هیچ تصمیمی را مسدود یا باز نمی‌کند؛ فقط اختلاف بین مدل فعلی و کاتالوگ DB را گزارش می‌دهد.
 * در صورت خطای DB، خطا را مهار می‌کند تا به درخواست واقعی آسیبی نرسد.
 */
export async function evaluatePermissionShadow(
  db: Db,
  options: ShadowEvaluatorOptions,
): Promise<ShadowMismatchEvent | null> {
  // owner همیشه غیرقابل‌محدود است؛ نیازی به کوئری اضافی نیست.
  if (options.role === "owner") {
    return null;
  }

  try {
    const { rolePermissions, overrides } = await loadMemberCatalogState(db, options.userId, options.role);
    const effective = resolveEffectivePermissions(options.role, {
      dbCatalogEnabled: true,
      rolePermissions,
      overrides,
      now: options.now,
    });
    const catalogAllowed = effective.includes(options.permission);

    if (catalogAllowed !== options.legacyAllowed) {
      const event: ShadowMismatchEvent = {
        event: "rbac.shadow.mismatch",
        userId: options.userId,
        role: options.role,
        permission: options.permission,
        legacyAllowed: options.legacyAllowed,
        catalogAllowed,
        method: options.method,
        path: options.path,
      };
      options.onMismatch?.(event);
      return event;
    }
    return null;
  } catch {
    // خطای زیرساختی حالت Shadow نباید هیچ‌گاه درخواست واقعی ادمین را مختل کند.
    return null;
  }
}
