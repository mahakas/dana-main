"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Table, Td, Th } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  VideoAiConfig,
  VideoAiJob,
  VideoAiJobEvent,
  VideoAiJobStatus,
  VideoAiSourceOption,
  VideoAiSources,
  VideoAiStats,
} from "@/lib/types";

const STATUS_TONE: Record<VideoAiJobStatus, BadgeTone> = {
  queued: "neutral",
  script_ready: "neutral",
  storyboard_ready: "neutral",
  preview_ready: "neutral",
  checks_passed: "neutral",
  in_review: "warning",
  approved: "success",
  rejected: "danger",
  published: "success",
  cancelled: "neutral",
  failed: "danger",
};

const STATUSES: VideoAiJobStatus[] = [
  "queued",
  "in_review",
  "approved",
  "published",
  "rejected",
  "cancelled",
  "failed",
];

const CHECK_KEYS = [
  "sourceAttached",
  "scriptNonEmpty",
  "storyboardHasScenes",
  "durationAligned",
  "attributionIncluded",
  "aiDisclosureIncluded",
  "costWithinBudget",
] as const;

type SourceKind = "book_lesson" | "official_exam_question" | "video_item";

function sourceOptions(sources: VideoAiSources | null, kind: SourceKind): VideoAiSourceOption[] {
  if (!sources) return [];
  if (kind === "book_lesson") return sources.bookLessons;
  if (kind === "official_exam_question") return sources.officialQuestions;
  return sources.videos;
}

export function VideoAiPanel() {
  const m = useMessages();
  const t = m.videoAiAdmin;
  const locale = useLocale();
  const { toast } = useToast();

  const [config, setConfig] = useState<VideoAiConfig | null>(null);
  const [sources, setSources] = useState<VideoAiSources | null>(null);
  const [stats, setStats] = useState<VideoAiStats | null>(null);
  const [jobs, setJobs] = useState<VideoAiJob[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [detail, setDetail] = useState<{ job: VideoAiJob; events: VideoAiJobEvent[] } | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const [form, setForm] = useState({
    title: "",
    brief: "",
    language: "fa" as "fa" | "en",
    targetDurationSec: "90",
    sourceKind: "book_lesson" as SourceKind,
    sourceId: "",
    provider: "local",
    model: "template-v1",
    curriculumNode: "",
    idempotencyKey: "",
  });

  const loadAll = useCallback(
    async (status?: string) => {
      const activeStatus = status === undefined ? filterStatus : status;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ limit: "60" });
        if (activeStatus) params.set("status", activeStatus);
        const [configRes, sourcesRes, statsRes, jobsRes] = await Promise.all([
          apiFetch<VideoAiConfig>("/admin/video-ai/config"),
          apiFetch<VideoAiSources>("/admin/video-ai/sources"),
          apiFetch<VideoAiStats>("/admin/video-ai/stats"),
          apiFetch<{ items: VideoAiJob[] }>(`/admin/video-ai/jobs?${params.toString()}`),
        ]);
        setConfig(configRes);
        setSources(sourcesRes);
        setStats(statsRes);
        setJobs(jobsRes.items);
        setForm((prev) => {
          const next = { ...prev };
          if (next.provider === "local" && configRes.providers.length > 0 && !configRes.providers.includes("local")) {
            next.provider = configRes.providers[0] ?? "local";
          }
          if (next.model === "template-v1" && configRes.models.length > 0 && !configRes.models.includes("template-v1")) {
            next.model = configRes.models[0] ?? "template-v1";
          }
          const options = sourceOptions(sourcesRes, next.sourceKind);
          if (!next.sourceId || !options.some((option) => option.id === next.sourceId)) {
            next.sourceId = options[0]?.id ?? "";
          }
          return next;
        });
      } catch (loadError) {
        setError(errorMessage(loadError, t.errorLoad));
      } finally {
        setLoading(false);
      }
    },
    [filterStatus, t.errorLoad],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function needReason(): string | null {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      toast(t.reasonHint, "error");
      return null;
    }
    return trimmed;
  }

  async function loadDetail(id: string): Promise<void> {
    setBusyId(`detail-${id}`);
    try {
      const response = await apiFetch<{ job: VideoAiJob; events: VideoAiJobEvent[] }>(
        `/admin/video-ai/jobs/${id}`,
      );
      setDetail(response);
    } catch (detailError) {
      toast(errorMessage(detailError, t.errorLoad), "error");
    } finally {
      setBusyId(null);
    }
  }

  async function postAction(
    path: string,
    confirmText: string | null,
    body: unknown = {},
  ): Promise<boolean> {
    const trimmed = needReason();
    if (!trimmed) return false;
    if (confirmText && !window.confirm(confirmText)) return false;
    setBusyId(path);
    try {
      await apiFetch(path, {
        method: "POST",
        headers: { "x-admin-reason": encodeHeaderValue(trimmed) },
        body,
      });
      toast(t.actionDone, "success");
      await loadAll();
      if (detail) {
        const refreshed = await apiFetch<{ job: VideoAiJob; events: VideoAiJobEvent[] }>(
          `/admin/video-ai/jobs/${detail.job.id}`,
        );
        setDetail(refreshed);
      }
      return true;
    } catch (actionError) {
      toast(errorMessage(actionError, t.actionFailed), "error");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function createJob(): Promise<void> {
    const trimmed = needReason();
    if (!trimmed) return;
    const sourceId = form.sourceId || sourceOptions(sources, form.sourceKind)[0]?.id || "";
    if (!form.title.trim() || !sourceId) {
      toast(t.sourceSelect, "error");
      return;
    }
    setCreating(true);
    try {
      const body: Record<string, unknown> = {
        title: form.title.trim(),
        brief: form.brief.trim(),
        language: form.language,
        targetDurationSec: Number(form.targetDurationSec) || 90,
        sourceKind: form.sourceKind,
        sourceId,
        curriculumNode: form.curriculumNode.trim(),
        provider: form.provider,
        model: form.model,
      };
      if (form.idempotencyKey.trim()) body.idempotencyKey = form.idempotencyKey.trim();
      const response = await apiFetch<{ job: VideoAiJob }>("/admin/video-ai/jobs", {
        method: "POST",
        headers: { "x-admin-reason": encodeHeaderValue(trimmed) },
        body,
      });
      toast(t.created, "success");
      setForm((prev) => ({
        ...prev,
        title: "",
        brief: "",
        curriculumNode: "",
        idempotencyKey: "",
      }));
      await loadAll();
      await loadDetail(response.job.id);
    } catch (createError) {
      toast(errorMessage(createError, t.actionFailed), "error");
    } finally {
      setCreating(false);
    }
  }

  async function review(job: VideoAiJob, decision: "approve" | "reject"): Promise<void> {
    const notes = (reviewNotes[job.id] ?? "").trim();
    if (notes.length < 3) {
      toast(t.reviewNotes, "error");
      return;
    }
    const ok = await postAction(`/admin/video-ai/jobs/${job.id}/review`, null, { decision, notes });
    if (ok) {
      setReviewNotes((prev) => ({ ...prev, [job.id]: "" }));
    }
  }

  const statusLabel = (status: string): string => {
    const map: Record<string, string> = {
      queued: t.statusQueued,
      script_ready: t.statusScriptReady,
      storyboard_ready: t.statusStoryboardReady,
      preview_ready: t.statusPreviewReady,
      checks_passed: t.statusChecksPassed,
      in_review: t.statusInReview,
      approved: t.statusApproved,
      rejected: t.statusRejected,
      published: t.statusPublished,
      cancelled: t.statusCancelled,
      failed: t.statusFailed,
    };
    return map[status] ?? status;
  };

  const kindLabel = useMemo(
    () => ({
      book_lesson: t.kindBookLesson,
      official_exam_question: t.kindExamQuestion,
      video_item: t.kindVideoItem,
    }),
    [t.kindBookLesson, t.kindExamQuestion, t.kindVideoItem],
  );

  const options = sourceOptions(sources, form.sourceKind);

  const tiles: Array<{ label: string; value: number }> = stats
    ? [
        { label: t.tilesJobs, value: stats.jobs },
        { label: t.tilesQueued, value: stats.queued },
        { label: t.tilesInReview, value: stats.inReview },
        { label: t.tilesApproved, value: stats.approved },
        { label: t.tilesPublished, value: stats.published },
        { label: t.tilesCancelled, value: stats.cancelled },
        { label: t.tilesFailed, value: stats.failed },
        { label: t.tilesEstimated, value: stats.estimatedCostRial },
        { label: t.tilesActual, value: stats.actualCostRial },
        { label: t.tilesToday, value: stats.actualCostTodayRial },
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-extrabold text-text">{t.title}</h1>
        <p className="mt-1 text-sm text-text-muted">{t.subtitle}</p>
      </div>
      <div className="flex items-start gap-2.5 rounded-[14px] border border-aqua/25 bg-aqua-soft/40 p-3.5 text-xs leading-6 text-text-muted">
        <Icon name="info" size={15} className="mt-0.5 shrink-0 text-aqua" />
        <span>{t.notice}</span>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}

      {config ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t.configTitle}</CardTitle>
            <Badge tone={config.enabled ? "success" : "danger"}>
              {config.enabled ? t.enabled : t.disabled}
            </Badge>
          </div>
          <div className="mt-3 grid gap-2 text-xs leading-6 sm:grid-cols-2 lg:grid-cols-3">
            <p>
              <span className="font-bold text-text">{t.maxCostPerJob}:</span>{" "}
              {formatNumber(config.maxCostPerJobRial, locale)}
            </p>
            <p>
              <span className="font-bold text-text">{t.dailyBudget}:</span>{" "}
              {formatNumber(config.dailyBudgetRial, locale)}
            </p>
            <p>
              <span className="font-bold text-text">{t.maxDailyJobs}:</span>{" "}
              {formatNumber(config.maxDailyJobsPerUser, locale)}
            </p>
            <p>
              <span className="font-bold text-text">{t.maxConcurrent}:</span>{" "}
              {formatNumber(config.maxConcurrentJobs, locale)}
            </p>
            <p>
              <span className="font-bold text-text">{t.providers}:</span> {config.providers.join(", ")}
            </p>
            <p>
              <span className="font-bold text-text">{t.models}:</span> {config.models.join(", ")}
            </p>
            <p>
              <span className="font-bold text-text">{t.humanReviewRequired}:</span>{" "}
              {config.humanReviewRequired ? m.videoLibraryAdmin.yes : m.videoLibraryAdmin.no}
            </p>
          </div>
        </Card>
      ) : null}

      {stats ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {tiles.map((tile) => (
            <div key={tile.label} className="rounded-[14px] border border-border bg-surface-2/40 p-4">
              <p className="text-[11px] font-semibold text-text-muted">{tile.label}</p>
              <p className="tabular mt-2 text-2xl font-extrabold text-text">
                {formatNumber(tile.value, locale)}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      <Card>
        <label className="mb-1.5 block text-sm font-semibold text-text" htmlFor="video-ai-admin-reason">
          {t.reasonPlaceholder}
        </label>
        <Input
          id="video-ai-admin-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t.reasonPlaceholder}
          hint={t.reasonHint}
        />
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{t.jobsTitle}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={m.videoLibraryAdmin.filterAll}
              className="h-9 rounded-[10px] border border-border bg-surface-2/45 px-3 text-xs"
              value={filterStatus}
              onChange={(event) => {
                setFilterStatus(event.target.value);
                void loadAll(event.target.value);
              }}
            >
              <option value="">{m.videoLibraryAdmin.filterAll}</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </select>
            <Button variant="ghost" size="sm" onClick={() => void loadAll()}>
              <Icon name="refresh" size={14} />
              {t.refresh}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={4} />
        ) : jobs.length === 0 ? (
          <EmptyState icon="spark" title={t.jobsEmpty} className="mt-4" />
        ) : (
          <div className="mt-3 overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{t.colTitle}</Th>
                  <Th>{t.colStatus}</Th>
                  <Th>{t.colSource}</Th>
                  <Th>{t.colProvider}</Th>
                  <Th>{t.colCost}</Th>
                  <Th>{t.colChecks}</Th>
                  <Th>{t.colActions}</Th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <Td>
                      <span className="font-semibold">{job.title}</span>
                      <p className="text-[11px] text-text-muted">{formatDateTime(job.createdAt, locale)}</p>
                    </Td>
                    <Td>
                      <Badge tone={STATUS_TONE[job.status] ?? "neutral"}>{statusLabel(job.status)}</Badge>
                    </Td>
                    <Td className="text-xs">
                      {kindLabel[job.sourceKind]}
                      <p className="max-w-[180px] truncate text-[11px] text-text-muted">
                        {job.sourceTitle}
                      </p>
                    </Td>
                    <Td className="font-mono text-[11px]">
                      {job.provider}/{job.model}
                      <p className="text-text-muted">{job.promptVersion}</p>
                    </Td>
                    <Td className="tabular text-xs">
                      {formatNumber(job.actualCostRial, locale)} / {formatNumber(job.budgetCapRial, locale)}
                      <p className="text-text-muted">
                        {t.estimatedCost}: {formatNumber(job.estimatedCostRial, locale)}
                      </p>
                    </Td>
                    <Td>
                      <Badge tone={job.checksPassed ? "success" : "neutral"}>
                        {job.checksPassed ? m.videoLibraryAdmin.yes : m.videoLibraryAdmin.no}
                      </Badge>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busyId === `detail-${job.id}`}
                          onClick={() =>
                            detail?.job.id === job.id ? setDetail(null) : void loadDetail(job.id)
                          }
                        >
                          {detail?.job.id === job.id ? t.refresh : t.script}
                        </Button>
                        {job.status === "queued" ? (
                          <Button
                            size="sm"
                            loading={busyId !== null}
                            onClick={() =>
                              void postAction(`/admin/video-ai/jobs/${job.id}/process`, null)
                            }
                          >
                            {t.process}
                          </Button>
                        ) : null}
                        {job.status === "failed" ? (
                          <Button
                            size="sm"
                            loading={busyId !== null}
                            onClick={() => void postAction(`/admin/video-ai/jobs/${job.id}/retry`, null)}
                          >
                            {t.retry}
                          </Button>
                        ) : null}
                        {job.status === "approved" ? (
                          <Button
                            size="sm"
                            loading={busyId !== null}
                            onClick={() =>
                              void postAction(
                                `/admin/video-ai/jobs/${job.id}/publish`,
                                t.publishConfirm,
                              )
                            }
                          >
                            {t.publish}
                          </Button>
                        ) : null}
                        {["queued", "in_review", "failed"].includes(job.status) ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId !== null}
                            onClick={() =>
                              void postAction(`/admin/video-ai/jobs/${job.id}/cancel`, t.cancelConfirm)
                            }
                          >
                            {t.cancel}
                          </Button>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>

      {detail ? (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>
                {t.detailTitle} — {detail.job.title}
              </CardTitle>
              <CardDescription>
                {detail.job.id} · {statusLabel(detail.job.status)} ·{" "}
                {formatDateTime(detail.job.createdAt, locale)}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="iris">{detail.job.aiLabel}</Badge>
              <Button variant="ghost" size="sm" onClick={() => setDetail(null)}>
                {m.videoLibraryAdmin.hideDetails}
              </Button>
            </div>
          </div>

          <div className="mt-4 grid gap-2 text-xs leading-6 sm:grid-cols-2 lg:grid-cols-3">
            <p>
              <span className="font-bold text-text">{t.providerLabel}:</span> {detail.job.provider}
            </p>
            <p>
              <span className="font-bold text-text">{t.modelLabel}:</span> {detail.job.model}
            </p>
            <p>
              <span className="font-bold text-text">{t.promptVersion}:</span>{" "}
              {detail.job.promptVersion}
            </p>
            <p>
              <span className="font-bold text-text">{t.estimatedCost}:</span>{" "}
              {formatNumber(detail.job.estimatedCostRial, locale)}
            </p>
            <p>
              <span className="font-bold text-text">{t.actualCost}:</span>{" "}
              {formatNumber(detail.job.actualCostRial, locale)}
            </p>
            <p>
              <span className="font-bold text-text">{t.budgetCap}:</span>{" "}
              {formatNumber(detail.job.budgetCapRial, locale)}
            </p>
            <p className="sm:col-span-2 lg:col-span-3">
              <span className="font-bold text-text">{t.provenance}:</span>{" "}
              {detail.job.sourceTitle} — {kindLabel[detail.job.sourceKind]}
              {detail.job.curriculumNode ? ` — ${detail.job.curriculumNode}` : ""}
            </p>
            {detail.job.reviewedAt ? (
              <p className="sm:col-span-2 lg:col-span-3">
                <span className="font-bold text-text">{t.reviewTitle}:</span>{" "}
                {detail.job.reviewNotes} ({formatDateTime(detail.job.reviewedAt, locale)})
              </p>
            ) : null}
            {detail.job.errorMessage ? (
              <p className="sm:col-span-2 lg:col-span-3 text-danger">{detail.job.errorMessage}</p>
            ) : null}
          </div>

          {detail.job.status === "in_review" ? (
            <div className="mt-5 rounded-[14px] border border-warning/30 bg-warning/5 p-4">
              <CardTitle as="h3">{t.reviewTitle}</CardTitle>
              <div className="mt-3">
                <Textarea
                  label={t.reviewNotes}
                  rows={2}
                  value={reviewNotes[detail.job.id] ?? ""}
                  onChange={(event) =>
                    setReviewNotes({ ...reviewNotes, [detail.job.id]: event.target.value })
                  }
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  loading={busyId !== null}
                  onClick={() => void review(detail.job, "approve")}
                >
                  <Icon name="check" size={14} />
                  {t.reviewApprove}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busyId !== null}
                  onClick={() => void review(detail.job, "reject")}
                >
                  {t.reviewReject}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <div className="rounded-[14px] border border-border bg-surface-2/30 p-4">
              <CardTitle as="h3">{t.script}</CardTitle>
              <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-[11px] border border-border bg-surface p-3 text-xs leading-6 text-text">
                {detail.job.script || "—"}
              </pre>
            </div>

            <div className="rounded-[14px] border border-border bg-surface-2/30 p-4">
              <CardTitle as="h3">{t.storyboard}</CardTitle>
              {detail.job.storyboard.length === 0 ? (
                <p className="mt-3 text-xs text-text-muted">—</p>
              ) : (
                <div className="mt-3 flex max-h-80 flex-col gap-2 overflow-auto">
                  {detail.job.storyboard.map((scene) => (
                    <div
                      key={scene.index}
                      className="rounded-[11px] border border-border bg-surface p-3 text-xs leading-6"
                    >
                      <p className="font-bold text-text">
                        {scene.scene} ({scene.startSec}–{scene.endSec}s)
                      </p>
                      <p className="mt-1 text-text">{scene.narration}</p>
                      <p className="mt-1 text-text-muted">{scene.visualPrompt}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-[14px] border border-border bg-surface-2/30 p-4">
              <CardTitle as="h3">{t.preview}</CardTitle>
              <p className="mt-1 text-xs leading-6 text-text-muted">{t.previewNote}</p>
              {detail.job.previewMarkup ? (
                <iframe
                  title={t.preview}
                  sandbox=""
                  srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;line-height:1.8;margin:14px;color:#111;background:#fff}.dana-ai-watermark{display:inline-block;background:#111;color:#fff;padding:2px 10px;border-radius:999px;font-size:11px}h1{font-size:16px}li{margin-bottom:10px;font-size:12px}.dana-source{font-size:11px;opacity:.75}</style></head><body>${detail.job.previewMarkup}</body></html>`}
                  className="mt-3 h-72 w-full rounded-[11px] border border-border bg-white"
                />
              ) : (
                <p className="mt-3 text-xs text-text-muted">—</p>
              )}
            </div>

            <div className="flex flex-col gap-4">
              <div className="rounded-[14px] border border-border bg-surface-2/30 p-4">
                <CardTitle as="h3">{t.checks}</CardTitle>
                <div className="mt-3 grid gap-1.5 text-xs">
                  {CHECK_KEYS.map((key) => (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span className="font-mono text-text-muted">{key}</span>
                      <Badge tone={detail.job.checks?.[key] ? "success" : "danger"}>
                        {detail.job.checks?.[key] ? m.videoLibraryAdmin.yes : m.videoLibraryAdmin.no}
                      </Badge>
                    </div>
                  ))}
                </div>
                {detail.job.assets.length > 0 ? (
                  <div className="mt-3 border-t border-border pt-3">
                    <p className="text-xs font-bold text-text">{t.provenance}</p>
                    <ul className="mt-1 list-disc space-y-1 ps-5 text-[11px] leading-6 text-text-muted">
                      {detail.job.assets.map((asset) => (
                        <li key={asset.id}>
                          {asset.kind} — {asset.label} ({asset.provenance})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <div className="rounded-[14px] border border-border bg-surface-2/30 p-4">
                <CardTitle as="h3">{t.events}</CardTitle>
                {detail.events.length === 0 ? (
                  <p className="mt-3 text-xs text-text-muted">{t.noEvents}</p>
                ) : (
                  <div className="mt-3 flex flex-col gap-1.5 text-xs leading-6">
                    {detail.events.map((event) => (
                      <div key={event.id} className="rounded-[10px] border border-border bg-surface px-3 py-2">
                        <p className="font-semibold text-text">
                          {event.fromStatus ? `${event.fromStatus} → ` : ""}
                          {event.toStatus}
                        </p>
                        <p className="text-text-muted">
                          {formatDateTime(event.createdAt, locale)} — {event.note}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardTitle>{t.createTitle}</CardTitle>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            label={t.titleLabel}
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.sourceKind}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.sourceKind}
              onChange={(event) => {
                const nextKind = event.target.value as SourceKind;
                const nextOptions = sourceOptions(sources, nextKind);
                setForm({ ...form, sourceKind: nextKind, sourceId: nextOptions[0]?.id ?? "" });
              }}
            >
              <option value="book_lesson">{t.kindBookLesson}</option>
              <option value="official_exam_question">{t.kindExamQuestion}</option>
              <option value="video_item">{t.kindVideoItem}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.sourceSelect}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.sourceId}
              onChange={(event) => setForm({ ...form, sourceId: event.target.value })}
            >
              <option value="">{m.videoLibraryAdmin.select}</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title} — {option.subtitle}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.language}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.language}
              onChange={(event) =>
                setForm({ ...form, language: event.target.value as "fa" | "en" })
              }
            >
              <option value="fa">fa</option>
              <option value="en">en</option>
            </select>
          </label>
          <Input
            label={t.targetDuration}
            inputMode="numeric"
            value={form.targetDurationSec}
            onChange={(event) => setForm({ ...form, targetDurationSec: event.target.value })}
          />
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.provider}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.provider}
              onChange={(event) => setForm({ ...form, provider: event.target.value })}
            >
              {(config?.providers ?? ["local"]).map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.model}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.model}
              onChange={(event) => setForm({ ...form, model: event.target.value })}
            >
              {(config?.models ?? ["template-v1"]).map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </label>
          <Input
            label={t.curriculumNode}
            value={form.curriculumNode}
            onChange={(event) => setForm({ ...form, curriculumNode: event.target.value })}
          />
          <Input
            label={t.idempotentKey}
            value={form.idempotencyKey}
            onChange={(event) => setForm({ ...form, idempotencyKey: event.target.value })}
          />
        </div>
        <div className="mt-3">
          <Textarea
            label={t.briefLabel}
            rows={2}
            value={form.brief}
            onChange={(event) => setForm({ ...form, brief: event.target.value })}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button loading={creating} onClick={() => void createJob()}>
            <Icon name="spark" size={15} />
            {t.create}
          </Button>
          {!config?.enabled ? (
            <span className="text-xs text-text-muted">{t.disabled}</span>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
