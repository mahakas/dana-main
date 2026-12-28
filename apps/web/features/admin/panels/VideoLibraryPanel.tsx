"use client";

import { useCallback, useEffect, useState } from "react";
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
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  LibraryVideo,
  LibraryVideoDetail,
  VideoLibraryStats,
  VideoTranscriptSegment,
} from "@/lib/types";

const STATUS_TONE: Record<string, BadgeTone> = {
  draft: "neutral",
  in_review: "primary",
  published: "success",
  unpublished: "warning",
  withdrawn: "danger",
};
const RIGHTS_TONE: Record<string, BadgeTone> = {
  pending: "warning",
  verified: "success",
  expired: "danger",
  revoked: "danger",
};
const QUALITY_TONE: Record<string, BadgeTone> = {
  unreviewed: "neutral",
  approved: "success",
  needs_fix: "warning",
  rejected: "danger",
};

const PROVIDERS = ["embed", "mp4", "hls", "youtube", "aparat", "local"] as const;
const LANGUAGES = ["fa", "en", "other"] as const;
const LEVELS = ["intro", "practice", "review", "advanced"] as const;
const RIGHTS_TYPES = [
  "licensed",
  "creative_commons",
  "public_domain",
  "embed_allowed",
  "ai_generated",
] as const;
const STATUS_FILTERS = ["draft", "in_review", "published", "unpublished", "withdrawn"] as const;

function toIsoOrNull(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function transcriptToText(segments: VideoTranscriptSegment[]): string {
  return segments
    .map((segment) => `${segment.startSeconds}|${segment.endSeconds}|${segment.text}`)
    .join("\n");
}

function parseTranscriptText(raw: string): {
  segments: Array<{ startSeconds: number; endSeconds: number; text: string }>;
  error: string | null;
} {
  const segments: Array<{ startSeconds: number; endSeconds: number; text: string }> = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const first = trimmed.indexOf("|");
    const second = first >= 0 ? trimmed.indexOf("|", first + 1) : -1;
    if (first < 0 || second < 0) {
      return { segments: [], error: `خط نامعتبر: ${trimmed.slice(0, 40)}` };
    }
    const start = Number(trimmed.slice(0, first).trim());
    const end = Number(trimmed.slice(first + 1, second).trim());
    const text = trimmed.slice(second + 1).trim();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || !text) {
      return { segments: [], error: `خط نامعتبر: ${trimmed.slice(0, 40)}` };
    }
    segments.push({ startSeconds: Math.floor(start), endSeconds: Math.floor(end), text });
  }
  return { segments, error: null };
}

const EMPTY_FORM = {
  slug: "",
  titleFa: "",
  titleEn: "",
  description: "",
  provider: "embed" as (typeof PROVIDERS)[number],
  sourceUrl: "",
  embedUrl: "",
  thumbnailUrl: "",
  durationSeconds: "600",
  language: "fa" as (typeof LANGUAGES)[number],
  subjectSlug: "",
  gradeLevel: "",
  curriculumNode: "",
  topic: "",
  level: "intro" as (typeof LEVELS)[number],
  ageMin: "",
  ageMax: "",
  rightsType: "licensed" as (typeof RIGHTS_TYPES)[number],
  rightsLicense: "",
  rightsHolder: "",
  rightsEvidenceUrl: "",
  rightsExpiresAt: "",
  attributionText: "",
};

export function VideoLibraryPanel() {
  const m = useMessages();
  const t = m.videoLibraryAdmin;
  const locale = useLocale();
  const { toast } = useToast();

  const [stats, setStats] = useState<VideoLibraryStats | null>(null);
  const [items, setItems] = useState<LibraryVideo[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [detail, setDetail] = useState<LibraryVideoDetail | null>(null);
  const [transcriptText, setTranscriptText] = useState("");
  const [rightsForm, setRightsForm] = useState({
    rightsLicense: "",
    rightsHolder: "",
    rightsEvidenceUrl: "",
    rightsExpiresAt: "",
    attributionText: "",
  });
  const [form, setForm] = useState(EMPTY_FORM);

  const loadAll = useCallback(
    async (status?: string) => {
      const activeStatus = status === undefined ? filterStatus : status;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (activeStatus) params.set("status", activeStatus);
        const [statsRes, itemsRes] = await Promise.all([
          apiFetch<VideoLibraryStats>("/admin/videos/stats"),
          apiFetch<{ items: LibraryVideo[] }>(
            `/admin/videos/items${params.toString() ? `?${params.toString()}` : ""}`,
          ),
        ]);
        setStats(statsRes);
        setItems(itemsRes.items);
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
      const response = await apiFetch<LibraryVideoDetail>(`/admin/videos/items/${id}`);
      setDetail(response);
      setTranscriptText(transcriptToText(response.transcript));
      setRightsForm({
        rightsLicense: response.video.rightsLicense ?? "",
        rightsHolder: response.video.rightsHolder ?? "",
        rightsEvidenceUrl: response.video.rightsEvidenceUrl ?? "",
        rightsExpiresAt: toLocalInput(response.video.rightsExpiresAt),
        attributionText: response.video.attributionText ?? "",
      });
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
        const refreshed = await apiFetch<LibraryVideoDetail>(`/admin/videos/items/${detail.video.id}`);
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

  async function createItem(): Promise<void> {
    const trimmed = needReason();
    if (!trimmed) return;
    setCreating(true);
    try {
      const payload: Record<string, unknown> = {
        slug: form.slug.trim(),
        titleFa: form.titleFa.trim(),
        titleEn: form.titleEn.trim(),
        description: form.description.trim(),
        provider: form.provider,
        sourceUrl: form.sourceUrl.trim(),
        embedUrl: form.embedUrl.trim() || null,
        thumbnailUrl: form.thumbnailUrl.trim() || null,
        durationSeconds: form.durationSeconds.trim() ? Number(form.durationSeconds) : 0,
        language: form.language,
        subjectSlug: form.subjectSlug.trim() || null,
        gradeLevel: form.gradeLevel || null,
        curriculumNode: form.curriculumNode.trim(),
        topic: form.topic.trim(),
        level: form.level,
        ageMin: form.ageMin.trim() ? Number(form.ageMin) : null,
        ageMax: form.ageMax.trim() ? Number(form.ageMax) : null,
        rightsType: form.rightsType,
        rightsLicense: form.rightsLicense.trim(),
        rightsHolder: form.rightsHolder.trim(),
        rightsEvidenceUrl: form.rightsEvidenceUrl.trim() || null,
        rightsExpiresAt: toIsoOrNull(form.rightsExpiresAt),
        attributionText: form.attributionText.trim(),
      };
      const response = await apiFetch<{ video: LibraryVideo }>("/admin/videos/items", {
        method: "POST",
        headers: { "x-admin-reason": encodeHeaderValue(trimmed) },
        body: payload,
      });
      toast(t.created, "success");
      setForm(EMPTY_FORM);
      await loadAll();
      await loadDetail(response.video.id);
    } catch (createError) {
      toast(errorMessage(createError, t.actionFailed), "error");
    } finally {
      setCreating(false);
    }
  }

  async function saveTranscript(): Promise<void> {
    if (!detail) return;
    const parsed = parseTranscriptText(transcriptText);
    if (parsed.error) {
      toast(parsed.error, "error");
      return;
    }
    const ok = await postAction(
      `/admin/videos/items/${detail.video.id}/transcript`,
      null,
      { segments: parsed.segments },
    );
    if (ok) toast(t.transcriptSaved, "success");
  }

  async function verifyRights(): Promise<void> {
    if (!detail) return;
    if (!rightsForm.rightsLicense.trim() || !rightsForm.rightsHolder.trim() || !rightsForm.rightsEvidenceUrl.trim()) {
      toast(t.verifyRightsHint, "error");
      return;
    }
    await postAction(`/admin/videos/items/${detail.video.id}/verify-rights`, null, {
      rightsStatus: "verified",
      rightsLicense: rightsForm.rightsLicense.trim(),
      rightsHolder: rightsForm.rightsHolder.trim(),
      rightsEvidenceUrl: rightsForm.rightsEvidenceUrl.trim(),
      rightsExpiresAt: toIsoOrNull(rightsForm.rightsExpiresAt),
      attributionText: rightsForm.attributionText.trim(),
    });
  }

  const statusLabel = (status: string): string => {
    const map: Record<string, string> = {
      draft: t.statusDraft,
      in_review: t.statusInReview,
      published: t.statusPublished,
      unpublished: t.statusUnpublished,
      withdrawn: t.statusWithdrawn,
    };
    return map[status] ?? status;
  };
  const rightsLabel = (status: string): string => {
    const map: Record<string, string> = {
      pending: t.rightsPending,
      verified: t.rightsVerified,
      expired: t.rightsExpired,
      revoked: t.rightsRevoked,
    };
    return map[status] ?? status;
  };
  const qualityLabel = (status: string): string => {
    const map: Record<string, string> = {
      unreviewed: t.qualityUnreviewed,
      approved: t.qualityApproved,
      needs_fix: t.qualityNeedsFix,
      rejected: t.qualityRejected,
    };
    return map[status] ?? status;
  };

  const tiles: Array<{ label: string; value: number }> = stats
    ? [
        { label: t.tilesTotal, value: stats.total },
        { label: t.tilesPublished, value: stats.published },
        { label: t.tilesValidRights, value: stats.publishedWithValidRights },
        { label: t.tilesPending, value: stats.pendingRights },
        { label: t.tilesRevoked, value: stats.revokedOrExpired },
        { label: t.tilesWithdrawn, value: stats.withdrawn },
        { label: t.tilesAi, value: stats.aiGenerated },
        { label: t.tilesSegments, value: stats.transcriptSegments },
        { label: t.tilesProgress, value: stats.progressRows },
      ]
    : [];

  const mutable = detail ? !["published", "withdrawn"].includes(detail.video.status) : false;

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

      {stats ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
        <label className="mb-1.5 block text-sm font-semibold text-text" htmlFor="video-library-admin-reason">
          {t.reasonPlaceholder}
        </label>
        <Input
          id="video-library-admin-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t.reasonPlaceholder}
          hint={t.reasonHint}
        />
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{t.itemsTitle}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.filterAll}
              className="h-9 rounded-[10px] border border-border bg-surface-2/45 px-3 text-xs"
              value={filterStatus}
              onChange={(event) => {
                setFilterStatus(event.target.value);
                void loadAll(event.target.value);
              }}
            >
              <option value="">{t.filterAll}</option>
              {STATUS_FILTERS.map((status) => (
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
        ) : items.length === 0 ? (
          <EmptyState icon="play" title={t.itemsEmpty} className="mt-4" />
        ) : (
          <div className="mt-3 overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{t.colTitle}</Th>
                  <Th>{t.colStatus}</Th>
                  <Th>{t.colRights}</Th>
                  <Th>{t.colQuality}</Th>
                  <Th>{t.colVersion}</Th>
                  <Th>{t.colAI}</Th>
                  <Th>{t.colActions}</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <Td>
                      <span className="font-semibold">{item.titleFa}</span>
                      <p className="font-mono text-[11px] text-text-muted">{item.slug}</p>
                    </Td>
                    <Td>
                      <Badge tone={STATUS_TONE[item.status] ?? "neutral"}>{statusLabel(item.status)}</Badge>
                    </Td>
                    <Td>
                      <Badge tone={RIGHTS_TONE[item.rightsStatus] ?? "neutral"}>
                        {rightsLabel(item.rightsStatus)}
                      </Badge>
                    </Td>
                    <Td>
                      <Badge tone={QUALITY_TONE[item.qualityStatus] ?? "neutral"}>
                        {qualityLabel(item.qualityStatus)}
                      </Badge>
                    </Td>
                    <Td className="tabular">{item.version}</Td>
                    <Td>{item.isAiGenerated ? <Badge tone="iris">AI</Badge> : t.no}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busyId === `detail-${item.id}`}
                          onClick={() =>
                            detail?.video.id === item.id ? setDetail(null) : void loadDetail(item.id)
                          }
                        >
                          {detail?.video.id === item.id ? t.hideDetails : t.details}
                        </Button>
                        {item.status === "published" ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busyId !== null}
                              onClick={() =>
                                void postAction(
                                  `/admin/videos/items/${item.id}/unpublish`,
                                  t.unpublishConfirm,
                                )
                              }
                            >
                              {t.unpublish}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busyId !== null}
                              onClick={() =>
                                void postAction(
                                  `/admin/videos/items/${item.id}/withdraw`,
                                  t.withdrawConfirm,
                                  { takeDown: true },
                                )
                              }
                            >
                              {t.withdraw}
                            </Button>
                          </>
                        ) : null}
                        {["draft", "in_review", "unpublished"].includes(item.status) ? (
                          <Button
                            size="sm"
                            loading={busyId !== null}
                            onClick={() =>
                              void postAction(`/admin/videos/items/${item.id}/publish`, t.publishConfirm)
                            }
                          >
                            {t.publish}
                          </Button>
                        ) : null}
                        {["draft", "in_review", "unpublished"].includes(item.status) ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId !== null}
                            onClick={() =>
                              void postAction(
                                `/admin/videos/items/${item.id}/withdraw`,
                                t.withdrawConfirm,
                                { takeDown: true },
                              )
                            }
                          >
                            {t.withdraw}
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
              <CardTitle>{t.details} — {detail.video.titleFa}</CardTitle>
              <CardDescription>
                {detail.video.slug} · v{detail.video.version} · {statusLabel(detail.video.status)}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setDetail(null)}>
              {t.hideDetails}
            </Button>
          </div>

          <div className="mt-4 grid gap-2 text-xs leading-6 sm:grid-cols-2">
            <p>
              <span className="font-bold text-text">{t.provider}:</span> {detail.video.provider}
            </p>
            <p className="break-all">
              <span className="font-bold text-text">{t.sourceUrl}:</span> {detail.video.sourceUrl}
            </p>
            <p>
              <span className="font-bold text-text">{t.colRights}:</span> {rightsLabel(detail.video.rightsStatus)} —{" "}
              {detail.video.rightsType}
            </p>
            <p>
              <span className="font-bold text-text">{t.rightsLicense}:</span>{" "}
              {detail.video.rightsLicense || "—"}
            </p>
            <p>
              <span className="font-bold text-text">{t.rightsHolder}:</span>{" "}
              {detail.video.rightsHolder || "—"}
            </p>
            <p className="break-all">
              <span className="font-bold text-text">{t.rightsEvidenceUrl}:</span>{" "}
              {detail.video.rightsEvidenceUrl || "—"}
            </p>
            <p>
              <span className="font-bold text-text">{t.rightsExpiresAt}:</span>{" "}
              {detail.video.rightsExpiresAt ? formatDate(detail.video.rightsExpiresAt, locale) : "—"}
            </p>
            <p>
              <span className="font-bold text-text">{t.colQuality}:</span>{" "}
              {qualityLabel(detail.video.qualityStatus)}
            </p>
            <p>
              <span className="font-bold text-text">{t.colAI}:</span>{" "}
              {detail.video.isAiGenerated ? detail.video.aiLabel ?? "AI_GENERATED" : t.no}
            </p>
            <p>
              <span className="font-bold text-text">{t.curriculumNode}:</span>{" "}
              {detail.video.curriculum.curriculumNode || "—"}
            </p>
          </div>

          {mutable ? (
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <div className="rounded-[14px] border border-border bg-surface-2/30 p-4">
                <CardTitle as="h3">{t.verifyRights}</CardTitle>
                <p className="mt-1 text-xs leading-6 text-text-muted">{t.verifyRightsHint}</p>
                <div className="mt-3 grid gap-3">
                  <Input
                    label={t.rightsLicense}
                    value={rightsForm.rightsLicense}
                    onChange={(event) => setRightsForm({ ...rightsForm, rightsLicense: event.target.value })}
                  />
                  <Input
                    label={t.rightsHolder}
                    value={rightsForm.rightsHolder}
                    onChange={(event) => setRightsForm({ ...rightsForm, rightsHolder: event.target.value })}
                  />
                  <Input
                    label={t.rightsEvidenceUrl}
                    value={rightsForm.rightsEvidenceUrl}
                    onChange={(event) =>
                      setRightsForm({ ...rightsForm, rightsEvidenceUrl: event.target.value })
                    }
                  />
                  <Input
                    label={t.rightsExpiresAt}
                    type="datetime-local"
                    value={rightsForm.rightsExpiresAt}
                    onChange={(event) =>
                      setRightsForm({ ...rightsForm, rightsExpiresAt: event.target.value })
                    }
                  />
                  <Input
                    label={t.attributionText}
                    value={rightsForm.attributionText}
                    onChange={(event) =>
                      setRightsForm({ ...rightsForm, attributionText: event.target.value })
                    }
                  />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" loading={busyId !== null} onClick={() => void verifyRights()}>
                    <Icon name="shield" size={14} />
                    {t.verifyRights}
                  </Button>
                </div>
              </div>

              <div className="rounded-[14px] border border-border bg-surface-2/30 p-4">
                <CardTitle as="h3">{t.moderationTitle}</CardTitle>
                <p className="mt-1 text-xs leading-6 text-text-muted">{t.reasonHint}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    loading={busyId !== null}
                    onClick={() =>
                      void postAction(`/admin/videos/items/${detail.video.id}/moderate`, null, {
                        qualityStatus: "approved",
                      })
                    }
                  >
                    <Icon name="check" size={14} />
                    {t.approveQuality}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busyId !== null}
                    onClick={() =>
                      void postAction(`/admin/videos/items/${detail.video.id}/moderate`, null, {
                        qualityStatus: "needs_fix",
                      })
                    }
                  >
                    {t.needsFix}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busyId !== null}
                    onClick={() =>
                      void postAction(`/admin/videos/items/${detail.video.id}/moderate`, null, {
                        qualityStatus: "rejected",
                      })
                    }
                  >
                    {t.rejectQuality}
                  </Button>
                </div>
                {["draft", "in_review", "unpublished"].includes(detail.video.status) ? (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                    <Button
                      size="sm"
                      loading={busyId !== null}
                      onClick={() =>
                        void postAction(
                          `/admin/videos/items/${detail.video.id}/publish`,
                          t.publishConfirm,
                        )
                      }
                    >
                      {t.publish}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busyId !== null}
                      onClick={() =>
                        void postAction(
                          `/admin/videos/items/${detail.video.id}/withdraw`,
                          t.withdrawConfirm,
                          { takeDown: true },
                        )
                      }
                    >
                      {t.withdraw}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="mt-5 rounded-[14px] border border-border bg-surface-2/30 p-4">
            <CardTitle as="h3">{t.transcriptTitle}</CardTitle>
            <p className="mt-1 text-xs leading-6 text-text-muted">{t.transcriptHint}</p>
            <div className="mt-3">
              <Textarea
                rows={6}
                value={transcriptText}
                disabled={!mutable}
                onChange={(event) => setTranscriptText(event.target.value)}
              />
            </div>
            {mutable ? (
              <div className="mt-3">
                <Button size="sm" loading={busyId !== null} onClick={() => void saveTranscript()}>
                  <Icon name="file" size={14} />
                  {t.transcriptSave}
                </Button>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardTitle>{t.newItem}</CardTitle>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            label={t.slug}
            value={form.slug}
            onChange={(event) => setForm({ ...form, slug: event.target.value })}
          />
          <Input
            label={t.titleFa}
            value={form.titleFa}
            onChange={(event) => setForm({ ...form, titleFa: event.target.value })}
          />
          <Input
            label={t.titleEn}
            value={form.titleEn}
            onChange={(event) => setForm({ ...form, titleEn: event.target.value })}
          />
          <Input
            label={t.sourceUrl}
            value={form.sourceUrl}
            onChange={(event) => setForm({ ...form, sourceUrl: event.target.value })}
          />
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.provider}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.provider}
              onChange={(event) =>
                setForm({ ...form, provider: event.target.value as (typeof PROVIDERS)[number] })
              }
            >
              {PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
          </label>
          <Input
            label={t.durationSeconds}
            inputMode="numeric"
            value={form.durationSeconds}
            onChange={(event) => setForm({ ...form, durationSeconds: event.target.value })}
          />
          <Input
            label={`${t.embedUrl}`}
            value={form.embedUrl}
            onChange={(event) => setForm({ ...form, embedUrl: event.target.value })}
          />
          <Input
            label={`${t.thumbnailUrl}`}
            value={form.thumbnailUrl}
            onChange={(event) => setForm({ ...form, thumbnailUrl: event.target.value })}
          />
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.language}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.language}
              onChange={(event) =>
                setForm({ ...form, language: event.target.value as (typeof LANGUAGES)[number] })
              }
            >
              {LANGUAGES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <Input
            label={t.subjectSlug}
            value={form.subjectSlug}
            onChange={(event) => setForm({ ...form, subjectSlug: event.target.value })}
          />
          <Input
            label={t.gradeLevel}
            value={form.gradeLevel}
            onChange={(event) => setForm({ ...form, gradeLevel: event.target.value })}
          />
          <Input
            label={t.topic}
            value={form.topic}
            onChange={(event) => setForm({ ...form, topic: event.target.value })}
          />
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.level}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.level}
              onChange={(event) =>
                setForm({ ...form, level: event.target.value as (typeof LEVELS)[number] })
              }
            >
              {LEVELS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <Input
            label={t.ageMin}
            inputMode="numeric"
            value={form.ageMin}
            onChange={(event) => setForm({ ...form, ageMin: event.target.value })}
          />
          <Input
            label={t.ageMax}
            inputMode="numeric"
            value={form.ageMax}
            onChange={(event) => setForm({ ...form, ageMax: event.target.value })}
          />
          <Input
            label={t.curriculumNode}
            value={form.curriculumNode}
            onChange={(event) => setForm({ ...form, curriculumNode: event.target.value })}
          />
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
            {t.rightsType}
            <select
              className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
              value={form.rightsType}
              onChange={(event) =>
                setForm({ ...form, rightsType: event.target.value as (typeof RIGHTS_TYPES)[number] })
              }
            >
              {RIGHTS_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <Input
            label={t.rightsLicense}
            value={form.rightsLicense}
            onChange={(event) => setForm({ ...form, rightsLicense: event.target.value })}
          />
          <Input
            label={t.rightsHolder}
            value={form.rightsHolder}
            onChange={(event) => setForm({ ...form, rightsHolder: event.target.value })}
          />
          <Input
            label={t.rightsEvidenceUrl}
            value={form.rightsEvidenceUrl}
            onChange={(event) => setForm({ ...form, rightsEvidenceUrl: event.target.value })}
          />
          <Input
            label={t.rightsExpiresAt}
            type="datetime-local"
            value={form.rightsExpiresAt}
            onChange={(event) => setForm({ ...form, rightsExpiresAt: event.target.value })}
          />
          <Input
            label={t.attributionText}
            value={form.attributionText}
            onChange={(event) => setForm({ ...form, attributionText: event.target.value })}
          />
        </div>
        <div className="mt-3">
          <Textarea
            label={t.description}
            rows={2}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        </div>
        <div className="mt-3">
          <Button loading={creating} onClick={() => void createItem()}>
            <Icon name="plus" size={15} />
            {t.create}
          </Button>
        </div>
      </Card>
    </div>
  );
}
