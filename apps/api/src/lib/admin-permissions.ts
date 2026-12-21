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
  content: ["content.read", "content.write", "content.publish", "content.archive", "audit.read"],
  moderator: ["users.read", "users.act", "audit.read"],
  analyst: [
    "users.read",
    "payments.read",
    "plans.read",
    "ai.read",
    "audit.read",
    "content.read",
    "ops.read",
  ],
};

export function can(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
