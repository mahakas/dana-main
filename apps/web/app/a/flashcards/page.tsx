"use client";

import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { Flashcard, Material, Paged } from "@/lib/types";

const GRADE_QUALITIES = [0, 3, 4, 5] as const;

export default function FlashcardsPage() {
  const m = useMessages();
  const locale = useLocale();
  const [due, setDue] = useState<Flashcard[]>([]);
  const [all, setAll] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);

  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [creating, setCreating] = useState(false);

  const [materials, setMaterials] = useState<Material[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const reducedMotion = useReducedMotion();

  async function loadCards() {
    setLoading(true);
    setError(null);
    try {
      const [dueCards, allCards] = await Promise.all([
        apiFetch<Flashcard[]>("/flashcards/due?limit=50"),
        apiFetch<Flashcard[]>("/flashcards?limit=100"),
      ]);
      setDue(dueCards);
      setAll(allCards);
      setRevealed(false);
    } catch (loadError) {
      setError(errorMessage(loadError, m.flashcards.errorLoad));
    } finally {
      setLoading(false);
    }
  }

  async function loadMaterials() {
    try {
      const page = await apiFetch<Paged<Material>>("/materials?limit=50");
      setMaterials(page.items.filter((item) => item.status === "ready"));
    } catch {
      setMaterials([]);
    }
  }

  useEffect(() => {
    void loadCards();
    void loadMaterials();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = due[0];
  const gradeLabels = [m.flashcards.gradeAgain, m.flashcards.gradeHard, m.flashcards.gradeGood, m.flashcards.gradeEasy];
  const totalStudy = due.length + reviewedCount;
  const upcoming = all.filter((card) => !due.some((dueCard) => dueCard.id === card.id));

  async function review(quality: number) {
    if (!current) return;
    setReviewing(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiFetch<Flashcard>(`/flashcards/${current.id}/review`, {
        method: "POST",
        body: { quality },
      });
      setDue((previous) => previous.filter((card) => card.id !== current.id));
      setAll((previous) => {
        const rest = previous.filter((card) => card.id !== updated.id);
        return [...rest, updated].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
      });
      setReviewedCount((previous) => previous + 1);
      setRevealed(false);
      setNotice(fill(m.flashcards.nextDue, { date: formatDateTime(updated.dueAt, locale) }));
    } catch (reviewError) {
      setError(errorMessage(reviewError, m.flashcards.errorReview));
    } finally {
      setReviewing(false);
    }
  }

  async function createCard() {
    setError(null);
    setNotice(null);
    if (!front.trim()) {
      setError(m.flashcards.frontRequired);
      return;
    }
    if (!back.trim()) {
      setError(m.flashcards.backRequired);
      return;
    }
    setCreating(true);
    try {
      await apiFetch<Flashcard>("/flashcards", {
        method: "POST",
        body: { front: front.trim(), back: back.trim() },
      });
      setFront("");
      setBack("");
      await loadCards();
    } catch (createError) {
      setError(errorMessage(createError, m.flashcards.errorCreate));
    } finally {
      setCreating(false);
    }
  }

  function toggleMaterial(id: string) {
    setSelectedIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
  }

  async function generateCards() {
    setError(null);
    setNotice(null);
    if (selectedIds.length === 0) {
      setError(m.flashcards.selectAtLeastOne);
      return;
    }
    setGenerating(true);
    try {
      const result = await apiFetch<{ cards: Flashcard[]; count: number }>("/flashcards/generate", {
        method: "POST",
        body: { materialIds: selectedIds, count: 10 },
      });
      setNotice(fill(m.flashcards.cardsCreated, { count: formatNumber(result.count, locale) }));
      await loadCards();
    } catch (generateError) {
      setError(errorMessage(generateError, m.flashcards.errorCreate));
    } finally {
      setGenerating(false);
    }
  }

  async function deleteCard(card: Flashcard) {
    setError(null);
    try {
      await apiFetch(`/flashcards/${card.id}`, { method: "DELETE" });
      setDue((previous) => previous.filter((item) => item.id !== card.id));
      setAll((previous) => previous.filter((item) => item.id !== card.id));
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.flashcards.errorDelete));
    }
  }

  return (
    <div className="page-container">
      <PageHeader icon="layers" title={m.flashcards.title} description={m.flashcards.subtitle} />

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
        {notice ? (
          <motion.div
            key="notice"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="success">{notice}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <Reveal y={12}>
        <section className="surface-card relative overflow-hidden p-5 sm:p-7">
          <div
            aria-hidden
            className="pointer-events-none absolute -end-16 -top-24 h-64 w-64 rounded-full bg-gold/10 blur-3xl"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
                <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-gold-soft text-accent">
                  <Icon name="layers" size={18} />
                </span>
                {m.flashcards.dueTitle}
                {due.length > 0 ? <Badge tone="iris">{formatNumber(due.length, locale)}</Badge> : null}
              </h2>
              <p className="mt-1 text-xs text-text-muted">{m.flashcards.dueEmptyBody}</p>
            </div>
            {totalStudy > 0 ? (
              <div className="min-w-[180px] flex-1 sm:max-w-xs">
                <div className="flex items-center justify-between text-[11px] text-text-muted">
                  <span>
                    {fill(m.flashcards.cardProgress, {
                      current: formatNumber(Math.min(reviewedCount + (current ? 1 : 0), totalStudy), locale),
                      total: formatNumber(totalStudy, locale),
                    })}
                  </span>
                  <span className="tabular font-bold text-text">
                    {formatNumber(Math.round((reviewedCount / totalStudy) * 100), locale)}٪
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={totalStudy}
                  aria-valuenow={reviewedCount}
                  aria-label={m.flashcards.dueTitle}
                  className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-3"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua transition-[width] duration-500"
                    style={{ width: `${totalStudy ? Math.min(100, (reviewedCount / totalStudy) * 100) : 0}%` }}
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="relative mt-6">
            {loading ? (
              <div className="mx-auto max-w-2xl">
                <SkeletonRows rows={4} />
              </div>
            ) : !current ? (
              <EmptyState
                icon="layers"
                title={m.flashcards.dueEmpty}
                description={m.flashcards.dueEmptyBody}
                action={
                  <Link href="/a/quiz" className={buttonClasses({ size: "sm", variant: "soft" })}>
                    {m.nav.quiz}
                  </Link>
                }
              />
            ) : (
              <div className="mx-auto max-w-2xl" style={{ perspective: 1600 }}>
                <p className="mb-3 text-center text-xs text-text-muted">
                  {fill(m.flashcards.stats, {
                    reps: formatNumber(current.reps, locale),
                    lapses: formatNumber(current.lapses, locale),
                  })}
                </p>
                <div className="relative min-h-[260px] sm:min-h-[280px]">
                  <motion.div
                    key={current.id}
                    animate={{ rotateY: revealed ? 180 : 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.55, ease: [0.2, 0, 0, 1] }}
                    style={{ transformStyle: "preserve-3d" }}
                    className="relative min-h-[260px] sm:min-h-[280px]"
                  >
                    <button
                      type="button"
                      onClick={() => setRevealed(true)}
                      aria-label={m.flashcards.showAnswer}
                      style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}
                      className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-primary/25 bg-gradient-to-br from-surface via-surface to-primary-soft/60 p-6 text-center shadow-lg sm:p-8"
                    >
                      <span className="eyebrow mb-4">
                        <Icon name="spark" size={12} />
                        {m.flashcards.frontLabel}
                      </span>
                      <p className="whitespace-pre-wrap text-lg font-extrabold leading-9 text-text sm:text-xl">
                        {current.front}
                      </p>
                      <span className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/80 px-3.5 py-1.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="refresh" size={13} className="text-link" />
                        {m.flashcards.showAnswer}
                      </span>
                    </button>

                    <div
                      aria-hidden={!revealed}
                      style={{
                        backfaceVisibility: "hidden",
                        WebkitBackfaceVisibility: "hidden",
                        transform: "rotateY(180deg)",
                      }}
                      className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-aqua/30 bg-gradient-to-br from-aqua-soft/80 via-surface to-surface p-6 text-center shadow-lg sm:p-8"
                    >
                      <span className="eyebrow mb-4 border-aqua/25 bg-aqua-soft text-aqua">
                        <Icon name="check" size={12} />
                        {m.flashcards.backLabel}
                      </span>
                      <p className="max-h-44 w-full overflow-y-auto whitespace-pre-wrap text-base font-semibold leading-8 text-text">
                        {current.back}
                      </p>
                    </div>
                  </motion.div>
                </div>

                <div className="mt-5">
                  {!revealed ? (
                    <Button size="lg" fullWidth onClick={() => setRevealed(true)}>
                      {m.flashcards.showAnswer}
                    </Button>
                  ) : (
                    <div>
                      <p className="mb-2 text-center text-[11px] font-semibold text-text-muted">
                        {m.flashcards.gradeAgain} · {m.flashcards.gradeHard} · {m.flashcards.gradeGood} · {m.flashcards.gradeEasy}
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {GRADE_QUALITIES.map((quality, index) => (
                          <Button
                            key={quality}
                            size="lg"
                            variant={index === 0 ? "danger" : index === 3 ? "soft" : index === 2 ? "primary" : "secondary"}
                            loading={reviewing}
                            onClick={() => void review(quality)}
                          >
                            {gradeLabels[index]}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </Reveal>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        <Reveal y={12} delay={0.04}>
          <section className="surface-card h-full p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
                <Icon name="plus" size={19} />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-text">{m.flashcards.createTitle}</h2>
                <p className="mt-1 text-xs leading-6 text-text-muted">{m.flashcards.subtitle}</p>
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-3">
              <Input label={m.flashcards.frontLabel} value={front} onChange={(e) => setFront(e.target.value)} />
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                {m.flashcards.backLabel}
                <textarea
                  value={back}
                  onChange={(e) => setBack(e.target.value)}
                  rows={4}
                  className="w-full rounded-[12px] border border-border bg-surface-2/50 px-3.5 py-2.5 text-sm leading-6 placeholder:text-text-muted/70 transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </label>
              <Button loading={creating} onClick={() => void createCard()}>
                {creating ? m.flashcards.creatingCard : m.flashcards.createCard}
              </Button>
            </div>
          </section>
        </Reveal>

        <Reveal y={12} delay={0.08}>
          <section className="surface-card relative h-full overflow-hidden p-5 sm:p-6">
            <div
              aria-hidden
              className="pointer-events-none absolute -end-14 -top-16 h-40 w-40 rounded-full bg-iris/15 blur-3xl"
            />
            <div className="relative flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-iris-soft text-iris">
                <Icon name="spark" size={19} />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-text">{m.flashcards.generateTitle}</h2>
                <p className="mt-1 text-xs leading-6 text-text-muted">{m.flashcards.generateBody}</p>
              </div>
            </div>
            {materials.length === 0 ? (
              <EmptyState
                icon="book"
                className="mt-4"
                title={m.flashcards.noMaterials}
                action={
                  <Link href="/a/materials" className={buttonClasses({ size: "sm" })}>
                    {m.flashcards.goMaterials}
                  </Link>
                }
              />
            ) : (
              <>
                <ul className="relative mt-4 flex max-h-64 flex-col gap-2 overflow-y-auto pe-1">
                  {materials.map((material) => {
                    const selected = selectedIds.includes(material.id);
                    return (
                      <li key={material.id}>
                        <label
                          className={cn(
                            "flex cursor-pointer items-center gap-3 rounded-[12px] border px-3 py-2.5 text-xs font-medium transition-colors",
                            selected
                              ? "border-primary/45 bg-primary-soft/70 text-text"
                              : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleMaterial(material.id)}
                            className="h-4 w-4 accent-primary"
                          />
                          <Icon name="book" size={15} className={selected ? "text-link" : "text-text-muted"} />
                          <span className="min-w-0 flex-1 truncate">
                            {material.title || m.materials.noTitle}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <Button
                  className="relative mt-4"
                  fullWidth
                  loading={generating}
                  disabled={selectedIds.length === 0}
                  onClick={() => void generateCards()}
                >
                  {generating ? m.flashcards.generating : m.flashcards.generate}
                </Button>
              </>
            )}
          </section>
        </Reveal>
      </div>

      <Reveal y={12} delay={0.1}>
        <section className="mt-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-extrabold text-text">{m.flashcards.upcomingTitle}</h2>
            <Badge tone="neutral">{formatNumber(upcoming.length, locale)}</Badge>
          </div>
          {upcoming.length === 0 ? (
            <div className="surface-card px-5 py-8 text-center text-sm text-text-muted">
              {m.flashcards.upcomingEmpty}
            </div>
          ) : (
            <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {upcoming.map((card) => (
                <li
                  key={card.id}
                  className="surface-card group flex items-center gap-3 p-3.5 transition-colors hover:border-primary/35"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-surface-2 text-text-muted transition-colors group-hover:bg-primary-soft group-hover:text-link">
                    <Icon name="layers" size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-text">{card.front}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-text-muted">
                      {fill(m.flashcards.nextDue, { date: formatDateTime(card.dueAt, locale) })}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={m.flashcards.deleteCard}
                    title={m.flashcards.deleteCard}
                    onClick={() => void deleteCard(card)}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Reveal>
    </div>
  );
}
