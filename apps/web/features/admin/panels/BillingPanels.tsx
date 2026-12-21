"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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
import { ADMIN_ROLES, PAYMENT_STATUSES, LoadMore, draftFromPlan, limitNumber, paymentStatusTone, refundStatusTone, userStatusTone } from "./shared";
import type { PlanDraft } from "./shared";

export function PaymentsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<Payment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<PaymentStatus | "">("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<Payment | null>(null);
  const [refundToman, setRefundToman] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundSaving, setRefundSaving] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [payAction, setPayAction] = useState<{ payment: Payment; kind: "inquiry" | "manual" } | null>(null);
  const [payActionReason, setPayActionReason] = useState("");
  const [payActionBusy, setPayActionBusy] = useState(false);
  const [payActionError, setPayActionError] = useState<string | null>(null);
  const [reconcileReason, setReconcileReason] = useState("");
  const [reconcileBusy, setReconcileBusy] = useState(false);

  function openRefund(payment: Payment) {
    setRefundTarget(payment);
    setRefundToman(String(Math.trunc(payment.amountRial / 10)));
    setRefundReason("");
    setRefundError(null);
  }

  async function submitRefund() {
    if (!refundTarget) return;
    const toman = Number(refundToman.replace(/[^\d]/g, ""));
    const amountRial = Math.round(toman * 10);
    if (!Number.isFinite(amountRial) || amountRial < 1 || amountRial > refundTarget.amountRial) {
      setRefundError(m.admin.refundError);
      return;
    }
    if (refundReason.trim().length < 5) {
      setRefundError(m.admin.reasonRequired);
      return;
    }
    setRefundSaving(true);
    setRefundError(null);
    try {
      await apiFetch<Refund>("/admin/refunds", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(refundReason.trim()) },
        body: { paymentId: refundTarget.id, amountRial, reason: refundReason.trim() },
      });
      setRefundTarget(null);
      setRefundReason("");
      toast(m.admin.refundCreated, "success");
    } catch (refundFailure) {
      setRefundError(errorMessage(refundFailure, m.admin.refundError));
    } finally {
      setRefundSaving(false);
    }
  }

  function openPayAction(payment: Payment, kind: "inquiry" | "manual") {
    setPayAction({ payment, kind });
    setPayActionReason("");
    setPayActionError(null);
  }

  async function submitPayAction() {
    if (!payAction) return;
    if (payActionReason.trim().length < 5) {
      setPayActionError(m.admin.reasonRequired);
      return;
    }
    setPayActionBusy(true);
    setPayActionError(null);
    try {
      await apiFetch(
        `/admin/payments/${payAction.payment.id}/${payAction.kind === "inquiry" ? "inquiry" : "manual-verify"}`,
        {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(payActionReason.trim()) },
        },
      );
      setPayAction(null);
      toast(m.admin.paymentActionDone, "success");
      await load(true);
    } catch (actionFailure) {
      setPayActionError(errorMessage(actionFailure, m.admin.paymentActionError));
    } finally {
      setPayActionBusy(false);
    }
  }

  async function submitReconcile() {
    if (reconcileReason.trim().length < 5) {
      setPayActionError(m.admin.reasonRequired);
      return;
    }
    setReconcileBusy(true);
    setPayActionError(null);
    try {
      await apiFetch("/admin/payments/reconcile", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reconcileReason.trim()) },
      });
      setReconcileReason("");
      toast(m.admin.paymentActionDone, "success");
      await load(true);
    } catch (reconcileFailure) {
      setPayActionError(errorMessage(reconcileFailure, m.admin.paymentActionError));
    } finally {
      setReconcileBusy(false);
    }
  }

  async function load(reset: boolean) {
    if (reset) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams({ limit: "20" });
      if (status) params.set("status", status);
      if (!reset && cursor) params.set("cursor", cursor);
      const page = await apiFetch<Paged<Payment>>(
        `/admin/payments?${params.toString()}`,
      );
      setItems((current) => (reset ? page.items : [...current, ...page.items]));
      setCursor(page.nextCursor);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.errorPayments));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    void load(true);
    // با تغییر فیلتر وضعیت دوباره لود می‌شود
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="payment-status" className="text-xs text-text-muted">
          {m.admin.paymentStatus}
        </label>
        <select
          id="payment-status"
          value={status}
          onChange={(event) =>
            setStatus(event.target.value as PaymentStatus | "")
          }
          className="h-9 rounded-md border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-none"
        >
          <option value="">{m.admin.filterAll}</option>
          {PAYMENT_STATUSES.map((item) => (
            <option key={item} value={item}>
              {m.labels.paymentStatus[item]}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Input
          label={m.admin.paymentActionReason}
          value={reconcileReason}
          onChange={(event) => setReconcileReason(event.target.value)}
          maxLength={500}
        />
        <Button size="sm" variant="secondary" loading={reconcileBusy} onClick={() => void submitReconcile()}>
          {m.admin.paymentReconcile}
        </Button>
      </div>
      {payActionError ? (
        <Alert tone="error" className="mt-3">
          {payActionError}
        </Alert>
      ) : null}

      <div className="mt-3">
        {loading ? (
          <Card>
            <SkeletonRows rows={5} />
          </Card>
        ) : error ? (
          <Alert
            tone="error"
            action={
              <Button size="sm" variant="ghost" onClick={() => void load(true)}>
                {m.common.retry}
              </Button>
            }
          >
            {error}
          </Alert>
        ) : items.length === 0 ? (
          <EmptyState icon="wallet" title={status ? m.admin.emptyFiltered : m.admin.emptyPayments} />
        ) : (
          <>
            <Table caption={m.admin.paymentsTitle}>
              <thead>
                <tr>
                  <Th>{m.admin.amountCol}</Th>
                  <Th>{m.admin.gatewayCol}</Th>
                  <Th>{m.admin.paymentStatus}</Th>
                  <Th>{m.admin.refCol}</Th>
                  <Th>{m.admin.dateCol}</Th>
                  <Th>{m.admin.actions}</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((payment) => (
                  <tr key={payment.id}>
                    <Td className="tabular-nums">
                      <span className="block">{formatToman(payment.amountRial, locale, m.common.toman)}</span>
                      {payment.phone ? (
                        <span dir="ltr" className="mt-0.5 block text-[10px] text-text-muted">
                          {payment.phone}
                        </span>
                      ) : null}
                    </Td>
                    <Td className="text-xs">
                      {m.labels.gateway[payment.gateway] ?? payment.gateway}
                    </Td>
                    <Td>
                      <Badge tone={paymentStatusTone[payment.status]}>
                        {m.labels.paymentStatus[payment.status]}
                      </Badge>
                    </Td>
                    <Td>
                      <bdi dir="ltr" className="font-mono text-[11px]">
                        {payment.refId ?? "—"}
                      </bdi>
                    </Td>
                    <Td className="text-xs text-text-muted">
                      {formatDate(payment.createdAt, locale)}
                    </Td>
                    <Td>
                      {payment.status === "verified" ? (
                        <Button size="sm" variant="ghost" onClick={() => openRefund(payment)}>
                          {m.admin.refundRequest}
                        </Button>
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          <Button size="sm" variant="ghost" onClick={() => openPayAction(payment, "inquiry")}>
                            {m.admin.paymentInquiry}
                          </Button>
                          {!["failed", "expired", "refunded"].includes(payment.status) ? (
                            <Button size="sm" variant="ghost" onClick={() => openPayAction(payment, "manual")}>
                              {m.admin.paymentManualVerify}
                            </Button>
                          ) : null}
                        </span>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>

            {refundTarget ? (
              <Card className="mt-4 max-w-xl">
                <CardTitle className="text-sm" as="h3">
                  {m.admin.refundRequest} — {formatToman(refundTarget.amountRial, locale, m.common.toman)}
                </CardTitle>
                <CardDescription>{m.admin.refundPartialHint}</CardDescription>
                <div className="mt-4 flex flex-col gap-3">
                  <Input
                    label={m.admin.refundAmountToman}
                    value={refundToman}
                    onChange={(event) => setRefundToman(event.target.value)}
                    inputMode="numeric"
                    dir="ltr"
                  />
                  <Input
                    label={m.admin.refundReason}
                    value={refundReason}
                    onChange={(event) => setRefundReason(event.target.value)}
                    placeholder={m.admin.flagReasonPlaceholder}
                    maxLength={500}
                  />
                  {refundError ? <Alert tone="error">{refundError}</Alert> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button loading={refundSaving} onClick={() => void submitRefund()}>
                      {m.admin.refundSubmit}
                    </Button>
                    <Button variant="ghost" onClick={() => setRefundTarget(null)}>
                      {m.admin.refundCancel}
                    </Button>
                  </div>
                </div>
              </Card>
            ) : null}
            {payAction ? (
              <Card className="mt-4 max-w-xl">
                <CardTitle className="text-sm" as="h3">
                  {payAction.kind === "inquiry" ? m.admin.paymentInquiry : m.admin.paymentManualVerify} —{" "}
                  {formatToman(payAction.payment.amountRial, locale, m.common.toman)}
                </CardTitle>
                <div className="mt-4 flex flex-col gap-3">
                  <Input
                    label={m.admin.paymentActionReason}
                    value={payActionReason}
                    onChange={(event) => setPayActionReason(event.target.value)}
                    maxLength={500}
                  />
                  {payActionError ? <Alert tone="error">{payActionError}</Alert> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button loading={payActionBusy} onClick={() => void submitPayAction()}>
                      {m.admin.paymentActionSubmit}
                    </Button>
                    <Button variant="ghost" onClick={() => setPayAction(null)}>
                      {m.admin.refundCancel}
                    </Button>
                  </div>
                </div>
              </Card>
            ) : null}
            <LoadMore
              hasMore={Boolean(cursor)}
              loading={loadingMore}
              onClick={() => void load(false)}
            />
          </>
        )}
      </div>
    </div>
  );
}


export function OrdersPanel() {
  const m = useMessages();
  const locale = useLocale();
  const [items, setItems] = useState<AdminOrder[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(reset: boolean) {
    if (reset) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams({ limit: "20" });
      if (status) params.set("status", status);
      if (!reset && cursor) params.set("cursor", cursor);
      const page = await apiFetch<Paged<AdminOrder>>(`/admin/orders?${params.toString()}`);
      setItems((current) => (reset ? page.items : [...current, ...page.items]));
      setCursor(page.nextCursor);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.ordersError));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    void load(true);
    // با تغییر وضعیت دوباره لود می‌شود
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const ORDER_STATUSES = ["created", "pending", "paid", "fulfilled", "failed", "refunded", "expired"] as const;

  const orderTone: Record<string, BadgeTone> = {
    created: "neutral",
    pending: "warning",
    paid: "warning",
    fulfilled: "success",
    failed: "danger",
    refunded: "neutral",
    expired: "danger",
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="order-status" className="text-xs text-text-muted">
          {m.admin.statusCol}
        </label>
        <select
          id="order-status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="h-9 rounded-[10px] border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-none"
        >
          <option value="">{m.admin.filterAll}</option>
          {ORDER_STATUSES.map((item) => (
            <option key={item} value={item}>
              {m.labels.orderStatus[item]}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-3">
        {loading ? (
          <Card>
            <SkeletonRows rows={5} />
          </Card>
        ) : error ? (
          <Alert
            tone="error"
            action={
              <Button size="sm" variant="ghost" onClick={() => void load(true)}>
                {m.common.retry}
              </Button>
            }
          >
            {error}
          </Alert>
        ) : items.length === 0 ? (
          <EmptyState icon="wallet" title={status ? m.admin.emptyFiltered : m.admin.ordersEmpty} />
        ) : (
          <>
            <Table caption={m.admin.ordersTitle}>
              <thead>
                <tr>
                  <Th>{m.admin.dateCol}</Th>
                  <Th>{m.admin.phoneCol}</Th>
                  <Th>{m.admin.kindCol}</Th>
                  <Th>{m.admin.amountCol}</Th>
                  <Th>{m.admin.paymentStatus}</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((order) => (
                  <tr key={order.id}>
                    <Td className="text-xs text-text-muted">{formatDate(order.createdAt, locale)}</Td>
                    <Td className="text-xs">
                      <bdi dir="ltr">{order.phone ?? "—"}</bdi>
                    </Td>
                    <Td className="text-xs">
                      {(m.labels.orderKind as Record<string, string>)[order.kind] ?? order.kind}
                    </Td>
                    <Td className="tabular-nums">{formatToman(order.totalRial, locale, m.common.toman)}</Td>
                    <Td>
                      <Badge tone={orderTone[order.status] ?? "neutral"}>
                        {m.labels.orderStatus[order.status] ?? order.status}
                      </Badge>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <LoadMore hasMore={Boolean(cursor)} loading={loadingMore} onClick={() => void load(false)} />
          </>
        )}
      </div>
    </div>
  );
}


export function CouponsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<Coupon[]>("/admin/coupons");
      setItems(result);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.couponError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createCoupon() {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    const pct = Number(percent);
    if (!code.trim() || !Number.isInteger(pct) || pct < 1 || pct > 100) {
      setError(m.admin.couponError);
      return;
    }
    const max = maxUses.trim() ? Number(maxUses) : null;
    if (max !== null && (!Number.isInteger(max) || max < 1)) {
      setError(m.admin.couponError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch<Coupon>("/admin/coupons", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: {
          code: code.trim(),
          percent: pct,
          ...(max !== null ? { maxUses: max } : {}),
        },
      });
      setCode("");
      setPercent("");
      setMaxUses("");
      setReason("");
      toast(m.admin.couponSaved, "success");
      await load();
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.couponError));
    } finally {
      setSaving(false);
    }
  }

  async function toggleCoupon(coupon: Coupon) {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setError(null);
    try {
      await apiFetch<Coupon>(`/admin/coupons/${coupon.id}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: { active: !coupon.active },
      });
      setReason("");
      setConfirmId(null);
      toast(m.admin.couponSaved, "success");
      await load();
    } catch (toggleError) {
      setError(errorMessage(toggleError, m.admin.couponError));
    }
  }

  return (
    <div>
      <Card className="max-w-xl">
        <CardTitle className="text-sm" as="h3">
          {m.admin.couponsTitle}
        </CardTitle>
        <CardDescription>{m.admin.couponsHint}</CardDescription>
        <div className="mt-4 flex flex-col gap-3">
          <Input label={m.admin.couponCode} value={code} onChange={(event) => setCode(event.target.value)} dir="ltr" />
          <Input
            label={m.admin.couponPercent}
            value={percent}
            onChange={(event) => setPercent(event.target.value)}
            inputMode="numeric"
          />
          <Input
            label={m.admin.couponMaxUses}
            value={maxUses}
            onChange={(event) => setMaxUses(event.target.value)}
            inputMode="numeric"
          />
          <Input
            label={m.admin.settingsReason}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
          />
          <div>
            <Button loading={saving} onClick={() => void createCoupon()}>
              {m.admin.couponCreate}
            </Button>
          </div>
        </div>
      </Card>

      <div className="mt-4">
        {loading ? (
          <Card>
            <SkeletonRows rows={3} />
          </Card>
        ) : error ? (
          <Alert tone="error">{error}</Alert>
        ) : items.length === 0 ? (
          <EmptyState icon="wallet" title={m.admin.couponsTitle} />
        ) : (
          <Table caption={m.admin.couponsTitle}>
            <thead>
              <tr>
                <Th>{m.admin.couponCode}</Th>
                <Th>{m.admin.couponPercent}</Th>
                <Th>{m.admin.couponUses}</Th>
                <Th>{m.admin.dateCol}</Th>
                <Th>{m.admin.actions}</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((coupon) => (
                <tr key={coupon.id}>
                  <Td>
                    <bdi dir="ltr" className="font-mono text-xs">
                      {coupon.code}
                    </bdi>
                  </Td>
                  <Td className="tabular-nums">{formatNumber(coupon.percent ?? 0, locale)}٪</Td>
                  <Td className="tabular-nums">
                    {formatNumber(coupon.used, locale)}
                    {coupon.maxUses ? ` / ${formatNumber(coupon.maxUses, locale)}` : ""}
                  </Td>
                  <Td className="text-xs text-text-muted">
                    {coupon.expiresAt ? formatDate(coupon.expiresAt, locale) : "—"}
                  </Td>
                  <Td>
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          coupon.expiresAt && new Date(coupon.expiresAt) < new Date()
                            ? "warning"
                            : coupon.active
                              ? "success"
                              : "danger"
                        }
                      >
                        {coupon.expiresAt && new Date(coupon.expiresAt) < new Date()
                          ? m.labels.paymentStatus.expired
                          : coupon.active
                            ? m.admin.planActive
                            : m.admin.planInactive}
                      </Badge>
                      {confirmId === coupon.id ? (
                        <>
                          <Button size="sm" variant="danger" onClick={() => void toggleCoupon(coupon)}>
                            {m.common.confirm}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                            {m.common.cancel}
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => setConfirmId(coupon.id)}>
                          {m.admin.couponToggle}
                        </Button>
                      )}
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </div>
  );
}


export function RefundsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<Refund[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<RefundStatus | "">("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  async function load(reset: boolean) {
    if (reset) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams({ limit: "20" });
      if (status) params.set("status", status);
      if (!reset && cursor) params.set("cursor", cursor);
      const page = await apiFetch<Paged<Refund>>(`/admin/refunds?${params.toString()}`);
      setItems((current) => (reset ? page.items : [...current, ...page.items]));
      setCursor(page.nextCursor);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.refundsError));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    void load(true);
    // با تغییر وضعیت دوباره لود می‌شود
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  async function approve(refund: Refund) {
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setApprovingId(refund.id);
    setError(null);
    try {
      await apiFetch<Refund>(`/admin/refunds/${refund.id}/approve`, {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
      });
      setReason("");
      setConfirmId(null);
      toast(m.admin.refundApprovedDone, "success");
      await load(true);
    } catch (approveError) {
      setError(errorMessage(approveError, m.admin.refundError));
    } finally {
      setApprovingId(null);
    }
  }

  if (loading) {
    return (
      <Card>
        <SkeletonRows rows={3} />
      </Card>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="refund-status" className="text-xs text-text-muted">
          {m.admin.paymentStatus}
        </label>
        <select
          id="refund-status"
          value={status}
          onChange={(event) => setStatus(event.target.value as RefundStatus | "")}
          className="h-9 rounded-[10px] border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-none"
        >
          <option value="">{m.admin.filterAll}</option>
          {(["requested", "approved", "sent", "done", "failed", "rejected"] as RefundStatus[]).map((item) => (
            <option key={item} value={item}>
              {m.labels.refundStatus[item]}
            </option>
          ))}
        </select>
      </div>
      <p className="mt-3 max-w-xl text-xs leading-6 text-text-muted">{m.admin.refundFourEyesHint}</p>
      <div className="mt-3 max-w-xl">
        <Input
          label={m.admin.settingsReason}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={m.admin.flagReasonPlaceholder}
          maxLength={500}
        />
      </div>
      {error ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}
      {items.length === 0 ? (
        <div className="mt-3">
          <EmptyState icon="wallet" title={status ? m.admin.emptyFiltered : m.admin.refundsEmpty} />
        </div>
      ) : (
        <div className="mt-3">
          <Table caption={m.admin.refundsTitle}>
            <thead>
              <tr>
                <Th>{m.admin.amountCol}</Th>
                <Th>{m.admin.refundReason}</Th>
                <Th>{m.admin.paymentStatus}</Th>
                <Th>{m.admin.dateCol}</Th>
                <Th>{m.admin.actions}</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((refund) => (
                <tr key={refund.id}>
                  <Td className="tabular-nums">{formatToman(refund.amountRial, locale, m.common.toman)}</Td>
                  <Td className="text-xs">{refund.reason}</Td>
                  <Td>
                    <Badge tone={refundStatusTone[refund.status]}>
                      {m.labels.refundStatus[refund.status]}
                    </Badge>
                  </Td>
                  <Td className="text-xs text-text-muted">{formatDate(refund.createdAt, locale)}</Td>
                  <Td>
                    {refund.status === "requested" ? (
                      confirmId === refund.id ? (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="danger"
                            loading={approvingId === refund.id}
                            onClick={() => void approve(refund)}
                          >
                            {m.common.confirm}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                            {m.common.cancel}
                          </Button>
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => {
                            if (reason.trim().length < 5) {
                              setError(m.admin.reasonRequired);
                              return;
                            }
                            setError(null);
                            setConfirmId(refund.id);
                          }}
                        >
                          {m.admin.refundApprove}
                        </Button>
                      )
                    ) : (
                      <span className="text-xs text-text-muted">—</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <LoadMore hasMore={Boolean(cursor)} loading={loadingMore} onClick={() => void load(false)} />
        </div>
      )}
    </div>
  );
}


export function PlansPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<AdminPlan[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PlanDraft>>({});
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const plans = await apiFetch<AdminPlan[]>("/admin/plans");
      setItems(plans);
      setDrafts(Object.fromEntries(plans.map((plan) => [plan.id, draftFromPlan(plan)])));
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.plansError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function patchDraft(id: string, patch: Partial<PlanDraft>) {
    const empty: PlanDraft = {
      priceToman: "",
      active: true,
      titleFa: "",
      chatPerDay: "",
      quizzesPerDay: "",
      mockExamsPerMonth: "",
      featuresText: "",
    };
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? empty), ...patch } }));
  }

  async function save(plan: AdminPlan) {
    const draft = drafts[plan.id];
    if (!draft) return;
    if (reason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    const priceRial = Math.round(Number(draft.priceToman.replace(/[^\d]/g, "")) * 10);
    const chatPerDay = Number(draft.chatPerDay.replace(/[^\d]/g, ""));
    const quizzesPerDay = Number(draft.quizzesPerDay.replace(/[^\d]/g, ""));
    const mockExamsPerMonth = Number(draft.mockExamsPerMonth.replace(/[^\d]/g, ""));
    if (
      !Number.isInteger(priceRial) ||
      priceRial < 0 ||
      ![chatPerDay, quizzesPerDay, mockExamsPerMonth].every((value) => Number.isInteger(value) && value >= 0)
    ) {
      setError(m.admin.plansError);
      return;
    }
    setSavingId(plan.id);
    setError(null);
    try {
      const updated = await apiFetch<AdminPlan>(`/admin/plans/${plan.id}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: {
          priceRial,
          active: draft.active,
          titleFa: draft.titleFa.trim() || undefined,
          features: draft.featuresText
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.length > 0),
          chatPerDay,
          quizzesPerDay,
          mockExamsPerMonth,
        },
      });
      setItems((current) => current.map((entry) => (entry.id === updated.id ? updated : entry)));
      setDrafts((current) => ({ ...current, [updated.id]: draftFromPlan(updated) }));
      setReason("");
      toast(m.admin.planSaved, "success");
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.plansError));
    } finally {
      setSavingId(null);
    }
  }

  if (loading) {
    return (
      <p className="py-8 text-center text-sm text-text-muted" role="status">
        {m.common.loading}
      </p>
    );
  }

  return (
    <div className="max-w-3xl">
      <h2 className="text-base font-extrabold text-text">{m.admin.plansTitle}</h2>
      <p className="mt-1 text-xs leading-6 text-text-muted">{m.admin.plansHint}</p>
      <div className="mt-4">
        <Input
          label={m.admin.settingsReason}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={m.admin.flagReasonPlaceholder}
          maxLength={500}
        />
      </div>
      {error ? (
        <Alert
          tone="error"
          className="mt-3"
          action={
            items.length === 0 ? (
              <Button size="sm" variant="ghost" onClick={() => void load()}>
                {m.common.retry}
              </Button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      ) : null}
      <div className="mt-4 flex flex-col gap-3">
        {items.map((plan) => {
          const draft = drafts[plan.id] ?? draftFromPlan(plan);
          const dirty = JSON.stringify(draft) !== JSON.stringify(draftFromPlan(plan));
          return (
            <Card key={plan.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm" as="h3">
                    {plan.title}
                  </CardTitle>
                  <CardDescription>
                    {m.labels.intervals[plan.interval]} · {formatToman(plan.priceRial, locale, m.common.toman)}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {dirty ? <Badge tone="warning">{m.admin.planUnsaved}</Badge> : null}
                  <Badge tone={draft.active ? "success" : "neutral"}>
                    {draft.active ? m.admin.planActive : m.admin.planInactive}
                  </Badge>
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Input
                  label={m.admin.planPriceToman}
                  value={draft.priceToman}
                  onChange={(event) => patchDraft(plan.id, { priceToman: event.target.value })}
                  inputMode="numeric"
                  dir="ltr"
                />
                <Input
                  label={m.admin.planTitleFa}
                  value={draft.titleFa}
                  onChange={(event) => patchDraft(plan.id, { titleFa: event.target.value })}
                  maxLength={80}
                />
                <Input
                  label={m.admin.planChatPerDay}
                  value={draft.chatPerDay}
                  onChange={(event) => patchDraft(plan.id, { chatPerDay: event.target.value })}
                  inputMode="numeric"
                  dir="ltr"
                />
                <Input
                  label={m.admin.planQuizzesPerDay}
                  value={draft.quizzesPerDay}
                  onChange={(event) => patchDraft(plan.id, { quizzesPerDay: event.target.value })}
                  inputMode="numeric"
                  dir="ltr"
                />
                <Input
                  label={m.admin.planMockExams}
                  value={draft.mockExamsPerMonth}
                  onChange={(event) => patchDraft(plan.id, { mockExamsPerMonth: event.target.value })}
                  inputMode="numeric"
                  dir="ltr"
                />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`plan-active-${plan.id}`} className="text-sm font-semibold text-text">
                    {m.admin.planActive}
                  </label>
                  <button
                    id={`plan-active-${plan.id}`}
                    type="button"
                    role="switch"
                    aria-checked={draft.active}
                    onClick={() => patchDraft(plan.id, { active: !draft.active })}
                    className={cn(
                      "relative h-6 w-11 rounded-full transition-colors",
                      draft.active ? "bg-primary" : "bg-border",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-[inset-inline-start]",
                        draft.active ? "start-[22px]" : "start-0.5",
                      )}
                    />
                  </button>
                </div>
              </div>
              <div className="mt-3 flex flex-col gap-1.5">
                <label htmlFor={`plan-features-${plan.id}`} className="text-sm font-semibold text-text">
                  {m.admin.planFeatures}
                </label>
                <textarea
                  id={`plan-features-${plan.id}`}
                  value={draft.featuresText}
                  onChange={(event) => patchDraft(plan.id, { featuresText: event.target.value })}
                  rows={3}
                  className="w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-sm text-text placeholder:text-text-muted/70 focus:border-primary focus:outline-none"
                />
              </div>
              <div className="mt-4 flex justify-end">
                <Button size="sm" loading={savingId === plan.id} disabled={!dirty} onClick={() => void save(plan)}>
                  {m.admin.planSave}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

