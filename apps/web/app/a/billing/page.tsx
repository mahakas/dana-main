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
import { saveUser } from "@/lib/session";
import { errorMessage, formatDate, formatToman } from "@/lib/format";
import { planDisplayName } from "@/lib/plan";
import { useMessages, useLocale } from "@/lib/locale-context";
import type {
  Invoice,
  Order,
  OrderStatus,
  PaymentCard,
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
  const [confirmPlan, setConfirmPlan] = useState<Plan | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [gateway, setGateway] = useState<"zarinpal" | "zibal" | "card">("zarinpal");
  const [cardInfo, setCardInfo] = useState<{ enabled: boolean; cards: PaymentCard[] } | null>(null);
  const [cardPayment, setCardPayment] = useState<{ paymentId: string; amountRial: number } | null>(null);
  const [trackingRef, setTrackingRef] = useState("");
  const [payerLast4, setPayerLast4] = useState("");
  const [cardNote, setCardNote] = useState("");
  const [cardBusy, setCardBusy] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [cardSuccess, setCardSuccess] = useState(false);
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
    // پلن نمایشی در نسخهٔ ذخیره‌شده ممکن است قدیمی باشد؛ تازه‌سازی از سرور.
    apiFetch<User>("/me")
      .then((fresh) => {
        setUser(fresh);
        saveUser(fresh);
      })
      .catch(() => undefined);
    void loadPlans();
    void loadWallet();
    void loadInvoices();
    apiFetch<{ enabled: boolean; cards: PaymentCard[] }>("/payments/card-to-card")
      .then((result) => setCardInfo(result))
      .catch(() => setCardInfo({ enabled: false, cards: [] }));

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

  // پیام نتیجهٔ خرید خودکار بعد از ۲۰ ثانیه بسته می‌شود؛ کاربر هم می‌تواند زودتر ببندد.
  useEffect(() => {
    if (!orderNotice) return;
    const timer = window.setTimeout(() => setOrderNotice(null), 20_000);
    return () => window.clearTimeout(timer);
  }, [orderNotice]);

  useEffect(() => {
    if (!cardSuccess) return;
    const timer = window.setTimeout(() => setCardSuccess(false), 20_000);
    return () => window.clearTimeout(timer);
  }, [cardSuccess]);

  async function buyPlan(plan: Plan) {
    setBuyingId(plan.id);
    setPayError(null);
    setConfirmPlan(null);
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
      } else if (gateway === "card") {
        setCardPayment({ paymentId: payment.paymentId, amountRial: payment.amountRial ?? order.amountRial });
        setCardSuccess(false);
        setCardError(null);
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
      } else if (gateway === "card") {
        setCardPayment({
          paymentId: payment.paymentId,
          amountRial: payment.amountRial ?? Math.round(toman * 10),
        });
        setCardSuccess(false);
        setCardError(null);
      }
    } catch (topupFailure) {
      setTopupError(errorMessage(topupFailure, m.billing.topupError));
    } finally {
      setTopupBusy(false);
    }
  }

  async function submitCardReceipt() {
    if (!cardPayment) return;
    setCardError(null);
    const normalizedRef = trackingRef
      .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
      .replace(/[^0-9A-Za-z]/g, "");
    if (normalizedRef.length < 5 || normalizedRef.length > 40) {
      setCardError(m.billing.cardTrackingRequired);
      return;
    }
    setCardBusy(true);
    try {
      await apiFetch(`/payments/${cardPayment.paymentId}/card-receipt`, {
        method: "POST",
        body: {
          trackingRef: trackingRef.trim(),
          ...(payerLast4.trim() ? { payerCardLast4: payerLast4.trim() } : {}),
          ...(cardNote.trim() ? { note: cardNote.trim() } : {}),
        },
      });
      setCardSuccess(true);
      setTrackingRef("");
      setPayerLast4("");
      setCardNote("");
    } catch (receiptError) {
      setCardError(errorMessage(receiptError, m.common.error));
    } finally {
      setCardBusy(false);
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
            <Alert tone={noticeTone} onClose={() => setOrderNotice(null)} closeLabel={m.common.close}>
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

      {confirmPlan ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setConfirmPlan(null)}
        >
          <div className="w-full max-w-md" onClick={(event) => event.stopPropagation()}>
            <Card>
              <CardTitle as="h2" className="text-base">{m.billing.confirmTitle}</CardTitle>
              <p className="mt-2 text-xs leading-6 text-text-muted">{m.billing.confirmBody}</p>
              <dl className="mt-3 space-y-1.5 rounded-[12px] border border-border bg-surface-2/40 p-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-text-muted">{m.billing.plansTitle}</dt>
                  <dd className="font-bold text-text">{confirmPlan.title}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-text-muted">{m.labels.intervals[confirmPlan.interval]}</dt>
                  <dd className="font-extrabold tabular-nums text-text">
                    {formatToman(confirmPlan.priceRial, locale, m.common.toman)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-text-muted">{m.billing.confirmGateway}</dt>
                  <dd className="font-bold text-text">{m.labels.gateway[gateway]}</dd>
                </div>
              </dl>
              {gateway === "card" ? (
                <p className="mt-3 text-xs leading-6 text-text-muted">{m.billing.confirmCardNote}</p>
              ) : null}
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmPlan(null)}
                >
                  {m.common.cancel}
                </Button>
                <Button
                  size="sm"
                  loading={buyingId === confirmPlan.id}
                  onClick={() => void buyPlan(confirmPlan)}
                >
                  {m.billing.confirmPay}
                </Button>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      <Reveal y={10}>
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard
          label={m.billing.currentPlan}
          value={planDisplayName(user?.plan, { planFree: m.billing.currentPlanFree, planPlus: m.shell.planPlus, planPro: m.shell.planPro })}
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
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[14px] border border-border bg-surface-2/40 px-4 py-3">
          <label htmlFor="billing-gateway" className="text-base font-extrabold text-text">
            {m.billing.gatewayLabel}
          </label>
          <select
            id="billing-gateway"
            value={gateway}
            onChange={(event) => setGateway(event.target.value as "zarinpal" | "zibal" | "card")}
            className="h-12 min-w-[220px] flex-1 rounded-[12px] border border-border bg-surface px-4 text-base font-bold text-text focus:border-primary focus:outline-none sm:flex-none"
          >
            <option value="zarinpal">{m.labels.gateway.zarinpal}</option>
            <option value="zibal">{m.labels.gateway.zibal}</option>
            <option value="card">{m.labels.gateway.card}</option>
          </select>
        </div>
        {gateway === "card" ? (
          <Card className="mt-4">
            <CardTitle as="h3" className="text-sm">
              {m.billing.cardTitle}
            </CardTitle>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.billing.cardSubtitle}</p>
            {cardInfo === null ? (
              <SkeletonRows rows={2} />
            ) : !cardInfo.enabled || cardInfo.cards.length === 0 ? (
              <Alert tone="warning" className="mt-3">
                {m.billing.cardNoCards}
              </Alert>
            ) : (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {cardInfo.cards.map((card) => (
                  <li key={card.id} className="rounded-[12px] border border-border bg-surface-2/40 p-3 text-xs">
                    <bdi dir="ltr" className="block font-mono text-sm font-bold tracking-wider text-text">
                      {card.cardNumber.replace(/(\d{4})(?=\d)/g, "$1 ")}
                    </bdi>
                    <span className="mt-1 block text-text-muted">
                      {m.billing.cardHolder}: <b className="text-text">{card.holderName}</b>
                    </span>
                    {card.bankName ? (
                      <span className="mt-0.5 block text-text-muted">
                        {m.billing.cardBank}: <b className="text-text">{card.bankName}</b>
                      </span>
                    ) : null}
                    {card.iban ? (
                      <span className="mt-0.5 block text-text-muted">
                        {m.billing.cardIban}: <bdi dir="ltr" className="font-mono text-text">{card.iban}</bdi>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {cardPayment ? (
              <form
                className="mt-4 flex flex-col gap-3 border-t border-border/70 pt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitCardReceipt();
                }}
              >
                <p className="text-xs font-bold text-text">
                  {m.billing.cardPaymentHint.replace(
                    "{amount}",
                    formatToman(cardPayment.amountRial, locale, m.common.toman),
                  )}
                </p>
                <Input
                  label={m.billing.cardTrackingLabel}
                  value={trackingRef}
                  onChange={(event) => setTrackingRef(event.target.value)}
                  placeholder={m.billing.cardTrackingPlaceholder}
                  dir="ltr"
                  maxLength={60}
                />
                <Input
                  label={m.billing.cardLast4Label}
                  value={payerLast4}
                  onChange={(event) => setPayerLast4(event.target.value.replace(/[^\d]/g, "").slice(0, 4))}
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={4}
                />
                <Input
                  label={m.billing.cardNoteLabel}
                  value={cardNote}
                  onChange={(event) => setCardNote(event.target.value)}
                  placeholder={m.billing.cardNotePlaceholder}
                  maxLength={300}
                />
                {cardError ? <Alert tone="error">{cardError}</Alert> : null}
                {cardSuccess ? (
                  <Alert tone="success" onClose={() => setCardSuccess(false)} closeLabel={m.common.close}>
                    {m.billing.cardSubmitted}
                  </Alert>
                ) : null}
                <Button type="submit" size="sm" loading={cardBusy}>
                  {cardBusy ? m.billing.cardSubmitting : m.billing.cardSubmit}
                </Button>
              </form>
            ) : null}
          </Card>
        ) : null}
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
                const isCurrent = (user?.plan ?? "free") === plan.code;
                const highlighted = index === 1 && !isCurrent;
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
                    <h3 className="relative mt-2 flex flex-wrap items-center gap-2 text-base font-extrabold text-text">
                      {highlighted ? <Icon name="spark" size={16} className="text-link" /> : null}
                      {plan.title}
                      {isCurrent ? (
                        <span className="rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success">
                          {m.billing.currentPlanBadge}
                        </span>
                      ) : null}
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
                      onClick={() => setConfirmPlan(plan)}
                    >
                      {plan.priceRial === 0
                        ? m.common.free
                        : isCurrent
                          ? m.billing.renew
                          : m.billing.choose}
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
