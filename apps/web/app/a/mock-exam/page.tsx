"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MasteryRing } from "@/components/charts/MasteryRing";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { RichText } from "@/components/chat/RichText";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber, formatPercent } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  ExamPrep,
  MockExamCreated,
  MockExamQuestion,
  MockExamSummary,
  MockResult,
  MockStartResponse,
} from "@/lib/types";

type Stage = "setup" | "ready" | "playing" | "result";

const COUNT_OPTIONS = [10, 20] as const;
const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"] as const;

function formatClock(totalSeconds: number, locale: "fa" | "en"): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const raw = `${minutes}:${String(seconds).padStart(2, "0")}`;
  if (locale === "en") return raw;
  return raw.replace(/\d/g, (digit) => FA_DIGITS[Number(digit)] ?? digit);
}

export default function MockExamPage() {
  const m = useMessages();
  const locale = useLocale();
  const [stage, setStage] = useState<Stage>("setup");
  const [plans, setPlans] = useState<ExamPrep[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [count, setCount] = useState<number>(10);
  const [adaptive, setAdaptive] = useState(false);
  const [creating, setCreating] = useState(false);
  const [starting, setStarting] = useState(false);
  const [created, setCreated] = useState<MockExamCreated | null>(null);
  const [started, setStarted] = useState<MockStartResponse | null>(null);
  const [questions, setQuestions] = useState<MockExamQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [multiAnswers, setMultiAnswers] = useState<Record<string, number[]>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<MockResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<MockExamSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const submitGuard = useRef(false);
  const submitLatest = useRef<() => Promise<void>>(async () => {});

  async function loadPlans() {
    setPlansLoading(true);
    setPlansError(null);
    try {
      const loaded = await apiFetch<ExamPrep[]>("/exam-preps");
      setPlans(loaded);
      setSelectedPlanId((current) => current || loaded[0]?.id || "");
    } catch (loadError) {
      setPlansError(errorMessage(loadError, m.mockExam.errorLoad));
    } finally {
      setPlansLoading(false);
    }
  }

  async function loadHistory() {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      setHistory(await apiFetch<MockExamSummary[]>("/mock-exams"));
    } catch (loadError) {
      setHistoryError(errorMessage(loadError, m.mockExam.errorLoad));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function viewHistoryResult(examId: string) {
    setReviewingId(examId);
    setError(null);
    try {
      const report = await apiFetch<MockResult>(`/mock-exams/${examId}/result`);
      setResult(report);
      setQuestions([]);
      setCreated(null);
      setStarted(null);
      submitGuard.current = true;
      setStage("result");
    } catch (reviewError) {
      setError(errorMessage(reviewError, m.mockExam.errorLoad));
    } finally {
      setReviewingId(null);
    }
  }

  useEffect(() => {
    const planId = new URLSearchParams(window.location.search).get("examPrepId");
    if (planId) setSelectedPlanId(planId);
    void loadPlans();
    void loadHistory();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createExam() {
    if (!selectedPlanId) return;
    setCreating(true);
    setError(null);
    try {
      const exam = await apiFetch<MockExamCreated>("/mock-exams", {
        method: "POST",
        body: { examPrepId: selectedPlanId, count, adaptive },
      });
      setCreated(exam);
      setStage("ready");
    } catch (createError) {
      setError(errorMessage(createError, m.mockExam.errorCreate));
    } finally {
      setCreating(false);
    }
  }

  async function startExam() {
    if (!created) return;
    setStarting(true);
    setError(null);
    try {
      const begun = await apiFetch<MockStartResponse>(`/mock-exams/${created.id}/start`, { method: "POST" });
      setStarted(begun);
      setQuestions(begun.questions);
      setAnswers({});
      setMultiAnswers({});
      setTextAnswers({});
      setIndex(0);
      setRemainingSec(Math.max(0, Math.floor((new Date(begun.endsAt).getTime() - Date.now()) / 1000)));
      submitGuard.current = false;
      setStage("playing");
    } catch (startError) {
      setError(errorMessage(startError, m.mockExam.errorStart));
    } finally {
      setStarting(false);
    }
  }

  async function submitAnswers() {
    if (!created || !started || submitGuard.current) return;
    submitGuard.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const answerList = questions.map((question) => {
        if (question.type === "multi") {
          return { questionId: question.id, choices: multiAnswers[question.id] ?? [] };
        }
        if (question.type === "short" || question.type === "essay") {
          return { questionId: question.id, text: textAnswers[question.id] ?? "" };
        }
        const choice = answers[question.id];
        return choice === undefined ? { questionId: question.id } : { questionId: question.id, choice };
      });
      const submitted = await apiFetch<MockResult>(
        `/mock-exams/${created.id}/attempts/${started.attemptId}/submit`,
        { method: "POST", body: { answers: answerList } },
      );
      setResult(submitted);
      setStage("result");
      void loadHistory();
    } catch (submitError) {
      submitGuard.current = false;
      setError(errorMessage(submitError, m.mockExam.errorSubmit));
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    submitLatest.current = submitAnswers;
  });

  useEffect(() => {
    if (stage !== "playing" || !started) return;
    const endsAtMs = new Date(started.endsAt).getTime();
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.floor((endsAtMs - Date.now()) / 1000));
      setRemainingSec(remaining);
      if (remaining <= 0) {
        window.clearInterval(timer);
        void submitLatest.current();
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [stage, started]);

  function resetAll() {
    setStage("setup");
    setCreated(null);
    setStarted(null);
    setQuestions([]);
    setResult(null);
    setIndex(0);
    setRemainingSec(null);
    setFlagged(new Set());
    submitGuard.current = false;
    void loadHistory();
  }

  function toggleFlag(questionId: string) {
    setFlagged((current) => {
      const next = new Set(current);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  }

  function isQuestionAnswered(item: MockExamQuestion): boolean {
    if (item.type === "multi") return (multiAnswers[item.id] ?? []).length > 0;
    if (item.type === "short" || item.type === "essay") return (textAnswers[item.id] ?? "").trim().length > 0;
    return answers[item.id] !== undefined;
  }

  function historyStatusLabel(status: string): string {
    if (status === "graded") return m.mockExam.statusGraded;
    if (status === "submitted") return m.mockExam.statusSubmitted;
    if (status === "in_progress") return m.mockExam.statusInProgress;
    return status;
  }

  function toggleChoice(question: MockExamQuestion, choiceIndex: number) {
    if (question.type === "multi") {
      setMultiAnswers((current) => {
        const selected = current[question.id] ?? [];
        const next = selected.includes(choiceIndex)
          ? selected.filter((value) => value !== choiceIndex)
          : [...selected, choiceIndex];
        return { ...current, [question.id]: next };
      });
      return;
    }
    setAnswers((current) => ({ ...current, [question.id]: choiceIndex }));
  }

  function typeLabel(question: MockExamQuestion): string {
    if (question.type === "multi") return m.quiz.typeMulti;
    if (question.type === "short") return m.quiz.typeShort;
    if (question.type === "essay") return m.quiz.typeEssay;
    return m.quiz.typeSingle;
  }

  const question = questions[index];
  const lowTime = remainingSec !== null && remainingSec <= 60;

  const answeredCount = questions.filter(isQuestionAnswered).length;
  const isHistoryResult = stage === "result" && questions.length === 0;
  const resultPlanId =
    created?.examPrepId ?? history.find((item) => item.id === result?.examId)?.examPrepId ?? null;

  return (
    <div className={stage === "playing" ? "mx-auto w-full max-w-5xl px-4 py-5 sm:px-6" : "page-container"}>
      {stage !== "playing" ? (
        <div className="print:hidden">
          <PageHeader
            icon="quiz"
            title={m.mockExam.title}
            description={m.mockExam.subtitle}
            actions={
              stage !== "setup" ? (
                <Button variant="ghost" size="sm" onClick={resetAll} icon={<Icon name="plus" size={14} />}>
                  {m.mockExam.newMock}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : null}

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="mock-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4 print:hidden"
          >
            <Alert tone="error">{error}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence mode="wait" initial={false}>
        {stage === "setup" ? (
          <motion.div
            key="setup"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
          >
            <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
              <Reveal y={12}>
                <section className="surface-card relative overflow-hidden p-5 sm:p-6">
                  <div
                    aria-hidden
                    className="pointer-events-none absolute -end-16 -top-24 h-52 w-52 rounded-full bg-primary/12 blur-3xl"
                  />
                  <div className="relative flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
                      <Icon name="calendar" size={19} />
                    </span>
                    <div>
                      <h2 className="text-base font-extrabold text-text">{m.mockExam.setupTitle}</h2>
                      <p className="mt-1 text-xs leading-6 text-text-muted">{m.mockExam.fromPlan}</p>
                    </div>
                  </div>

                  {plansLoading ? (
                    <div className="mt-5">
                      <SkeletonRows rows={3} />
                    </div>
                  ) : plansError ? (
                    <Alert
                      tone="error"
                      className="mt-4"
                      action={
                        <Button size="sm" variant="ghost" onClick={() => void loadPlans()}>
                          {m.common.retry}
                        </Button>
                      }
                    >
                      {plansError}
                    </Alert>
                  ) : plans.length === 0 ? (
                    <EmptyState
                      icon="calendar"
                      className="mt-4"
                      title={m.mockExam.noPlans}
                      description={m.mockExam.noPlansBody}
                      action={
                        <Link href="/a/exam-prep" className={buttonClasses({ size: "sm" })}>
                          {m.mockExam.goExamPrep}
                        </Link>
                      }
                    />
                  ) : (
                    <fieldset className="relative mt-4">
                      <legend className="sr-only">{m.mockExam.selectPlan}</legend>
                      <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto pe-1">
                        {plans.map((plan) => {
                          const active = selectedPlanId === plan.id;
                          return (
                            <li key={plan.id}>
                              <label
                                className={cn(
                                  "flex cursor-pointer items-center gap-3 rounded-[13px] border px-3.5 py-3 text-xs transition-all",
                                  active
                                    ? "border-primary/45 bg-primary-soft/70 text-text shadow-[0_10px_24px_-20px_rgb(var(--primary)/0.6)]"
                                    : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                                )}
                              >
                                <input
                                  type="radio"
                                  name="mock-plan"
                                  value={plan.id}
                                  checked={active}
                                  onChange={() => setSelectedPlanId(plan.id)}
                                  className="h-4 w-4 shrink-0 accent-primary"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-bold">{plan.title}</span>
                                  <span className="mt-0.5 block text-[10px] text-text-muted">
                                    {formatDate(plan.examDate, locale)} ·{" "}
                                    {fill(m.examPrep.topicsCount, {
                                      count: formatNumber(plan.progress.totalTopics, locale),
                                    })}
                                  </span>
                                </span>
                                <Badge tone={active ? "primary" : "neutral"}>
                                  {formatPercent(plan.progress.averageMasteryScore, 0, locale)}
                                </Badge>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </fieldset>
                  )}
                </section>
              </Reveal>

              <Reveal y={12} delay={0.05}>
                <section className="surface-card relative overflow-hidden p-5 sm:p-6">
                  <div
                    aria-hidden
                    className="pointer-events-none absolute -start-14 -bottom-20 h-44 w-44 rounded-full bg-gold/12 blur-3xl"
                  />
                  <div className="relative">
                    <fieldset>
                      <legend className="flex items-center gap-2 text-sm font-bold text-text">
                        <Icon name="layers" size={16} className="text-accent" />
                        {m.mockExam.countLabel}
                      </legend>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {COUNT_OPTIONS.map((option) => {
                          const active = count === option;
                          return (
                            <button
                              key={option}
                              type="button"
                              onClick={() => setCount(option)}
                              aria-pressed={active}
                              className={cn(
                                "flex h-16 flex-col items-center justify-center rounded-[14px] border text-lg font-extrabold transition-all active:scale-[0.97]",
                                active
                                  ? "border-primary/50 bg-gradient-to-br from-primary-soft to-iris-soft/50 text-link shadow-[0_10px_24px_-18px_rgb(var(--primary)/0.6)]"
                                  : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                              )}
                            >
                              <span className="tabular-nums">{formatNumber(option, locale)}</span>
                              <span className="mt-0.5 text-[10px] font-medium text-text-muted">{m.common.items}</span>
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                    <label className="mt-4 flex items-start gap-2.5 rounded-[13px] border border-border bg-surface-2/40 px-3.5 py-3 text-sm">
                      <input
                        type="checkbox"
                        checked={adaptive}
                        onChange={(event) => setAdaptive(event.target.checked)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span>
                        {m.mockExam.adaptiveLabel}
                        <span className="mt-0.5 block text-xs leading-6 text-text-muted">{m.mockExam.adaptiveHint}</span>
                      </span>
                    </label>
                    <p className="mt-4 flex items-start gap-2.5 rounded-[13px] border border-dashed border-border-strong/70 bg-surface-2/40 px-3.5 py-3 text-xs leading-6 text-text-muted">
                      <Icon name="clock" size={15} className="mt-1 shrink-0 text-accent" />
                      {m.mockExam.durationNote}
                    </p>
                    <Button
                      className="mt-5"
                      fullWidth
                      size="lg"
                      loading={creating}
                      onClick={() => void createExam()}
                      disabled={!selectedPlanId || plans.length === 0}
                      icon={<Icon name="quiz" size={17} />}
                    >
                      {creating ? m.mockExam.creating : m.mockExam.create}
                    </Button>
                  </div>
                </section>
              </Reveal>
            </div>

            <section className="mt-8">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
                  <Icon name="clock" size={18} className="text-link" />
                  {m.mockExam.historyTitle}
                  <Badge tone="neutral">{formatNumber(history.length, locale)}</Badge>
                </h2>
              </div>
              {historyLoading ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {Array.from({ length: 2 }, (_, index) => (
                    <div key={index} className="surface-card p-4">
                      <SkeletonRows rows={2} />
                    </div>
                  ))}
                </div>
              ) : historyError ? (
                <Alert
                  tone="error"
                  action={
                    <Button size="sm" variant="ghost" onClick={() => void loadHistory()}>
                      {m.common.retry}
                    </Button>
                  }
                >
                  {historyError}
                </Alert>
              ) : history.length === 0 ? (
                <div className="surface-card flex flex-col items-center gap-2 px-5 py-9 text-center">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-text-muted">
                    <Icon name="clock" size={20} />
                  </span>
                  <p className="text-xs leading-6 text-text-muted">{m.mockExam.historyEmpty}</p>
                </div>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {history.map((item) => {
                    const finished = item.status === "graded" || item.status === "submitted";
                    return (
                      <li key={item.id}>
                        <article className="surface-card flex h-full flex-col gap-3 p-4 sm:p-5">
                          <div className="flex items-start gap-3">
                            <span
                              className={cn(
                                "grid h-10 w-10 shrink-0 place-items-center rounded-[13px]",
                                finished
                                  ? "bg-aqua-soft text-aqua"
                                  : "bg-gold-soft text-accent",
                              )}
                            >
                              <Icon name={finished ? "award" : "clock"} size={19} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <h3 className="truncate text-sm font-bold text-text">{item.title}</h3>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-text-muted">
                                <span>{formatDate(item.createdAt, locale)}</span>
                                <span aria-hidden>·</span>
                                <span>
                                  {fill(m.examPrep.topicsCount, {
                                    count: formatNumber(item.questionCount, locale),
                                  })}
                                </span>
                                <span aria-hidden>·</span>
                                <span>{fill(m.mockExam.elapsed, { minutes: formatNumber(item.durationMin, locale) })}</span>
                              </p>
                            </div>
                            <Badge tone={finished ? "success" : "warning"}>{historyStatusLabel(item.status)}</Badge>
                          </div>
                          {finished ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="self-start"
                              loading={reviewingId === item.id}
                              onClick={() => void viewHistoryResult(item.id)}
                              icon={<Icon name="trend" size={14} />}
                            >
                              {m.mockExam.viewResult}
                            </Button>
                          ) : null}
                        </article>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </motion.div>
        ) : null}

        {stage === "ready" && created ? (
          <motion.div
            key="ready"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
            className="mx-auto max-w-2xl"
          >
            <section className="surface-card relative overflow-hidden p-6 text-center sm:p-9">
              <div
                aria-hidden
                className="pointer-events-none absolute -top-24 start-1/2 h-56 w-72 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl rtl:translate-x-1/2"
              />
              <div className="relative">
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-[22px] bg-gradient-to-br from-primary via-iris to-aqua text-white shadow-glow ring-4 ring-primary/10">
                  <Icon name="shield" size={28} />
                </span>
                <h2 className="mt-4 text-xl font-extrabold text-text">{m.mockExam.readyTitle}</h2>
                <p className="mt-1 text-base font-bold text-text">{created.title}</p>
                <div className="mx-auto mt-5 grid max-w-sm grid-cols-2 gap-2.5">
                  <div className="rounded-[14px] border border-border bg-surface-2/50 px-3 py-3">
                    <div className="text-[11px] text-text-muted">{m.mockExam.countLabel}</div>
                    <div className="mt-1 text-lg font-extrabold text-text tabular-nums">
                      {formatNumber(created.questionCount, locale)}
                    </div>
                  </div>
                  <div className="rounded-[14px] border border-border bg-surface-2/50 px-3 py-3">
                    <div className="text-[11px] text-text-muted">{m.mockExam.timeLeft}</div>
                    <div className="mt-1 text-lg font-extrabold text-text tabular-nums">
                      {formatNumber(created.durationMin, locale)}
                    </div>
                  </div>
                </div>
                <p className="mx-auto mt-4 max-w-md text-xs leading-6 text-text-muted">{m.mockExam.readyBody}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <Button size="lg" loading={starting} onClick={() => void startExam()} icon={<Icon name="play" size={17} />}>
                    {m.mockExam.startExam}
                  </Button>
                  <Button variant="ghost" onClick={resetAll}>
                    {m.mockExam.newMock}
                  </Button>
                </div>
              </div>
            </section>
          </motion.div>
        ) : null}

        {stage === "playing" && question ? (
          <motion.div
            key="playing"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
            aria-label={m.mockExam.examRoomAria}
            role="region"
          >
            <div className="surface-card relative sticky top-2 z-20 overflow-hidden p-3.5 sm:p-4">
              <div
                aria-hidden
                className={cn(
                  "pointer-events-none absolute inset-x-0 top-0 h-1",
                  lowTime ? "bg-danger" : "bg-gradient-to-r from-primary via-iris to-aqua",
                )}
              />
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <div
                  className={cn(
                    "inline-flex h-11 min-w-[104px] items-center justify-center gap-2 rounded-[13px] border px-3 font-mono text-lg font-extrabold tabular-nums",
                    lowTime
                      ? "animate-pulse border-danger/40 bg-danger/10 text-danger"
                      : "border-primary/25 bg-primary-soft text-text",
                  )}
                  role="timer"
                  aria-label={m.mockExam.timeLeft}
                  title={m.mockExam.timeLeft}
                  dir="ltr"
                >
                  <Icon name="clock" size={16} />
                  {remainingSec !== null ? formatClock(remainingSec, locale) : "—"}
                </div>
                <div className="min-w-[150px] flex-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-text">
                      {fill(m.mockExam.progress, {
                        current: formatNumber(index + 1, locale),
                        total: formatNumber(questions.length, locale),
                      })}
                    </span>
                    <span className="text-text-muted tabular-nums">
                      {m.mockExam.answered}: {formatNumber(answeredCount, locale)} / {formatNumber(questions.length, locale)}
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-3"
                    role="progressbar"
                    aria-label={m.mockExam.progress.replace("{current}", "").replace("{total}", "")}
                    aria-valuemin={0}
                    aria-valuemax={questions.length}
                    aria-valuenow={answeredCount}
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua transition-[width] duration-300"
                      style={{ width: `${(answeredCount / questions.length) * 100}%` }}
                    />
                  </div>
                </div>
                <Badge tone={lowTime ? "danger" : "neutral"}>
                  {m.mockExam.timeLeft}
                </Badge>
              </div>

              <div
                className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3"
                role="group"
                aria-label={m.quiz.questionNav}
              >
                {questions.map((item, itemIndex) => {
                  const answered = isQuestionAnswered(item);
                  const isFlagged = flagged.has(item.id);
                  const current = itemIndex === index;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setIndex(itemIndex)}
                      aria-current={current ? "step" : undefined}
                      aria-label={`${fill(m.mockExam.progress, {
                        current: formatNumber(itemIndex + 1, locale),
                        total: formatNumber(questions.length, locale),
                      })}${isFlagged ? ` · ${m.mockExam.flagged}` : ""}`}
                      className={cn(
                        "relative grid h-9 w-9 place-items-center rounded-[11px] border text-[11px] font-bold tabular-nums transition-all active:scale-95",
                        current
                          ? "border-primary bg-gradient-to-br from-primary to-iris text-white shadow-sm"
                          : isFlagged
                            ? "border-accent/50 bg-gold-soft text-accent"
                            : answered
                              ? "border-aqua/40 bg-aqua-soft text-aqua"
                              : "border-border bg-surface-2/50 text-text-muted hover:border-primary/40 hover:text-text",
                      )}
                    >
                      {formatNumber(itemIndex + 1, locale)}
                      {isFlagged ? (
                        <span aria-hidden className="absolute -end-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-accent" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {remainingSec === 0 ? (
              <p className="mt-3 flex items-center gap-2 rounded-[12px] border border-danger/30 bg-danger/10 px-3 py-2 text-xs font-semibold text-danger">
                <Icon name="clock" size={14} />
                {m.mockExam.timeUp}
              </p>
            ) : null}

            <AnimatePresence mode="wait" initial={false}>
              <motion.section
                key={question.id}
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
                className="surface-card relative mt-4 overflow-hidden p-5 sm:p-7"
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute -end-20 -top-24 h-56 w-56 rounded-full bg-iris/10 blur-3xl"
                />
                <div className="relative">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-gold-soft px-3 py-1 text-[11px] font-bold text-accent">
                        <Icon name="quiz" size={12} />
                        {typeLabel(question)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2/60 px-3 py-1 text-[11px] font-semibold text-text-muted">
                        <Icon name="target" size={12} className="text-iris" />
                        {m.mockExam.topicLabel}: <span className="text-text">{question.topicLabel}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFlag(question.id)}
                      aria-pressed={flagged.has(question.id)}
                      aria-label={flagged.has(question.id) ? m.mockExam.unflagQuestion : m.mockExam.flagQuestion}
                      title={flagged.has(question.id) ? m.mockExam.unflagQuestion : m.mockExam.flagQuestion}
                      className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition-all active:scale-95",
                        flagged.has(question.id)
                          ? "border-accent/50 bg-gold-soft text-accent"
                          : "border-border bg-surface text-text-muted hover:border-accent/40 hover:text-text",
                      )}
                    >
                      <Icon name="flag" size={14} fill={flagged.has(question.id) ? "currentColor" : "none"} />
                      {flagged.has(question.id) ? m.mockExam.flagged : m.mockExam.flagQuestion}
                    </button>
                  </div>

                  <div className="mt-4 text-base font-bold leading-8 text-text sm:text-lg">
                    <RichText content={question.prompt} />
                  </div>
                  {question.type === "multi" ? (
                    <p className="mt-3 flex items-start gap-2 rounded-[12px] bg-iris-soft/50 px-3 py-2 text-xs leading-6 text-text-muted">
                      <Icon name="info" size={14} className="mt-1 shrink-0 text-iris" />
                      {m.quiz.multiHint}
                    </p>
                  ) : null}

                  <div className="mt-5 flex flex-col gap-2.5">
                    {question.choices.map((choice, choiceIndex) => {
                      const selected =
                        question.type === "multi"
                          ? (multiAnswers[question.id] ?? []).includes(choiceIndex)
                          : answers[question.id] === choiceIndex;
                      return (
                        <motion.button
                          key={`${question.id}-${choiceIndex}`}
                          type="button"
                          whileTap={{ scale: 0.99 }}
                          onClick={() => toggleChoice(question, choiceIndex)}
                          aria-pressed={selected}
                          className={cn(
                            "group flex w-full items-center gap-3 rounded-[15px] border px-3.5 py-3.5 text-start text-sm transition-all sm:px-4",
                            selected
                              ? "border-primary/60 bg-gradient-to-r from-primary-soft via-primary-soft/80 to-iris-soft/40 font-bold text-text shadow-[0_12px_28px_-22px_rgb(var(--primary)/0.65)]"
                              : "border-border bg-surface text-text hover:-translate-y-0.5 hover:border-primary/40 hover:bg-surface-2/50",
                          )}
                        >
                          <span
                            className={cn(
                              "grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-xs font-extrabold transition-colors",
                              selected
                                ? "bg-gradient-to-br from-primary to-iris text-white shadow-sm"
                                : "bg-surface-2 text-text-muted group-hover:bg-surface-3 group-hover:text-text",
                            )}
                          >
                            {selected ? (
                              <Icon name="check" size={15} />
                            ) : (
                              (choiceIndex + 1).toLocaleString(locale === "en" ? "en-US" : "fa-IR")
                            )}
                          </span>
                          <span className="min-w-0 flex-1 leading-7">{choice}</span>
                        </motion.button>
                      );
                    })}
                  </div>

                  {question.type === "short" ? (
                    <input
                      type="text"
                      value={textAnswers[question.id] ?? ""}
                      onChange={(event) =>
                        setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))
                      }
                      placeholder={m.quiz.shortPlaceholder}
                      aria-label={m.quiz.typeShort}
                      className="mt-5 h-12 w-full rounded-[14px] border border-border bg-surface-2/50 px-4 text-sm text-text placeholder:text-text-muted/70 transition-colors focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
                    />
                  ) : null}
                  {question.type === "essay" ? (
                    <textarea
                      value={textAnswers[question.id] ?? ""}
                      onChange={(event) =>
                        setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))
                      }
                      placeholder={m.quiz.essayPlaceholder}
                      aria-label={m.quiz.typeEssay}
                      rows={5}
                      className="mt-5 w-full rounded-[14px] border border-border bg-surface-2/50 px-4 py-3 text-sm leading-7 text-text placeholder:text-text-muted/70 transition-colors focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
                    />
                  ) : null}

                  <p className="mt-4 flex items-start gap-2 text-[11px] leading-5 text-text-muted">
                    <Icon name="info" size={13} className="mt-0.5 shrink-0 text-accent" />
                    {m.mockExam.autoSubmitNote}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
                    <Button
                      variant="ghost"
                      disabled={index === 0 || submitting}
                      onClick={() => setIndex((current) => Math.max(0, current - 1))}
                      icon={<Icon name="chevron" size={15} className="rotate-180 rtl:rotate-0" />}
                    >
                      {m.mockExam.prev}
                    </Button>
                    <div className="flex items-center gap-2">
                      {flagged.size > 0 ? (
                        <span className="hidden items-center gap-1.5 text-[11px] font-semibold text-accent sm:inline-flex">
                          <Icon name="flag" size={13} />
                          {m.mockExam.flagged}: {formatNumber(flagged.size, locale)}
                        </span>
                      ) : null}
                      {index < questions.length - 1 ? (
                        <Button
                          size="lg"
                          onClick={() => setIndex((current) => Math.min(questions.length - 1, current + 1))}
                          icon={<Icon name="chevron" size={16} className="rtl:rotate-180" />}
                        >
                          {m.mockExam.next}
                        </Button>
                      ) : (
                        <Button
                          size="lg"
                          loading={submitting}
                          disabled={remainingSec === 0 || submitting}
                          onClick={() => void submitAnswers()}
                          icon={<Icon name="check" size={16} />}
                        >
                          {submitting ? m.mockExam.submitting : m.mockExam.submit}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </motion.section>
            </AnimatePresence>
          </motion.div>
        ) : null}

        {stage === "result" && result ? (
          <motion.div
            key="result"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.2, 0, 0, 1] }}
            className="mx-auto max-w-3xl"
          >
            <section className="surface-card relative overflow-hidden p-5 text-center sm:p-8">
              <div
                aria-hidden
                className="pointer-events-none absolute -top-24 start-1/2 h-56 w-72 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl rtl:translate-x-1/2"
              />
              <div className="relative">
                <p className="eyebrow">
                  <Icon name="award" size={12} />
                  {m.mockExam.resultTitle}
                </p>
                <h2 className="mt-3 text-lg font-extrabold text-text">{result.title}</h2>
                <div className="mt-4 flex justify-center">
                  <div className="relative">
                    <MasteryRing value={result.score} label={m.mockExam.scoreLabel} size={148} stroke={12} />
                    <div className="absolute inset-0 grid place-items-center">
                      <div className="text-center">
                        <div className="text-3xl font-extrabold text-text tabular-nums">
                          {formatPercent(result.score, 0, locale)}
                        </div>
                        <div className="mt-0.5 text-[10px] font-semibold text-text-muted">{m.mockExam.scoreLabel}</div>
                      </div>
                    </div>
                  </div>
                </div>
                <p className="mt-4 text-sm font-semibold text-text">
                  {fill(m.mockExam.correctOf, {
                    correct: formatNumber(result.correct, locale),
                    total: formatNumber(result.total, locale),
                  })}
                </p>
                <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-text-muted">
                  <span className="inline-flex items-center gap-1">
                    <Icon name="clock" size={13} />
                    {fill(m.mockExam.elapsed, {
                      minutes: formatNumber(Math.max(1, Math.round(result.elapsedSec / 60)), locale),
                    })}
                  </span>
                  {result.timedOut ? (
                    <span className="rounded-full bg-gold-soft px-2.5 py-0.5 text-[10px] font-bold text-accent">
                      {m.mockExam.timedOut}
                    </span>
                  ) : null}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2 print:hidden">
                  <Button variant="secondary" onClick={() => window.print()} icon={<Icon name="download" size={15} />}>
                    {m.mockExam.printReport}
                  </Button>
                  {resultPlanId ? (
                    <Link
                      href={`/a/exam-prep/${resultPlanId}`}
                      className={buttonClasses({ variant: "ghost" })}
                    >
                      {m.mockExam.backToPlan}
                    </Link>
                  ) : null}
                  <Button variant="ghost" onClick={resetAll} icon={<Icon name="plus" size={15} />}>
                    {m.mockExam.newMock}
                  </Button>
                </div>
              </div>
            </section>

            <section className="surface-card mt-4 p-5 sm:p-6">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
                <Icon name="layers" size={16} className="text-link" />
                {m.mockExam.sectionsTitle}
              </h3>
              <ul className="mt-4 flex flex-col gap-4">
                {result.sections.map((section) => {
                  const percent = Math.max(0, Math.min(100, section.percent));
                  return (
                    <li key={section.topicLabel}>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-text">{section.topicLabel}</span>
                        <span className="text-text-muted tabular-nums">
                          {fill(m.mockExam.correctOf, {
                            correct: formatNumber(section.correct, locale),
                            total: formatNumber(section.total, locale),
                          })}{" "}
                          · <span className="font-bold text-text">{formatPercent(section.percent, 0, locale)}</span>
                        </span>
                      </div>
                      <div
                        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(percent)}
                        aria-label={section.topicLabel}
                      >
                        <div
                          className={cn(
                            "h-full rounded-full transition-[width] duration-700",
                            percent >= 70
                              ? "bg-gradient-to-r from-primary via-iris to-aqua"
                              : percent >= 40
                                ? "bg-gradient-to-r from-gold to-accent"
                                : "bg-gradient-to-r from-danger to-streak",
                          )}
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-6 border-t border-border/70 pt-4">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
                  <Icon name="flame" size={16} className="text-accent" />
                  {m.mockExam.weaknessesTitle}
                </h3>
                {result.weaknesses.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {result.weaknesses.map((label) => (
                      <Badge key={label} tone="warning">
                        {label}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-aqua">{m.mockExam.noWeakness}</p>
                )}
              </div>
            </section>

            {result.explanations.length > 0 ? (
              <div className="mt-5 flex flex-col gap-3">
                {result.explanations.map((explanation, explanationIndex) => {
                  const relatedIndex = questions.findIndex((item) => item.id === explanation.questionId);
                  const related = relatedIndex >= 0 ? questions[relatedIndex] : undefined;
                  return (
                    <Reveal key={explanation.questionId} y={8} delay={Math.min(explanationIndex * 0.03, 0.18)}>
                      <article
                        className={cn(
                          "surface-card relative overflow-hidden p-4 sm:p-5",
                          explanation.correct ? "border-aqua/35" : "border-danger/30",
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "absolute inset-y-0 start-0 w-1",
                            explanation.correct ? "bg-aqua" : "bg-danger",
                          )}
                        />
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-[11px] font-extrabold text-text-muted tabular-nums">
                              {formatNumber(relatedIndex >= 0 ? relatedIndex + 1 : explanationIndex + 1, locale)}
                            </span>
                            <p className="min-w-0 flex-1 text-sm font-bold leading-7 text-text">
                              {related ? <RichText content={related.prompt} /> : m.mockExam.explanation}
                            </p>
                          </div>
                          <Badge tone={explanation.correct ? "success" : "danger"}>
                            {explanation.correct ? m.quiz.right : m.quiz.wrong}
                          </Badge>
                        </div>
                        {explanation.why ? (
                          <div className="mt-3 flex items-start gap-2.5 rounded-[12px] bg-surface-2/60 p-3 text-xs leading-6 text-text-muted sm:ms-9">
                            <Icon name="bulb" size={14} className="mt-1 shrink-0 text-accent" />
                            <p>
                              <span className="font-bold text-text">{m.mockExam.explanation}: </span>
                              {explanation.why}
                            </p>
                          </div>
                        ) : null}
                      </article>
                    </Reveal>
                  );
                })}
              </div>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
      {isHistoryResult ? <span className="sr-only">{m.mockExam.resultTitle}</span> : null}
    </div>
  );
}
