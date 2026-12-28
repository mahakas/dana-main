"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Table, Td, Th } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch, encodeHeaderValue } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber, formatToman } from "@/lib/format";
import { useMessages, useLocale } from "@/lib/locale-context";
import { useHydrated } from "@/lib/use-hydrated";
import type {
  AdminFamilyLink,
  AdminMember,
  AdminOrder,
  AdminPlan,
  AdminRole,
  AdminRoleRequest,
  AdminSetting,
  AdminTeamMember,
  Coupon,
  FeatureFlag,
  Paged,
  Payment,
  PaymentStatus,
  Refund,
  RefundStatus,
  User,
  UserStatus,
  WeeklyDigestRunSummary,
} from "@/lib/types";

export type AdminTab =
  | "overview"
  | "broadcast"
  | "audit"
  | "feedback"
  | "users"
  | "paymentCards"
  | "payments"
  | "flags"
  | "settings"
  | "plans"
  | "refunds"
  | "orders"
  | "coupons"
  | "roleRequests"
  | "family"
  | "team"
  | "support"
  | "ai"
  | "school"
  | "notebook"
  | "konkur"
  | "counsel"
  | "videos"
  | "videoAi";
export type AuthStage = "checking" | "guest" | "member" | "denied" | "error";

export const userStatusTone: Record<UserStatus, BadgeTone> = {
  active: "success",
  suspended: "warning",
  deleted: "danger",
};

export const paymentStatusTone: Record<PaymentStatus, BadgeTone> = {
  created: "neutral",
  redirected: "warning",
  callback_received: "warning",
  verified: "success",
  failed: "danger",
  expired: "danger",
  refunded: "neutral",
};

export const refundStatusTone: Record<RefundStatus, BadgeTone> = {
  requested: "warning",
  approved: "warning",
  sent: "warning",
  done: "success",
  failed: "danger",
  rejected: "neutral",
};

export const ADMIN_ROLES: AdminRole[] = ["owner", "admin", "support", "finance", "content", "moderator", "analyst"];

export const PAYMENT_STATUSES: PaymentStatus[] = [
  "created",
  "redirected",
  "callback_received",
  "verified",
  "failed",
  "expired",
  "refunded",
];

export function LoadMore({
  hasMore,
  loading,
  onClick,
}: {
  hasMore: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  const m = useMessages();
  if (!hasMore) return null;
  return (
    <div className="mt-3 flex justify-center">
      <Button variant="ghost" size="sm" loading={loading} onClick={onClick}>
        {loading ? m.admin.loadingMore : m.admin.loadMore}
      </Button>
    </div>
  );
}

export interface PlanDraft {
  code: string;
  interval: "monthly" | "yearly";
  priceToman: string;
  active: boolean;
  titleFa: string;
  chatPerDay: string;
  quizzesPerDay: string;
  mockExamsPerMonth: string;
  featuresText: string;
}

export function limitNumber(limits: Record<string, unknown>, key: string): string {
  const value = limits[key];
  return typeof value === "number" ? String(value) : "";
}

export function draftFromPlan(plan: AdminPlan): PlanDraft {
  return {
    code: plan.code,
    interval: plan.interval,
    priceToman: String(Math.trunc(plan.priceRial / 10)),
    active: plan.active,
    titleFa: plan.titleFa ?? "",
    chatPerDay: limitNumber(plan.limits, "chatPerDay"),
    quizzesPerDay: limitNumber(plan.limits, "quizzesPerDay"),
    mockExamsPerMonth: limitNumber(plan.limits, "mockExamsPerMonth"),
    featuresText: plan.features.join("\n"),
  };
}

