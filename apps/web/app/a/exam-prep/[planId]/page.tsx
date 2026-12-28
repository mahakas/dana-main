"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MasteryRing } from "@/components/charts/MasteryRing";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { DateField } from "@/components/ui/DateField";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber, formatPercent } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { ExamPrep, ExamTopic, MasteryLevel, Material, Paged, ShareLinkCreated } from "@/lib/types";

interface TopicDraft {
  title: string;
  summary: string;
  weight: string;
  estMinutes: string;
  studyDate: string;
  mastery: MasteryLevel;
}

const emptyDraft: TopicDraft = {
  title: "",
  summary: "",
  weight: "3",
  estMinutes: "30",
  studyDate: "",
  mastery: "new",
};

function daysUntil(dateStr: string): number {
  const toMs = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year ?? 2000, (month ?? 1) - 1, day ?? 1);
  };
  return Math.round((toMs(dateStr.slice(0, 10)) - toMs(new Date().toISOString().slice(0, 10))) / 86400000);
}

export default function ExamPrepDetailPage() {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const params = useParams<{ planId: string }>();
  const planId = params.planId;

  const [plan, setPlan] = useState<ExamPrep | null>(null);
  const [materialTitles, setMaterialTitles] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [planTitle, setPlanTitle] = useState("");
  const [planDate, setPlanDate] = useState("");
  const [savingPlan, setSavingPlan] = useState(false);
  const [newTopic, setNewTopic] = useState<TopicDraft>(emptyDraft);
  const [addingTopic, setAddingTopic] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TopicDraft>(emptyDraft);
  const [busyTopicId, setBusyTopicId] = useState<string | null>(null);
  const [deletingPlan, setDeletingPlan] = useState(false);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const loaded = await apiFetch<ExamPrep>(`/exam-preps/${planId}`);
      setPlan(loaded);
      setPlanTitle(loaded.title);
      setPlanDate(loaded.examDate.slice(0, 10));
      try {
        const page = await apiFetch<Paged<Material>>("/materials?limit=50");
        setMaterialTitles(Object.fromEntries(page.items.map((item) => [item.id, item.title])));
      } catch {
        setMaterialTitles({});
      }
    } catch (loadError) {
      setError(errorMessage(loadError, m.examPrep.errorLoad));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planId]);

  function masteryBadge(topic: ExamTopic) {
    if (topic.mastery === "mastered")
      return <Badge tone="success">{m.examPrep.masteryMastered}</Badge>;
    if (topic.mastery === "learning")
      return <Badge tone="warning">{m.examPrep.masteryLearning}</Badge>;
    return <Badge tone="neutral">{m.examPrep.masteryNew}</Badge>;
  }

  async function savePlan() {
    setSavingPlan(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiFetch<ExamPrep>(`/exam-preps/${planId}`, {
        method: "PATCH",
        body: {
          ...(planTitle.trim() ? { title: planTitle.trim() } : {}),
          ...(planDate ? { examDate: planDate } : {}),
        },
      });
      setPlan(updated);
      setNotice(m.examPrep.saved);
    } catch (saveError) {
      setError(errorMessage(saveError, m.examPrep.saveError));
    } finally {
      setSavingPlan(false);
    }
  }

  async function deletePlan() {
    if (!window.confirm(m.examPrep.deletePlanConfirm)) return;
    setDeletingPlan(true);
    try {
      await apiFetch(`/exam-preps/${planId}`, { method: "DELETE" });
      router.push("/a/exam-prep");
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.examPrep.deleteError));
      setDeletingPlan(false);
    }
  }

  function draftBody(value: TopicDraft) {
    return {
      title: value.title.trim(),
      summary: value.summary.trim() ? value.summary.trim() : null,
      weight: Number(value.weight) || 3,
      estMinutes: Number(value.estMinutes) || 30,
      studyDate: value.studyDate ? value.studyDate : null,
      mastery: value.mastery,
    };
  }

  async function addTopic() {
    if (!newTopic.title.trim()) {
      setError(m.examPrep.topicTitleLabel);
      return;
    }
    setAddingTopic(true);
    setError(null);
    try {
      await apiFetch(`/exam-preps/${planId}/topics`, { method: "POST", body: draftBody(newTopic) });
      setNewTopic(emptyDraft);
      await load();
    } catch (saveError) {
      setError(errorMessage(saveError, m.examPrep.saveError));
    } finally {
      setAddingTopic(false);
    }
  }

  function startEdit(topic: ExamTopic) {
    setEditingId(topic.id);
    setDraft({
      title: topic.title,
      summary: topic.summary ?? "",
      weight: String(topic.weight),
      estMinutes: String(topic.estMinutes),
      studyDate: topic.studyDate?.slice(0, 10) ?? "",
      mastery: topic.mastery,
    });
  }

  async function saveTopic(topicId: string) {
    setBusyTopicId(topicId);
    setError(null);
    try {
      await apiFetch(`/exam-preps/${planId}/topics/${topicId}`, {
        method: "PATCH",
        body: draftBody(draft),
      });
      setEditingId(null);
      setNotice(m.examPrep.saved);
      await load();
    } catch (saveError) {
      setError(errorMessage(saveError, m.examPrep.saveError));
    } finally {
      setBusyTopicId(null);
    }
  }

  async function deleteTopic(topic: ExamTopic) {
    if (!window.confirm(m.examPrep.deleteTopicConfirm)) return;
    setBusyTopicId(topic.id);
    try {
      await apiFetch(`/exam-preps/${planId}/topics/${topic.id}`, { method: "DELETE" });
      await load();
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.examPrep.deleteError));
    } finally {
      setBusyTopicId(null);
    }
  }

  async function moveTopic(index: number, direction: -1 | 1) {
    if (!plan) return;
    const target = index + direction;
    if (target < 0 || target >= plan.topics.length) return;
    const ids = plan.topics.map((topic) => topic.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(target, 0, moved);
    setBusyTopicId(moved);
    try {
      await apiFetch(`/exam-preps/${planId}/topics/reorder`, {
        method: "POST",
        body: { topicIds: ids },
      });
      await load();
    } catch (moveError) {
      setError(errorMessage(moveError, m.examPrep.saveError));
    } finally {
      setBusyTopicId(null);
    }
  }

  async function createShareLink() {
    setShareBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<ShareLinkCreated>(`/exam-preps/${planId}/share`, { method: "POST" });
      setShareLink(`${window.location.origin}${created.sharePath}`);
      await load();
    } catch (shareError) {
      setError(errorMessage(shareError, m.examPrep.shareError));
    } finally {
      setShareBusy(false);
    }
  }

  async function revokeShareLink() {
    if (!window.confirm(m.examPrep.shareRevokeConfirm)) return;
    setShareBusy(true);
    setError(null);
    try {
      await apiFetch(`/exam-preps/${planId}/share`, { method: "DELETE" });
      setShareLink(null);
      await load();
    } catch (shareError) {
      setError(errorMessage(shareError, m.examPrep.shareError));
    } finally {
      setShareBusy(false);
    }
  }

  async function copyShareLink() {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      setNotice(m.examPrep.shareCopied);
    } catch {
      setNotice(shareLink);
    }
  }

  async function makeFlashcards(topic: ExamTopic) {
    setBusyTopicId(topic.id);
    setError(null);
    try {
      await apiFetch("/flashcards/generate", {
        method: "POST",
        body: { topicId: topic.id, count: 10 },
      });
      router.push("/a/flashcards");
    } catch (createError) {
      setError(errorMessage(createError, m.examPrep.errorCreate));
      setBusyTopicId(null);
    }
  }

  const days = plan ? daysUntil(plan.examDate) : 0;
  const totalMinutes = plan ? plan.topics.reduce((sum, topic) => sum + (topic.estMinutes || 0), 0) : 0;
  const sortedByMastery = plan
    ? [...plan.topics].sort((a, b) => a.masteryScore - b.masteryScore)
    : [];
  const weakTopics = sortedByMastery.filter((topic) => topic.mastery !== "mastered");
  const calendarGroups: Array<{ key: string; label: string; topics: ExamTopic[] }> = [];
  if (plan) {
    const dated = plan.topics
      .filter((topic) => topic.studyDate)
      .sort((a, b) => (a.studyDate ?? "").localeCompare(b.studyDate ?? ""));
    const byDate = new Map<string, ExamTopic[]>();
    for (const topic of dated) {
      const key = (topic.studyDate ?? "").slice(0, 10);
      byDate.set(key, [...(byDate.get(key) ?? []), topic]);
    }
    for (const [key, topics] of byDate) {
      calendarGroups.push({ key, label: formatDate(key, locale), topics });
    }
    const undated = plan.topics.filter((topic) => !topic.studyDate);
    if (undated.length > 0) {
      calendarGroups.push({ key: "undated", label: m.examPrep.noStudyDateGroup, topics: undated });
    }
  }

  return (
    <div className="page-container">
      <Link
        href="/a/exam-prep"
        className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted transition-colors hover:text-text"
      >
        <Icon name="arrow" size={14} className="rtl:rotate-180" />
        {m.examPrep.backToPlans}
      </Link>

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

      {loading ? (
        <div className="space-y-4">
          <div className="surface-card p-6">
            <SkeletonRows rows={3} />
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="surface-card p-5">
              <SkeletonRows rows={5} />
            </div>
            <div className="surface-card p-5">
              <SkeletonRows rows={5} />
            </div>
          </div>
        </div>
      ) : !plan ? (
        <EmptyState icon="calendar" className="mt-6" title={m.examPrep.errorLoad} />
      ) : (
        <>
          <PageHeader
            icon="calendar"
            title={plan.title}
            description={`${m.examPrep.examDateLabel}: ${formatDate(plan.examDate, locale)}`}
            actions={
              <>
                <Link
                  href={`/a/mock-exam?examPrepId=${plan.id}`}
                  className={buttonClasses({ size: "sm", variant: "secondary" })}
                >
                  <Icon name="quiz" size={14} />
                  {m.examPrep.mockButton}
                </Link>
                <Button
                  variant="danger"
                  size="sm"
                  loading={deletingPlan}
                  onClick={() => void deletePlan()}
                  icon={<Icon name="trash" size={14} />}
                >
                  {m.examPrep.deletePlan}
                </Button>
              </>
            }
          />

          <Reveal y={12}>
            <section className="surface-card relative overflow-hidden p-5 sm:p-7">
              <div
                aria-hidden
                className="pointer-events-none absolute -end-20 -top-28 h-64 w-64 rounded-full bg-primary/15 blur-3xl"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute -start-16 -bottom-28 h-56 w-56 rounded-full bg-gold/12 blur-3xl"
              />
              <div className="relative grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center">
                <div className="flex items-center gap-5">
                  <div className="relative shrink-0">
                    <MasteryRing
                      value={plan.progress.averageMasteryScore}
                      label={m.examPrep.progressTitle}
                      size={132}
                      stroke={11}
                    />
                    <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                      <div>
                        <div className="text-2xl font-extrabold text-text tabular-nums">
                          {formatPercent(plan.progress.averageMasteryScore, 0, locale)}
                        </div>
                        <div className="mt-0.5 text-[10px] font-semibold text-text-muted">
                          {m.examPrep.averageMastery}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-col gap-2">
                    <Badge tone={days <= 0 ? "warning" : days <= 3 ? "warning" : "primary"}>
                      {days < 0
                        ? m.examPrep.examPast
                        : days === 0
                          ? m.examPrep.examToday
                          : fill(m.examPrep.daysLeft, { days: formatNumber(days, locale) })}
                    </Badge>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-text-muted">
                      <Icon name="clock" size={14} className="text-accent" />
                      {formatDate(plan.examDate, locale)}
                    </p>
                    <p className="max-w-[220px] text-[11px] leading-5 text-text-muted">
                      {m.examPrep.masteryChartHint}
                    </p>
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-[15px] border border-border bg-surface-2/50 p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="layers" size={13} className="text-link" />
                        {m.examPrep.topicsTitle}
                      </div>
                      <div className="mt-1.5 text-xl font-extrabold text-text tabular-nums">
                        {formatNumber(plan.progress.totalTopics, locale)}
                      </div>
                    </div>
                    <div className="rounded-[15px] border border-aqua/25 bg-aqua-soft/50 p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="check" size={13} className="text-aqua" />
                        {m.examPrep.masteryMastered}
                      </div>
                      <div className="mt-1.5 text-xl font-extrabold text-text tabular-nums">
                        {formatNumber(plan.progress.masteredCount, locale)}
                      </div>
                    </div>
                    <div className="col-span-2 rounded-[15px] border border-accent/25 bg-gold-soft/50 p-3.5 sm:col-span-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="clock" size={13} className="text-accent" />
                        {m.examPrep.totalMinutes}
                      </div>
                      <div className="mt-1.5 text-xl font-extrabold text-text tabular-nums">
                        {fill(m.examPrep.minutesValue, { minutes: formatNumber(totalMinutes, locale) })}
                      </div>
                    </div>
                  </div>
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-text-muted">
                      <span>{m.examPrep.progressTitle}</span>
                      <span className="tabular-nums text-text">
                        {formatNumber(plan.progress.masteredCount, locale)} / {formatNumber(plan.progress.totalTopics, locale)}
                      </span>
                    </div>
                    <div
                      className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-3"
                      role="progressbar"
                      aria-label={m.examPrep.progressTitle}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(plan.progress.averageMasteryScore)}
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua transition-[width] duration-700"
                        style={{ width: `${Math.max(0, Math.min(100, plan.progress.averageMasteryScore))}%` }}
                      />
                    </div>
                  </div>
                  {plan.materialIds.length > 0 ? (
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-text-muted">
                        <Icon name="book" size={12} />
                        {m.examPrep.materialsInPlan}:
                      </span>
                      {plan.materialIds.map((id) => (
                        <Badge key={id} tone="neutral">
                          {materialTitles[id] || m.materials.noTitle}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          </Reveal>

          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
                  <Icon name="layers" size={18} className="text-link" />
                  {m.examPrep.topicsTitle}
                  <Badge tone="primary">{formatNumber(plan.topics.length, locale)}</Badge>
                </h2>
              </div>

              {plan.topics.length === 0 ? (
                <EmptyState icon="layers" title={m.examPrep.topicsEmpty} />
              ) : (
                <ul className="flex flex-col gap-3">
                  {plan.topics.map((topic, index) => {
                    const busy = busyTopicId === topic.id;
                    const mastery = Math.max(0, Math.min(100, topic.masteryScore));
                    return (
                      <Reveal key={topic.id} y={8} delay={Math.min(index * 0.03, 0.18)}>
                        <li>
                          <article
                            className={cn(
                              "surface-card relative overflow-hidden p-4 transition-colors sm:p-5",
                              editingId === topic.id && "border-primary/40",
                            )}
                          >
                            <div className="flex flex-wrap items-start gap-3">
                              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-surface-2 text-xs font-extrabold text-text-muted tabular-nums">
                                {formatNumber(index + 1, locale)}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-extrabold text-text">{topic.title}</h3>
                                  {masteryBadge(topic)}
                                </div>
                                {topic.summary ? (
                                  <p className="mt-1 text-xs leading-6 text-text-muted">{topic.summary}</p>
                                ) : null}
                                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-text-muted">
                                  <span className="inline-flex items-center gap-1">
                                    <Icon name="calendar" size={12} className="text-link" />
                                    {topic.studyDate ? formatDate(topic.studyDate, locale) : m.examPrep.noStudyDate}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Icon name="clock" size={12} className="text-accent" />
                                    {fill(m.examPrep.minutesValue, { minutes: formatNumber(topic.estMinutes, locale) })}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Icon name="target" size={12} className="text-iris" />
                                    {fill(m.examPrep.weightValue, { weight: formatNumber(topic.weight, locale) })}
                                  </span>
                                  <span className="font-semibold text-text">
                                    {fill(m.examPrep.masteryScore, { score: formatNumber(topic.masteryScore, locale) })}
                                  </span>
                                </div>
                                <div
                                  className="mt-2.5 h-1.5 max-w-xs overflow-hidden rounded-full bg-surface-3"
                                  role="progressbar"
                                  aria-label={fill(m.examPrep.masteryScore, {
                                    score: formatNumber(topic.masteryScore, locale),
                                  })}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-valuenow={Math.round(topic.masteryScore)}
                                >
                                  <div
                                    className={cn(
                                      "h-full rounded-full transition-[width] duration-500",
                                      topic.mastery === "mastered"
                                        ? "bg-gradient-to-r from-aqua to-primary"
                                        : topic.mastery === "learning"
                                          ? "bg-gradient-to-r from-gold to-accent"
                                          : "bg-border-strong",
                                    )}
                                    style={{ width: `${mastery}%` }}
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3.5">
                              <Link
                                href={`/a/quiz?topicId=${topic.id}`}
                                className={buttonClasses({ size: "sm", variant: "secondary" })}
                              >
                                <Icon name="quiz" size={14} />
                                {m.examPrep.startQuiz}
                              </Link>
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={busy}
                                onClick={() => void makeFlashcards(topic)}
                                icon={<Icon name="layers" size={14} />}
                              >
                                {m.examPrep.makeFlashcards}
                              </Button>
                              <Link
                                href={`/a/oral-exam?topicId=${topic.id}`}
                                className={buttonClasses({ size: "sm", variant: "secondary" })}
                              >
                                <Icon name="mic" size={14} />
                                {m.examPrep.oralButton}
                              </Link>
                              <span className="flex-1" />
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={m.examPrep.moveUp}
                                  title={m.examPrep.moveUp}
                                  disabled={index === 0 || busy}
                                  onClick={() => void moveTopic(index, -1)}
                                  className="grid h-8 w-8 place-items-center rounded-[9px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-30"
                                >
                                  <Icon name="chevron" size={15} className="rotate-180" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={m.examPrep.moveDown}
                                  title={m.examPrep.moveDown}
                                  disabled={index === plan.topics.length - 1 || busy}
                                  onClick={() => void moveTopic(index, 1)}
                                  className="grid h-8 w-8 place-items-center rounded-[9px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-30"
                                >
                                  <Icon name="chevron" size={15} />
                                </button>
                                <button
                                  type="button"
                                  aria-label={m.examPrep.editTopic}
                                  title={m.examPrep.editTopic}
                                  onClick={() => startEdit(topic)}
                                  className={cn(
                                    "grid h-8 w-8 place-items-center rounded-[9px] transition-colors",
                                    editingId === topic.id
                                      ? "bg-primary-soft text-link"
                                      : "text-text-muted hover:bg-surface-2 hover:text-text",
                                  )}
                                >
                                  <Icon name="edit" size={15} />
                                </button>
                                <button
                                  type="button"
                                  aria-label={m.examPrep.deleteTopic}
                                  title={m.examPrep.deleteTopic}
                                  disabled={busy}
                                  onClick={() => void deleteTopic(topic)}
                                  className="grid h-8 w-8 place-items-center rounded-[9px] text-text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                                >
                                  <Icon name="trash" size={15} />
                                </button>
                              </div>
                            </div>

                            <AnimatePresence initial={false}>
                              {editingId === topic.id ? (
                                <motion.div
                                  key="edit"
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: "auto" }}
                                  exit={{ opacity: 0, height: 0 }}
                                  transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
                                  className="overflow-hidden"
                                >
                                  <div className="mt-4 grid gap-3 rounded-[15px] border border-primary/25 bg-primary-soft/25 p-4 sm:grid-cols-2">
                                    <Input label={m.examPrep.topicTitleLabel} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                                    <Input label={m.examPrep.topicSummaryLabel} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} />
                                    <Input label={m.examPrep.weightLabel} type="number" min={1} max={5} value={draft.weight} onChange={(e) => setDraft({ ...draft, weight: e.target.value })} />
                                    <Input label={m.examPrep.minutesLabel} type="number" min={1} max={600} value={draft.estMinutes} onChange={(e) => setDraft({ ...draft, estMinutes: e.target.value })} />
                                    <DateField label={m.examPrep.studyDateLabel} value={draft.studyDate} onChange={(iso) => setDraft({ ...draft, studyDate: iso })} locale={locale} allowFuture />
                                    <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                                      {m.examPrep.masteryLabel}
                                      <select
                                        value={draft.mastery}
                                        onChange={(e) => setDraft({ ...draft, mastery: e.target.value as MasteryLevel })}
                                        className="h-11 rounded-[12px] border border-border bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                                      >
                                        <option value="new">{m.examPrep.masteryNew}</option>
                                        <option value="learning">{m.examPrep.masteryLearning}</option>
                                        <option value="mastered">{m.examPrep.masteryMastered}</option>
                                      </select>
                                    </label>
                                    <div className="flex gap-2 sm:col-span-2">
                                      <Button size="sm" loading={busy} onClick={() => void saveTopic(topic.id)}>
                                        {m.common.save}
                                      </Button>
                                      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                                        {m.common.cancel}
                                      </Button>
                                    </div>
                                  </div>
                                </motion.div>
                              ) : null}
                            </AnimatePresence>
                          </article>
                        </li>
                      </Reveal>
                    );
                  })}
                </ul>
              )}

              <Reveal y={10}>
                <section className="surface-card relative mt-4 overflow-hidden p-5 sm:p-6">
                  <div
                    aria-hidden
                    className="pointer-events-none absolute -start-16 -bottom-20 h-44 w-44 rounded-full bg-iris/12 blur-3xl"
                  />
                  <div className="relative">
                    <div className="flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-iris-soft text-iris">
                        <Icon name="plus" size={19} />
                      </span>
                      <div>
                        <h2 className="text-base font-extrabold text-text">{m.examPrep.addTopic}</h2>
                        <Link href="/a/flashcards" className="mt-0.5 inline-flex items-center gap-1 text-xs font-bold text-link hover:underline">
                          <Icon name="layers" size={12} />
                          {m.examPrep.openFlashcards}
                        </Link>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <Input label={m.examPrep.topicTitleLabel} value={newTopic.title} onChange={(e) => setNewTopic({ ...newTopic, title: e.target.value })} />
                      <Input label={m.examPrep.topicSummaryLabel} value={newTopic.summary} onChange={(e) => setNewTopic({ ...newTopic, summary: e.target.value })} />
                      <Input label={m.examPrep.weightLabel} type="number" min={1} max={5} value={newTopic.weight} onChange={(e) => setNewTopic({ ...newTopic, weight: e.target.value })} />
                      <Input label={m.examPrep.minutesLabel} type="number" min={1} max={600} value={newTopic.estMinutes} onChange={(e) => setNewTopic({ ...newTopic, estMinutes: e.target.value })} />
                      <DateField label={m.examPrep.studyDateLabel} value={newTopic.studyDate} onChange={(iso) => setNewTopic({ ...newTopic, studyDate: iso })} locale={locale} allowFuture />
                    </div>
                    <Button
                      className="mt-4"
                      loading={addingTopic}
                      onClick={() => void addTopic()}
                      icon={<Icon name="plus" size={16} />}
                    >
                      {m.examPrep.addTopic}
                    </Button>
                  </div>
                </section>
              </Reveal>
            </div>

            <div className="flex min-w-0 flex-col gap-4">
              <Reveal y={12} delay={0.04}>
                <section className="surface-card p-5">
                  <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
                    <Icon name="target" size={16} className="text-link" />
                    {m.examPrep.masteryChart}
                  </h2>
                  <p className="mt-1 text-[11px] leading-5 text-text-muted">{m.examPrep.masteryChartHint}</p>
                  {sortedByMastery.length === 0 ? (
                    <p className="mt-4 rounded-[12px] border border-dashed border-border-strong/70 px-3 py-4 text-center text-xs text-text-muted">
                      {m.examPrep.topicsEmpty}
                    </p>
                  ) : (
                    <ul className="mt-4 flex max-h-72 flex-col gap-3 overflow-y-auto pe-1">
                      {sortedByMastery.map((topic) => {
                        const score = Math.max(0, Math.min(100, topic.masteryScore));
                        return (
                          <li key={topic.id}>
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="truncate font-semibold text-text">{topic.title}</span>
                              <span className="shrink-0 font-bold text-text-muted tabular-nums">
                                {formatPercent(topic.masteryScore, 0, locale)}
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-3">
                              <div
                                className={cn(
                                  "h-full rounded-full",
                                  topic.mastery === "mastered"
                                    ? "bg-gradient-to-r from-primary via-iris to-aqua"
                                    : topic.mastery === "learning"
                                      ? "bg-gradient-to-r from-gold to-accent"
                                      : "bg-border-strong",
                                )}
                                style={{ width: `${score}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {weakTopics.length > 0 ? (
                    <div className="mt-4 border-t border-border/70 pt-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-text-muted">
                        <Icon name="flame" size={13} className="text-accent" />
                        {m.examPrep.weakTopics}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {weakTopics.slice(0, 4).map((topic) => (
                          <Link
                            key={topic.id}
                            href={`/a/quiz?topicId=${topic.id}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-full border border-accent/25 bg-gold-soft px-2.5 py-1 text-[11px] font-semibold text-text transition-colors hover:border-accent/50"
                          >
                            <span className="truncate">{topic.title}</span>
                            <Icon name="quiz" size={11} className="shrink-0 text-accent" />
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
              </Reveal>

              <Reveal y={12} delay={0.07}>
                <section className="surface-card p-5">
                  <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
                    <Icon name="calendar" size={16} className="text-aqua" />
                    {m.examPrep.studyCalendar}
                  </h2>
                  {calendarGroups.length === 0 ? (
                    <p className="mt-4 rounded-[12px] border border-dashed border-border-strong/70 px-3 py-4 text-center text-xs text-text-muted">
                      {m.examPrep.noStudyDate}
                    </p>
                  ) : (
                    <ol className="relative mt-4 flex max-h-72 flex-col gap-3 overflow-y-auto pe-1">
                      {calendarGroups.map((group) => (
                        <li key={group.key} className="relative flex gap-3">
                          <span aria-hidden className="mt-1.5 flex flex-col items-center">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-br from-primary to-iris ring-4 ring-primary/10" />
                            <span className="mt-1 w-px flex-1 bg-border" />
                          </span>
                          <div className="min-w-0 flex-1 pb-1">
                            <p className="text-[11px] font-bold text-text">{group.label}</p>
                            <ul className="mt-1.5 flex flex-col gap-1">
                              {group.topics.map((topic) => (
                                <li key={topic.id} className="flex items-center gap-1.5 text-[11px] text-text-muted">
                                  <span
                                    aria-hidden
                                    className={cn(
                                      "h-1.5 w-1.5 shrink-0 rounded-full",
                                      topic.mastery === "mastered"
                                        ? "bg-aqua"
                                        : topic.mastery === "learning"
                                          ? "bg-accent"
                                          : "bg-border-strong",
                                    )}
                                  />
                                  <span className="truncate">{topic.title}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </Reveal>

              <Reveal y={12} delay={0.09}>
                <section className="surface-card p-5">
                  <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
                    <Icon name="edit" size={15} className="text-link" />
                    {m.examPrep.editPlan}
                  </h2>
                  <div className="mt-3 flex flex-col gap-3">
                    <Input label={m.examPrep.planTitleLabel} value={planTitle} onChange={(e) => setPlanTitle(e.target.value)} />
                    <DateField label={m.examPrep.examDateLabel} value={planDate} onChange={setPlanDate} locale={locale} allowFuture />
                    <Button loading={savingPlan} onClick={() => void savePlan()} icon={<Icon name="check" size={15} />}>
                      {m.common.save}
                    </Button>
                  </div>
                </section>
              </Reveal>

              <Reveal y={12} delay={0.11}>
                <section className="surface-card p-5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
                      <Icon name="send" size={15} className="text-iris" />
                      {m.examPrep.shareTitle}
                    </h2>
                    {plan.isShared ? <Badge tone="success">{m.examPrep.shareActive}</Badge> : null}
                  </div>
                  <p className="mt-2 text-[11px] leading-6 text-text-muted">{m.examPrep.shareBody}</p>
                  {shareLink ? (
                    <div className="mt-3">
                      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-text">
                        {m.examPrep.shareLinkLabel}
                        <span className="flex flex-col gap-2">
                          <input
                            readOnly
                            value={shareLink}
                            dir="ltr"
                            onFocus={(event) => event.currentTarget.select()}
                            className="h-10 w-full min-w-0 rounded-[11px] border border-border bg-surface-2/60 px-3 font-mono text-[11px] text-text focus:border-primary focus:outline-none"
                          />
                          <Button variant="secondary" size="sm" onClick={() => void copyShareLink()} icon={<Icon name="copy" size={14} />}>
                            {m.examPrep.shareCopy}
                          </Button>
                        </span>
                      </label>
                    </div>
                  ) : null}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" loading={shareBusy} disabled={shareBusy} onClick={() => void createShareLink()} icon={<Icon name="send" size={14} />}>
                      {shareBusy ? m.examPrep.shareCreating : m.examPrep.shareCreate}
                    </Button>
                    {plan.isShared || shareLink ? (
                      <Button variant="danger" size="sm" disabled={shareBusy} onClick={() => void revokeShareLink()}>
                        {m.examPrep.shareRevoke}
                      </Button>
                    ) : null}
                  </div>
                </section>
              </Reveal>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
