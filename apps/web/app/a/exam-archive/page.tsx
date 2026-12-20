"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { ArchiveAttemptListItem, ArchiveCatalogResponse } from "@/lib/types";

export default function ExamArchivePage() {
  const m = useMessages();
  const locale = useLocale();
  const [catalog, setCatalog] = useState<ArchiveCatalogResponse | null>(null);
  const [attempts, setAttempts] = useState<ArchiveAttemptListItem[]>([]);
  const [grade, setGrade] = useState("");
  const [country, setCountry] = useState("");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attemptsError, setAttemptsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (grade) params.set("grade", grade);
      if (country) params.set("country", country);
      if (appliedQuery.trim()) params.set("q", appliedQuery.trim());
      try {
        const result = await apiFetch<ArchiveCatalogResponse>(
          `/exam-archive${params.size > 0 ? `?${params.toString()}` : ""}`,
          { auth: false },
        );
        if (!cancelled) setCatalog(result);
      } catch (loadError) {
        if (!cancelled) setError(errorMessage(loadError, m.examArchive.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [grade, country, appliedQuery, m.examArchive.loadError]);

  useEffect(() => {
    let cancelled = false;
    async function loadAttempts() {
      try {
        const result = await apiFetch<{ items: ArchiveAttemptListItem[] }>("/exam-archive/attempts");
        if (!cancelled) setAttempts(result.items);
      } catch (attemptsLoadError) {
        if (!cancelled) {
          setAttemptsError(errorMessage(attemptsLoadError, m.common.error));
          setAttempts([]);
        }
      }
    }
    void loadAttempts();
    return () => {
      cancelled = true;
    };
  }, [m.common.error]);

  const statusLabel = (status: ArchiveAttemptListItem["status"]) =>
    status === "in_progress"
      ? m.examArchive.statusInProgress
      : status === "expired"
        ? m.examArchive.statusExpired
        : m.examArchive.statusSubmitted;

  return (
    <div className="page-container">
      <PageHeader
        icon="award"
        title={m.examArchive.title}
        description={m.examArchive.subtitle}
        actions={
          <Link href="/a" className={buttonClasses({ variant: "ghost", size: "sm" })}>
            <Icon name="arrow" size={14} className="rtl:rotate-180" />
            {m.common.back}
          </Link>
        }
      />

      <Reveal y={10}>
        <section className="surface-card relative overflow-hidden p-4 sm:p-5">
          <div
            aria-hidden
            className="pointer-events-none absolute -end-16 -top-20 h-44 w-44 rounded-full bg-iris/12 blur-3xl"
          />
          <form
            className="relative grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_180px_auto] md:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedQuery(query);
            }}
          >
            <Input
              label={m.examArchive.searchPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={120}
            />
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-text" htmlFor="archive-grade">
                {m.examArchive.allGrades}
              </label>
              <select
                id="archive-grade"
                value={grade}
                onChange={(event) => setGrade(event.target.value)}
                className="h-11 w-full rounded-[12px] border border-border bg-surface px-3 text-sm text-text transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="">{m.examArchive.allGrades}</option>
                {(catalog?.filters.grades ?? []).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-text" htmlFor="archive-country">
                {m.examArchive.allCountries}
              </label>
              <select
                id="archive-country"
                value={country}
                onChange={(event) => setCountry(event.target.value)}
                className="h-11 w-full rounded-[12px] border border-border bg-surface px-3 text-sm text-text transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="">{m.examArchive.allCountries}</option>
                {(catalog?.filters.countries ?? []).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" variant="secondary" icon={<Icon name="filter" size={15} />}>
              {m.examArchive.filter}
            </Button>
          </form>
        </section>
      </Reveal>

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="archive-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mt-4"
          >
            <Alert tone="error">{error}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <section className="mt-6" aria-live="polite">
        {loading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="surface-card p-5">
                <SkeletonRows rows={3} />
              </div>
            ))}
          </div>
        ) : catalog && catalog.items.length === 0 ? (
          <EmptyState icon="calendar" title={m.examArchive.empty} description={m.examArchive.emptyHint} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {(catalog?.items ?? []).map((exam, examIndex) => (
              <Reveal key={exam.id} y={10} delay={Math.min(examIndex * 0.03, 0.18)}>
                <article className="surface-card surface-card-hover relative flex h-full flex-col justify-between overflow-hidden p-5">
                  <div>
                    <div className="flex flex-wrap items-start gap-3">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-primary-soft to-iris-soft text-link">
                        <Icon name="award" size={20} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-extrabold leading-7 text-text">{exam.nameFa}</h3>
                        {exam.nameEn ? (
                          <p className="mt-0.5 text-[11px] text-text-muted" dir="ltr">
                            {exam.nameEn}
                          </p>
                        ) : null}
                      </div>
                      <Badge tone="primary">{exam.examType ?? exam.grade ?? m.examArchive.title}</Badge>
                    </div>
                    <p className="mt-3 text-xs leading-6 text-text-muted">{exam.description}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {exam.country ? <Badge tone="neutral">{exam.country}</Badge> : null}
                      {exam.grade ? <Badge tone="neutral">{exam.grade}</Badge> : null}
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2/60 px-2.5 py-0.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="quiz" size={12} className="text-link" />
                        {fill(m.examArchive.questionCount, { count: formatNumber(exam.questionCount, locale) })}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2/60 px-2.5 py-0.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="clock" size={12} className="text-accent" />
                        {fill(m.examArchive.minutes, { count: formatNumber(exam.durationMinutes, locale) })}
                      </span>
                    </div>
                    {exam.topics.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {exam.topics.map((topic) => (
                          <span
                            key={topic}
                            className="rounded-lg bg-surface-2/70 px-2 py-1 text-[10px] font-medium text-text-muted"
                          >
                            {topic}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-border/70 pt-3.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-text-muted">
                      <Icon name="calendar" size={12} />
                      {formatDate(exam.publishedAt, locale)}
                    </span>
                    <Link
                      href={`/a/exam-archive/${exam.slug}`}
                      className={buttonClasses({ size: "sm" })}
                    >
                      {m.examArchive.start}
                      <Icon name="chevron" size={14} className="rtl:rotate-180" />
                    </Link>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
            <Icon name="trend" size={18} className="text-link" />
            {m.examArchive.myAttempts}
          </h2>
          {attempts.length > 0 ? <Badge tone="primary">{formatNumber(attempts.length, locale)}</Badge> : null}
        </div>
        {attemptsError ? (
          <Alert tone="error" className="mt-3">
            {attemptsError}
          </Alert>
        ) : attempts.length === 0 ? (
          <div className="surface-card flex flex-col items-center gap-2 px-5 py-9 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-text-muted">
              <Icon name="clock" size={20} />
            </span>
            <p className="text-xs leading-6 text-text-muted">{m.examArchive.myAttemptsEmpty}</p>
          </div>
        ) : (
          <div className="grid gap-2.5">
            {attempts.map((attempt) => (
              <article
                key={attempt.attemptId}
                className="surface-card flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className={cn(
                      "grid h-10 w-10 shrink-0 place-items-center rounded-[13px]",
                      attempt.status === "in_progress"
                        ? "bg-gold-soft text-accent"
                        : attempt.score >= 50
                          ? "bg-aqua-soft text-aqua"
                          : "bg-surface-2 text-text-muted",
                    )}
                  >
                    <Icon name={attempt.status === "in_progress" ? "clock" : "award"} size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-text">{attempt.examNameFa}</p>
                    <p className="mt-0.5 text-[11px] text-text-muted">
                      {formatDate(attempt.startedAt, locale)} · {statusLabel(attempt.status)}
                      {attempt.status !== "in_progress"
                        ? ` · ${fill(m.examArchive.correctOf, {
                            correct: formatNumber(attempt.correctCount, locale),
                            total: formatNumber(attempt.totalCount, locale),
                          })}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {attempt.status !== "in_progress" ? (
                    <Badge tone={attempt.score >= 50 ? "success" : "neutral"}>
                      {m.examArchive.score}: {formatNumber(attempt.score, locale)}٪
                    </Badge>
                  ) : (
                    <Badge tone="warning">{m.examArchive.statusInProgress}</Badge>
                  )}
                  <Link
                    href={`/a/exam-archive/${attempt.examSlug}?attempt=${attempt.attemptId}`}
                    className={buttonClasses({ variant: "secondary", size: "sm" })}
                  >
                    {m.examArchive.reviewTitle}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
