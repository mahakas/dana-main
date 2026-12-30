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
import { useLocale, useMessages } from "@/lib/locale-context";
import type { AdminAiKey, AdminAiModel, AdminAiStatus, AdminAiUsage } from "@/lib/types";

type PendingAction = { id: string; kind: "block" | "unblock" | "delete" } | null;

const PROVIDER_OPTIONS = ["openai", "openai-compatible", "anthropic", "gemini", "deepseek", "openrouter", "ollama"] as const;
const MODE_OPTIONS = ["chat", "embedding", "audio_transcription", "audio_speech", "image_generation", "rerank"] as const;

/** نمونهٔ آدرس هر پرووایدر؛ فقط پیشنهاد است و قابل تغییر. */
const BASE_PLACEHOLDERS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  "openai-compatible": "https://api.example.com/v1",
  anthropic: "https://api.anthropic.com",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/",
  deepseek: "https://api.deepseek.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  ollama: "http://localhost:11434",
};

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
  const locale = useLocale();
  const { toast } = useToast();
  const [status, setStatus] = useState<AdminAiStatus | null>(null);
  const [keys, setKeys] = useState<AdminAiKey[]>([]);
  const [usage, setUsage] = useState<AdminAiUsage | null>(null);
  const [days, setDays] = useState(30);
  const [usageView, setUsageView] = useState<"rows" | "day" | "model" | "panel" | "user">("rows");
  const [cacheReason, setCacheReason] = useState("");
  const [clearingCache, setClearingCache] = useState(false);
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

  // مدیریت پرووایدرها و مدل‌ها
  const [models, setModels] = useState<AdminAiModel[]>([]);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [modelName, setModelName] = useState("");
  const [modelProvider, setModelProvider] = useState<(typeof PROVIDER_OPTIONS)[number]>("openai-compatible");
  const [upstreamModel, setUpstreamModel] = useState("");
  const [apiBase, setApiBase] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [modelMode, setModelMode] = useState<(typeof MODE_OPTIONS)[number]>("chat");
  const [priceInput, setPriceInput] = useState("");
  const [priceOutput, setPriceOutput] = useState("");
  const [modelReason, setModelReason] = useState("");
  const [health, setHealth] = useState<Record<string, { healthy: boolean; error: string | null } | "loading">>({});
  const [savingModel, setSavingModel] = useState(false);
  const [deletingModelId, setDeletingModelId] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [nextStatus, nextKeys, nextUsage, nextModels] = await Promise.all([
        apiFetch<AdminAiStatus>("/admin/ai/status"),
        apiFetch<{ keys: AdminAiKey[] }>("/admin/ai/keys"),
        apiFetch<AdminAiUsage>(`/admin/ai/usage?days=${days}`),
        apiFetch<{ models: AdminAiModel[] }>("/admin/ai/models"),
      ]);
      setStatus(nextStatus);
      setKeys(nextKeys.keys);
      setUsage(nextUsage);
      setModels(nextModels.models);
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

  async function clearResponseCache() {
    const reason = cacheReason.trim();
    if (reason.length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setClearingCache(true);
    setError(null);
    try {
      const result = await apiFetch<{ cleared: number }>("/admin/ai/cache/clear", {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
      });
      toast(m.admin.aiCacheCleared.replace("{count}", String(result.cleared)), "success");
      setCacheReason("");
    } catch (cacheError) {
      setError(errorMessage(cacheError, m.admin.aiCacheClearError));
    } finally {
      setClearingCache(false);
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

  function resetModelForm() {
    setEditingModelId(null);
    setModelName("");
    setUpstreamModel("");
    setApiBase("");
    setApiKey("");
    setModelMode("chat");
    setPriceInput("");
    setPriceOutput("");
    setModelReason("");
  }

  function startEditModel(model: AdminAiModel) {
    setEditingModelId(model.id ?? null);
    setModelName(model.name);
    setModelProvider((model.provider as (typeof PROVIDER_OPTIONS)[number]) ?? "openai");
    setUpstreamModel(model.upstream.includes("/") ? model.upstream.split("/").slice(1).join("/") : model.upstream);
    setApiBase(model.apiBase ?? "");
    setApiKey("");
    setModelMode((MODE_OPTIONS.includes(model.mode as never) ? model.mode : "chat") as (typeof MODE_OPTIONS)[number]);
    setPriceInput(model.inputCostPerToken ? String(model.inputCostPerToken * 1_000_000) : "");
    setPriceOutput(model.outputCostPerToken ? String(model.outputCostPerToken * 1_000_000) : "");
    setModelReason("");
  }

  async function testModel(id: string) {
    setHealth((current) => ({ ...current, [id]: "loading" }));
    try {
      const result = await apiFetch<{ healthy: boolean; error: string | null }>(`/admin/ai/models/${id}/health`);
      setHealth((current) => ({ ...current, [id]: result }));
    } catch (testError) {
      setHealth((current) => ({
        ...current,
        [id]: { healthy: false, error: errorMessage(testError, m.admin.aiError) },
      }));
    }
  }

  async function saveModel() {
    const reason = modelReason.trim();
    if (reason.length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    if (!editingModelId && (modelName.trim().length < 2 || upstreamModel.trim().length === 0)) {
      setError(m.admin.aiModelInvalid);
      return;
    }
    setSavingModel(true);
    setError(null);
    try {
      if (editingModelId) {
        await apiFetch(`/admin/ai/models/${editingModelId}/update`, {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
          body: {
            ...(upstreamModel.trim() ? { upstreamModel: upstreamModel.trim() } : {}),
            apiBase: apiBase.trim() ? apiBase.trim() : null,
            ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
            mode: modelMode,
            ...(priceInput.trim() ? { priceInputPerM: Number(priceInput) } : {}),
            ...(priceOutput.trim() ? { priceOutputPerM: Number(priceOutput) } : {}),
          },
        });
        toast(m.admin.aiModelUpdated, "success");
      } else {
        await apiFetch("/admin/ai/models", {
          method: "POST",
          headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
          body: {
            name: modelName.trim(),
            provider: modelProvider,
            upstreamModel: upstreamModel.trim(),
            ...(apiBase.trim() ? { apiBase: apiBase.trim() } : {}),
            ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
            mode: modelMode,
            ...(priceInput.trim() ? { priceInputPerM: Number(priceInput) } : {}),
            ...(priceOutput.trim() ? { priceOutputPerM: Number(priceOutput) } : {}),
          },
        });
        toast(m.admin.aiModelAdded, "success");
      }
      resetModelForm();
      await loadAll();
    } catch (saveError) {
      setError(errorMessage(saveError, m.admin.aiError));
    } finally {
      setSavingModel(false);
    }
  }

  async function deleteModel(id: string) {
    const reason = modelReason.trim();
    if (reason.length < 5) {
      setError(m.admin.reasonRequired);
      return;
    }
    setSavingModel(true);
    setError(null);
    try {
      await apiFetch(`/admin/ai/models/${id}/delete`, {
        method: "POST",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
      });
      toast(m.admin.aiModelDeleted, "success");
      setDeletingModelId(null);
      setModelReason("");
      await loadAll();
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.admin.aiError));
    } finally {
      setSavingModel(false);
    }
  }


  const panelName = (panel: string) => (panel === "master" ? m.admin.aiMasterKey : panel);
  // یک جدول واحد که با انتخاب کاربر بین ردیف خام و تجمیع روز/مدل/کلید/کاربر عوض می‌شود.
  const usageTable = (() => {
    if (!usage) return { columns: [] as string[], rows: [] as string[][] };
    if (usageView === "user") {
      return {
        columns: [m.admin.aiUsageUser, m.admin.aiUsageRequests, m.admin.aiUsageTokens, m.admin.aiUsageToman],
        rows: usage.byUser.map((row) => [
          row.name || m.admin.aiUsageNoUser,
          formatNumber(row.requests),
          formatNumber(row.tokens),
          formatNumber(row.toman),
        ]),
      };
    }
    if (usageView !== "rows") {
      const groups = usageView === "day" ? usage.byDay : usageView === "model" ? usage.byModel : usage.byPanel;
      const label = usageView === "day" ? m.admin.aiUsageDay : usageView === "model" ? m.admin.aiUsageModel : m.admin.aiUsagePanel;
      return {
        columns: [label, m.admin.aiUsageRequests, m.admin.aiUsageTokens, m.admin.aiUsageToman],
        rows: groups.map((group) => [
          usageView === "panel" ? panelName(group.key) : group.key,
          formatNumber(group.requests),
          formatNumber(group.tokens),
          formatNumber(group.toman),
        ]),
      };
    }
    return {
      columns: [
        m.admin.aiUsageDay,
        m.admin.aiUsagePanel,
        m.admin.aiUsageModel,
        m.admin.aiUsageRequests,
        m.admin.aiUsageTokens,
        m.admin.aiUsageToman,
      ],
      rows: usage.rows.map((row) => [
        row.day,
        panelName(row.panel),
        row.model,
        formatNumber(row.requests),
        formatNumber(row.tokens),
        formatNumber(row.toman),
      ]),
    };
  })();

  const modelNames = status?.models.map((model) => model.name) ?? [];
  const modeLabels: Record<string, string> = {
    chat: m.admin.aiModeChat,
    embedding: m.admin.aiModeEmbedding,
    audio_transcription: m.admin.aiModeAudioTranscription,
    audio_speech: m.admin.aiModeAudioSpeech,
    image_generation: m.admin.aiModeImageGeneration,
    rerank: m.admin.aiModeRerank,
  };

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
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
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
        ) : models.length === 0 ? (
          <EmptyState title={m.admin.aiModelsManageEmpty} />
        ) : (
          <ul className="mt-3 space-y-2">
            {models.map((model) => (
              <li key={model.id ?? model.name} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-text" dir="ltr">
                      {model.name}
                    </p>
                    <p className="mt-0.5 break-all text-xs text-text-muted" dir="ltr">
                      {model.upstream}
                      {model.apiBase ? ` · ${model.apiBase}` : ""}
                    </p>
                    {model.inputCostPerToken || model.outputCostPerToken ? (
                      <p className="mt-0.5 text-xs text-text-muted" dir="ltr">
                        {`$${((model.inputCostPerToken ?? 0) * 1_000_000).toLocaleString(locale === "en" ? "en-US" : "fa-IR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / 1M in · $${((model.outputCostPerToken ?? 0) * 1_000_000).toLocaleString(locale === "en" ? "en-US" : "fa-IR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / 1M out`}
                      </p>
                    ) : null}
                    <p className="mt-0.5 text-xs text-text-muted">
                      {m.admin.aiModelKeys}:{" "}
                      {keys
                        .filter((key) => key.models.includes(model.name))
                        .map((key) => key.alias || key.maskedKey)
                        .join(", ") || m.admin.aiModelNoKeys}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="neutral">{modeLabels[model.mode] ?? model.mode}</Badge>
                    <Badge tone={model.dbModel ? "success" : "neutral"}>
                      {model.dbModel ? m.admin.aiModelFromPanel : m.admin.aiModelConfigOnly}
                    </Badge>
                  </div>
                </div>
                {model.id ? (
                  deletingModelId === model.id ? (
                    <div className="mt-2 rounded-md border border-warning/40 bg-warning/5 p-2">
                      <p className="text-xs text-text">{m.admin.aiModelDeleteConfirm}</p>
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <Input
                          label={m.admin.aiReason}
                          value={modelReason}
                          onChange={(event) => setModelReason(event.target.value)}
                          maxLength={300}
                          className="min-w-48 flex-1"
                        />
                        <Button
                          size="sm"
                          variant="danger"
                          loading={savingModel}
                          onClick={() => void deleteModel(model.id as string)}
                        >
                          {m.admin.aiConfirm}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setDeletingModelId(null);
                            setModelReason("");
                          }}
                        >
                          {m.common.cancel}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={health[model.id] === "loading"}
                        onClick={() => void testModel(model.id as string)}
                      >
                        {health[model.id] === "loading" ? m.admin.aiModelTesting : m.admin.aiModelTest}
                      </Button>
                      {model.dbModel ? (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => startEditModel(model)}>
                            {m.admin.aiEdit}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setDeletingModelId(model.id ?? null);
                              setEditingModelId(null);
                              setModelReason("");
                            }}
                          >
                            {m.admin.aiDelete}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  )
                ) : null}
                {model.id && health[model.id] && health[model.id] !== "loading" ? (
                  <p
                    className={
                      (health[model.id] as { healthy: boolean }).healthy
                        ? "mt-2 text-xs text-success"
                        : "mt-2 text-xs text-danger"
                    }
                  >
                    {(health[model.id] as { healthy: boolean }).healthy
                      ? m.admin.aiModelHealthy
                      : `${m.admin.aiModelUnhealthy} ${(health[model.id] as { error: string | null }).error ?? ""}`}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 rounded-lg border border-border p-3">
          <p className="text-sm font-bold text-text">
            {editingModelId ? m.admin.aiModelEditTitle : m.admin.aiAddModel}
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Input
              label={m.admin.aiModelName}
              value={modelName}
              onChange={(event) => setModelName(event.target.value)}
              placeholder={m.admin.aiModelNamePlaceholder}
              maxLength={64}
              dir="ltr"
              disabled={Boolean(editingModelId)}
            />
            <div className="flex w-full flex-col gap-1.5">
              <label htmlFor="ai-provider" className="text-sm font-semibold text-text">
                {m.admin.aiProvider}
              </label>
              <select
                id="ai-provider"
                value={modelProvider}
                onChange={(event) => setModelProvider(event.target.value as (typeof PROVIDER_OPTIONS)[number])}
                disabled={Boolean(editingModelId)}
                className="h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm text-text focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {PROVIDER_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label={m.admin.aiUpstreamModel}
              value={upstreamModel}
              onChange={(event) => setUpstreamModel(event.target.value)}
              placeholder={m.admin.aiUpstreamPlaceholder}
              maxLength={120}
              dir="ltr"
            />
            <Input
              label={m.admin.aiApiBase}
              value={apiBase}
              onChange={(event) => setApiBase(event.target.value)}
              placeholder={BASE_PLACEHOLDERS[modelProvider] ?? "https://api.example.com/v1"}
              maxLength={300}
              dir="ltr"
              hint={m.admin.aiApiBaseHint}
            />
            <Input
              label={m.admin.aiApiKey}
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              maxLength={500}
              dir="ltr"
              autoComplete="off"
              hint={editingModelId ? m.admin.aiApiKeyKeep : m.admin.aiApiKeyHint}
            />
            <Input
              label={m.admin.aiPriceInput}
              value={priceInput}
              onChange={(event) => setPriceInput(event.target.value)}
              inputMode="decimal"
              dir="ltr"
              hint={m.admin.aiPriceHint}
            />
            <Input
              label={m.admin.aiPriceOutput}
              value={priceOutput}
              onChange={(event) => setPriceOutput(event.target.value)}
              inputMode="decimal"
              dir="ltr"
            />
            <div className="flex w-full flex-col gap-1.5">
              <label htmlFor="ai-mode" className="text-sm font-semibold text-text">
                {m.admin.aiMode}
              </label>
              <select
                id="ai-mode"
                value={modelMode}
                onChange={(event) => setModelMode(event.target.value as (typeof MODE_OPTIONS)[number])}
                className="h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm text-text focus:border-primary focus:outline-none"
              >
                {MODE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {modeLabels[value]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <Input
              label={m.admin.aiReason}
              value={modelReason}
              onChange={(event) => setModelReason(event.target.value)}
              maxLength={300}
            />
            <Button size="sm" loading={savingModel} onClick={() => void saveModel()}>
              {editingModelId ? m.admin.aiSaveModel : m.admin.aiAddModel}
            </Button>
            {editingModelId ? (
              <Button size="sm" variant="ghost" onClick={resetModelForm}>
                {m.admin.aiCancelModel}
              </Button>
            ) : null}
          </div>
        </div>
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
                    {m.admin.aiKeySpend}: {formatNumber(key.spendUsd, locale)}
                  </span>
                  <span>
                    {m.admin.aiBudgetUsd}: {key.maxBudgetUsd === null ? m.admin.aiNoLimit : formatNumber(key.maxBudgetUsd, locale)}
                  </span>
                  <span>
                    {m.admin.aiRpm}: {key.rpmLimit === null ? m.admin.aiNoLimit : formatNumber(key.rpmLimit, locale)}
                  </span>
                  {key.createdAt ? <span>{formatDateTime(key.createdAt, locale)}</span> : null}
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
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={usageView}
              onChange={(event) => setUsageView(event.target.value as typeof usageView)}
              aria-label={m.admin.aiUsageView}
              className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-text focus:border-primary focus:outline-none"
            >
              <option value="rows">{m.admin.aiUsageViewRows}</option>
              <option value="day">{m.admin.aiUsageViewDay}</option>
              <option value="model">{m.admin.aiUsageViewModel}</option>
              <option value="panel">{m.admin.aiUsageViewPanel}</option>
              <option value="user">{m.admin.aiUsageViewUser}</option>
            </select>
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
        </div>
        {loading ? (
          <div className="mt-4">
            <SkeletonRows rows={3} />
          </div>
        ) : !usage || (usage.rows.length === 0 && usage.byUser.length === 0) ? (
          <EmptyState title={m.admin.aiUsageEmpty} />
        ) : (
          <div className="mt-3 space-y-2 overflow-x-auto">
            <table className="w-full min-w-120 text-sm">
              <thead>
                <tr className="border-b border-border text-right text-xs text-text-muted">
                  {usageTable.columns.map((column) => (
                    <th key={column} className="py-2 font-semibold">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {usageTable.rows.map((row, rowIndex) => (
                  <tr key={`${usageView}-${rowIndex}`} className="border-b border-border/60">
                    {row.map((cell, cellIndex) => (
                      <td
                        key={cellIndex}
                        className={cellIndex === row.length - 1 ? "py-2 font-bold" : "py-2"}
                        dir={usageView === "rows" && cellIndex === 2 ? "ltr" : undefined}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {usageView === "rows" && (
              <p className="text-sm font-extrabold">
                {m.admin.aiUsageTotal}: {formatNumber(usage.totals.requests)} {m.admin.aiUsageRequests} /{" "}
                {formatNumber(usage.totals.tokens)} {m.admin.aiUsageTokens} /{" "}
                {formatNumber(usage.totals.toman)} {m.admin.aiUsageToman}
              </p>
            )}
            <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
              <Input
                label={m.admin.aiCacheReason}
                value={cacheReason}
                onChange={(event) => setCacheReason(event.target.value)}
                maxLength={200}
              />
              <Button
                variant="danger"
                size="sm"
                loading={clearingCache}
                onClick={() => void clearResponseCache()}
              >
                {m.admin.aiCacheClear}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
