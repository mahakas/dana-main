import type { AdminRole } from "@dana/shared";

/**
 * مجوزهای ادمین بر اساس ماتریس نقش‌ها در سند ۲۰.
 * هیچ endpoint ادمینی بدون guard مجوز نیست (OWASP: رد پیش‌فرض).
 * مدیریت تیم (admins.*) فقط owner است؛ نقش admin هرگز عضو یا نقش تازه نمی‌سازد.
 */
export const ADMIN_PERMISSIONS = [
  "users.read",
  "users.act",
  "users.role",
  "payments.read",
  "payments.inquiry",
  "payments.verify",
  "payments.refund",
  "payments.refund.approve",
  "plans.read",
  "plans.write",
  "ai.read",
  "ai.write",
  "coupons.read",
  "coupons.write",
  "flags.read",
  "flags.write",
  "settings.read",
  "settings.write",
  "materials.backfill",
  "admins.read",
  "admins.write",
  "audit.read",
  "content.read",
  "content.write",
  "content.publish",
  "content.archive",
  "ops.read",
  "support.read",
  "support.write",
  "school.read",
  "school.write",
  "school.publish",
  "school.archive",
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

/** همه مجوزها جز مدیریت تیم؛ owner مجموعه کامل را دارد. */
const ALL: readonly AdminPermission[] = ADMIN_PERMISSIONS.filter(
  (permission) => permission !== "admins.read" && permission !== "admins.write",
);

export const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[]> = {
  owner: ADMIN_PERMISSIONS,
  admin: ALL,
  support: ["users.read", "users.act", "payments.read", "payments.inquiry", "support.read", "support.write"],
  finance: [
    "payments.read",
    "payments.inquiry",
    "payments.verify",
    "payments.refund",
    "plans.read",
    "coupons.read",
    "coupons.write",
    "audit.read",
  ],
  content: [
    "content.read",
    "content.write",
    "content.publish",
    "content.archive",
    "audit.read",
    "school.read",
    "school.write",
    "school.publish",
    "school.archive",
  ],
  moderator: ["users.read", "users.act", "audit.read"],
  analyst: [
    "users.read",
    "payments.read",
    "plans.read",
    "ai.read",
    "audit.read",
    "content.read",
    "ops.read",
    "school.read",
  ],
};

export function can(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export type PermissionDomain =
  | "users"
  | "payments"
  | "plans"
  | "coupons"
  | "ai"
  | "content"
  | "system"
  | "team"
  | "audit"
  | "ops"
  | "support"
  | "school";

export type PermissionRiskLevel = "low" | "medium" | "high" | "critical";

export interface PermissionCatalogEntry {
  key: AdminPermission;
  domain: PermissionDomain;
  riskLevel: PermissionRiskLevel;
  titleFa: string;
  isOwnerOnly: boolean;
}

export const OWNER_ONLY_PERMISSIONS: ReadonlySet<AdminPermission> = new Set<AdminPermission>([
  "admins.read",
  "admins.write",
]);

export const ADMIN_PERMISSION_CATALOG: readonly PermissionCatalogEntry[] = [
  { key: "users.read", domain: "users", riskLevel: "low", titleFa: "مشاهده کاربران", isOwnerOnly: false },
  { key: "users.act", domain: "users", riskLevel: "high", titleFa: "عملیات روی کاربران", isOwnerOnly: false },
  { key: "users.role", domain: "users", riskLevel: "critical", titleFa: "مدیریت نقش کاربران", isOwnerOnly: false },
  { key: "payments.read", domain: "payments", riskLevel: "low", titleFa: "مشاهده پرداخت‌ها و سفارش‌ها", isOwnerOnly: false },
  { key: "payments.inquiry", domain: "payments", riskLevel: "medium", titleFa: "استعلام پرداخت از درگاه", isOwnerOnly: false },
  { key: "payments.verify", domain: "payments", riskLevel: "critical", titleFa: "تأیید دستی و آشتی مالی", isOwnerOnly: false },
  { key: "payments.refund", domain: "payments", riskLevel: "high", titleFa: "ثبت درخواست بازپرداخت", isOwnerOnly: false },
  { key: "payments.refund.approve", domain: "payments", riskLevel: "critical", titleFa: "تأیید/رد بازپرداخت", isOwnerOnly: false },
  { key: "plans.read", domain: "plans", riskLevel: "low", titleFa: "مشاهده پلن‌ها", isOwnerOnly: false },
  { key: "plans.write", domain: "plans", riskLevel: "high", titleFa: "ویرایش پلن‌ها", isOwnerOnly: false },
  { key: "ai.read", domain: "ai", riskLevel: "medium", titleFa: "مشاهده وضعیت AI", isOwnerOnly: false },
  { key: "ai.write", domain: "ai", riskLevel: "critical", titleFa: "مدیریت درگاه و کلیدهای AI", isOwnerOnly: false },
  { key: "coupons.read", domain: "coupons", riskLevel: "low", titleFa: "مشاهده کوپن‌ها", isOwnerOnly: false },
  { key: "coupons.write", domain: "coupons", riskLevel: "high", titleFa: "ایجاد/ویرایش کوپن‌ها", isOwnerOnly: false },
  { key: "flags.read", domain: "system", riskLevel: "low", titleFa: "مشاهده Feature Flagها", isOwnerOnly: false },
  { key: "flags.write", domain: "system", riskLevel: "high", titleFa: "تغییر Feature Flagها", isOwnerOnly: false },
  { key: "settings.read", domain: "system", riskLevel: "medium", titleFa: "مشاهده تنظیمات زمان اجرا", isOwnerOnly: false },
  { key: "settings.write", domain: "system", riskLevel: "critical", titleFa: "ویرایش تنظیمات و broadcast", isOwnerOnly: false },
  { key: "materials.backfill", domain: "ai", riskLevel: "high", titleFa: "بازسازی embedding و chunking", isOwnerOnly: false },
  { key: "admins.read", domain: "team", riskLevel: "medium", titleFa: "مشاهده تیم ادمین", isOwnerOnly: true },
  { key: "admins.write", domain: "team", riskLevel: "critical", titleFa: "مدیریت تیم ادمین", isOwnerOnly: true },
  { key: "audit.read", domain: "audit", riskLevel: "medium", titleFa: "مشاهده لاگ ممیزی", isOwnerOnly: false },
  { key: "content.read", domain: "content", riskLevel: "low", titleFa: "مشاهده محتوا و آزمون‌ها", isOwnerOnly: false },
  { key: "content.write", domain: "content", riskLevel: "medium", titleFa: "ویرایش و ورود محتوا", isOwnerOnly: false },
  { key: "content.publish", domain: "content", riskLevel: "high", titleFa: "انتشار محتوا", isOwnerOnly: false },
  { key: "content.archive", domain: "content", riskLevel: "high", titleFa: "بایگانی و بازیابی محتوا", isOwnerOnly: false },
  { key: "ops.read", domain: "ops", riskLevel: "low", titleFa: "مشاهده سلامت سیستم", isOwnerOnly: false },
  { key: "support.read", domain: "support", riskLevel: "low", titleFa: "مشاهده درخواست‌های پشتیبانی", isOwnerOnly: false },
  { key: "support.write", domain: "support", riskLevel: "medium", titleFa: "پاسخ و تغییر وضعیت پشتیبانی", isOwnerOnly: false },
  { key: "school.read", domain: "school", riskLevel: "low", titleFa: "مشاهده کتابخانه مدرسه", isOwnerOnly: false },
  { key: "school.write", domain: "school", riskLevel: "medium", titleFa: "مدیریت کتابخانه مدرسه", isOwnerOnly: false },
  { key: "school.publish", domain: "school", riskLevel: "high", titleFa: "انتشار منابع مدرسه", isOwnerOnly: false },
  { key: "school.archive", domain: "school", riskLevel: "high", titleFa: "بایگانی منابع مدرسه", isOwnerOnly: false },
];

export interface PermissionOverride {
  permissionKey: AdminPermission;
  effect: "allow" | "deny";
  expiresAt?: string | Date | null;
}

export interface EffectivePermissionsOptions {
  /** در فاز ۱ پیش‌فرض false است تا رفتار فعلی مجوزها بدون تغییر بماند. */
  dbCatalogEnabled?: boolean;
  /** مجوزهای فعال نقش در دیتابیس (فقط وقتی dbCatalogEnabled=true استفاده می‌شود). */
  rolePermissions?: readonly AdminPermission[];
  /** overrideهای عضو در دیتابیس (allow/deny با تاریخ انقضا). */
  overrides?: readonly PermissionOverride[];
  /** زمان مرجع برای ارزیابی انقضا (قابل تزریق در تست). */
  now?: Date;
}

/**
 * محاسبه مجوزهای مؤثر (خالص و قابل تست).
 * قواعد امنیتی:
 * - owner همیشه Super Admin غیرقابل‌محدود است (حتی در صورت وجود deny).
 * - مجوزهای isOwnerOnly هرگز از طریق نقش یا override به نقش غیر-owner داده نمی‌شوند.
 * - در تداخل allow و deny برای یک مجوز، deny اولویت دارد.
 * - تا زمانی که dbCatalogEnabled=true نباشد، دقیقاً ROLE_PERMISSIONS فعلی برمی‌گردد.
 */
export function resolveEffectivePermissions(
  role: AdminRole,
  options: EffectivePermissionsOptions = {},
): readonly AdminPermission[] {
  if (role === "owner") {
    return ADMIN_PERMISSIONS;
  }
  if (!options.dbCatalogEnabled) {
    return ROLE_PERMISSIONS[role];
  }

  const nowMs = (options.now ?? new Date()).getTime();
  const base = options.rolePermissions ?? ROLE_PERMISSIONS[role];
  const allowed = new Set<AdminPermission>();
  const denied = new Set<AdminPermission>();

  for (const perm of base) {
    if (!OWNER_ONLY_PERMISSIONS.has(perm)) {
      allowed.add(perm);
    }
  }

  for (const override of options.overrides ?? []) {
    if (OWNER_ONLY_PERMISSIONS.has(override.permissionKey)) {
      continue;
    }
    if (override.expiresAt) {
      const expiresMs =
        override.expiresAt instanceof Date
          ? override.expiresAt.getTime()
          : new Date(override.expiresAt).getTime();
      if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
        continue;
      }
    }
    if (override.effect === "deny") {
      denied.add(override.permissionKey);
    } else if (override.effect === "allow") {
      allowed.add(override.permissionKey);
    }
  }

  for (const perm of denied) {
    allowed.delete(perm);
  }

  return ADMIN_PERMISSIONS.filter((perm) => allowed.has(perm));
}
