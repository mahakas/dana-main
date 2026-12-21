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
import { errorMessage, formatDate, formatDateTime, formatNumber, formatToman } from "@/lib/format";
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
  Gateway,
  OrderStatus,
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

interface PaymentSummary {
  totalCount: number;
  totalAmountRial: number;
  verifiedCount: number;
  verifiedAmountRial: number;
  pendingCount: number;
  pendingAmountRial: number;
  failedCount: number;
  refundedAmountRial: number;
  statusCounts: Record<PaymentStatus, number>;
}

interface PaymentPage {
  items: Payment[];
  nextCursor: string | null;
  summary: PaymentSummary;
}

type PaymentActionKind = "inquiry" | "manual";

const GATEWAY_OPTIONS: Gateway[] = [
  "zarinpal",
  "zibal",
  "idpay",
  "nextpay",
  "wallet",
  "bazaar",
  "myket",
];

function SummaryTile({
  label,
  value,
  hint,
  active = false,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const className = cn(
    "rounded-[12px] border p-3 text-start transition-colors",
    active ? "border-primary/40 bg-primary-soft" : "border-border bg-surface",
    onClick && !active && "hover:border-primary/30",
  );
  const content = (
    <>
      <span className="block text-[11px] font-bold text-text-muted">{label}</span>
      <span className="mt-1 block text-sm font-extrabold tabular-nums text-text">{value}</span>
      <span className="mt-0.5 block text-[11px] text-text-muted">{hint}</span>
    </>
  );
  if (!onClick) {
    return <div className={className}>{content}</div>;
  }
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={className}>
      {content}
    </button>
  );
}

function DetailField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex min-w-0 gap-1">
      <dt className="shrink-0 font-bold text-text-muted">{label}:</dt>
      <dd className={cn("min-w-0 break-all", mono && "font-mono")} dir={mono ? "ltr" : undefined}>
        {value}
      </dd>
    </div>
  );
}

export function PaymentsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [items, setItems] = useState<Payment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [status, setStatus] = useState<PaymentStatus | "">("");
  const [gateway, setGateway] = useState<Gateway | "">("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [staleOnly, setStaleOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<{ kind: PaymentActionKind; payment: Payment } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<Payment | null>(null);
  const [refundToman, setRefundToman] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundSaving, setRefundSaving] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconcileReason, setReconcileReason] = useState("");
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [reconcileResult, setReconcileResult] = useState<string | null>(null);

  const selected = items.find((payment) => payment.id === selectedId) ?? null;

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
      if (gateway) params.set("gateway", gateway);
      if (debouncedSearch) params.set("q", debouncedSearch);
      if (fromDate) params.set("from", new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) params.set("to", new Date(`${toDate}T23:59:59.999`).toISOString());
      if (staleOnly) params.set("staleMinutes", "60");
      if (!reset && cursor) params.set("cursor", cursor);
      const page = await apiFetch<PaymentPage>(`/admin/payments?${params.toString()}`);
      setItems((current) => (reset ? page.items : [...current, ...page.items]));
      setCursor(page.nextCursor);
      setSummary(page.summary);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.errorPayments));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, gateway, debouncedSearch, fromDate, toDate, staleOnly]);

  function openAction(payment: Payment, kind: PaymentActionKind) {
    setAction({ payment, kind });
    setActionReason("");
    setActionError(null);
    setActionResult(null);
  }

  async function submitAction() {
    if (!action) return;
    if (actionReason.trim().length < 5) {
      setActionError(m.admin.reasonRequired);
      return;
    }
    setActionBusy(true);
    setActionError(null);
    setActionResult(null);
    try {
      const response = await apiFetch<{ gatewayStatus?: string }>(
        `/admin/payments/${action.payment.id}/${action.kind === "inquiry" ? "inquiry" : "manual-verify"}`,
        {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(actionReason.trim()) },
        },
      );
      if (action.kind === "inquiry") {
        setActionResult(
          m.admin.paymentInquiryResult.replace("{status}", response.gatewayStatus ?? "—"),
        );
      } else {
        toast(m.admin.paymentActionDone, "success");
        setAction(null);
        setSelectedId(null);
        await load(true);
      }
    } catch (actionFailure) {
      setActionError(errorMessage(actionFailure, m.admin.paymentActionError));
    } finally {
      setActionBusy(false);
    }
  }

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

  async function submitReconcile() {
    if (reconcileReason.trim().length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setReconcileBusy(true);
    setError(null);
    setReconcileResult(null);
    try {
      const result = await apiFetch<Record<string, number>>("/admin/payments/reconcile", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reconcileReason.trim()) },
      });
      setReconcileResult(
        m.admin.paymentReconcileResult
          .replace("{checked}", formatNumber(Number(result.checked ?? 0), locale))
          .replace("{verified}", formatNumber(Number(result.verified ?? 0), locale))
          .replace("{failed}", formatNumber(Number(result.failed ?? 0), locale))
          .replace("{expired}", formatNumber(Number(result.expired ?? 0), locale))
          .replace("{stillPending}", formatNumber(Number(result.stillPending ?? 0), locale)),
      );
      setReconcileReason("");
      setReconcileOpen(false);
      await load(true);
    } catch (reconcileFailure) {
      setError(errorMessage(reconcileFailure, m.admin.paymentActionError));
    } finally {
      setReconcileBusy(false);
    }
  }

  function exportCsv() {
    const header = [
      "id",
      "orderId",
      "amountRial",
      "gateway",
      "status",
      "refId",
      "authority",
      "cardPan",
      "phone",
      "email",
      "createdAt",
      "verifiedAt",
    ];
    const rows = items.map((payment) => [
      payment.id,
      payment.orderId,
      payment.amountRial,
      payment.gateway,
      payment.status,
      payment.refId ?? "",
      payment.authority ?? "",
      payment.cardPan ?? "",
      payment.phone ?? "",
      payment.email ?? "",
      payment.createdAt,
      payment.verifiedAt ?? "",
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `payments-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const statusCount = (value: PaymentStatus): number => summary?.statusCounts[value] ?? 0;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-text">{m.admin.paymentsTitle}</h2>
          <p className="mt-1 max-w-2xl text-xs leading-6 text-text-muted">{m.admin.paymentsHint}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load(true)}>
            {m.admin.paymentRefresh}
          </Button>
          <Button size="sm" variant="ghost" disabled={items.length === 0} onClick={exportCsv}>
            {m.admin.paymentExport}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile
          label={m.admin.paymentSummaryVerified}
          value={formatToman(summary?.verifiedAmountRial ?? 0, locale, m.common.toman)}
          hint={m.admin.paymentSummaryVerifiedHint.replace(
            "{count}",
            formatNumber(summary?.verifiedCount ?? 0, locale),
          )}
          active={status === "verified"}
          onClick={() => setStatus(status === "verified" ? "" : "verified")}
        />
        <SummaryTile
          label={m.admin.paymentSummaryPending}
          value={formatToman(summary?.pendingAmountRial ?? 0, locale, m.common.toman)}
          hint={m.admin.paymentSummaryPendingHint.replace(
            "{count}",
            formatNumber(summary?.pendingCount ?? 0, locale),
          )}
        />
        <SummaryTile
          label={m.admin.paymentSummaryFailed}
          value={formatNumber(summary?.failedCount ?? 0, locale)}
          hint={m.admin.paymentSummaryFailedHint}
        />
        <SummaryTile
          label={m.admin.paymentSummaryRefunded}
          value={formatToman(summary?.refundedAmountRial ?? 0, locale, m.common.toman)}
          hint={m.admin.paymentSummaryRefundedHint}
          active={status === "refunded"}
          onClick={() => setStatus(status === "refunded" ? "" : "refunded")}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={m.admin.paymentSearchPlaceholder}
            aria-label={m.admin.paymentSearchPlaceholder}
            className="h-9 text-xs"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="payment-gateway" className="text-[11px] font-semibold text-text-muted">
            {m.admin.paymentGatewayFilter}
          </label>
          <select
            id="payment-gateway"
            value={gateway}
            onChange={(event) => setGateway(event.target.value as Gateway | "")}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          >
            <option value="">{m.admin.filterAll}</option>
            {GATEWAY_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {m.labels.gateway[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="payment-from" className="text-[11px] font-semibold text-text-muted">
            {m.admin.paymentFromDate}
          </label>
          <input
            id="payment-from"
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="payment-to" className="text-[11px] font-semibold text-text-muted">
            {m.admin.paymentToDate}
          </label>
          <input
            id="payment-to"
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          />
        </div>
        <label className="flex h-9 items-center gap-1.5 text-xs text-text-muted">
          <input
            type="checkbox"
            checked={staleOnly}
            onChange={(event) => setStaleOnly(event.target.checked)}
            className="accent-primary"
          />
          {m.admin.paymentStaleOnly}
        </label>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={m.admin.paymentStatus}>
        <button
          type="button"
          aria-pressed={status === ""}
          onClick={() => setStatus("")}
          className={cn(
            "rounded-full border px-3 py-1.5 text-xs font-bold transition-colors",
            status === ""
              ? "border-primary/30 bg-primary-soft text-text"
              : "border-border text-text-muted hover:bg-surface-2 hover:text-text",
          )}
        >
          {`${m.admin.filterAll} (${formatNumber(summary?.totalCount ?? 0, locale)})`}
        </button>
        {PAYMENT_STATUSES.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            onClick={() => setStatus(status === value ? "" : value)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-bold transition-colors",
              status === value
                ? "border-primary/30 bg-primary-soft text-text"
                : "border-border text-text-muted hover:bg-surface-2 hover:text-text",
            )}
          >
            {`${m.labels.paymentStatus[value]} (${formatNumber(statusCount(value), locale)})`}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => setReconcileOpen(true)}>
          {m.admin.paymentReconcile}
        </Button>
        {reconcileResult ? (
          <Alert tone="success" className="w-full">
            {reconcileResult}
          </Alert>
        ) : null}
      </div>

      {reconcileOpen ? (
        <Card className="mt-3 max-w-xl">
          <CardTitle as="h3" className="text-sm">
            {m.admin.paymentReconcile}
          </CardTitle>
          <CardDescription>{m.admin.paymentReconcileHint}</CardDescription>
          <div className="mt-3 flex flex-col gap-2">
            <Input
              label={m.admin.paymentActionReason}
              value={reconcileReason}
              onChange={(event) => setReconcileReason(event.target.value)}
              maxLength={500}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={reconcileBusy} onClick={() => void submitReconcile()}>
                {m.admin.paymentActionSubmit}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setReconcileOpen(false)}>
                {m.common.cancel}
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {error ? (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      ) : null}

      <div className="mt-3">
        {loading ? (
          <Card>
            <SkeletonRows rows={5} />
          </Card>
        ) : items.length === 0 ? (
          <EmptyState
            icon="wallet"
            title={
              status || gateway || debouncedSearch || fromDate || toDate || staleOnly
                ? m.admin.emptyFiltered
                : m.admin.emptyPayments
            }
          />
        ) : (
          <>
            <Table caption={m.admin.paymentsTitle}>
              <thead>
                <tr>
                  <Th>{m.admin.amountCol}</Th>
                  <Th>{m.admin.userCol}</Th>
                  <Th>{m.admin.gatewayCol}</Th>
                  <Th>{m.admin.paymentStatus}</Th>
                  <Th>{m.admin.refCol}</Th>
                  <Th>{m.admin.dateCol}</Th>
                  <Th>{m.admin.actions}</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((payment) => (
                  <tr key={payment.id} className={cn(selectedId === payment.id && "bg-primary-soft/40")}>
                    <Td className="whitespace-nowrap tabular-nums">
                      {formatToman(payment.amountRial, locale, m.common.toman)}
                    </Td>
                    <Td className="text-xs">
                      <bdi dir="ltr" className="block font-mono">
                        {payment.phone ?? "—"}
                      </bdi>
                      <span dir="ltr" className="block text-[10px] text-text-muted">
                        {payment.email ?? "—"}
                      </span>
                    </Td>
                    <Td className="text-xs">{m.labels.gateway[payment.gateway] ?? payment.gateway}</Td>
                    <Td>
                      <Badge tone={paymentStatusTone[payment.status]}>
                        {m.labels.paymentStatus[payment.status]}
                      </Badge>
                    </Td>
                    <Td>
                      <bdi dir="ltr" className="font-mono text-[11px]">
                        {payment.refId ?? payment.authority ?? "—"}
                      </bdi>
                    </Td>
                    <Td className="whitespace-nowrap text-xs text-text-muted">
                      {formatDateTime(payment.createdAt, locale)}
                    </Td>
                    <Td>
                      <Button
                        size="sm"
                        variant={selectedId === payment.id ? "secondary" : "ghost"}
                        onClick={() => {
                          setSelectedId(selectedId === payment.id ? null : payment.id);
                          setAction(null);
                          setActionResult(null);
                        }}
                      >
                        {m.admin.paymentDetails}
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>

            <LoadMore hasMore={Boolean(cursor)} loading={loadingMore} onClick={() => void load(false)} />
          </>
        )}
      </div>

      {selected ? (
        <Card className="mt-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <CardTitle as="h3" className="flex flex-wrap items-center gap-2 text-sm">
              {formatToman(selected.amountRial, locale, m.common.toman)}
              <Badge tone={paymentStatusTone[selected.status]}>
                {m.labels.paymentStatus[selected.status]}
              </Badge>
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setSelectedId(null)}>
              {m.admin.paymentCloseDetails}
            </Button>
          </div>

          <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
            <DetailField label={m.admin.paymentIdLabel} value={selected.id} mono />
            <DetailField label={m.admin.paymentOrderLabel} value={selected.orderId} mono />
            <DetailField label={m.admin.paymentPhoneLabel} value={selected.phone ?? "—"} mono />
            <DetailField label={m.admin.paymentEmailLabel} value={selected.email ?? "—"} mono />
            <DetailField label={m.admin.paymentAuthorityLabel} value={selected.authority ?? "—"} mono />
            <DetailField label={m.admin.paymentRefLabel} value={selected.refId ?? "—"} mono />
            <DetailField label={m.admin.paymentCardPanLabel} value={selected.cardPan ?? "—"} mono />
            <DetailField
              label={m.admin.paymentCreatedLabel}
              value={formatDateTime(selected.createdAt, locale)}
            />
            <DetailField
              label={m.admin.paymentVerifiedLabel}
              value={selected.verifiedAt ? formatDateTime(selected.verifiedAt, locale) : "—"}
            />
            <DetailField
              label={m.admin.gatewayCol}
              value={m.labels.gateway[selected.gateway] ?? selected.gateway}
            />
          </dl>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => openAction(selected, "inquiry")}>
              {m.admin.paymentInquiry}
            </Button>
            {!["failed", "expired", "refunded", "verified"].includes(selected.status) ? (
              <Button size="sm" variant="secondary" onClick={() => openAction(selected, "manual")}>
                {m.admin.paymentManualVerify}
              </Button>
            ) : null}
            {selected.status === "verified" ? (
              <Button size="sm" onClick={() => openRefund(selected)}>
                {m.admin.refundRequest}
              </Button>
            ) : null}
          </div>

          {action ? (
            <div className="mt-3 rounded-[12px] border border-border bg-surface-2/40 p-3">
              <p className="text-xs font-bold text-text">
                {action.kind === "inquiry" ? m.admin.paymentInquiry : m.admin.paymentManualVerify}
              </p>
              <p className="mt-1 text-[11px] leading-6 text-text-muted">
                {action.kind === "inquiry"
                  ? m.admin.paymentInquiryConfirm
                  : m.admin.paymentManualConfirm
                      .replace(
                        "{amount}",
                        formatToman(action.payment.amountRial, locale, m.common.toman),
                      )
                      .replace("{order}", action.payment.orderId)}
              </p>
              <div className="mt-2 max-w-md">
                <Input
                  label={m.admin.paymentActionReason}
                  value={actionReason}
                  onChange={(event) => setActionReason(event.target.value)}
                  maxLength={500}
                />
              </div>
              {actionError ? (
                <Alert tone="error" className="mt-2">
                  {actionError}
                </Alert>
              ) : null}
              {actionResult ? (
                <Alert tone="success" className="mt-2">
                  <span dir="ltr">{actionResult}</span>
                </Alert>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" loading={actionBusy} onClick={() => void submitAction()}>
                  {m.admin.paymentActionSubmit}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
                  {m.common.cancel}
                </Button>
              </div>
            </div>
          ) : null}

          {refundTarget ? (
            <div className="mt-3 rounded-[12px] border border-border bg-surface-2/40 p-3">
              <p className="text-xs font-bold text-text">
                {m.admin.refundRequest} — {formatToman(refundTarget.amountRial, locale, m.common.toman)}
              </p>
              <p className="mt-1 text-[11px] text-text-muted">{m.admin.refundPartialHint}</p>
              <div className="mt-3 flex max-w-md flex-col gap-2">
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
                  <Button size="sm" loading={refundSaving} onClick={() => void submitRefund()}>
                    {m.admin.refundSubmit}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRefundTarget(null)}>
                    {m.admin.refundCancel}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}


interface OrderSummary {
  totalCount: number;
  totalAmountRial: number;
  paidCount: number;
  paidAmountRial: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  statusCounts: Record<OrderStatus, number>;
}

interface OrderPage {
  items: AdminOrder[];
  nextCursor: string | null;
  summary: OrderSummary;
}

const ORDER_STATUSES: OrderStatus[] = [
  "created",
  "pending",
  "paid",
  "fulfilled",
  "failed",
  "refunded",
  "expired",
];

const ORDER_KINDS = ["subscription", "wallet_topup", "addon"] as const;

const orderTone: Record<string, BadgeTone> = {
  created: "neutral",
  pending: "warning",
  paid: "warning",
  fulfilled: "success",
  failed: "danger",
  refunded: "neutral",
  expired: "danger",
};

export function OrdersPanel() {
  const m = useMessages();
  const locale = useLocale();
  const [items, setItems] = useState<AdminOrder[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [summary, setSummary] = useState<OrderSummary | null>(null);
  const [status, setStatus] = useState<OrderStatus | "">("");
  const [kind, setKind] = useState<string>("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = items.find((order) => order.id === selectedId) ?? null;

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
      if (kind) params.set("kind", kind);
      if (debouncedSearch) params.set("q", debouncedSearch);
      if (fromDate) params.set("from", new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) params.set("to", new Date(`${toDate}T23:59:59.999`).toISOString());
      if (!reset && cursor) params.set("cursor", cursor);
      const page = await apiFetch<OrderPage>(`/admin/orders?${params.toString()}`);
      setItems((current) => (reset ? page.items : [...current, ...page.items]));
      setCursor(page.nextCursor);
      setSummary(page.summary);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.ordersError));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, kind, debouncedSearch, fromDate, toDate]);

  const kindLabel = (value: string): string =>
    (m.labels.orderKind as Record<string, string>)[value] ?? value;

  const intervalLabel = (value: string | null | undefined): string =>
    value === "year"
      ? m.labels.intervals.yearly
      : value === "month"
        ? m.labels.intervals.monthly
        : (value ?? "");

  function exportCsv() {
    const header = [
      "id",
      "planCode",
      "kind",
      "amountRial",
      "discountRial",
      "totalRial",
      "status",
      "phone",
      "email",
      "paymentStatus",
      "paymentRef",
      "createdAt",
      "paidAt",
    ];
    const rows = items.map((order) => [
      order.id,
      order.planCode ?? "",
      order.kind,
      order.amountRial,
      order.discountRial,
      order.totalRial,
      order.status,
      order.phone ?? "",
      order.email ?? "",
      order.payment?.status ?? "",
      order.payment?.refId ?? "",
      order.createdAt,
      order.paidAt ?? "",
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const statusCount = (value: OrderStatus): number => summary?.statusCounts[value] ?? 0;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-text">{m.admin.ordersTitle}</h2>
          <p className="mt-1 max-w-2xl text-xs leading-6 text-text-muted">{m.admin.ordersHint}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load(true)}>
            {m.admin.paymentRefresh}
          </Button>
          <Button size="sm" variant="ghost" disabled={items.length === 0} onClick={exportCsv}>
            {m.admin.orderExport}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile
          label={m.admin.orderSummaryTotal}
          value={formatToman(summary?.totalAmountRial ?? 0, locale, m.common.toman)}
          hint={m.admin.orderSummaryTotalHint.replace(
            "{count}",
            formatNumber(summary?.totalCount ?? 0, locale),
          )}
        />
        <SummaryTile
          label={m.admin.orderSummaryPaid}
          value={formatToman(summary?.paidAmountRial ?? 0, locale, m.common.toman)}
          hint={m.admin.orderSummaryPaidHint.replace(
            "{count}",
            formatNumber(summary?.paidCount ?? 0, locale),
          )}
        />
        <SummaryTile
          label={m.admin.orderSummaryPending}
          value={formatNumber(summary?.pendingCount ?? 0, locale)}
          hint={m.admin.orderSummaryPendingHint.replace(
            "{count}",
            formatNumber(summary?.pendingCount ?? 0, locale),
          )}
          active={status === "pending"}
          onClick={() => setStatus(status === "pending" ? "" : "pending")}
        />
        <SummaryTile
          label={m.admin.orderSummaryFailed}
          value={formatNumber(summary?.failedCount ?? 0, locale)}
          hint={m.admin.orderSummaryFailedHint.replace(
            "{count}",
            formatNumber(summary?.failedCount ?? 0, locale),
          )}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={m.admin.orderSearchPlaceholder}
            aria-label={m.admin.orderSearchPlaceholder}
            className="h-9 text-xs"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="order-kind" className="text-[11px] font-semibold text-text-muted">
            {m.admin.orderKindFilter}
          </label>
          <select
            id="order-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          >
            <option value="">{m.admin.filterAll}</option>
            {ORDER_KINDS.map((value) => (
              <option key={value} value={value}>
                {kindLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="order-from" className="text-[11px] font-semibold text-text-muted">
            {m.admin.paymentFromDate}
          </label>
          <input
            id="order-from"
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="order-to" className="text-[11px] font-semibold text-text-muted">
            {m.admin.paymentToDate}
          </label>
          <input
            id="order-to"
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={m.admin.paymentStatus}>
        <button
          type="button"
          aria-pressed={status === ""}
          onClick={() => setStatus("")}
          className={cn(
            "rounded-full border px-3 py-1.5 text-xs font-bold transition-colors",
            status === ""
              ? "border-primary/30 bg-primary-soft text-text"
              : "border-border text-text-muted hover:bg-surface-2 hover:text-text",
          )}
        >
          {`${m.admin.filterAll} (${formatNumber(summary?.totalCount ?? 0, locale)})`}
        </button>
        {ORDER_STATUSES.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            onClick={() => setStatus(status === value ? "" : value)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-bold transition-colors",
              status === value
                ? "border-primary/30 bg-primary-soft text-text"
                : "border-border text-text-muted hover:bg-surface-2 hover:text-text",
            )}
          >
            {`${m.labels.orderStatus[value]} (${formatNumber(statusCount(value), locale)})`}
          </button>
        ))}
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
          <EmptyState
            icon="wallet"
            title={
              status || kind || debouncedSearch || fromDate || toDate
                ? m.admin.emptyFiltered
                : m.admin.ordersEmpty
            }
          />
        ) : (
          <>
            <Table caption={m.admin.ordersTitle}>
              <thead>
                <tr>
                  <Th>{m.admin.dateCol}</Th>
                  <Th>{m.admin.userCol}</Th>
                  <Th>{m.admin.kindCol}</Th>
                  <Th>{m.admin.amountCol}</Th>
                  <Th>{m.admin.paymentStatus}</Th>
                  <Th>{m.admin.actions}</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((order) => (
                  <tr key={order.id} className={cn(selectedId === order.id && "bg-primary-soft/40")}>
                    <Td className="whitespace-nowrap text-xs text-text-muted">
                      {formatDateTime(order.createdAt, locale)}
                    </Td>
                    <Td className="text-xs">
                      <bdi dir="ltr" className="block font-mono">
                        {order.phone ?? "—"}
                      </bdi>
                      <span dir="ltr" className="block text-[10px] text-text-muted">
                        {order.email ?? "—"}
                      </span>
                    </Td>
                    <Td className="text-xs">
                      <span className="block font-bold">{kindLabel(order.kind)}</span>
                      {order.planCode ? (
                        <span className="block text-[10px] text-text-muted">
                          {order.planCode}
                          {order.planInterval ? ` · ${intervalLabel(order.planInterval)}` : ""}
                        </span>
                      ) : null}
                    </Td>
                    <Td className="whitespace-nowrap tabular-nums">
                      {formatToman(order.totalRial, locale, m.common.toman)}
                      {order.discountRial > 0 ? (
                        <span className="mt-0.5 block text-[10px] text-success">
                          {`−${formatToman(order.discountRial, locale, m.common.toman)}`}
                        </span>
                      ) : null}
                    </Td>
                    <Td>
                      <Badge tone={orderTone[order.status] ?? "neutral"}>
                        {m.labels.orderStatus[order.status] ?? order.status}
                      </Badge>
                      {order.payment ? (
                        <Badge tone={paymentStatusTone[order.payment.status]} className="mt-1">
                          {m.labels.paymentStatus[order.payment.status]}
                        </Badge>
                      ) : null}
                    </Td>
                    <Td>
                      <Button
                        size="sm"
                        variant={selectedId === order.id ? "secondary" : "ghost"}
                        onClick={() => setSelectedId(selectedId === order.id ? null : order.id)}
                      >
                        {m.admin.orderDetails}
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <LoadMore hasMore={Boolean(cursor)} loading={loadingMore} onClick={() => void load(false)} />
          </>
        )}
      </div>

      {selected ? (
        <Card className="mt-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <CardTitle as="h3" className="flex flex-wrap items-center gap-2 text-sm">
              {formatToman(selected.totalRial, locale, m.common.toman)}
              <Badge tone={orderTone[selected.status] ?? "neutral"}>
                {m.labels.orderStatus[selected.status] ?? selected.status}
              </Badge>
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setSelectedId(null)}>
              {m.admin.paymentCloseDetails}
            </Button>
          </div>

          <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
            <DetailField label={m.admin.orderIdLabel} value={selected.id} mono />
            <DetailField label={m.admin.paymentPhoneLabel} value={selected.phone ?? "—"} mono />
            <DetailField label={m.admin.paymentEmailLabel} value={selected.email ?? "—"} mono />
            <DetailField label={m.admin.kindCol} value={kindLabel(selected.kind)} />
            <DetailField
              label={m.admin.orderPlanLabel}
              value={
                selected.planCode
                  ? `${selected.planCode}${selected.planInterval ? ` · ${intervalLabel(selected.planInterval)}` : ""}`
                  : "—"
              }
            />
            <DetailField
              label={m.admin.paymentCreatedLabel}
              value={formatDateTime(selected.createdAt, locale)}
            />
            <DetailField
              label={m.admin.orderPaidAtLabel}
              value={selected.paidAt ? formatDateTime(selected.paidAt, locale) : "—"}
            />
            <DetailField
              label={m.admin.orderAmountLabel}
              value={formatToman(selected.amountRial, locale, m.common.toman)}
            />
            <DetailField
              label={m.admin.orderDiscountLabel}
              value={formatToman(selected.discountRial, locale, m.common.toman)}
            />
            <DetailField
              label={m.admin.orderTotalLabel}
              value={formatToman(selected.totalRial, locale, m.common.toman)}
            />
            <DetailField
              label={m.admin.orderPaymentLabel}
              value={selected.payment ? selected.payment.id : m.admin.orderNoPayment}
              mono={Boolean(selected.payment)}
            />
            {selected.payment ? (
              <>
                <DetailField
                  label={m.admin.paymentStatus}
                  value={m.labels.paymentStatus[selected.payment.status]}
                />
                <DetailField
                  label={m.admin.gatewayCol}
                  value={m.labels.gateway[selected.payment.gateway] ?? selected.payment.gateway}
                />
              </>
            ) : null}
            <DetailField
              label={m.admin.paymentRefLabel}
              value={selected.payment?.refId ?? "—"}
              mono
            />
          </dl>

          <p className="mt-3 text-[11px] text-text-muted">{m.admin.orderReadOnlyHint}</p>
        </Card>
      ) : null}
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

