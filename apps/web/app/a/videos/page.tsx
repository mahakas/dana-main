"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  LibraryVideo,
  LibraryVideoDetail,
  VideoProgress,
  VideoTranscriptSegment,
} from "@/lib/types";

const GRADES = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "uni"];
const LEVELS = ["intro", "practice", "review", "advanced"];
const LANGUAGES = ["fa", "en", "other"];
const MEDIA_PROVIDERS = ["mp4", "hls", "local"];
const FRAME_PROVIDERS = ["embed", "youtube", "aparat"];

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function durationMinutes(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}

export default function VideosPage() {
  const m = useMessages();
  const t = m.videoLibrary;
  const locale = useLocale();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);

  const [q, setQ] = useState("");
  const [subject, setSubject] = useState("");
  const [gradeLevel, setGradeLevel] = useState("");
  const [level, setLevel] = useState("");
  const [language, setLanguage] = useState("");
  const [videos, setVideos] = useState<LibraryVideo[]>([]);

  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [transcriptResults, setTranscriptResults] = useState<VideoTranscriptSegment[] | null>(null);
  const [transcriptSearching, setTranscriptSearching] = useState(false);

  const [progressList, setProgressList] = useState<LibraryVideo[]>([]);

  const [detail, setDetail] = useState<LibraryVideoDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [seekTo, setSeekTo] = useState<number | null>(null);
  const [savingProgress, setSavingProgress] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const loadLibrary = useCallback(
    async (filters?: {
      q?: string;
      subject?: string;
      gradeLevel?: string;
      level?: string;
      language?: string;
    }) => {
      const active = filters ?? { q, subject, gradeLevel, level, language };
      const params = new URLSearchParams({ limit: "50" });
      if (active.q?.trim()) params.set("q", active.q.trim());
      if (active.subject?.trim()) params.set("subject", active.subject.trim());
      if (active.gradeLevel) params.set("gradeLevel", active.gradeLevel);
      if (active.level) params.set("level", active.level);
      if (active.language) params.set("language", active.language);
      const response = await apiFetch<{ items: LibraryVideo[] }>(`/videos?${params.toString()}`);
      setVideos(response.items);
    },
    [q, subject, gradeLevel, level, language],
  );

  const loadProgress = useCallback(async () => {
    const response = await apiFetch<{ items: LibraryVideo[] }>("/videos/progress");
    setProgressList(response.items);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDisabled(false);
    try {
      await Promise.all([loadLibrary({}), loadProgress()]);
    } catch (loadError) {
      const message = errorMessage(loadError, t.errorLoad);
      setError(message);
      if (message.includes("غیرفعال") || message.includes("disabled")) setDisabled(true);
    } finally {
      setLoading(false);
    }
  }, [loadLibrary, loadProgress, t.errorLoad]);

  useEffect(() => {
    void loadAll();
    // فقط در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openVideo(id: string, startAt?: number): Promise<void> {
    setDetailLoading(true);
    setError(null);
    try {
      const response = await apiFetch<LibraryVideoDetail>(`/videos/${id}`);
      setDetail(response);
      const initial =
        typeof startAt === "number"
          ? Math.max(0, Math.floor(startAt))
          : Math.max(0, Math.floor(response.progress.positionSeconds));
      setPosition(initial);
      setSeekTo(initial > 0 ? initial : null);
      setActiveSegmentId(null);
    } catch (openError) {
      toast(errorMessage(openError, t.errorLoad), "error");
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    if (seekTo == null) return;
    const element = videoRef.current;
    if (element) {
      try {
        element.currentTime = seekTo;
      } catch {
        // اگر فراداده هنوز بارگذاری نشده باشد، onLoadedMetadata مقدار را اعمال می‌کند.
      }
    }
  }, [seekTo, detail]);

  async function searchTranscript(): Promise<void> {
    if (transcriptQuery.trim().length < 2) {
      setTranscriptResults([]);
      return;
    }
    setTranscriptSearching(true);
    try {
      const params = new URLSearchParams({ q: transcriptQuery.trim() });
      if (detail) params.set("videoId", detail.video.id);
      const response = await apiFetch<{ items: VideoTranscriptSegment[] }>(
        `/videos/search/transcript?${params.toString()}`,
      );
      setTranscriptResults(response.items);
    } catch (searchError) {
      toast(errorMessage(searchError, t.errorLoad), "error");
    } finally {
      setTranscriptSearching(false);
    }
  }

  async function jumpToResult(segment: VideoTranscriptSegment): Promise<void> {
    if (detail?.video.id !== segment.videoId) {
      await openVideo(segment.videoId, segment.startSeconds);
      setActiveSegmentId(segment.id);
      return;
    }
    setActiveSegmentId(segment.id);
    setSeekTo(segment.startSeconds);
    setPosition(segment.startSeconds);
    const element = videoRef.current;
    if (element) {
      try {
        element.currentTime = segment.startSeconds;
        void element.play().catch(() => undefined);
      } catch {
        // محدودیت پخش مرورگر؛ پرش زمانی پس از آماده‌شدن فراداده اعمال می‌شود.
      }
    }
  }

  function jumpToSegment(segment: VideoTranscriptSegment): void {
    setActiveSegmentId(segment.id);
    setSeekTo(segment.startSeconds);
    setPosition(segment.startSeconds);
    const element = videoRef.current;
    if (element) {
      try {
        element.currentTime = segment.startSeconds;
        void element.play().catch(() => undefined);
      } catch {
        // نادیده‌گرفتن خطای پخش
      }
    }
  }

  async function saveProgress(): Promise<void> {
    if (!detail) return;
    const target = Math.min(
      Math.max(0, Math.floor(position)),
      detail.video.durationSeconds > 0 ? detail.video.durationSeconds : 86_400,
    );
    setSavingProgress(true);
    try {
      const response = await apiFetch<{ progress: VideoProgress }>(`/videos/${detail.video.id}/progress`, {
        method: "POST",
        body: {
          positionSeconds: target,
          watchedSeconds: Math.max(target, detail.progress.watchedSeconds),
          completed:
            detail.video.durationSeconds > 0 && target >= Math.floor(detail.video.durationSeconds * 0.95),
        },
      });
      setDetail({ ...detail, progress: response.progress });
      toast(t.progressSaved, "success");
      await loadProgress();
    } catch (saveError) {
      toast(errorMessage(saveError, t.errorSaveProgress), "error");
    } finally {
      setSavingProgress(false);
    }
  }

  function applyFilters(): void {
    void loadLibrary().catch((filterError: unknown) => {
      setError(errorMessage(filterError, t.errorLoad));
    });
  }

  function resetFilters(): void {
    setQ("");
    setSubject("");
    setGradeLevel("");
    setLevel("");
    setLanguage("");
    void loadLibrary({ q: "", subject: "", gradeLevel: "", level: "", language: "" }).catch(
      (filterError: unknown) => {
        setError(errorMessage(filterError, t.errorLoad));
      },
    );
  }

  function videoBadges(video: LibraryVideo) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {video.isAiGenerated ? <Badge tone="iris">{t.aiLabel}</Badge> : null}
        <Badge tone="success">{t.rightsVerified}</Badge>
        <Badge tone="primary">{t.qualityApproved}</Badge>
        <Badge tone="neutral">
          {fill(t.minutes, { count: formatNumber(durationMinutes(video.durationSeconds), locale) })}
        </Badge>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader icon="play" title={t.title} description={t.subtitle} />

      {error ? (
        <Alert tone={disabled ? "warning" : "error"} className="mb-4">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      ) : disabled ? null : detail || detailLoading ? (
        <div className="flex flex-col gap-5">
          <div>
            <Button variant="ghost" size="sm" onClick={() => setDetail(null)}>
              <Icon name="arrow" size={14} />
              {t.back}
            </Button>
          </div>
          {detailLoading || !detail ? (
            <Card>
              <SkeletonRows rows={6} />
            </Card>
          ) : (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle>{locale === "fa" ? detail.video.titleFa : detail.video.titleEn}</CardTitle>
                    <CardDescription>
                      {detail.video.titleFa} — {detail.video.titleEn}
                    </CardDescription>
                  </div>
                  {videoBadges(detail.video)}
                </div>

                {detail.video.isAiGenerated ? (
                  <Alert tone="info" className="mt-4">
                    {t.aiLabel}
                  </Alert>
                ) : null}

                <div className="relative mt-4 overflow-hidden rounded-[14px] border border-border bg-black/90">
                  {detail.video.isAiGenerated ? (
                    <span className="pointer-events-none absolute end-3 top-3 z-10 rounded-full border border-white/30 bg-black/60 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {t.aiWatermark} · {detail.video.aiLabel ?? "AI_GENERATED"}
                    </span>
                  ) : null}
                  {detail.video.embedUrl && FRAME_PROVIDERS.includes(detail.video.provider) ? (
                    <iframe
                      title={detail.video.titleFa}
                      src={detail.video.embedUrl}
                      className="aspect-video w-full"
                      allow="accelerometer; encrypted-media; picture-in-picture; fullscreen"
                      allowFullScreen
                    />
                  ) : detail.video.embedUrl && MEDIA_PROVIDERS.includes(detail.video.provider) ? (
                    <video
                      ref={videoRef}
                      controls
                      className="aspect-video w-full"
                      poster={detail.video.thumbnailUrl ?? undefined}
                      src={detail.video.embedUrl}
                      onLoadedMetadata={(event) => {
                        if (seekTo != null) event.currentTarget.currentTime = seekTo;
                      }}
                      onTimeUpdate={(event) => {
                        setPosition(Math.floor(event.currentTarget.currentTime));
                      }}
                    />
                  ) : (
                    <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/80">
                      <Icon name="play" size={28} />
                      <p>{t.embedNotAvailable}</p>
                      <a
                        href={detail.video.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/30 px-3 py-1 text-xs font-semibold text-white"
                      >
                        {t.watchSource}
                      </a>
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                  <a
                    href={detail.video.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-link"
                  >
                    <Icon name="play" size={14} />
                    {t.watchSource}
                  </a>
                  <span>
                    {t.duration}: {formatClock(detail.video.durationSeconds)}
                  </span>
                </div>

                <Alert tone="info" className="mt-4">
                  {t.masteryNote}
                </Alert>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Input
                      label={t.positionLabel}
                      type="number"
                      min={0}
                      max={Math.max(detail.video.durationSeconds, 1)}
                      value={position}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        setPosition(Number.isFinite(next) ? next : 0);
                        setSeekTo(Number.isFinite(next) ? next : 0);
                      }}
                      hint={t.progressHint}
                    />
                  </div>
                  <Button loading={savingProgress} onClick={() => void saveProgress()}>
                    <Icon name="bookmark" size={15} />
                    {t.saveProgress}
                  </Button>
                </div>
                <p className="mt-2 text-xs text-text-muted">
                  {t.continueWatching}: {formatClock(detail.progress.positionSeconds)} —{" "}
                  {detail.progress.lastWatchedAt ? formatDate(detail.progress.lastWatchedAt, locale) : t.all}
                </p>
              </Card>

              <Card>
                <CardTitle>{t.metadataTitle}</CardTitle>
                <div className="mt-3 grid gap-2 text-xs leading-6 sm:grid-cols-2">
                  <p>
                    <span className="font-bold text-text">{t.provider}:</span> {detail.video.provider}
                  </p>
                  <p className="break-all">
                    <span className="font-bold text-text">{t.source}:</span> {detail.video.sourceUrl}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.rights}:</span> {detail.video.rightsStatus} —{" "}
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
                  <p>
                    <span className="font-bold text-text">{t.rightsExpiresAt}:</span>{" "}
                    {detail.video.rightsExpiresAt ? formatDate(detail.video.rightsExpiresAt, locale) : "—"}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.attribution}:</span>{" "}
                    {detail.video.attributionText || "—"}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.ageFit}:</span>{" "}
                    {detail.video.ageMin != null || detail.video.ageMax != null
                      ? `${detail.video.ageMin ?? "?"}–${detail.video.ageMax ?? "?"}`
                      : "—"}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.language}:</span> {detail.video.language}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.version}:</span> {detail.video.version}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.level}:</span> {detail.video.level}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.topic}:</span> {detail.video.topic || "—"}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.gradeLevel}:</span>{" "}
                    {detail.video.gradeLevel || "—"}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.subject}:</span>{" "}
                    {detail.video.subjectSlug || "—"}
                  </p>
                  <p className="sm:col-span-2">
                    <span className="font-bold text-text">{t.curriculum}:</span>{" "}
                    {[
                      detail.video.curriculum.bookTitle,
                      detail.video.curriculum.chapterTitle,
                      detail.video.curriculum.lessonTitle,
                      detail.video.curriculum.curriculumNode,
                    ]
                      .filter(Boolean)
                      .join(" ← ") || "—"}
                  </p>
                  <p>
                    <span className="font-bold text-text">{t.publishedAt}:</span>{" "}
                    {detail.video.publishedAt ? formatDate(detail.video.publishedAt, locale) : "—"}
                  </p>
                </div>
              </Card>

              <Card>
                <CardTitle>{t.transcript}</CardTitle>
                {detail.transcript.length === 0 ? (
                  <EmptyState icon="file" title={t.transcriptEmpty} className="mt-4" />
                ) : (
                  <div className="mt-4 flex flex-col gap-1.5">
                    {detail.transcript.map((segment) => (
                      <button
                        key={segment.id}
                        type="button"
                        onClick={() => jumpToSegment(segment)}
                        className={`flex items-start gap-3 rounded-[11px] border px-3 py-2.5 text-start text-xs leading-6 transition-colors ${
                          activeSegmentId === segment.id
                            ? "border-primary/40 bg-primary-soft"
                            : "border-border bg-surface-2/25 hover:border-border-strong"
                        }`}
                      >
                        <span className="shrink-0 rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-link">
                          {formatClock(segment.startSeconds)}
                        </span>
                        <span className="text-text">{segment.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <Card>
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <Input
                label={t.search}
                placeholder={t.searchPlaceholder}
                value={q}
                onChange={(event) => setQ(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") applyFilters();
                }}
              />
              <Button onClick={applyFilters}>
                <Icon name="search" size={15} />
                {t.search}
              </Button>
            </div>
            <p className="mt-3 text-xs font-bold text-text">{t.filters}</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                label={t.subject}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                {t.gradeLevel}
                <select
                  className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
                  value={gradeLevel}
                  onChange={(event) => setGradeLevel(event.target.value)}
                >
                  <option value="">{t.all}</option>
                  {GRADES.map((grade) => (
                    <option key={grade} value={grade}>
                      {grade}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                {t.level}
                <select
                  className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
                  value={level}
                  onChange={(event) => setLevel(event.target.value)}
                >
                  <option value="">{t.all}</option>
                  {LEVELS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                {t.language}
                <select
                  className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
                  value={language}
                  onChange={(event) => setLanguage(event.target.value)}
                >
                  <option value="">{t.all}</option>
                  {LANGUAGES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3">
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                {t.all} — {t.filters}
              </Button>
            </div>
          </Card>

          <Card>
            <CardTitle>{t.transcriptSearch}</CardTitle>
            <CardDescription>{t.transcriptSearchHint}</CardDescription>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Input
                  aria-label={t.transcriptSearch}
                  placeholder={t.searchPlaceholder}
                  value={transcriptQuery}
                  onChange={(event) => setTranscriptQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void searchTranscript();
                  }}
                />
              </div>
              <Button loading={transcriptSearching} onClick={() => void searchTranscript()}>
                <Icon name="search" size={15} />
                {t.transcriptSearch}
              </Button>
            </div>
            {transcriptResults ? (
              <div className="mt-4">
                <p className="text-xs font-bold text-text">{t.transcriptResults}</p>
                {transcriptResults.length === 0 ? (
                  <p className="mt-2 text-xs text-text-muted">{t.transcriptResultsEmpty}</p>
                ) : (
                  <div className="mt-2 flex flex-col gap-2">
                    {transcriptResults.map((segment) => (
                      <button
                        key={segment.id}
                        type="button"
                        onClick={() => void jumpToResult(segment)}
                        className="rounded-[12px] border border-border bg-surface-2/30 px-3.5 py-2.5 text-start text-xs leading-6 transition-colors hover:border-border-strong"
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge tone="primary">
                            {fill(t.transcriptAt, { time: formatClock(segment.startSeconds) })}
                          </Badge>
                          <span className="font-bold text-text">
                            {segment.video
                              ? locale === "fa"
                                ? segment.video.titleFa
                                : segment.video.titleEn
                              : ""}
                          </span>
                        </span>
                        <span className="mt-1 block text-text-muted">{segment.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </Card>

          <Card>
            <CardTitle>{t.continueWatching}</CardTitle>
            {progressList.length === 0 ? (
              <EmptyState icon="clock" title={t.continueEmpty} className="mt-4" />
            ) : (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {progressList.map((video) => (
                  <button
                    key={video.id}
                    type="button"
                    onClick={() => void openVideo(video.id, video.progress?.positionSeconds)}
                    className="rounded-[14px] border border-border bg-surface-2/30 p-4 text-start transition-colors hover:border-border-strong"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-extrabold text-text">
                        {locale === "fa" ? video.titleFa : video.titleEn}
                      </p>
                      {video.isAiGenerated ? <Badge tone="iris">{t.aiWatermark}</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-text-muted">
                      {formatClock(video.progress?.positionSeconds ?? 0)} /{" "}
                      {formatClock(video.durationSeconds)} —{" "}
                      {video.progress?.lastWatchedAt
                        ? formatDate(video.progress.lastWatchedAt, locale)
                        : t.all}
                    </p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{
                          width: `${
                            video.durationSeconds > 0
                              ? Math.min(
                                  100,
                                  Math.round(
                                    ((video.progress?.positionSeconds ?? 0) / video.durationSeconds) * 100,
                                  ),
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] text-text-muted">{t.masteryNote}</p>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardTitle>{t.library}</CardTitle>
            {videos.length === 0 ? (
              <EmptyState icon="play" title={t.libraryEmpty} className="mt-4" />
            ) : (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {videos.map((video) => (
                  <div
                    key={video.id}
                    className="flex flex-col rounded-[14px] border border-border bg-surface-2/30 p-4"
                  >
                    <div className="relative mb-3 overflow-hidden rounded-[12px] border border-border bg-surface">
                      {video.thumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={video.thumbnailUrl}
                          alt={video.titleFa}
                          className="aspect-video w-full object-cover"
                        />
                      ) : (
                        <div className="flex aspect-video w-full items-center justify-center bg-muted/60 text-text-muted">
                          <Icon name="play" size={26} />
                        </div>
                      )}
                      {video.isAiGenerated ? (
                        <span className="absolute end-2 top-2 rounded-full border border-white/30 bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white">
                          {t.aiWatermark}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm font-extrabold text-text">
                      {locale === "fa" ? video.titleFa : video.titleEn}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs leading-6 text-text-muted">
                      {video.description}
                    </p>
                    <div className="mt-2">{videoBadges(video)}</div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-text-muted">
                        {video.subjectSlug || "—"} · {video.gradeLevel || "—"} · {video.language}
                      </span>
                      <Button size="sm" onClick={() => void openVideo(video.id)}>
                        <Icon name="play" size={14} />
                        {t.openVideo}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
