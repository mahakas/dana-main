import { AdminRoleSchema, RoleSchema, type AdminRole, type Role } from "@dana/shared";
import type { preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { Db } from "../db.js";
import { can, type AdminPermission } from "./admin-permissions.js";
import {
  evaluatePermissionShadow,
  isRbacDbCatalogEnabled,
  isRbacShadowModeEnabled,
  resolveMemberPermissionsFromDb,
} from "./rbac-catalog.js";
import { forbidden, problem, unauthorized } from "./problem.js";

export interface AuthUser {
  id: string;
  role: Role;
}

declare module "fastify" {
  interface FastifyRequest {
    authUser: AuthUser | null;
    adminRole: AdminRole | null;
    adminReason: string | null;
  }
  interface FastifyInstance {
    authenticate: preHandlerHookHandler;
    requireAdmin: (permission?: AdminPermission) => preHandlerHookHandler;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; role?: string; jti?: string; inv?: string };
    user: { sub: string; role?: string; jti?: string; inv?: string; iat?: number; exp?: number };
  }
}

const UuidSchema = z.string().uuid();

/**
 * نوع توکن در هدر JWT (OWASP JWT: Cross-JWT / token type confusion).
 * توکن دسترسی و توکن دانلود فاکتور با یک راز امضا می‌شوند اما نوعشان جداست و
 * هر مسیر فقط نوع خودش را می‌پذیرد تا توکن فاکتور به‌عنوان توکن دسترسی کار نکند.
 */
export const ACCESS_TOKEN_TYP = "at+jwt";
export const INVOICE_DOWNLOAD_TOKEN_TYP = "dana-invoice+jwt";

interface AuthUserRow {
  id: string;
  role: string;
  is_suspended?: boolean | null;
  deleted_at?: string | Date | null;
}

export function currentUser(request: { authUser: AuthUser | null }): AuthUser {
  if (!request.authUser) throw unauthorized();
  return request.authUser;
}

/**
 * احراز هویت با JWT کوتاه‌عمر؛ وضعیت کاربر از DB خوانده می‌شود
 * تا تعلیق/حذف فوراً اثر کند.
 */
export function makeAuthenticate(db: Db): preHandlerHookHandler {
  return async (request) => {
    try {
      await request.jwtVerify({ checkTyp: ACCESS_TOKEN_TYP });
    } catch {
      throw unauthorized();
    }
    const sub = request.user.sub;
    if (!UuidSchema.safeParse(sub).success) throw unauthorized();
    const result = await db.query<AuthUserRow>(
      `SELECT id, role, is_suspended, deleted_at FROM users WHERE id = $1`,
      [sub],
    );
    const row = result.rows[0];
    if (!row || row.is_suspended || row.deleted_at) throw unauthorized();
    const role = RoleSchema.safeParse(row.role);
    request.authUser = { id: row.id, role: role.success ? role.data : "student" };
  };
}

/**
 * هدر X-Admin-Reason را نرمال می‌کند: وب متن غیرلاتین را با encodeURIComponent
 * کد می‌کند (هدر HTTP فقط ISO-8859-1 می‌پذیرد)، پس سرور درصدها را باز می‌کند،
 * نویسه‌های کنترلی را حذف و طول را روی متن خوانا (نه رشته کدشده) می‌سنجد.
 */
export function normalizeAdminReason(header: string | string[] | undefined): string | null {
  const raw = Array.isArray(header) ? header[0] : header;
  if (typeof raw !== "string") return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // کدگذاری نامعتبر یا درصد تنها: متن خام بررسی می‌شود.
  }
  const cleaned = decoded.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return cleaned.length >= 5 ? cleaned.slice(0, 500) : null;
}

/**
 * گارد ادمین: نقش از جدول admin_members در DB خوانده می‌شود، نه از توکن.
 * برای هر نوشتن، هدر X-Admin-Reason اجباری است و در audit ثبت می‌شود.
 */
export function makeRequireAdmin(db: Db): (permission?: AdminPermission) => preHandlerHookHandler {
  return (permission) => async (request) => {
    const user = currentUser(request);
    const result = await db.query<{ role: string }>(
      `SELECT role FROM admin_members WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id],
    );
    const row = result.rows[0];
    if (!row) throw forbidden("شما عضو تیم ادمین نیستید.");
    const parsed = AdminRoleSchema.safeParse(row.role);
    if (!parsed.success) throw forbidden("نقش ادمین نامعتبر است.");
    const enforceCatalog = isRbacDbCatalogEnabled();
    const legacyAllowed = permission ? can(parsed.data, permission) : true;
    let allowed = legacyAllowed;

    if (permission && enforceCatalog) {
      const effective = await resolveMemberPermissionsFromDb(db, user.id, parsed.data);
      allowed = effective.includes(permission);
    } else if (permission && isRbacShadowModeEnabled()) {
      await evaluatePermissionShadow(db, {
        userId: user.id,
        role: parsed.data,
        permission,
        legacyAllowed,
        method: request.method,
        path: request.url,
        onMismatch: (event) => {
          request.log.warn(event, "اختلاف مجوز در حالت Shadow RBAC-01");
        },
      });
    }
    if (!allowed) {
      throw forbidden("نقش ادمین شما برای این عملیات مجوز ندارد.");
    }

    let reason: string | null = null;
    if (request.method !== "GET") {
      reason = normalizeAdminReason(request.headers["x-admin-reason"]);
      if (!reason) {
        throw problem({
          status: 422,
          title: "درخواست نامعتبر",
          detail: "هدر X-Admin-Reason برای این عملیات اجباری است (حداقل ۵ نویسه).",
        });
      }
    }
    request.adminRole = parsed.data;
    request.adminReason = reason;
  };
}
