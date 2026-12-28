"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatNumber, formatTime } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  KonkurAttempt,
  KonkurAttemptView,
  KonkurBlueprint,
  KonkurQuestion,
  KonkurResultView,
  KonkurSubmitResponse,
} from "@/lib/types";

type Stage = "list" | "playing" | "result";

const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"] as const;

/** ساعت شمارش معکوس؛ رقم‌ها در فارسی هم‌شکل متن نمایش داده می‌شوند. */
function formatClock(totalSeconds: number, locale: "fa" | "en"): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  const raw = `${minutes}:${String(seconds).padStart(2, "0")}`;
  if (locale === "en") return raw;
  return raw.replace(/\d/g, (digit) => FA_DIGITS[Number(digit)] ?? digit);
}

/** شمارهٔ گزینه روی پاسخ‌نامه؛ کلید تصحیح هرگز در کلاینت نیست. */
function optionLabel(index: number, locale: "fa" | "en"): string {
  if (locale === "en") return String(index + 1);
  return FA_DIGITS[index] ?? String(index + 1);
}

export default function KonkurPage() {
  const m = useMessages();
  const t = m.konkur;
  const locale = useLocale();

  const [stage, setStage] = useState<Stage>("list");
  const [blueprints, setBlueprints] = useState<KonkurBlueprint[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState<KonkurAttempt | null>(null);
  const [questions, setQuestions] = useState<KonkurQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [index, setIndex] = useState(0);
  const [remainingSec, setRemainingSec] = useState(0);
  const [resumed, setResumed] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<KonkurResultView | null>(null);
  const [error, setError] = useState<string | null>(null);

  // شمارهٔ ترتیب ذخیره‌ها و قفل تحویل تا ارسال‌های هم‌زمان دوبار ثبت نشوند.
  const saveSeq = useRef(0);
  const submitGuard = useRef(false);
  const submitLatest = useRef<() => Promise<void>>(async () => {});
  const answersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const loadList = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const response = await apiFetch<{ items: KonkurBlueprint[] }>("/konkur/blueprints");
      setBlueprints(response.items);
    } catch (loadError) {
      setListError(errorMessage(loadError, t.errorLoad));
    } finally {
      setListLoading(false);
    }
  }, [t.errorLoad]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  /** پاسخ‌ها را به همان ترتیب صحیح تبدیل می‌کند؛ بی‌پاسخ‌ها selected=null می‌گیرند. */
  function answerPayload(source: Record<string, number>) {
    return Object.entries(source).map(([questionId, selected]) => ({ questionId, selected }));
  }

  async function saveAnswers(seq: number, payload: Record<string, number>) {
    if (!attempt) return;
    setSaveState("saving");
    try {
      await apiFetch(`/konkur/attempts/${attempt.id}/answers`, {
        method: "PATCH",
        body: { seq, answers: answerPayload(payload) },
      });
      setSaveState("saved");
      setLastSavedAt(new Date().toISOString());
    } catch {
      setSaveState("failed");
    }
  }

  function selectAnswer(questionId: string, selected: number) {
    setAnswers((current) => {
      const next = { ...current, [questionId]: selected };
      saveSeq.current += 1;
      void saveAnswers(saveSeq.current, next);
      return next;
    });
  }

  function clearAnswer(questionId: string) {
    setAnswers((current) => {
      const next = { ...current };
      delete next[questionId];
      saveSeq.current += 1;
      void saveAnswers(saveSeq.current, next);
      return next;
    });
  }

  async function startExam(blueprintId: string) {
    setStarting(blueprintId);
    setError(null);
    try {
      const view = await apiFetch<KonkurAttemptView>("/konkur/attempts", {
        method: "POST",
        body: { blueprintId },
      });
      applyAttempt(view, Boolean(view.resumed));
    } catch (startError) {
      setError(errorMessage(startError, t.errorStart));
    } finally {
      setStarting(null);
    }
  }

  function applyAttempt(view: KonkurAttemptView, wasResumed: boolean) {
    const mapped: Record<string, number> = {};
    for (const draft of view.answers) {
      if (typeof draft.selected === "number") mapped[draft.questionId] = draft.selected;
    }
    setAttempt(view.attempt);
    setQuestions(view.questions);
    setAnswers(mapped);
    saveSeq.current = view.attempt.autosaveSeq;
    setIndex(0);
    setRemainingSec(Math.max(0, view.attempt.remainingSeconds));
    setResumed(wasResumed);
    setLastSavedAt(view.attempt.lastSavedAt);
    setSaveState("idle");
    submitGuard.current = false;
    setResult(null);
    setStage("playing");
  }

  async function submitExam() {
    if (!attempt || submitGuard.current) return;
    submitGuard.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const submitted = await apiFetch<KonkurSubmitResponse>(`/konkur/attempts/${attempt.id}/submit`, {
        method: "POST",
        body: { answers: answerPayload(answersRef.current) },
      });
      const view = await apiFetch<KonkurResultView>(`/konkur/attempts/${submitted.attempt.id}/result`);
      setResult(view);
      setStage("result");
      void loadList();
    } catch (submitError) {
      submitGuard.current = false;
      setError(errorMessage(submitError, t.errorSubmit));
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    submitLatest.current = submitExam;
  });

  // شمارش معکوس از زمان پایان سمت سرور؛ در پایان وقت تحویل خودکار انجام می‌شود.
  useEffect(() => {
    if (stage !== "playing" || !attempt) return;
    const endsAtMs = new Date(attempt.endsAt).getTime();
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.floor((endsAtMs - Date.now()) / 1000));
      setRemainingSec(remaining);
      if (remaining <= 0) {
        window.clearInterval(timer);
        void submitLatest.current();
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [stage, attempt]);

  function backToList() {
    setStage("list");
    setAttempt(null);
    setQuestions([]);
    setAnswers({});
    setResult(null);
    setError(null);
    setResumed(false);
    submitGuard.current = false;
  }

  const question = questions[index];
  const lowTime = remainingSec <= 60 && stage === "playing";
  const answeredCount = Object.keys(answers).length;
  const groupLabels: Record<string, string> = t.groupNames;
  const activeBlueprint = blueprints.find((blueprint) => blueprint.id === attempt?.blueprintId);
  const sectionLabel = (key: string) =>
    activeBlueprint?.sections.find((section) => section.key === key)?.titleFa ?? key;

  return (
    <div className="page-container">
      {stage !== "playing" ? (
        <PageHeader
          icon="quiz"
          title={t.title}
          description={t.subtitle}
          actions={
            stage === "result" ? (
              <Button variant="ghost" size="sm" onClick={backToList} icon={<Icon name="arrow" size={14} />}>
                {t.backToList}
              </Button>
            ) : undefined
          }
        />
      ) : null}

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="konkur-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="error">{error}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {stage === "list" ? (
        <div className="flex flex-col gap-4">
          <h2 className="text-sm font-extrabold text-text">{t.listTitle}</h2>
          {listLoading ? (
            <Card>
              <SkeletonRows rows={4} />
            </Card>
          ) : listError ? (
            <Alert
              tone="error"
              action={
                <Button size="sm" variant="ghost" onClick={() => void loadList()}>
                  {m.common.retry}
                </Button>
              }
            >
              {listError}
            </Alert>
          ) : blueprints.length === 0 ? (
            <Card>
              <EmptyState icon="quiz" title={t.listEmpty} description={t.listEmptyBody} />
            </Card>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {blueprints.map((blueprint) => (
                <li key={blueprint.id}>
                  <Card className="flex h-full flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-extrabold text-text">
                          {locale === "en" ? blueprint.titleEn : blueprint.titleFa}
                        </h3>
                        <p className="mt-1 text-[11px] text-text-muted">
                          {t.version.replace("{version}", formatNumber(blueprint.version, locale))} ·{" "}
                          {t.group.replace("{group}", groupLabels[blueprint.examGroup] ?? blueprint.examGroup)}
                        </p>
                      </div>
                      <Badge tone="primary">
                        {t.questionsCount.replace("{count}", formatNumber(blueprint.totalQuestions, locale))}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Icon name="clock" size={13} />
                        {t.minutesCount.replace("{count}", formatNumber(blueprint.durationMin, locale))}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Icon name="layers" size={13} />
                        {blueprint.sections.length}
                      </span>
                      {blueprint.rules?.negativeMarkPerWrong ? (
                        <Badge tone="warning">{t.ruleNegative}</Badge>
                      ) : (
                        <Badge tone="neutral">{t.ruleNoNegative}</Badge>
                      )}
                    </div>

                    {blueprint.sections.length > 0 ? (
                      <section aria-label={t.sectionsTitle}>
                        <p className="mb-1.5 text-[11px] font-bold text-text-muted">{t.sectionsTitle}</p>
                        <ul className="flex flex-wrap gap-1.5">
                          {blueprint.sections.map((section) => (
                            <li key={section.key}>
                              <Badge tone="neutral">
                                {section.titleFa} · {formatNumber(section.questionCount, locale)}
                              </Badge>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null}

                    <div className="mt-auto flex justify-end">
                      <Button
                        size="sm"
                        onClick={() => void startExam(blueprint.id)}
                        loading={starting === blueprint.id}
                        disabled={starting !== null}
                        icon={<Icon name="play" size={14} />}
                      >
                        {t.start}
                      </Button>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {stage === "playing" && attempt && question ? (
        <div className="mx-auto w-full max-w-5xl">
          <div
            className={cn(
              "sticky top-2 z-10 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border px-4 py-3 backdrop-blur",
              lowTime ? "border-danger/40 bg-danger/10" : "border-border bg-surface/85",
            )}
          >
            <div className="flex items-center gap-2 text-xs font-bold text-text">
              <Icon name={lowTime ? "alert" : "clock"} size={15} className={lowTime ? "text-danger" : "text-link"} />
              <span className="tabular">{formatClock(remainingSec, locale)}</span>
              <span className="text-text-muted">·</span>
              <span className="text-text-muted">
                {t.progress
                  .replace("{current}", formatNumber(index + 1, locale))
                  .replace("{total}", formatNumber(questions.length, locale))}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-text-muted">
              <span>{t.answeredCount.replace("{count}", formatNumber(answeredCount, locale))}</span>
              {saveState === "saving" ? <Badge tone="neutral">{t.saving}</Badge> : null}
              {saveState === "saved" ? <Badge tone="success">{t.saved}</Badge> : null}
              {saveState === "failed" ? <Badge tone="danger">{t.saveFailed}</Badge> : null}
            </div>
          </div>

          {resumed ? (
            <Alert tone="info" className="mb-4">
              {t.resumedNotice}
            </Alert>
          ) : null}

          {remainingSec <= 0 ? (
            <Alert tone="warning" className="mb-4">
              {t.timeUp}
            </Alert>
          ) : null}

          <motion.section
            key={question.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            aria-label={t.examRoomAria}
            className="surface-card p-5 sm:p-6"
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Badge tone="primary">{sectionLabel(question.sectionKey)}</Badge>
              <Badge tone="neutral">{t.difficultyNames[question.difficulty] ?? question.difficulty}</Badge>
              <Badge tone="gold">{formatNumber(question.scoreMax, locale)}</Badge>
            </div>
            <p className="text-sm font-bold leading-7 text-text">{question.prompt}</p>

            <fieldset className="mt-4">
              <legend className="sr-only">{t.yourAnswer}</legend>
              <ul className="flex flex-col gap-2">
                {question.options.map((option, optionIndex) => {
                  const active = answers[question.id] === optionIndex;
                  return (
                    <li key={optionIndex}>
                      <label
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-[13px] border px-3.5 py-3 text-xs transition-all",
                          active
                            ? "border-primary/45 bg-primary-soft/70 text-text"
                            : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                        )}
                      >
                        <input
                          type="radio"
                          name={`konkur-${question.id}`}
                          checked={active}
                          onChange={() => selectAnswer(question.id, optionIndex)}
                          className="h-4 w-4 shrink-0 accent-primary"
                        />
                        <span className="tabular grid h-6 w-6 shrink-0 place-items-center rounded-md bg-muted text-[11px] font-bold">
                          {optionLabel(optionIndex, locale)}
                        </span>
                        <span className="min-w-0 flex-1 leading-6">{option}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => clearAnswer(question.id)}
                disabled={answers[question.id] === undefined}
                icon={<Icon name="eraser" size={14} />}
              >
                {t.clearAnswer}
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIndex((value) => Math.max(0, value - 1))}
                  disabled={index === 0}
                  icon={<Icon name="arrow" size={14} className="rotate-180" />}
                >
                  {t.prev}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIndex((value) => Math.min(questions.length - 1, value + 1))}
                  disabled={index >= questions.length - 1}
                  icon={<Icon name="arrow" size={14} />}
                >
                  {t.next}
                </Button>
              </div>
            </div>
          </motion.section>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            {lastSavedAt ? (
              <p className="text-[11px] text-text-muted">
                {t.savedAt.replace("{time}", formatTime(lastSavedAt, locale))}
              </p>
            ) : (
              <span />
            )}
            <Button
              onClick={() => {
                if (window.confirm(t.confirmSubmit)) void submitExam();
              }}
              loading={submitting}
              disabled={submitting}
              icon={<Icon name="check" size={14} />}
            >
              {submitting ? t.submitting : t.submit}
            </Button>
          </div>

          <nav className="mt-4 flex flex-wrap gap-1.5" aria-label={t.progress.replace("{current}", "").replace("{total}", "")}>
            {questions.map((item, itemIndex) => {
              const answered = answers[item.id] !== undefined;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setIndex(itemIndex)}
                  aria-current={itemIndex === index ? "true" : undefined}
                  className={cn(
                    "tabular h-8 w-8 rounded-md border text-[11px] font-bold transition-colors",
                    itemIndex === index
                      ? "border-primary bg-primary text-on-primary"
                      : answered
                        ? "border-success/40 bg-success/10 text-text"
                        : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30",
                  )}
                >
                  {optionLabel(itemIndex, locale)}
                </button>
              );
            })}
          </nav>
        </div>
      ) : null}

      {stage === "result" && result ? (
        <div className="flex flex-col gap-4">
          <section className="surface-card p-5 sm:p-6" aria-label={t.resultTitle}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold text-text-muted">{t.scoreLabel}</p>
                <p className="tabular mt-1 text-3xl font-extrabold text-text">
                  {formatNumber(result.result.score, locale)}
                  <span className="text-base text-text-muted"> / {formatNumber(100, locale)}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge tone="success">
                  {t.correct}: {formatNumber(result.result.counts.correct, locale)}
                </Badge>
                <Badge tone="danger">
                  {t.wrong}: {formatNumber(result.result.counts.wrong, locale)}
                </Badge>
                <Badge tone="neutral">
                  {t.blank}: {formatNumber(result.result.counts.blank, locale)}
                </Badge>
                <Badge tone="gold">
                  {t.rawScore}: {formatNumber(result.result.rawScore, locale)} /{" "}
                  {formatNumber(result.result.maxRawScore, locale)}
                </Badge>
              </div>
            </div>
            <p className="mt-4 rounded-[12px] border border-border bg-surface-2/40 p-3 text-[11px] leading-6 text-text-muted">
              {locale === "en" ? result.result.disclaimerEn : result.result.disclaimerFa}
            </p>
          </section>

          <section className="surface-card p-5 sm:p-6" aria-label={t.subjectsTitle}>
            <h2 className="mb-3 text-sm font-extrabold text-text">{t.subjectsTitle}</h2>
            <ul className="flex flex-col gap-2">
              {Object.entries(result.result.bySubject).map(([subjectId, value]) => {
                const total = value.correct + value.wrong + value.blank;
                const percent = total > 0 ? Math.round((value.correct / total) * 100) : 0;
                return (
                  <li key={subjectId} className="rounded-[12px] border border-border bg-surface-2/40 p-3">
                    <div className="flex items-center justify-between text-xs font-bold text-text">
                      <span>{subjectId}</span>
                      <span className="tabular">{formatNumber(percent, locale)}٪</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
                    </div>
                    <p className="mt-1.5 text-[11px] text-text-muted">
                      {t.correct} {formatNumber(value.correct, locale)} · {t.wrong}{" "}
                      {formatNumber(value.wrong, locale)} · {t.blank} {formatNumber(value.blank, locale)}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="surface-card p-5 sm:p-6" aria-label={t.weaknessesTitle}>
            <h2 className="mb-3 text-sm font-extrabold text-text">{t.weaknessesTitle}</h2>
            {result.result.weakTopics.length === 0 ? (
              <p className="text-xs text-text-muted">{t.noWeakness}</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {result.result.weakTopics.map((topic) => (
                  <li key={topic.topicId}>
                    <Badge tone="warning">
                      {topic.topicId} · {formatNumber(topic.correct, locale)}/
                      {formatNumber(topic.total, locale)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {result.rankEstimate ? (
            <section className="surface-card p-5 sm:p-6" aria-label={t.scoreLabel}>
              <p className="text-xs text-text">
                {locale === "en" ? result.rankEstimate.noteEn : result.rankEstimate.noteFa}
              </p>
              <p className="mt-2 text-[11px] text-text-muted">
                {locale === "en" ? result.rankEstimate.disclaimerEn : result.rankEstimate.disclaimerFa}
              </p>
            </section>
          ) : null}

          <section className="surface-card p-5 sm:p-6" aria-label={t.answerSheetTitle}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-text">{t.answerSheetTitle}</h2>
              <p className="text-[11px] text-text-muted">{t.answerSheetNote}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs">
                <thead>
                  <tr className="text-[11px] text-text-muted">
                    <th className="p-2 text-start font-semibold">#</th>
                    <th className="p-2 text-start font-semibold">{t.yourAnswer}</th>
                    <th className="p-2 text-start font-semibold">{t.correctAnswer}</th>
                    <th className="p-2 text-start font-semibold">{t.correct}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.result.items.map((item, itemIndex) => (
                    <tr key={item.questionId} className="border-t border-border">
                      <td className="tabular p-2 text-text-muted">{optionLabel(itemIndex, locale)}</td>
                      <td className="p-2 text-text">
                        {item.selected === null ? (
                          <span className="text-text-muted">{t.unanswered}</span>
                        ) : (
                          optionLabel(Number(item.selected), locale)
                        )}
                      </td>
                      <td className="p-2 text-text">{optionLabel(Number(item.correct), locale)}</td>
                      <td className="p-2">
                        {item.isCorrect === null ? (
                          <Badge tone="neutral">{t.blank}</Badge>
                        ) : item.isCorrect ? (
                          <Badge tone="success">{t.correct}</Badge>
                        ) : (
                          <Badge tone="danger">{t.wrong}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={backToList} icon={<Icon name="arrow" size={14} />}>
              {t.backToList}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
