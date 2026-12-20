"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PodcastPlayer } from "@/features/podcasts/PodcastPlayer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch, apiFetchBlob } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { Material, Paged, PodcastRecord } from "@/lib/types";

/**
 * پادکست درسی (فاز ۶، سند ۰۱ §۳.۸): ساخت از مواد آماده، وضعیت از صف رسانه،
 * پخش با پخش‌کنندهٔ سفارشی (موجک جست‌وجو، سرعت، ادامه از آخرین جای پخش) و
 * اسکریپت گفتگو کنارش. صدا با توکن نشست گرفته می‌شود چون &lt;audio&gt; هدر نمی‌فرستد.
 */

function statusTone(status: string): BadgeTone {
  if (status === "ready") return "success";
  if (status === "failed") return "danger";
  return "warning";
}

export default function PodcastsPage() {
  const m = useMessages();
  const locale = useLocale();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [podcasts, setPodcasts] = useState<PodcastRecord[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [voice, setVoice] = useState<"female" | "male">("female");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [audioLoadingId, setAudioLoadingId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [openScripts, setOpenScripts] = useState<Set<string>>(new Set());
  const objectUrlsRef = useRef<string[]>([]);

  const loadAll = useCallback(async () => {
    try {
      const [materialPage, podcastList] = await Promise.all([
        apiFetch<Paged<Material>>("/materials?limit=50"),
        apiFetch<PodcastRecord[]>("/podcasts"),
      ]);
      setMaterials(materialPage.items.filter((item) => item.status === "ready"));
      setPodcasts(podcastList);
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError, m.podcasts.errorLoad));
    } finally {
      setLoading(false);
    }
  }, [m.podcasts.errorLoad]);

  useEffect(() => {
    void loadAll();
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasPending = podcasts.some((podcast) => podcast.status === "queued" || podcast.status === "generating");
  useEffect(() => {
    if (!hasPending) return;
    const timer = setInterval(() => {
      void (async () => {
        try {
          setPodcasts(await apiFetch<PodcastRecord[]>("/podcasts"));
        } catch {
          // خطای گذرای تازه‌سازی وضعیت نباید صفحه را خالی کند.
        }
      })();
    }, 3000);
    return () => clearInterval(timer);
  }, [hasPending]);

  function toggleMaterial(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function createPodcast() {
    if (selected.size === 0) {
      setError(m.podcasts.selectMaterial);
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const created = await apiFetch<PodcastRecord>("/podcasts", {
        method: "POST",
        body: { materialIds: [...selected], voice },
      });
      setPodcasts((current) => [created, ...current.filter((item) => item.id !== created.id)]);
    } catch (createError) {
      setError(errorMessage(createError, m.podcasts.errorCreate));
    } finally {
      setCreating(false);
    }
  }

  async function playPodcast(id: string) {
    setActiveId(id);
    if (audioUrls[id]) return;
    setAudioLoadingId(id);
    setError(null);
    try {
      const blob = await apiFetchBlob(`/podcasts/${id}/audio`);
      const url = URL.createObjectURL(blob);
      objectUrlsRef.current.push(url);
      setAudioUrls((current) => ({ ...current, [id]: url }));
    } catch (playError) {
      setError(errorMessage(playError, m.podcasts.errorAudio));
      setActiveId((current) => (current === id ? null : current));
    } finally {
      setAudioLoadingId(null);
    }
  }

  function toggleScript(id: string) {
    setOpenScripts((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const statusLabel = (status: string): string => {
    if (status === "ready") return m.podcasts.statusReady;
    if (status === "failed") return m.podcasts.statusFailed;
    if (status === "generating") return m.podcasts.statusGenerating;
    return m.podcasts.statusQueued;
  };

  const readyPodcasts = podcasts.filter((podcast) => podcast.status === "ready");

  return (
    <div className="page-container">
      <PageHeader icon="podcast" title={m.podcasts.title} description={m.podcasts.subtitle} />

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="error">{error}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Reveal y={12} className="min-w-0 lg:sticky lg:top-24">
          <section className="surface-card relative overflow-hidden p-5 sm:p-6">
            <div
              aria-hidden
              className="pointer-events-none absolute -end-16 -top-20 h-48 w-48 rounded-full bg-iris/15 blur-3xl"
            />
            <div className="relative flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
                <Icon name="spark" size={20} />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-text">{m.podcasts.createTitle}</h2>
                <p className="mt-1 text-xs leading-6 text-text-muted">{m.podcasts.subtitle}</p>
              </div>
            </div>

            {loading ? (
              <div className="mt-5">
                <SkeletonRows rows={3} />
              </div>
            ) : materials.length === 0 ? (
              <EmptyState
                icon="book"
                className="mt-4"
                title={m.podcasts.noMaterials}
                action={
                  <Link
                    href="/a/materials"
                    className="inline-flex h-9 items-center rounded-lg bg-primary-soft px-4 text-xs font-bold text-link"
                  >
                    {m.nav.materials}
                  </Link>
                }
              />
            ) : (
              <div className="relative mt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-text">
                    {m.podcasts.materialsLabel}
                    <span className="ms-1.5 text-text-muted">({formatNumber(selected.size, locale)})</span>
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelected(new Set(materials.map((item) => item.id)))}
                      className="rounded-md px-2 py-1 text-[11px] font-semibold text-link transition-colors hover:bg-primary-soft"
                    >
                      {m.podcasts.selectAll}
                    </button>
                    {selected.size > 0 ? (
                      <button
                        type="button"
                        onClick={() => setSelected(new Set())}
                        className="rounded-md px-2 py-1 text-[11px] font-semibold text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
                      >
                        {m.podcasts.clearSelection}
                      </button>
                    ) : null}
                  </div>
                </div>
                <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto pe-1">
                  {materials.map((material) => {
                    const checked = selected.has(material.id);
                    return (
                      <li key={material.id}>
                        <label
                          className={cn(
                            "flex cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-2.5 text-xs transition-colors",
                            checked
                              ? "border-primary/45 bg-primary-soft/70 text-text"
                              : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMaterial(material.id)}
                            className="h-4 w-4 shrink-0 accent-primary"
                          />
                          <Icon name="book" size={15} className={checked ? "shrink-0 text-link" : "shrink-0"} />
                          <span className="min-w-0 flex-1 truncate font-semibold">
                            {material.title || m.materials.noTitle}
                          </span>
                          <span className="hidden shrink-0 text-[10px] text-text-muted sm:inline">
                            {formatDate(material.createdAt, locale)}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-4 flex flex-col gap-3">
                  <fieldset>
                    <legend className="mb-1.5 text-xs font-semibold text-text">{m.podcasts.voiceLabel}</legend>
                    <div className="grid grid-cols-2 gap-1.5 rounded-[12px] border border-border bg-surface-2/50 p-1">
                      {(["female", "male"] as const).map((option) => {
                        const active = voice === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setVoice(option)}
                            className={cn(
                              "flex items-center justify-center gap-1.5 rounded-[9px] px-3 py-2 text-xs font-semibold transition-all",
                              active
                                ? "bg-surface text-text shadow-sm ring-1 ring-primary/30"
                                : "text-text-muted hover:text-text",
                            )}
                          >
                            <Icon name="volume" size={14} className={active ? "text-link" : undefined} />
                            {option === "female" ? m.podcasts.voiceFemale : m.podcasts.voiceMale}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <Button
                    size="lg"
                    fullWidth
                    loading={creating}
                    onClick={() => void createPodcast()}
                    disabled={selected.size === 0}
                    icon={<Icon name="podcast" size={16} />}
                  >
                    {creating ? m.podcasts.creating : m.podcasts.create}
                  </Button>
                </div>
              </div>
            )}
          </section>
        </Reveal>

        <div className="min-w-0">
          <Reveal y={12} delay={0.05}>
            <section>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
                  {m.podcasts.listTitle}
                  <Badge tone="primary">{formatNumber(podcasts.length, locale)}</Badge>
                </h2>
                {readyPodcasts.length > 0 ? (
                  <span className="hidden items-center gap-1.5 text-[11px] font-semibold text-text-muted sm:inline-flex">
                    <Icon name="volume" size={13} className="text-aqua" />
                    {m.podcasts.playlistTitle}
                  </span>
                ) : null}
              </div>

              {loading ? (
                <div className="grid gap-3">
                  {Array.from({ length: 2 }, (_, index) => (
                    <div key={index} className="surface-card p-4">
                      <SkeletonRows rows={2} />
                    </div>
                  ))}
                </div>
              ) : podcasts.length === 0 ? (
                <EmptyState icon="podcast" title={m.podcasts.empty} description={m.podcasts.subtitle} />
              ) : (
                <>
                  {readyPodcasts.length > 1 ? (
                    <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
                      {readyPodcasts.map((podcast, index) => {
                        const isActive = activeId === podcast.id;
                        return (
                          <button
                            key={podcast.id}
                            type="button"
                            onClick={() => void playPodcast(podcast.id)}
                            aria-pressed={isActive}
                            className={cn(
                              "flex min-w-[190px] max-w-[260px] shrink-0 items-center gap-2.5 rounded-[13px] border px-3 py-2.5 text-start transition-all",
                              isActive
                                ? "border-primary/40 bg-primary-soft/70 shadow-sm"
                                : "border-border bg-surface hover:border-primary/30",
                            )}
                          >
                            <span
                              className={cn(
                                "grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-extrabold tabular-nums",
                                isActive
                                  ? "bg-gradient-to-br from-primary to-iris text-white"
                                  : "bg-surface-2 text-text-muted",
                              )}
                            >
                              {isActive ? <Icon name="volume" size={14} /> : formatNumber(index + 1, locale)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-bold text-text">{podcast.title}</span>
                              <span className="mt-0.5 block text-[10px] text-text-muted tabular-nums">
                                {podcast.durationSec !== null
                                  ? m.podcasts.durationLabel.replace(
                                      "{seconds}",
                                      formatNumber(podcast.durationSec, locale),
                                    )
                                  : formatDate(podcast.createdAt, locale)}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  <ul className="flex flex-col gap-3">
                    {podcasts.map((podcast) => {
                      const isActive = activeId === podcast.id;
                      const audioUrl = audioUrls[podcast.id];
                      const scriptOpen = openScripts.has(podcast.id);
                      const pending = podcast.status === "queued" || podcast.status === "generating";
                      return (
                        <li key={podcast.id}>
                          <article
                            className={cn(
                              "surface-card overflow-hidden p-4 transition-colors sm:p-5",
                              isActive && "border-primary/40",
                            )}
                          >
                            <div className="flex items-start gap-3">
                              <span
                                className={cn(
                                  "grid h-11 w-11 shrink-0 place-items-center rounded-[14px]",
                                  podcast.status === "ready"
                                    ? "bg-gradient-to-br from-primary to-iris text-white shadow-glow"
                                    : podcast.status === "failed"
                                      ? "bg-danger/10 text-danger"
                                      : "bg-gold-soft text-accent",
                                )}
                              >
                                <Icon name="podcast" size={20} />
                              </span>
                              <div className="min-w-0 flex-1">
                                <h3 className="text-sm font-bold leading-6 text-text">{podcast.title}</h3>
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-muted">
                                  <span>{formatDate(podcast.createdAt, locale)}</span>
                                  {podcast.durationSec !== null ? (
                                    <>
                                      <span aria-hidden>·</span>
                                      <span className="tabular-nums">
                                        {m.podcasts.durationLabel.replace(
                                          "{seconds}",
                                          formatNumber(podcast.durationSec, locale),
                                        )}
                                      </span>
                                    </>
                                  ) : null}
                                </p>
                              </div>
                              <Badge tone={statusTone(podcast.status)}>{statusLabel(podcast.status)}</Badge>
                            </div>

                            {pending ? (
                              <div className="mt-4 rounded-[12px] border border-accent/25 bg-gold-soft/50 p-3">
                                <div
                                  role="progressbar"
                                  aria-label={statusLabel(podcast.status)}
                                  className="h-1.5 overflow-hidden rounded-full bg-surface-3"
                                >
                                  <div className="h-full w-1/3 animate-pulse rounded-full bg-gradient-to-r from-gold via-accent to-gold" />
                                </div>
                                <p className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-text-muted">
                                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent/40 border-t-accent" />
                                  {statusLabel(podcast.status)}
                                </p>
                              </div>
                            ) : null}

                            {podcast.status === "failed" ? (
                              <Alert tone="error" className="mt-3">
                                {podcast.error ?? m.podcasts.failedNote}
                              </Alert>
                            ) : null}

                            {podcast.status === "ready" ? (
                              <div className="mt-4 flex flex-col gap-3">
                                {isActive && audioUrl ? (
                                  <PodcastPlayer
                                    id={podcast.id}
                                    url={audioUrl}
                                    title={podcast.title}
                                    durationSec={podcast.durationSec}
                                  />
                                ) : (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Button
                                      variant="secondary"
                                      loading={audioLoadingId === podcast.id}
                                      onClick={() => void playPodcast(podcast.id)}
                                      icon={
                                        audioLoadingId === podcast.id ? undefined : <Icon name="play" size={16} />
                                      }
                                    >
                                      {audioLoadingId === podcast.id ? m.podcasts.loadingAudio : m.podcasts.play}
                                    </Button>
                                    {isActive && !audioUrl ? (
                                      <span className="text-[11px] text-text-muted">{m.podcasts.loadingAudio}</span>
                                    ) : null}
                                  </div>
                                )}

                                {podcast.script && podcast.script.length > 0 ? (
                                  <div>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => toggleScript(podcast.id)}
                                      aria-expanded={scriptOpen}
                                      icon={
                                        <Icon
                                          name="chevron"
                                          size={14}
                                          className={cn("transition-transform", scriptOpen && "rotate-180")}
                                        />
                                      }
                                    >
                                      {scriptOpen ? m.podcasts.hideScript : m.podcasts.showScript}
                                    </Button>
                                    <AnimatePresence initial={false}>
                                      {scriptOpen ? (
                                        <motion.ol
                                          key="script"
                                          initial={{ opacity: 0, height: 0 }}
                                          animate={{ opacity: 1, height: "auto" }}
                                          exit={{ opacity: 0, height: 0 }}
                                          transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
                                          className="mt-2 flex flex-col gap-2 overflow-hidden"
                                        >
                                          {podcast.script.map((segment, index) => {
                                            const teacher = segment.speaker === "A";
                                            return (
                                              <li
                                                key={index}
                                                className={cn(
                                                  "flex gap-2.5 rounded-[12px] p-2.5",
                                                  teacher ? "bg-primary-soft/50" : "bg-aqua-soft/50",
                                                )}
                                              >
                                                <span
                                                  className={cn(
                                                    "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-white",
                                                    teacher ? "bg-primary" : "bg-aqua",
                                                  )}
                                                >
                                                  <Icon name={teacher ? "school" : "user"} size={14} />
                                                </span>
                                                <p className="min-w-0 flex-1 text-xs leading-6 text-text">
                                                  <span className="me-1 font-bold text-text">
                                                    {teacher ? m.podcasts.speakerTeacher : m.podcasts.speakerStudent}:
                                                  </span>
                                                  {segment.text}
                                                </p>
                                              </li>
                                            );
                                          })}
                                        </motion.ol>
                                      ) : null}
                                    </AnimatePresence>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </article>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          </Reveal>
        </div>
      </div>
    </div>
  );
}
