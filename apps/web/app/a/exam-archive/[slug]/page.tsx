"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MasteryRing } from "@/components/charts/MasteryRing";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { RichText } from "@/components/chat/RichText";
import { Icon } from "@/components/ui/Icon";
import { ApiError, apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  ArchiveAttemptResult,
  ArchiveAttemptStart,
  ArchiveAttemptState,
  ArchiveExamDetail,
  ArchiveReview,
} from "@/lib/types";

type Stage = "loading" | "detail" | "attempt" | "review" | "error";

function formatClock(totalSeconds: number, locale: "fa" | "en"): string {
  const safe = Math.max(0, totalSeconds);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  const raw = `${minutes}:${String(seconds).padStart(2, "0")}`;
  if (locale === "en") return raw;
  return raw.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)] ?? digit);
}

export default function ExamArchiveExamPage() {
  const m = useMessages();
  const locale = useLocale();
  const params = useParams<{ slug: string }>();
  const searchParams = useSearchParams();
  const slug = typeof params.slug === "string" ? params.slug : "";
  const initialAttemptId = searchParams.get("attempt");

  const [stage, setStage] = useState<Stage>("loading");
  const [detail, setDetail] = useState<ArchiveExamDetail | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [examInfo, setExamInfo] = useState<{ slug: string; nameFa: string; durationMinutes: number } | null>(null);
  const [questions, setQuestions] = useState<ArchiveAttemptStart["questions"]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [index, setIndex] = useState(0);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [review, setReview] = useState<ArchiveReview | null>(null);
  const clockOffsetRef = useRef(0);
  const submitGuard = useRef(false);
  const autoSubmittedRef = useRef(false);

  const applyFinalResult = useCallback(
    async (currentAttemptId: string) => {
      try {
        const loadedReview = await apiFetch<ArchiveReview>(`/exam-archive/attempts/${currentAttemptId}/review`);
        setReview(loadedReview);
        setStage("review");
      } catch (reviewError) {
        setError(errorMessage(reviewError, m.examArchive.loadError));
        setStage("error");
      }
    },
    [m.examArchive.loadError],
  );

  const submitAttempt = useCallback(
    async (auto = false) => {
      if (!attemptId || submitGuard.current) return;
      submitGuard.current = true;
      setSubmitting(true);
      setNotice(null);
      try {
        const submitted = await apiFetch<ArchiveAttemptResult>(`/exam-archive/attempts/${attemptId}/submit`, {
          method: "POST",
        });
        if (auto) setNotice(m.examArchive.autoSubmitted);
        await applyFinalResult(attemptId);
      } catch (submitError) {
        submitGuard.current = false;
        setError(errorMessage(submitError, m.examArchive.submitFailed));
      } finally {
        setSubmitting(false);
      }
    },
    [attemptId, applyFinalResult, m.examArchive.autoSubmitted, m.examArchive.submitFailed],
  );

  // بارگیری جزئیات یا آزمون در حال انجام از پارامتر attempt
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    async function load() {
      setStage("loading");
      setError(null);
      try {
        const loadedDetail = await apiFetch<ArchiveExamDetail>(`/exam-archive/${encodeURIComponent(slug)}`, {
          auth: false,
        });
        if (cancelled) return;
        setDetail(loadedDetail);
        setExamInfo({
          slug: loadedDetail.exam.slug,
          nameFa: loadedDetail.exam.nameFa,
          durationMinutes: loadedDetail.exam.durationMinutes,
        });
        if (initialAttemptId) {
          try {
            const state = await apiFetch<ArchiveAttemptState>(
              `/exam-archive/attempts/${encodeURIComponent(initialAttemptId)}`,
            );
            if (cancelled) return;
            if (state.finalized) {
              await applyFinalResult(initialAttemptId);
              return;
            }
            setAttemptId(state.attemptId);
            setQuestions(state.questions ?? []);
            setAnswers(state.answers ?? {});
            setEndsAt(state.endsAt);
            if (state.serverTime) {
              clockOffsetRef.current = new Date(state.serverTime).getTime() - Date.now();
            }
            autoSubmittedRef.current = false;
            submitGuard.current = false;
            setStage("attempt");
            return;
          } catch {
            // آزمون قبلی پیدا نشد یا قابل ادامه نیست؛ صفحهٔ جزئیات نمایش داده می‌شود.
          }
        }
        setStage("detail");
      } catch (loadError) {
        if (cancelled) return;
        setError(errorMessage(loadError, m.examArchive.loadError));
        setStage("error");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug, initialAttemptId, applyFinalResult, m.examArchive.loadError]);

  // شمارش معکوس بر اساس ساعت سرور؛ پایان زمان = ثبت خودکار
  useEffect(() => {
    if (stage !== "attempt" || !endsAt) return;
    function tick() {
      const serverNow = Date.now() + clockOffsetRef.current;
      const remaining = Math.round((new Date(endsAt ?? 0).getTime() - serverNow) / 1000);
      setRemainingSec(Math.max(0, remaining));
      if (remaining <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitAttempt(true);
      }
    }
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [stage, endsAt, submitAttempt]);

  async function startAttempt() {
    setStarting(true);
    setError(null);
    try {
      const started = await apiFetch<ArchiveAttemptStart>(
        `/exam-archive/${encodeURIComponent(slug)}/attempts`,
        { method: "POST" },
      );
      setAttemptId(started.attemptId);
      setExamInfo(started.exam);
      setQuestions(started.questions);
      setAnswers({});
      setIndex(0);
      setEndsAt(started.endsAt);
      clockOffsetRef.current = new Date(started.serverTime).getTime() - Date.now();
      autoSubmittedRef.current = false;
      submitGuard.current = false;
      setReview(null);
      setNotice(null);
      setStage("attempt");
    } catch (startError) {
      setError(errorMessage(startError, m.examArchive.loadError));
    } finally {
      setStarting(false);
    }
  }

  async function chooseAnswer(questionId: string, optionIndex: number) {
    if (!attemptId || saving) return;
    const previous = answers[questionId];
    if (previous === optionIndex) return;
    setAnswers((current) => ({ ...current, [questionId]: optionIndex }));
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/exam-archive/attempts/${attemptId}/answers`, {
        method: "PATCH",
        body: { questionId, optionIndex },
      });
    } catch (saveError) {
      if (saveError instanceof ApiError && saveError.status === 409) {
        autoSubmittedRef.current = true;
        await applyFinalResult(attemptId);
        return;
      }
      setAnswers((current) => {
        const next = { ...current };
        if (previous === undefined) delete next[questionId];
        else next[questionId] = previous;
        return next;
      });
      setError(errorMessage(saveError, m.examArchive.saveFailed));
    } finally {
      setSaving(false);
    }
  }

  const answeredCount = useMemo(() => Object.keys(answers).length, [answers]);
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const currentQuestion = questions[index];

  if (stage === "loading") {
    return (
      <div className="page-container">
        <div className="surface-card mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-10 text-center" role="status">
          <span className="relative grid h-12 w-12 place-items-center">
            <span aria-hidden className="absolute inset-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
            <span className="text-sm font-extrabold text-link">{m.common.appName.charAt(0)}</span>
          </span>
          <span className="text-xs text-text-muted">{m.common.loading}</span>
        </div>
      </div>
    );
  }

  if (stage === "error") {
    return (
      <div className="page-container">
        <div className="mx-auto max-w-3xl">
          <Alert tone="error">{error ?? m.examArchive.loadError}</Alert>
          <div className="mt-4">
            <Link href="/a/exam-archive" className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <Icon name="arrow" size={14} className="rtl:rotate-180" />
              {m.examArchive.backToList}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (stage === "detail" && detail) {
    return (
      <div className="page-container">
        <div className="mx-auto max-w-4xl">
          <Link
            href="/a/exam-archive"
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted transition-colors hover:text-text"
          >
            <Icon name="arrow" size={14} className="rtl:rotate-180" />
            {m.examArchive.backToCatalog}
          </Link>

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
              <div className="relative flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-3">
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[15px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
                      <Icon name="award" size={22} />
                    </span>
                    <div className="min-w-0">
                      <p className="eyebrow mb-1.5">
                        <Icon name="shield" size={12} />
                        {m.examArchive.title}
                      </p>
                      <h1 className="text-xl font-extrabold leading-8 text-text sm:text-2xl">
                        {detail.exam.nameFa}
                      </h1>
                      {detail.exam.nameEn ? (
                        <p className="mt-1 text-xs text-text-muted" dir="ltr">
                          {detail.exam.nameEn}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {detail.exam.country ? <Badge tone="neutral">{detail.exam.country}</Badge> : null}
                    {detail.exam.grade ? <Badge tone="neutral">{detail.exam.grade}</Badge> : null}
                    {detail.exam.examType ? <Badge tone="primary">{detail.exam.examType}</Badge> : null}
                    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2/60 px-2.5 py-0.5 text-[11px] font-semibold text-text-muted">
                      <Icon name="quiz" size={12} className="text-link" />
                      {fill(m.examArchive.questionCount, { count: formatNumber(detail.exam.questionCount, locale) })}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-accent/25 bg-gold-soft px-2.5 py-0.5 text-[11px] font-semibold text-text">
                      <Icon name="clock" size={12} className="text-accent" />
                      {fill(m.examArchive.minutes, { count: formatNumber(detail.exam.durationMinutes, locale) })}
                    </span>
                  </div>
                </div>
                <Button
                  size="lg"
                  onClick={() => void startAttempt()}
                  loading={starting}
                  disabled={starting}
                  icon={<Icon name="play" size={17} />}
                >
                  {starting ? m.examArchive.starting : m.examArchive.start}
                </Button>
              </div>
            </section>
          </Reveal>

          <AnimatePresence initial={false}>
            {error ? (
              <motion.div
                key="archive-detail-error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mt-4"
              >
                <Alert tone="error">{error}</Alert>
              </motion.div>
            ) : null}
          </AnimatePresence>

          {detail.exam.description || detail.exam.instructions ? (
            <Reveal y={10} delay={0.04}>
              <section className="surface-card mt-4 p-5 sm:p-6">
                {detail.exam.description ? (
                  <p className="text-sm leading-8 text-text-muted">{detail.exam.description}</p>
                ) : null}
                {detail.exam.instructions ? (
                  <div
                    className={cn(
                      "rounded-[13px] border border-accent/25 bg-gold-soft/50 p-3.5 text-xs leading-7 text-text-muted",
                      detail.exam.description && "mt-3",
                    )}
                  >
                    <p className="mb-1 flex items-center gap-1.5 font-bold text-text">
                      <Icon name="info" size={14} className="text-accent" />
                      {m.examArchive.instructions}
                    </p>
                    {detail.exam.instructions}
                  </div>
                ) : null}
              </section>
            </Reveal>
          ) : null}

          {detail.topics.length > 0 ? (
            <Reveal y={10} delay={0.06}>
              <section className="mt-5">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
                  <Icon name="target" size={17} className="text-link" />
                  {m.examArchive.topics}
                </h2>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {detail.topics.map((topic) => (
                    <span
                      key={topic}
                      className="rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-text-muted"
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              </section>
            </Reveal>
          ) : null}

          <section className="mt-6">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
              <Icon name="bulb" size={17} className="text-accent" />
              {m.examArchive.sampleTitle}
              <Badge tone="neutral">{formatNumber(detail.sampleQuestions.length, locale)}</Badge>
            </h2>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.examArchive.sampleHint}</p>
            <div className="mt-3 grid gap-3">
              {detail.sampleQuestions.map((question, questionIndex) => {
                const show = revealed[question.id] === true;
                return (
                  <Reveal key={question.id} y={8} delay={Math.min(questionIndex * 0.03, 0.18)}>
                    <article className="surface-card p-4 sm:p-5">
                      <div className="flex items-start gap-2.5">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-primary-soft text-[11px] font-extrabold text-link tabular-nums">
                          {formatNumber(questionIndex + 1, locale)}
                        </span>
                        <p className="min-w-0 flex-1 text-sm font-bold leading-7 text-text">{question.prompt}</p>
                      </div>
                      <ul className="mt-3 grid gap-2 sm:ms-9">
                        {question.options.map((option, optionIndex) => {
                          const correct = show && question.correctIndex === optionIndex;
                          return (
                            <li
                              key={optionIndex}
                              className={cn(
                                "flex items-center gap-2.5 rounded-[12px] border px-3 py-2.5 text-sm transition-colors",
                                correct
                                  ? "border-aqua/50 bg-aqua-soft font-bold text-text"
                                  : "border-border bg-surface-2/30 text-text-muted",
                              )}
                            >
                              <span
                                className={cn(
                                  "grid h-6 w-6 shrink-0 place-items-center rounded-[8px] text-[11px] font-bold",
                                  correct ? "bg-aqua text-white" : "bg-surface-2 text-text-muted",
                                )}
                              >
                                {correct ? (
                                  <Icon name="check" size={13} />
                                ) : (
                                  formatNumber(optionIndex + 1, locale)
                                )}
                              </span>
                              <span className="min-w-0 flex-1 leading-6">{option}</span>
                            </li>
                          );
                        })}
                      </ul>
                      <div className="mt-3 flex flex-wrap items-center gap-2 sm:ms-9">
                        <Button
                          variant={show ? "ghost" : "secondary"}
                          size="sm"
                          onClick={() => setRevealed((current) => ({ ...current, [question.id]: !show }))}
                          icon={<Icon name={show ? "close" : "spark"} size={14} />}
                        >
                          {show ? m.examArchive.hideAnswer : m.examArchive.showAnswer}
                        </Button>
                        {show && question.correctIndex !== null ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-aqua">
                            <Icon name="check" size={13} />
                            {fill(m.examArchive.correctAnswer, {
                              n: formatNumber(question.correctIndex + 1, locale),
                            })}
                          </span>
                        ) : null}
                      </div>
                      <AnimatePresence initial={false}>
                        {show && question.explanation ? (
                          <motion.div
                            key="explanation"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
                            className="overflow-hidden"
                          >
                            <div className="mt-2.5 flex items-start gap-2 rounded-[12px] bg-surface-2/60 p-3 text-xs leading-7 text-text-muted sm:ms-9">
                              <Icon name="bulb" size={14} className="mt-1 shrink-0 text-accent" />
                              <div>
                                <span className="font-bold text-text">{m.examArchive.explanation}: </span>
                                <RichText content={question.explanation} />
                              </div>
                            </div>
                          </motion.div>
                        ) : null}
                      </AnimatePresence>
                    </article>
                  </Reveal>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (stage === "attempt" && currentQuestion) {
    const selected = answers[currentQuestion.id];
    const lowTime = (remainingSec ?? 0) <= 60;
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
        <div className="surface-card relative sticky top-2 z-20 overflow-hidden p-3.5 sm:p-4">
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 h-1",
              lowTime ? "bg-danger" : "bg-gradient-to-r from-primary via-iris to-aqua",
            )}
          />
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
              <Icon name="award" size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-extrabold text-text">{examInfo?.nameFa}</h1>
              <p className="mt-0.5 text-[11px] text-text-muted">
                {fill(m.examArchive.questionOf, {
                  current: formatNumber(index + 1, locale),
                  total: formatNumber(questions.length, locale),
                })}
              </p>
            </div>
            <div
              className={cn(
                "inline-flex h-11 min-w-[104px] items-center justify-center gap-2 rounded-[13px] border px-3 font-mono text-lg font-extrabold tabular-nums",
                lowTime
                  ? "animate-pulse border-danger/40 bg-danger/10 text-danger"
                  : "border-primary/25 bg-primary-soft text-text",
              )}
              role="timer"
              aria-label={m.examArchive.timeLeft}
              title={m.examArchive.timeLeft}
              dir="ltr"
            >
              <Icon name="clock" size={16} />
              {formatClock(remainingSec ?? 0, locale)}
            </div>
          </div>

          <div className="mt-3 border-t border-border/70 pt-3">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-text-muted">
                {fill(m.examArchive.answeredOf, { answered: formatNumber(answeredCount, locale) })}
                {unansweredCount > 0
                  ? ` · ${fill(m.examArchive.unanswered, { count: formatNumber(unansweredCount, locale) })}`
                  : ""}
              </span>
              <span className="font-bold text-text tabular-nums">
                {formatNumber(answeredCount, locale)} / {formatNumber(questions.length, locale)}
              </span>
            </div>
            <div
              className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-3"
              role="progressbar"
              aria-label={m.examArchive.questionOf.replace("{current}", "").replace("{total}", "")}
              aria-valuemin={0}
              aria-valuemax={questions.length}
              aria-valuenow={answeredCount}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua transition-[width] duration-300"
                style={{ width: `${(answeredCount / questions.length) * 100}%` }}
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={m.quiz.questionNav}>
              {questions.map((question, questionIndex) => (
                <button
                  key={question.id}
                  type="button"
                  onClick={() => setIndex(questionIndex)}
                  aria-label={fill(m.examArchive.questionOf, {
                    current: formatNumber(questionIndex + 1, locale),
                    total: formatNumber(questions.length, locale),
                  })}
                  aria-current={questionIndex === index ? "step" : undefined}
                  className={cn(
                    "grid h-8 w-8 place-items-center rounded-[10px] border text-[11px] font-bold tabular-nums transition-all active:scale-95",
                    questionIndex === index
                      ? "border-primary bg-gradient-to-br from-primary to-iris text-white shadow-sm"
                      : answers[question.id] !== undefined
                        ? "border-aqua/40 bg-aqua-soft text-aqua"
                        : "border-border bg-surface-2/50 text-text-muted hover:border-primary/40 hover:text-text",
                  )}
                >
                  {formatNumber(questionIndex + 1, locale)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {error ? (
            <motion.div
              key="attempt-error"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-3"
            >
              <Alert tone="error">{error}</Alert>
            </motion.div>
          ) : null}
          {notice ? (
            <motion.div
              key="attempt-notice"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-3"
            >
              <Alert tone="info">{notice}</Alert>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <motion.section
          key={currentQuestion.id}
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
          className="surface-card relative mt-4 overflow-hidden p-5 sm:p-7"
        >
          <div
            aria-hidden
            className="pointer-events-none absolute -end-20 -top-24 h-56 w-56 rounded-full bg-iris/10 blur-3xl"
          />
          <div className="relative">
            <div className="flex items-start gap-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-primary to-iris text-xs font-extrabold text-white">
                {formatNumber(index + 1, locale)}
              </span>
              <p className="min-w-0 flex-1 pt-0.5 text-base font-bold leading-8 text-text sm:text-lg">
                {currentQuestion.prompt}
              </p>
            </div>
            <div
              className="mt-5 grid gap-2.5"
              role="radiogroup"
              aria-label={m.examArchive.questionOf}
            >
              {currentQuestion.options.map((option, optionIndex) => {
                const isSelected = selected === optionIndex;
                return (
                  <button
                    key={optionIndex}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => void chooseAnswer(currentQuestion.id, optionIndex)}
                    className={cn(
                      "group flex w-full items-center gap-3 rounded-[15px] border px-3.5 py-3.5 text-start text-sm transition-all sm:px-4",
                      isSelected
                        ? "border-primary/60 bg-gradient-to-r from-primary-soft via-primary-soft/80 to-iris-soft/40 font-bold text-text shadow-[0_12px_28px_-22px_rgb(var(--primary)/0.65)]"
                        : "border-border bg-surface text-text hover:-translate-y-0.5 hover:border-primary/40 hover:bg-surface-2/50",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-8 w-8 shrink-0 place-items-center rounded-full border text-xs font-extrabold transition-colors",
                        isSelected
                          ? "border-transparent bg-gradient-to-br from-primary to-iris text-white shadow-sm"
                          : "border-border bg-surface-2 text-text-muted group-hover:text-text",
                      )}
                    >
                      {isSelected ? <Icon name="check" size={15} /> : formatNumber(optionIndex + 1, locale)}
                    </span>
                    <span className="min-w-0 flex-1 leading-7">{option}</span>
                  </button>
                );
              })}
            </div>
            {saving ? (
              <p className="mt-3 inline-flex items-center gap-2 text-[11px] font-semibold text-text-muted" role="status">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
                {m.common.loading}
              </p>
            ) : null}
            <p className="mt-4 flex items-start gap-2 text-[11px] leading-5 text-text-muted">
              <Icon name="info" size={13} className="mt-0.5 shrink-0 text-accent" />
              {m.examArchive.autoSubmitted}
            </p>
          </div>
        </motion.section>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            disabled={index === 0 || submitting}
            onClick={() => setIndex((current) => Math.max(0, current - 1))}
            icon={<Icon name="chevron" size={15} className="rotate-180 rtl:rotate-0" />}
          >
            {m.examArchive.prev}
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {index < questions.length - 1 ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void submitAttempt(false)}
                  loading={submitting}
                  disabled={submitting}
                >
                  {submitting ? m.examArchive.submitting : m.examArchive.submit}
                </Button>
                <Button
                  size="lg"
                  onClick={() => setIndex((current) => Math.min(questions.length - 1, current + 1))}
                  icon={<Icon name="chevron" size={16} className="rtl:rotate-180" />}
                >
                  {m.examArchive.next}
                </Button>
              </>
            ) : (
              <Button
                size="lg"
                onClick={() => void submitAttempt(false)}
                loading={submitting}
                disabled={submitting}
                icon={<Icon name="check" size={16} />}
              >
                {submitting ? m.examArchive.submitting : m.examArchive.submit}
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (stage === "review" && review) {
    return (
      <div className="page-container">
        <div className="mx-auto max-w-3xl">
          <PageHeader
            icon="award"
            title={m.examArchive.resultTitle}
            description={review.exam.nameFa}
            actions={
              <Link href="/a/exam-archive" className={buttonClasses({ variant: "secondary", size: "sm" })}>
                <Icon name="arrow" size={14} className="rtl:rotate-180" />
                {m.examArchive.backToList}
              </Link>
            }
          />

          <AnimatePresence initial={false}>
            {notice ? (
              <motion.div
                key="review-notice"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mb-4"
              >
                <Alert tone="info">{notice}</Alert>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <Reveal y={12}>
            <section className="surface-card relative overflow-hidden p-5 sm:p-6">
              <div
                aria-hidden
                className="pointer-events-none absolute -end-20 -top-24 h-56 w-56 rounded-full bg-primary/15 blur-3xl"
              />
              <div className="relative flex flex-wrap items-center gap-5 sm:gap-7">
                <div className="relative shrink-0">
                  <MasteryRing value={review.score} label={m.examArchive.score} size={124} stroke={11} />
                  <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                    <div>
                      <div className="text-2xl font-extrabold text-text tabular-nums">
                        {formatNumber(review.score, locale)}٪
                      </div>
                      <div className="text-[10px] font-semibold text-text-muted">{m.examArchive.score}</div>
                    </div>
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="rounded-[14px] border border-border bg-surface-2/50 p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="check" size={13} className="text-aqua" />
                        {m.examArchive.resultTitle}
                      </div>
                      <div className="mt-1.5 text-sm font-extrabold text-text">
                        {fill(m.examArchive.correctOf, {
                          correct: formatNumber(review.correctCount, locale),
                          total: formatNumber(review.totalCount, locale),
                        })}
                      </div>
                    </div>
                    <div className="rounded-[14px] border border-border bg-surface-2/50 p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted">
                        <Icon name="calendar" size={13} className="text-link" />
                        {m.examArchive.statusSubmitted}
                      </div>
                      <div className="mt-1.5 text-sm font-extrabold text-text">
                        {formatDate(review.submittedAt, locale)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </Reveal>

          <h2 className="mb-3 mt-6 flex items-center gap-2 text-base font-extrabold text-text">
            <Icon name="layers" size={17} className="text-link" />
            {m.examArchive.reviewTitle}
            <Badge tone="neutral">{formatNumber(review.questions.length, locale)}</Badge>
          </h2>
          <div className="grid gap-3">
            {review.questions.map((question, questionIndex) => (
              <Reveal key={question.id} y={8} delay={Math.min(questionIndex * 0.03, 0.18)}>
                <article
                  className={cn(
                    "surface-card relative overflow-hidden p-4 sm:p-5",
                    question.isCorrect ? "border-aqua/35" : "border-danger/30",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "absolute inset-y-0 start-0 w-1",
                      question.isCorrect ? "bg-aqua" : "bg-danger",
                    )}
                  />
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-[11px] font-extrabold text-text-muted tabular-nums">
                        {formatNumber(questionIndex + 1, locale)}
                      </span>
                      <p className="min-w-0 flex-1 text-sm font-bold leading-7 text-text">{question.prompt}</p>
                    </div>
                    <Badge tone={question.isCorrect ? "success" : "danger"}>
                      {question.isCorrect ? m.examArchive.correct : m.examArchive.wrong}
                    </Badge>
                  </div>
                  <ul className="mt-3 grid gap-2 sm:ms-9">
                    {question.options.map((option, optionIndex) => {
                      const isCorrect = optionIndex === question.correctIndex;
                      const isSelected = optionIndex === question.selectedIndex;
                      return (
                        <li
                          key={optionIndex}
                          className={cn(
                            "flex items-center gap-2.5 rounded-[12px] border px-3 py-2.5 text-sm",
                            isCorrect
                              ? "border-aqua/50 bg-aqua-soft font-bold text-text"
                              : isSelected
                                ? "border-danger/50 bg-danger/10 text-text"
                                : "border-border bg-surface-2/30 text-text-muted",
                          )}
                        >
                          <span
                            className={cn(
                              "grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold",
                              isCorrect
                                ? "bg-aqua text-white"
                                : isSelected
                                  ? "bg-danger text-white"
                                  : "bg-surface-2 text-text-muted",
                            )}
                          >
                            {isCorrect ? (
                              <Icon name="check" size={13} />
                            ) : isSelected ? (
                              <Icon name="close" size={13} />
                            ) : (
                              formatNumber(optionIndex + 1, locale)
                            )}
                          </span>
                          <span className="min-w-0 flex-1 leading-6">{option}</span>
                          {isSelected ? (
                            <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-text-muted">
                              {m.examArchive.yourAnswer.replace("{answer}", "")}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-muted sm:ms-9">
                    <span>
                      {question.selectedIndex === null
                        ? m.examArchive.noAnswer
                        : fill(m.examArchive.yourAnswer, {
                            answer: formatNumber(question.selectedIndex + 1, locale),
                          })}
                    </span>
                    <span aria-hidden>·</span>
                    <span className="font-semibold text-aqua">
                      {fill(m.examArchive.correctAnswer, {
                        n: formatNumber(question.correctIndex + 1, locale),
                      })}
                    </span>
                  </p>
                  {question.explanation ? (
                    <div className="mt-2.5 flex items-start gap-2 rounded-[12px] bg-surface-2/60 p-3 text-xs leading-7 text-text-muted sm:ms-9">
                      <Icon name="bulb" size={14} className="mt-1 shrink-0 text-accent" />
                      <div>
                        <span className="font-bold text-text">{m.examArchive.explanation}: </span>
                        <RichText content={question.explanation} />
                      </div>
                    </div>
                  ) : null}
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="mx-auto max-w-3xl">
        <Alert tone="error">{error ?? m.examArchive.loadError}</Alert>
        <div className="mt-4">
          <Link href="/a/exam-archive" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <Icon name="arrow" size={14} className="rtl:rotate-180" />
            {m.examArchive.backToList}
          </Link>
        </div>
      </div>
    </div>
  );
}
