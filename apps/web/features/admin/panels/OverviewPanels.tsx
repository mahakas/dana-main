"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { auditActionLabel } from "@/lib/audit";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber, formatShortDate, formatToman } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { AdminOverview, BroadcastResult } from "@/lib/types";
import type { AdminTab } from "./shared";

const ROLES = ["student", "parent", "teacher", "admin"] as const;

function StatCard({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: IconName;
  label: string;
  value: string;
  hint?: string;
  tone: string;
}) {
  return (
    <div className="rounded-[14px] border border-border bg-surface-2/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-muted">{label}</span>
        <span className={cn("grid h-8 w-8 place-items-center rounded-[10px]", tone)}>
          <Icon name={icon} size={15} />
        </span>
      </div>
      <p className="mt-2 text-xl font-extrabold tabular-nums text-text">{value}</p>
      {hint ? <p className="mt-1 text-[10px] text-text-muted">{hint}</p> : null}
    </div>
  );
}

/** نمای کلی ادمین: آمار کاربران، درآمد، مصرف AI و کارهای در انتظار. */
export function AdminOverviewPanel({ tabHref }: { tabHref: (tab: AdminTab) => string }) {
  const m = useMessages();
  const locale = useLocale();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiFetch<AdminOverview>("/admin/overview"));
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.overviewError));
    } finally {
      setLoading(false);
    }
  }, [m.admin.overviewError]);

  useEffect(() => {
    void load();
  }, [load]);

  const currency = (rial: number) => formatToman(rial, locale, locale === "en" ? "Toman" : "تومان");
  const maxSeries = Math.max(1, ...(data?.series ?? []).map((entry) => Math.max(entry.signups, entry.messages)));

  const tasks: Array<{ label: string; value: number; tone: string; href?: string }> = data
    ? [
        { label: m.admin.overviewTaskSupport, value: data.tasks.openSupport, tone: "text-warning", href: tabHref("support") },
        { label: m.admin.overviewTaskRoles, value: data.tasks.pendingRoleRequests, tone: "text-link", href: tabHref("roleRequests") },
        { label: m.admin.overviewTaskRefunds, value: data.tasks.pendingRefunds, tone: "text-accent", href: tabHref("refunds") },
        { label: m.admin.overviewTaskOrders, value: data.tasks.pendingOrders, tone: "text-iris", href: tabHref("orders") },
        { label: m.admin.overviewTaskMaterials, value: data.tasks.failedMaterials, tone: "text-danger" },
      ]
    : [];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>{m.admin.overviewTitle}</CardTitle>
            <CardDescription>{m.admin.overviewHint}</CardDescription>
          </div>
          <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}>
            <Icon name="refresh" size={14} />
            {m.admin.overviewRefresh}
          </Button>
        </div>

        {error ? (
          <div className="mt-4">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}

        {loading && !data ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-24 animate-pulse rounded-[14px] bg-surface-2" />
            ))}
          </div>
        ) : data ? (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                icon="users"
                label={m.admin.overviewUsers}
                value={formatNumber(data.totals.users, locale)}
                hint={fill(m.admin.overviewNewUsers, { count: formatNumber(data.totals.newUsers7d, locale) })}
                tone="bg-primary-soft text-link"
              />
              <StatCard
                icon="users"
                label={`${m.labels.roles.teacher} / ${m.labels.roles.parent}`}
                value={`${formatNumber(data.totals.teachers, locale)} / ${formatNumber(data.totals.parents, locale)}`}
                tone="bg-aqua-soft text-aqua"
              />
              <StatCard
                icon="wallet"
                label={m.admin.overviewRevenue30}
                value={currency(data.revenue.last30d)}
                hint={fill(m.admin.overviewPaidOrders, { count: formatNumber(data.revenue.paidOrders, locale) })}
                tone="bg-gold-soft text-accent"
              />
              <StatCard
                icon="credit"
                label={m.admin.overviewRevenue24}
                value={currency(data.revenue.last24h)}
                hint={`${m.admin.overviewRevenueAll}: ${currency(data.revenue.allTime)}`}
                tone="bg-iris-soft text-iris"
              />
              <StatCard
                icon="book"
                label={m.admin.overviewMaterials}
                value={formatNumber(data.totals.materials, locale)}
                tone="bg-primary-soft text-link"
              />
              <StatCard
                icon="chat"
                label={m.admin.overviewMessages}
                value={formatNumber(data.totals.messages, locale)}
                tone="bg-aqua-soft text-aqua"
              />
              <StatCard
                icon="spark"
                label={m.admin.overviewAi}
                value={formatNumber(data.ai.events24h, locale)}
                hint={`${formatNumber(data.ai.tokensIn24h, locale)} / ${formatNumber(data.ai.tokensOut24h, locale)}`}
                tone="bg-iris-soft text-iris"
              />
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
              <section className="rounded-[14px] border border-border p-4">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
                  <Icon name="trend" size={16} className="text-aqua" />
                  {m.admin.overviewSeries}
                </h3>
                <div className="mt-4 flex h-36 items-end gap-1.5" role="img" aria-label={m.admin.overviewSeries}>
                  {data.series.map((entry) => (
                    <div key={entry.day} className="flex h-full min-w-0 flex-1 items-end justify-center gap-[2px]">
                      <div
                        className="w-1/2 max-w-2.5 rounded-t-[3px] bg-primary/70 transition-colors hover:bg-primary"
                        style={{ height: `${Math.max(2, (entry.messages / maxSeries) * 100)}%` }}
                        title={`${formatShortDate(entry.day, locale)} · ${m.admin.overviewMessages}: ${formatNumber(entry.messages, locale)}`}
                      />
                      <div
                        className="w-1/2 max-w-2.5 rounded-t-[3px] bg-aqua/70 transition-colors hover:bg-aqua"
                        style={{ height: `${Math.max(2, (entry.signups / maxSeries) * 100)}%` }}
                        title={`${formatShortDate(entry.day, locale)} · ${m.admin.overviewSignups}: ${formatNumber(entry.signups, locale)}`}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-text-muted">
                  <span>{formatShortDate(data.series[0]?.day, locale)}</span>
                  <span className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-primary" /> {m.admin.overviewMessages}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-aqua" /> {m.admin.overviewSignups}
                    </span>
                  </span>
                  <span>{formatShortDate(data.series[data.series.length - 1]?.day, locale)}</span>
                </div>
              </section>

              <section className="rounded-[14px] border border-border p-4">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
                  <Icon name="alert" size={16} className="text-warning" />
                  {m.admin.overviewTasks}
                </h3>
                <ul className="mt-3 space-y-1.5">
                  {tasks.map((task) => {
                    const row = (
                      <>
                        <span className="text-text-muted">{task.label}</span>
                        <span className={cn("font-extrabold tabular-nums", task.value > 0 ? task.tone : "text-text-muted")}>
                          {formatNumber(task.value, locale)}
                        </span>
                      </>
                    );
                    return (
                      <li key={task.label}>
                        {task.href ? (
                          <Link
                            href={task.href}
                            className="flex items-center justify-between gap-2 rounded-[8px] px-1 py-0.5 text-xs transition-colors hover:bg-surface-2"
                          >
                            {row}
                          </Link>
                        ) : (
                          <span className="flex items-center justify-between gap-2 px-1 text-xs">{row}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>

            <section className="mt-4 rounded-[14px] border border-border p-4">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
                <Icon name="shield" size={16} className="text-link" />
                {m.admin.overviewAudit}
              </h3>
              {data.recentAudit.length === 0 ? (
                <p className="mt-3 text-xs text-text-muted">{m.admin.overviewNoAudit}</p>
              ) : (
                <ul className="mt-3 divide-y divide-border/60">
                  {data.recentAudit.map((entry) => (
                    <li key={entry.id}>
                      <Link
                        href={tabHref("audit")}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] px-1 py-2 text-[11px] transition-colors hover:bg-surface-2"
                      >
                        <span className="font-semibold text-text">{auditActionLabel(entry.action, m)}</span>
                        <span className="text-text-muted">
                          {entry.actorName ?? "—"} · {formatDateTime(entry.createdAt, locale)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </Card>
    </div>
  );
}

/** اطلاع‌رسانی گروهی: ساخت اعلان برای همه یا یک نقش با دلیل ادمین. */
export function AdminBroadcastPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [audience, setAudience] = useState<"" | (typeof ROLES)[number]>("");
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<BroadcastResult | null>(null);

  async function send(confirmed = false) {
    if (title.trim().length < 3 || reason.trim().length < 5) {
      setError(m.admin.broadcastRequired);
      return;
    }
    if (link.trim() && !link.trim().startsWith("/")) {
      setError(m.admin.broadcastLinkHint);
      return;
    }
    if (!confirmed) {
      setError(null);
      setConfirming(true);
      return;
    }
    setSending(true);
    setConfirming(false);
    setError(null);
    try {
      const result = await apiFetch<BroadcastResult>("/admin/notifications/broadcast", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: {
          title: title.trim(),
          body: body.trim(),
          ...(link.trim() ? { link: link.trim() } : {}),
          ...(audience ? { role: audience } : {}),
        },
      });
      setLastResult(result);
      toast(fill(m.admin.broadcastDone, { count: formatNumber(result.recipients, locale) }), "success");
      setTitle("");
      setBody("");
      setLink("");
    } catch (sendError) {
      setError(errorMessage(sendError, m.admin.broadcastError));
    } finally {
      setSending(false);
    }
  }

  return (
    <Card>
      <CardTitle>{m.admin.broadcastTitle}</CardTitle>
      <CardDescription>{m.admin.broadcastHint}</CardDescription>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-3">
          <Input
            label={m.admin.broadcastTitleLabel}
            value={title}
            maxLength={120}
            hint={`${formatNumber(title.length, locale)} / ${formatNumber(120, locale)}`}
            onChange={(event) => {
              setTitle(event.target.value);
              setConfirming(false);
            }}
          />
          <Textarea
            label={m.admin.broadcastBodyLabel}
            value={body}
            rows={5}
            maxLength={1000}
            hint={`${formatNumber(body.length, locale)} / ${formatNumber(1000, locale)}`}
            onChange={(event) => {
              setBody(event.target.value);
              setConfirming(false);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label={m.admin.broadcastLinkLabel}
              hint={m.admin.broadcastLinkHint}
              value={link}
              maxLength={200}
              dir="ltr"
              onChange={(event) => setLink(event.target.value)}
            />
            <div>
              <label htmlFor="broadcast-audience" className="text-xs font-semibold text-text-muted">
                {m.admin.broadcastAudience}
              </label>
              <select
                id="broadcast-audience"
                value={audience}
                onChange={(event) => setAudience(event.target.value as typeof audience)}
                className="mt-1 h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text focus:border-primary focus:outline-none"
              >
                <option value="">{m.admin.broadcastAll}</option>
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {m.labels.roles[role]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Input
            label={m.admin.broadcastReason}
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />

          {error ? <Alert tone="error">{error}</Alert> : null}

          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] leading-6 text-text-muted">
              {audience ? m.labels.roles[audience] : m.admin.broadcastAll}
            </p>
            <Button loading={sending} disabled={confirming} onClick={() => void send()}>
              <Icon name="send" size={15} />
              {m.admin.broadcastSend}
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          {confirming ? (
            <div className="rounded-[14px] border border-warning/30 bg-warning/10 p-4 text-xs text-text">
              <p className="font-bold">{m.admin.broadcastConfirmTitle}</p>
              <p className="mt-1 leading-6 text-text-muted">{m.admin.broadcastConfirmHint}</p>
              <dl className="mt-2 space-y-1">
                <div className="flex justify-between gap-2">
                  <dt className="text-text-muted">{m.admin.broadcastAudience}</dt>
                  <dd className="font-semibold">{audience ? m.labels.roles[audience] : m.admin.broadcastAll}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-text-muted">{m.admin.broadcastTitleLabel}</dt>
                  <dd className="min-w-0 truncate font-semibold">{title.trim()}</dd>
                </div>
                {link.trim() ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-muted">{m.admin.broadcastLinkLabel}</dt>
                    <dd dir="ltr" className="min-w-0 truncate font-mono">{link.trim()}</dd>
                  </div>
                ) : null}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" loading={sending} onClick={() => void send(true)}>
                  <Icon name="send" size={14} />
                  {m.admin.broadcastConfirmSend}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                  {m.common.cancel}
                </Button>
              </div>
            </div>
          ) : null}
          {lastResult ? (
            <div className="rounded-[14px] border border-success/30 bg-success/10 p-4 text-xs text-text">
              <p className="font-bold text-success">
                {fill(m.admin.broadcastDone, { count: formatNumber(lastResult.recipients, locale) })}
              </p>
            </div>
          ) : null}
          <div className="rounded-[14px] border border-border bg-surface-2/40 p-4">
            <p className="text-[11px] font-bold text-text-muted">{m.admin.broadcastPreview}</p>
            <div className="mt-2 rounded-[12px] border border-border bg-surface px-3 py-2.5">
              <p className="text-sm font-bold text-text">{title.trim() || m.admin.broadcastPreviewTitle}</p>
              {body.trim() ? <p className="mt-1 whitespace-pre-line text-xs leading-6 text-text-muted">{body.trim()}</p> : null}
              {link.trim() ? (
                <p className="mt-1.5 text-[10px] text-link" dir="ltr">
                  {link.trim()}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
