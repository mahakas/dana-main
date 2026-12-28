"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { ErrorType, MistakeEntry, MistakePracticeResponse, MistakesStats } from "@/lib/types";

const ERROR_TYPES: ErrorType[] = ["careless", "concept", "misread"];

type Filter = "open" | "resolved" | "all";

const FILTERS: Filter[] = ["open", "resolved", "all"];

/** دفترچهٔ اشتباهات: پاسخ‌های غلط عینی کوییز و ساخت تمرین هدفمند از همان سؤال‌ها. */
export default function MistakesPage() {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("open");
  const [items, setItems] = useState<MistakeEntry[]>([]);
  const [stats, setStats] = useState<MistakesStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [practicing, setPracticing] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const [errorTypeBusy, setErrorTypeBusy] = useState<string | null>(null);
  const [errorTypeError, setErrorTypeError] = useState<string | null>(null);

  const load = useCallback(
    async (next: Filter) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [list, summary] = await Promise.all([
          apiFetch<{ items: MistakeEntry[] }>(`/mistakes?status=${next}&limit=100`),
          apiFetch<MistakesStats>("/mistakes/stats"),
        ]);
        setItems(list.items);
        setStats(summary);
      } catch (error) {
        setLoadError(errorMessage(error, m.mistakes.loadError));
      } finally {
        setLoading(false);
      }
    },
    [m.mistakes.loadError],
  );

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  async function setErrorType(item: MistakeEntry, next: ErrorType | null) {
    setErrorTypeError(null);
    setErrorTypeBusy(item.id);
    try {
      const value = item.errorType === next ? null : next;
      const saved = await apiFetch<{ id: string; errorType: ErrorType | null }>(
        `/mistakes/${item.id}/error-type`,
        { method: "PATCH", body: { errorType: value } },
      );
      setItems((current) =>
        current.map((entry) => (entry.id === saved.id ? { ...entry, errorType: saved.errorType } : entry)),
      );
    } catch (failure) {
      setErrorTypeError(errorMessage(failure, m.mistakes.errorTypeError));
    } finally {
      setErrorTypeBusy(null);
    }
  }

  const errorTypeLabel: Record<ErrorType, string> = {
    careless: m.mistakes.errorTypeCareless,
    concept: m.mistakes.errorTypeConcept,
    misread: m.mistakes.errorTypeMisread,
  };

  async function startPractice() {
    setPracticing(true);
    setPracticeError(null);
    try {
      const created = await apiFetch<MistakePracticeResponse>("/mistakes/practice", {
        method: "POST",
        body: {},
      });
      router.push(`/a/quiz?quizId=${created.quizId}`);
    } catch (error) {
      setPracticeError(errorMessage(error, m.mistakes.practiceError));
      setPracticing(false);
    }
  }

  const filterLabel: Record<Filter, string> = {
    open: m.mistakes.filterOpen,
    resolved: m.mistakes.filterResolved,
    all: m.mistakes.filterAll,
  };

  return (
    <div className="page-container">
      <PageHeader
        icon="refresh"
        title={m.mistakes.title}
        description={m.mistakes.subtitle}
        actions={
          <Button
            variant="primary"
            loading={practicing}
            disabled={!stats || stats.open === 0}
            onClick={() => void startPractice()}
          >
            {m.mistakes.startPractice}
          </Button>
        }
      />

      {practiceError ? (
        <Alert tone="error" className="mb-4">
          {practiceError}
        </Alert>
      ) : null}

      {stats ? (
        <div className="mb-5 grid gap-4 sm:grid-cols-3">
          <Card>
            <CardTitle as="h3">{m.mistakes.statOpen}</CardTitle>
            <p className="tabular mt-2 text-2xl font-extrabold text-text">
              {formatNumber(stats.open, locale)}
            </p>
            <CardDescription>{m.mistakes.statOpenHint}</CardDescription>
          </Card>
          <Card>
            <CardTitle as="h3">{m.mistakes.statResolved}</CardTitle>
            <p className="tabular mt-2 text-2xl font-extrabold text-text">
              {formatNumber(stats.resolved, locale)}
            </p>
            <CardDescription>{m.mistakes.statResolvedHint}</CardDescription>
          </Card>
          <Card>
            <CardTitle as="h3">{m.mistakes.statWrong}</CardTitle>
            <p className="tabular mt-2 text-2xl font-extrabold text-text">
              {formatNumber(stats.totalWrong, locale)}
            </p>
            <CardDescription>{m.mistakes.statWrongHint}</CardDescription>
          </Card>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label={m.mistakes.title}>
        {FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            onClick={() => setFilter(value)}
            className={cn(
              "rounded-[12px] border px-3 py-1.5 text-xs font-bold transition-colors",
              filter === value
                ? "border-primary/40 bg-primary-soft text-link"
                : "border-border bg-surface-2 text-text-muted hover:border-border-strong",
            )}
          >
            {filterLabel[value]}
          </button>
        ))}
      </div>

      {loadError ? (
        <Alert tone="error" className="mb-4">
          {loadError}
        </Alert>
      ) : null}

      {errorTypeError ? (
        <Alert tone="error" className="mb-4">
          {errorTypeError}
        </Alert>
      ) : null}

      {loading ? (
        <SkeletonRows rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="refresh"
          title={m.mistakes.empty}
          description={m.mistakes.emptyHint}
          action={
            <Button variant="secondary" onClick={() => router.push("/a/quiz")}>
              {m.mistakes.goToQuiz}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4">
          {items.map((item) => (
            <Card key={item.id} className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <CardTitle className="leading-8">{item.prompt}</CardTitle>
                <Badge tone={item.resolvedAt ? "success" : "warning"}>
                  {item.resolvedAt ? m.mistakes.statusResolved : m.mistakes.statusOpen}
                </Badge>
              </div>
              {item.explanation ? (
                <CardDescription>{item.explanation}</CardDescription>
              ) : null}
              <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-text-muted">
                <span className="tabular">
                  {m.mistakes.wrongCount}: {formatNumber(item.wrongCount, locale)}
                </span>
                <span className="tabular">
                  {m.mistakes.streak}: {formatNumber(item.correctStreak, locale)}
                </span>
                <span>{formatDateTime(item.lastWrongAt, locale)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-semibold text-text-muted">{m.mistakes.errorTypeLabel}:</span>
                {ERROR_TYPES.map((type) => {
                  const active = item.errorType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      disabled={errorTypeBusy === item.id}
                      aria-pressed={active}
                      onClick={() => void setErrorType(item, type)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors disabled:opacity-60",
                        active
                          ? "border-primary/45 bg-primary-soft text-link"
                          : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                      )}
                    >
                      {errorTypeLabel[type]}
                    </button>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
