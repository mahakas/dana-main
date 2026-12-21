"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import type { AdminAiKey, AdminAiStatus, AdminAiUsage } from "@/lib/types";

type PendingAction = { id: string; kind: "block" | "unblock" | "delete" } | null;

function SummaryTile({ label, value, tone }: { label: string; value: string; tone?: "success" | "danger" }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <p className="text-xs text-text-muted">{label}</p>
      <p
        className={
          tone === "success"
            ? "mt-1 text-lg font-extrabold text-success"
            : tone === "danger"
              ? "mt-1 text-lg font-extrabold text-danger"
              : "mt-1 text-lg font-extrabold text-text"
        }
      >
        {value}
      </p>
    </div>
  );
}

/** تب «هوش مصنوعی»: مدیریت دروازهٔ LiteLLM بدون نمایش کلید اصلی به مرورگر. */
export function AiGatewayPanel() {
  const m = useMessages();
  const { toast } = useToast();
  const [status, setStatus] = useState<AdminAiStatus | null>(null);
  const [keys, setKeys] = useState<AdminAiKey[]>([]);
  const [usage, setUsage] = useState<AdminAiUsage | null>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [alias, setAlias] = useState("");
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [maxBudget, setMaxBudget] = useState("");
  const [rpmLimit, setRpmLimit] = useState("");
  const [tpmLimit, setTpmLimit] = useState("");
  const [createReason, setCreateReason] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [actionReason, setActionReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [nextStatus, nextKeys, nextUsage] = await Promise.all([
        apiFetch<AdminAiStatus>("/admin/ai/status"),
        apiFetch<{ keys: AdminAiKey[] }>("/admin/ai/keys"),
        apiFetch<AdminAiUsage>(`/admin/ai/usage?days=${days}`),
      ]);
      setStatus(nextStatus);
      setKeys(nextKeys.keys);
      setUsage(nextUsage);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.aiError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  async function createKey() {
    const reason = createReason.trim();
    if (reason.length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    if (alias.trim().length < 2 || selectedModels.length === 0) {
      setError(m.admin.aiInvalidKey);
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const created = await apiFetch<{ key: string }>("/admin/ai/keys", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
        body: {
          alias: alias.trim(),
          models: selectedModels,
          ...(maxBudget.trim() ? { maxBudgetUsd: Number(maxBudget) } : {}),
          ...(rpmLimit.trim() ? { rpmLimit: Number(rpmLimit) } : {}),
          ...(tpmLimit.trim() ? { tpmLimit: Number(tpmLimit) } : {}),
        },
      });
      setCreatedKey(created.key);
      setAlias("");
      setSelectedModels([]);
      setMaxBudget("");
      setRpmLimit("");
      setTpmLimit("");
      setCreateReason("");
      toast(m.admin.aiKeyCreated, "success");
      await loadAll();
    } catch (createError) {
      setError(errorMessage(createError, m.admin.aiError));
    } finally {
      setCreating(false);
    }
  }

  async function runAction() {
    if (!pending) return;
    const reason = actionReason.trim();
    if (reason.length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setBusyId(pending.id);
    setError(null);
    try {
      await apiFetch(`/admin/ai/keys/${pending.id}/${pending.kind}`, {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
      });
      toast(
        pending.kind === "block" ? m.admin.aiKeyBlocked : pending.kind === "unblock" ? m.admin.aiKeyUnblocked : m.admin.aiKeyDeleted,
        "success",
      );
      setPending(null);
      setActionReason("");
      await loadAll();
    } catch (actionError) {
      setError(errorMessage(actionError, m.admin.aiError));
    } finally {
      setBusyId(null);
    }
  }

  const modelNames = status?.models.map((model) => model.name) ?? [];

  return (
    <div>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm" as="h3">
              {m.admin.aiTitle}
            </CardTitle>
            <CardDescription>{m.admin.aiHint}</CardDescription>
          </div>
          <Badge tone={status?.healthy ? "success" : "danger"}>
            {status?.healthy ? m.admin.aiHealthy : m.admin.aiUnhealthy}
          </Badge>
        </div>
        {error ? (
          <div className="mt-3">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}
        {loading ? (
          <div className="mt-4">
            <SkeletonRows rows={3} />
          </div>
        ) : (
          <>
            <div className="mt-4 grid gap-2 sm:grid-cols-4">
              <SummaryTile
                label={m.admin.aiStatusLabel}
                value={status?.healthy ? m.admin.aiHealthy : m.admin.aiUnhealthy}
                tone={status?.healthy ? "success" : "danger"}
              />
              <SummaryTile label={m.admin.aiModelsCount} value={String(status?.models.length ?? 0)} />
              <SummaryTile label={m.admin.aiKeysCount} value={String(status?.keysCount ?? 0)} />
              <SummaryTile
                label={m.admin.aiUsagePeriod.replace("{days}", String(days))}
                value={`${formatNumber(usage?.totals.toman ?? 0)} ${m.admin.aiToman}`}
              />
            </div>
            {status?.error ? (
              <p className="mt-2 text-xs text-danger">{status.error}</p>
            ) : null}
          </>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle className="text-sm" as="h3">
          {m.admin.aiModelsTitle}
        </CardTitle>
        <CardDescription>{m.admin.aiModelsHint}</CardDescription>
        {loading ? (
          <div className="mt-4">
            <SkeletonRows rows={2} />
          </div>
        ) : modelNames.length === 0 ? (
          <EmptyState title={m.admin.aiModelsEmpty} />
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {status?.models.map((model) => (
              <span
                key={model.name}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs text-text"
                title={model.upstream}
              >
                <span className="font-bold" dir="ltr">
                  {model.name}
                </span>
                <span className="text-text-muted" dir="ltr">
                  {model.upstream}
                </span>
              </span>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle className="text-sm" as="h3">
          {m.admin.aiCreateTitle}
        </CardTitle>
        <CardDescription>{m.admin.aiCreateHint}</CardDescription>
        {createdKey ? (
          <div className="mt-3 rounded-lg border border-success/40 bg-success/5 p-3">
            <p className="text-sm font-bold text-text">{m.admin.aiKeyOnce}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-surface px-2 py-1 text-xs" dir="ltr">
                {createdKey}
              </code>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(createdKey);
                  toast(m.admin.aiCopied, "success");
                }}
              >
                {m.admin.aiCopy}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setCreatedKey(null)}>
                {m.admin.aiDismiss}
              </Button>
            </div>
          </div>
        ) : null}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Input
            label={m.admin.aiKeyAlias}
            value={alias}
            onChange={(event) => setAlias(event.target.value)}
            placeholder={m.admin.aiKeyAliasPlaceholder}
            maxLength={60}
          />
          <Input
            label={m.admin.aiBudgetUsd}
            value={maxBudget}
            onChange={(event) => setMaxBudget(event.target.value)}
            inputMode="decimal"
            dir="ltr"
            hint={m.admin.aiBudgetHint}
          />
          <Input
            label={m.admin.aiRpm}
            value={rpmLimit}
            onChange={(event) => setRpmLimit(event.target.value)}
            inputMode="numeric"
            dir="ltr"
          />
          <Input
            label={m.admin.aiTpm}
            value={tpmLimit}
            onChange={(event) => setTpmLimit(event.target.value)}
            inputMode="numeric"
            dir="ltr"
          />
        </div>
        <div className="mt-3">
          <p className="mb-1.5 text-sm font-semibold text-text">{m.admin.aiAllowedModels}</p>
          <div className="flex flex-wrap gap-2">
            {modelNames.map((name) => (
              <label key={name} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs">
                <input
                  type="checkbox"
                  checked={selectedModels.includes(name)}
                  onChange={(event) =>
                    setSelectedModels((current) =>
                      event.target.checked ? [...current, name] : current.filter((item) => item !== name),
                    )
                  }
                />
                <span dir="ltr">{name}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Input
            label={m.admin.aiReason}
            value={createReason}
            onChange={(event) => setCreateReason(event.target.value)}
            maxLength={300}
          />
          <Button size="sm" loading={creating} onClick={() => void createKey()}>
            {m.admin.aiCreateKey}
          </Button>
        </div>
      </Card>

      <Card className="mt-4">
        <CardTitle className="text-sm" as="h3">
          {m.admin.aiKeysTitle}
        </CardTitle>
        <CardDescription>{m.admin.aiKeysHint}</CardDescription>
        {loading ? (
          <div className="mt-4">
            <SkeletonRows rows={3} />
          </div>
        ) : keys.length === 0 ? (
          <EmptyState title={m.admin.aiKeysEmpty} />
        ) : (
          <ul className="mt-3 space-y-2">
            {keys.map((key) => (
              <li key={key.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-text">{key.alias || key.maskedKey}</p>
                    <p className="mt-0.5 text-xs text-text-muted" dir="ltr">
                      {key.maskedKey} · {key.models.join(", ") || "—"}
                    </p>
                  </div>
                  <Badge tone={key.blocked ? "danger" : "success"}>
                    {key.blocked ? m.admin.aiKeyBlockedBadge : m.admin.aiKeyActiveBadge}
                  </Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
                  <span>
                    {m.admin.aiKeySpend}: {formatNumber(key.spendUsd)}
                  </span>
                  <span>
                    {m.admin.aiBudgetUsd}: {key.maxBudgetUsd === null ? m.admin.aiNoLimit : formatNumber(key.maxBudgetUsd)}
                  </span>
                  <span>
                    {m.admin.aiRpm}: {key.rpmLimit ?? m.admin.aiNoLimit}
                  </span>
                  {key.createdAt ? <span>{formatDateTime(key.createdAt)}</span> : null}
                </div>

                {pending?.id === key.id ? (
                  <div className="mt-2 rounded-md border border-warning/40 bg-warning/5 p-2">
                    <p className="text-xs text-text">
                      {pending.kind === "delete" ? m.admin.aiDeleteConfirm : m.admin.aiActionConfirm}
                    </p>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <Input
                        label={m.admin.aiReason}
                        value={actionReason}
                        onChange={(event) => setActionReason(event.target.value)}
                        maxLength={300}
                        className="min-w-48 flex-1"
                      />
                      <Button
                        size="sm"
                        variant={pending.kind === "delete" ? "danger" : "primary"}
                        loading={busyId === key.id}
                        onClick={() => void runAction()}
                      >
                        {m.admin.aiConfirm}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                        {m.common.cancel}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setPending({ id: key.id, kind: key.blocked ? "unblock" : "block" });
                        setActionReason("");
                      }}
                    >
                      {key.blocked ? m.admin.aiUnblock : m.admin.aiBlock}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPending({ id: key.id, kind: "delete" })}>
                      {m.admin.aiDelete}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm" as="h3">
              {m.admin.aiUsageTitle}
            </CardTitle>
            <CardDescription>
              {m.admin.aiUsageHint.replace("{rate}", String(usage?.rate ?? 0))}
            </CardDescription>
          </div>
          <select
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-text focus:border-primary focus:outline-none"
          >
            <option value={7}>۷</option>
            <option value={30}>۳۰</option>
            <option value={90}>۹۰</option>
          </select>
        </div>
        {loading ? (
          <div className="mt-4">
            <SkeletonRows rows={3} />
          </div>
        ) : !usage || usage.rows.length === 0 ? (
          <EmptyState title={m.admin.aiUsageEmpty} />
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-120 text-sm">
              <thead>
                <tr className="border-b border-border text-right text-xs text-text-muted">
                  <th className="py-2 font-semibold">{m.admin.aiUsagePanel}</th>
                  <th className="py-2 font-semibold">{m.admin.aiUsageModel}</th>
                  <th className="py-2 font-semibold">{m.admin.aiUsageRequests}</th>
                  <th className="py-2 font-semibold">{m.admin.aiUsageTokens}</th>
                  <th className="py-2 font-semibold">{m.admin.aiUsageToman}</th>
                </tr>
              </thead>
              <tbody>
                {usage.rows.map((row) => (
                  <tr key={`${row.panel}-${row.model}`} className="border-b border-border/60">
                    <td className="py-2">{row.panel === "master" ? m.admin.aiMasterKey : row.panel}</td>
                    <td className="py-2" dir="ltr">
                      {row.model}
                    </td>
                    <td className="py-2">{formatNumber(row.requests)}</td>
                    <td className="py-2">{formatNumber(row.tokens)}</td>
                    <td className="py-2 font-bold">{formatNumber(row.toman)}</td>
                  </tr>
                ))}
                <tr className="text-sm font-extrabold">
                  <td className="py-2" colSpan={2}>
                    {m.admin.aiUsageTotal}
                  </td>
                  <td className="py-2">{formatNumber(usage.totals.requests)}</td>
                  <td className="py-2">{formatNumber(usage.totals.tokens)}</td>
                  <td className="py-2">{formatNumber(usage.totals.toman)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
