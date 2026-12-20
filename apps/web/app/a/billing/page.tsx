"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
import { Table, Td, Th } from "@/components/ui/Table";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { readUser } from "@/lib/auth";
import { errorMessage, formatDate, formatToman } from "@/lib/format";
import { useMessages, useLocale } from "@/lib/locale-context";
import type {
  Invoice,
  Order,
  OrderStatus,
  PaymentInitResponse,
  Plan,
  User,
  Wallet,
} from "@/lib/types";

export default function BillingPage() {
  const m = useMessages();
  const locale = useLocale();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [walletLoading, setWalletLoading] = useState(true);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(true);
  const [invoicesError, setInvoicesError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [gateway, setGateway] = useState<"zarinpal" | "zibal">("zarinpal");
  const [topupToman, setTopupToman] = useState("");
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupError, setTopupError] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<{
    id: string;
    status: OrderStatus;
  } | null>(null);

  async function loadPlans() {
    setPlansLoading(true);
    setPlansError(null);
    try {
      const result = await apiFetch<Plan[]>("/meta/plans", { auth: false });
      setPlans(result);
    } catch (loadError) {
      setPlansError(errorMessage(loadError, m.billing.plansError));
    } finally {
      setPlansLoading(false);
    }
  }

  async function loadWallet() {
    setWalletLoading(true);
    setWalletError(null);
    try {
      const result = await apiFetch<Wallet>("/billing/wallet");
      setWallet(result);
    } catch (loadError) {
      setWalletError(errorMessage(loadError, m.billing.walletError));
    } finally {
      setWalletLoading(false);
    }
  }

  async function loadInvoices() {
    setInvoicesLoading(true);
    setInvoicesError(null);
    try {
      const result = await apiFetch<Invoice[]>("/billing/invoices");
      setInvoices(result);
    } catch (loadError) {
      setInvoicesError(errorMessage(loadError, m.billing.invoicesError));
    } finally {
      setInvoicesLoading(false);
    }
  }

  useEffect(() => {
    setUser(readUser());
    void loadPlans();
    void loadWallet();
    void loadInvoices();

    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("order");
    const paymentId = params.get("pid");
    if (orderId) {
      const loadOrder = () =>
        apiFetch<Order>(`/billing/orders/${orderId}`)
          .then((order) => setOrderNotice({ id: order.id, status: order.status }))
          .catch(() => {
            // بازگشت از درگاه؛ اگر سفارش خوانده نشد پیام خطا نمایش می‌دهیم.
            setOrderNotice(null);
          });
      void loadOrder().then(async () => {
        // اگر verify سمت callback به درگاه نرسید، از اینجا یک تلاش امن دیگر می‌شود.
        if (paymentId && params.get("payment") === "pending") {
          try {
            await apiFetch(`/payments/${paymentId}/verify`, { method: "POST" });
            await loadOrder();
          } catch {
            // وضعیت سفارش همان که خوانده شده می‌ماند؛ تطبیق پس‌زمینه هم آن را می‌بندد.
          }
        }
      });
    }
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function buyPlan(plan: Plan) {
    setBuyingId(plan.id);
    setPayError(null);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const order = await apiFetch<Order>("/billing/orders", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: { planId: plan.id },
      });
      const payment = await apiFetch<PaymentInitResponse>("/payments/initiate", {
        method: "POST",
        headers: { "Idempotency-Key": `${idempotencyKey}-pay` },
        body: { orderId: order.id, gateway },
      });
      if (payment.redirectUrl) {
        window.location.assign(payment.redirectUrl);
      }
    } catch (buyError) {
      setPayError(errorMessage(buyError, m.billing.payError));
    } finally {
      setBuyingId(null);
    }
  }

  async function buyTopup() {
    const toman = Number(topupToman.replace(/[^\d]/g, ""));
    if (!Number.isFinite(toman) || toman < 1000) {
      setTopupError(m.billing.topupError);
      return;
    }
    setTopupBusy(true);
    setTopupError(null);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const order = await apiFetch<Order>("/billing/wallet/topups", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: { amountRial: String(Math.round(toman * 10)) },
      });
      const payment = await apiFetch<PaymentInitResponse>("/payments/initiate", {
        method: "POST",
        headers: { "Idempotency-Key": `${idempotencyKey}-pay` },
        body: { orderId: order.id, gateway },
      });
      if (payment.redirectUrl) {
        window.location.assign(payment.redirectUrl);
      }
    } catch (topupFailure) {
      setTopupError(errorMessage(topupFailure, m.billing.topupError));
    } finally {
      setTopupBusy(false);
    }
  }

  const noticeTone =
    orderNotice?.status === "paid" || orderNotice?.status === "fulfilled"
      ? "success"
      : orderNotice?.status === "failed" || orderNotice?.status === "expired"
        ? "error"
        : "info";
  const noticeText =
    orderNotice?.status === "paid" || orderNotice?.status === "fulfilled"
      ? m.billing.paymentSuccess
      : orderNotice?.status === "failed" || orderNotice?.status === "expired"
        ? m.billing.paymentFailed
        : m.billing.paymentPending;

  return (
    <div className="page-container">
      <PageHeader icon="wallet" title={m.billing.title} description={m.billing.subtitle} />

      <AnimatePresence initial={false}>
        {orderNotice ? (
          <motion.div
            key="billing-notice"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone={noticeTone}>
              {noticeText}
              <span className="ms-2 text-xs text-text-muted">
                {m.billing.orderStatus}: <bdi dir="ltr">{orderNotice.id}</bdi>
              </span>
            </Alert>
          </motion.div>
        ) : null}
        {payError ? (
          <motion.div
            key="billing-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="error">{payError}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <Reveal y={10}>
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard
          label={m.billing.currentPlan}
          value={user?.plan ?? m.billing.currentPlanFree}
          hint={user?.name ?? undefined}
          icon="spark"
        />
        <StatCard
          label={m.billing.walletBalance}
          value={
            walletLoading ? (
              <Skeleton className="inline-block h-5 w-24 align-middle" />
            ) : wallet ? (
              formatToman(wallet.balanceRial, locale, m.common.toman)
            ) : (
              "—"
            )
          }
          hint={walletError ?? undefined}
          icon="wallet"
        />
      </div>
      </Reveal>

      <section className="mt-8" aria-labelledby="plans-heading">
        <h2 id="plans-heading" className="flex items-center gap-2 text-lg font-extrabold text-text">
          <Icon name="spark" size={18} className="text-link" />
          {m.billing.plansTitle}
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="billing-gateway" className="text-xs text-text-muted">
            {m.billing.gatewayLabel}
          </label>
          <select
            id="billing-gateway"
            value={gateway}
            onChange={(event) => setGateway(event.target.value as "zarinpal" | "zibal")}
            className="h-9 rounded-[10px] border border-border bg-surface-2/50 px-3 text-xs text-text focus:border-primary focus:outline-none"
          >
            <option value="zarinpal">{m.labels.gateway.zarinpal}</option>
            <option value="zibal">{m.labels.gateway.zibal}</option>
          </select>
        </div>
        <div className="mt-3">
          {plansLoading ? (
            <div className="grid gap-4 md:grid-cols-3">
              {[0, 1, 2].map((item) => (
                <Card key={item}>
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="mt-3 h-7 w-32" />
                  <Skeleton className="mt-4 h-3 w-full" />
                  <Skeleton className="mt-2 h-3 w-2/3" />
                  <Skeleton className="mt-6 h-10 w-full" />
                </Card>
              ))}
            </div>
          ) : plansError ? (
            <Alert
              tone="error"
              action={
                <Button size="sm" variant="ghost" onClick={() => void loadPlans()}>
                  {m.common.retry}
                </Button>
              }
            >
              {plansError}
            </Alert>
          ) : plans.length === 0 ? (
            <EmptyState icon="wallet" title={m.billing.plansEmpty} />
          ) : (
            <div className="grid items-stretch gap-4 md:grid-cols-3">
              {plans.map((plan, index) => {
                const highlighted = index === 1;
                return (
                  <div
                    key={plan.id}
                    className={
                      highlighted
                        ? "relative flex flex-col overflow-hidden rounded-[20px] border border-primary/55 bg-gradient-to-b from-primary-soft/70 via-surface to-surface p-5 shadow-[0_24px_60px_-32px_rgb(var(--primary)/0.65)] ring-1 ring-primary/20 sm:p-6"
                        : "surface-card surface-card-hover relative flex flex-col overflow-hidden rounded-[20px] p-5 sm:p-6"
                    }
                  >
                    <div
                      aria-hidden
                      className={cn(
                        "pointer-events-none absolute -end-12 -top-16 h-36 w-36 rounded-full blur-3xl",
                        highlighted ? "bg-primary/25" : "bg-iris/10",
                      )}
                    />
                    {highlighted ? (
                      <span className="absolute -top-0.5 start-1/2 -translate-x-1/2 rounded-b-[12px] bg-gradient-to-r from-primary to-iris px-3.5 py-1 text-[10px] font-bold text-white shadow-sm rtl:translate-x-1/2">
                        {m.billing.popular}
                      </span>
                    ) : null}
                    <h3 className="relative mt-2 flex items-center gap-2 text-base font-extrabold text-text">
                      {highlighted ? <Icon name="spark" size={16} className="text-link" /> : null}
                      {plan.title}
                    </h3>
                    <p className="relative mt-2 text-2xl font-extrabold tabular-nums text-text">
                      {plan.priceRial === 0 ? m.common.free : formatToman(plan.priceRial, locale, m.common.toman)}
                    </p>
                    <p className="relative text-[11px] text-text-muted">
                      {m.labels.intervals[plan.interval]}
                    </p>
                    {plan.features.length > 0 ? (
                      <ul className="relative mt-4 flex-1 space-y-2 text-xs leading-6 text-text-muted">
                        {plan.features.map((featureItem) => (
                          <li key={featureItem} className="flex gap-2">
                            <Icon
                              name="check"
                              size={14}
                              className="mt-1 shrink-0 text-success"
                            />
                            {featureItem}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <Button
                      className="relative mt-6"
                      fullWidth
                      variant={highlighted ? "primary" : "secondary"}
                      loading={buyingId === plan.id}
                      disabled={plan.priceRial === 0}
                      onClick={() => void buyPlan(plan)}
                    >
                      {plan.priceRial === 0 ? m.common.free : m.billing.choose}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="mt-8" aria-labelledby="wallet-heading">
        <h2 id="wallet-heading" className="flex items-center gap-2 text-lg font-extrabold text-text">
          <Icon name="wallet" size={18} className="text-aqua" />
          {m.billing.walletTitle}
        </h2>
        <Card className="mt-3">
          {walletLoading ? (
            <SkeletonRows rows={2} />
          ) : walletError ? (
            <Alert
              tone="error"
              action={
                <Button size="sm" variant="ghost" onClick={() => void loadWallet()}>
                  {m.common.retry}
                </Button>
              }
            >
              {walletError}
            </Alert>
          ) : wallet ? (
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-text-muted">
                  {m.billing.walletBalance}
                </span>
                <span className="text-base font-extrabold tabular-nums text-text">
                  {formatToman(wallet.balanceRial, locale, m.common.toman)}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap items-end gap-2">
                <Input
                  label={m.billing.topupAmount}
                  value={topupToman}
                  onChange={(event) => setTopupToman(event.target.value)}
                  inputMode="numeric"
                  placeholder="۵۰٬۰۰۰"
                />
                <Button size="sm" variant="secondary" loading={topupBusy} onClick={() => void buyTopup()}>
                  {m.billing.topupButton}
                </Button>
              </div>
              {topupError ? (
                <Alert tone="error" className="mt-3">
                  {topupError}
                </Alert>
              ) : null}
              {wallet.transactions.length === 0 ? (
                <p className="mt-4 text-xs text-text-muted">
                  {m.billing.walletEmptyTx}
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-border">
                  {wallet.transactions.map((transaction) => (
                    <li
                      key={transaction.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <span className="min-w-0 flex-1 truncate text-text">
                        {transaction.reason}
                      </span>
                      <span className="shrink-0 text-[11px] text-text-muted">
                        {formatDate(transaction.createdAt, locale)}
                      </span>
                      <span
                        className={
                          transaction.amountRial >= 0
                            ? "shrink-0 font-bold tabular-nums text-success"
                            : "shrink-0 font-bold tabular-nums text-danger"
                        }
                      >
                        {formatToman(transaction.amountRial, locale, m.common.toman)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </Card>
      </section>

      <section className="mt-8" aria-labelledby="invoices-heading">
        <h2 id="invoices-heading" className="flex items-center gap-2 text-lg font-extrabold text-text">
          <Icon name="file" size={18} className="text-iris" />
          {m.billing.invoicesTitle}
        </h2>
        <div className="mt-3">
          {invoicesLoading ? (
            <Card>
              <SkeletonRows rows={3} />
            </Card>
          ) : invoicesError ? (
            <Alert
              tone="error"
              action={
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void loadInvoices()}
                >
                  {m.common.retry}
                </Button>
              }
            >
              {invoicesError}
            </Alert>
          ) : invoices.length === 0 ? (
            <EmptyState icon="file" title={m.billing.invoicesEmpty} />
          ) : (
            <Table caption={m.billing.invoicesTitle}>
              <thead>
                <tr>
                  <Th>{m.billing.invoiceNumber}</Th>
                  <Th>{m.billing.invoiceAmount}</Th>
                  <Th>{m.billing.invoiceDate}</Th>
                  <Th>
                    <span className="sr-only">{m.billing.download}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <Td>
                      <bdi dir="ltr" className="font-mono text-xs">
                        {invoice.number}
                      </bdi>
                    </Td>
                    <Td className="tabular-nums">{formatToman(invoice.amountRial, locale, m.common.toman)}</Td>
                    <Td className="text-xs text-text-muted">
                      {formatDate(invoice.issuedAt, locale)}
                    </Td>
                    <Td>
                      <a
                        href={invoice.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-bold text-link hover:underline"
                      >
                        {m.billing.download}
                      </a>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </section>
    </div>
  );
}
