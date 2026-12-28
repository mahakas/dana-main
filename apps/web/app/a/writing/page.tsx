"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { errorMessage, formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { Material, Paged, WritingSubmission } from "@/lib/types";

/** تمرین نوشتار فارسی: نوشتن متن، دریافت بازخورد rubric و فهرست نوشته‌های قبلی. */
export default function WritingPage() {
  const m = useMessages();
  const locale = useLocale();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [history, setHistory] = useState<WritingSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareBusyId, setShareBusyId] = useState<string | null>(null);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [list, mats] = await Promise.all([
        apiFetch<{ items: WritingSubmission[] }>("/writing/submissions?limit=20"),
        apiFetch<Paged<Material>>("/materials?limit=50"),
      ]);
      setHistory(list.items);
      setMaterials(mats.items.filter((item) => item.status === "ready"));
    } catch (loadFailure) {
      setLoadError(errorMessage(loadFailure, m.writing.errorLoad));
    } finally {
      setLoading(false);
    }
  }, [m.writing.errorLoad]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    setError(null);
    if (topic.trim().length < 2) {
      setError(m.writing.topicRequired);
      return;
    }
    if (text.trim().length < 30) {
      setError(m.writing.minChars);
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiFetch<WritingSubmission>("/writing/submissions", {
        method: "POST",
        body: { topic: topic.trim(), text: text.trim(), ...(materialId ? { materialId } : {}) },
      });
      setHistory((current) => [created, ...current]);
      setText("");
    } catch (submitError) {
      setError(errorMessage(submitError, m.writing.errorCreate));
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleShare(item: WritingSubmission) {
    setShareBusyId(item.id);
    setShareError(null);
    setShareMessage(null);
    try {
      const saved = await apiFetch<WritingSubmission>(`/writing/submissions/${item.id}/share`, {
        method: "PATCH",
        body: { shared: !item.sharedWithTeacher },
      });
      setHistory((current) => current.map((entry) => (entry.id === saved.id ? saved : entry)));
      setShareMessage(saved.sharedWithTeacher ? m.writing.sharedOn : m.writing.sharedOff);
    } catch (failure) {
      setShareError(errorMessage(failure, m.writing.shareError));
    } finally {
      setShareBusyId(null);
    }
  }

  function renderSubmission(item: WritingSubmission, highlight = false) {
    return (
      <Card key={item.id} className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="leading-7">{item.topic}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={item.sharedWithTeacher ? "primary" : "neutral"}>
              {item.sharedWithTeacher ? m.writing.sharedBadge : m.writing.privateBadge}
            </Badge>
            <Badge tone={item.score >= 75 ? "success" : item.score >= 50 ? "warning" : "danger"}>
              {m.writing.score}: {formatPercent(item.score, 0, locale)}
            </Badge>
          </div>
        </div>
        <p className="whitespace-pre-wrap text-xs leading-7 text-text-muted">{item.text}</p>
        {item.feedback ? (
          <div className="rounded-[12px] bg-surface-2/60 p-3 text-xs leading-6 text-text">
            <span className="font-bold">{m.writing.feedback}: </span>
            {item.feedback}
          </div>
        ) : null}
        {item.perCriterion.length > 0 ? (
          <ul className="space-y-1.5 text-[11px] leading-6 text-text-muted">
            {item.perCriterion.map((criterion, index) => (
              <li key={`${item.id}-${index}`} className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold text-text">
                  {criterion.criterion}
                  {criterion.why ? ` — ${criterion.why}` : ""}
                </span>
                <span className="tabular-nums">
                  {formatNumber(criterion.given, locale)} / {formatNumber(criterion.max, locale)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-3 text-[11px] font-semibold text-text-muted">
          <span>{fill(m.writing.wordCount, { count: formatNumber(item.wordCount, locale) })}</span>
          <span>{formatDateTime(item.createdAt, locale)}</span>
        </div>
        {item.teacherFeedback || item.teacherScore !== null ? (
          <div className="rounded-[12px] border border-aqua/30 bg-aqua/5 p-3 text-xs leading-6 text-text">
            <div className="flex flex-wrap items-center gap-2 font-bold">
              <span>{m.writing.teacherFeedbackTitle}</span>
              {item.teacherScore !== null ? (
                <Badge tone="primary">
                  {m.writing.teacherScoreLabel}: {formatPercent(item.teacherScore, 0, locale)}
                </Badge>
              ) : null}
            </div>
            {item.teacherFeedback ? <p className="mt-1 whitespace-pre-line">{item.teacherFeedback}</p> : null}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-text-muted">
            {m.writing.shareToggle}: {item.sharedWithTeacher ? m.writing.sharedBadge : m.writing.privateBadge}
          </p>
          <Button
            size="sm"
            variant="secondary"
            loading={shareBusyId === item.id}
            onClick={() => void toggleShare(item)}
          >
            {item.sharedWithTeacher ? m.writing.unshareButton : m.writing.shareToggle}
          </Button>
        </div>
        {highlight ? (
          <p className="text-[11px] font-semibold text-aqua">{m.writing.resultTitle}</p>
        ) : null}
      </Card>
    );
  }

  return (
    <div className="page-container">
      <PageHeader icon="edit" title={m.writing.title} description={m.writing.subtitle} />

      <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className="surface-card p-5 sm:p-6">
          <h2 className="text-base font-extrabold text-text">{m.writing.formTitle}</h2>
          {error ? (
            <Alert tone="error" className="mt-3">
              {error}
            </Alert>
          ) : null}
          <div className="mt-4 flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
              {m.writing.topicLabel}
              <input
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                placeholder={m.writing.topicPlaceholder}
                className="h-12 rounded-[14px] border border-border bg-surface-2/50 px-4 text-sm text-text placeholder:text-text-muted/70 focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
              {m.writing.materialLabel}
              <select
                value={materialId}
                onChange={(event) => setMaterialId(event.target.value)}
                className="h-12 rounded-[14px] border border-border bg-surface-2/50 px-4 text-sm text-text focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
              >
                <option value="">{m.writing.noMaterial}</option>
                {materials.map((material) => (
                  <option key={material.id} value={material.id}>
                    {material.title || m.materials.noTitle}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
              {m.writing.textLabel}
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={m.writing.textPlaceholder}
                rows={8}
                className="w-full rounded-[14px] border border-border bg-surface-2/50 px-4 py-3 text-sm leading-7 text-text placeholder:text-text-muted/70 focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
              />
            </label>
            <div className="flex justify-end">
              <Button loading={submitting} onClick={() => void submit()}>
                {submitting ? m.writing.submitting : m.writing.submit}
              </Button>
            </div>
          </div>
        </section>

        <div className="flex flex-col gap-4">
          {shareError ? <Alert tone="error">{shareError}</Alert> : null}
          {shareMessage ? <Alert tone="success">{shareMessage}</Alert> : null}
          {history[0] ? renderSubmission(history[0], true) : null}
          <h2 className="text-base font-extrabold text-text">{m.writing.historyTitle}</h2>
          {loading ? (
            <SkeletonRows rows={3} />
          ) : loadError ? (
            <Alert tone="error">{loadError}</Alert>
          ) : history.length === 0 ? (
            <EmptyState icon="edit" title={m.writing.empty} />
          ) : (
            history.slice(1).map((item) => renderSubmission(item))
          )}
        </div>
      </div>
    </div>
  );
}
