"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
import { errorMessage, formatBytes, formatNumber, formatPercent } from "@/lib/format";
import type { Locale } from "@/lib/i18n";
import { fill } from "@/lib/i18n";
import { useMessages, useLocale } from "@/lib/locale-context";
import type {
  DiagnosticAssessment,
  DiagnosticPlanResponse,
  Material,
  Paged,
  Quiz,
  QuizQuestion,
  QuizResult,
  QuizStartResponse,
  StagedHintResponse,
} from "@/lib/types";

type Stage = "setup" | "playing" | "result";

const COUNT_OPTIONS = [5, 10, 20] as const;

/** masteryDelta ممکن است کسری (۰ تا ۱) یا درصدی باشد؛ هر دو را با علامت نشان می‌دهد. */
function signedMasteryPercent(delta: number, locale: Locale): string {
  const percent = Math.abs(delta) <= 1 ? delta * 100 : delta;
  const rounded = Math.round(percent);
  if (rounded === 0) return formatPercent(0, 0, locale);
  const sign = rounded > 0 ? "+" : "−";
  return `${sign}${formatPercent(Math.abs(rounded), 0, locale)}`;
}

export default function QuizPage() {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("setup");
  const [diagnosticId, setDiagnosticId] = useState<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<DiagnosticAssessment | null>(null);
  const [diagnosticLoading, setDiagnosticLoading] = useState(false);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [hints, setHints] = useState<Record<string, { hint: string; nextSteps: string[] }>>({});
  const [hintLoading, setHintLoading] = useState<Record<string, boolean>>({});
  const [hintError, setHintError] = useState<Record<string, string | null>>({});
  const [materials, setMaterials] = useState<Material[]>([]);
  const [materialsLoading, setMaterialsLoading] = useState(true);
  const [materialsError, setMaterialsError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [count, setCount] = useState<number>(10);
  const [creating, setCreating] = useState(false);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [multiAnswers, setMultiAnswers] = useState<Record<string, number[]>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [topicId, setTopicId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (stage !== "playing" || startedAt === null) return;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [stage, startedAt]);

  async function loadMaterials() {
    setMaterialsLoading(true);
    setMaterialsError(null);
    try {
      const page = await apiFetch<Paged<Material>>("/materials?limit=50");
      setMaterials(page.items);
    } catch (loadError) {
      setMaterialsError(errorMessage(loadError, m.quiz.errorMaterials));
    } finally {
      setMaterialsLoading(false);
    }
  }

  async function startExistingQuiz(existingQuizId: string) {
    setError(null);
    setCreating(true);
    try {
      const started = await apiFetch<QuizStartResponse>(
        `/quizzes/${existingQuizId}/start`,
        { method: "POST" },
      );
      if (started.questions.length === 0) {
        setError(m.quiz.emptyQuestions);
        return;
      }
      setQuiz({
        id: existingQuizId,
        createdAt: new Date().toISOString(),
        questionCount: started.questions.length,
      });
      setAttemptId(started.attemptId);
      setQuestions(started.questions);
      setAnswers({});
      setMultiAnswers({});
      setTextAnswers({});
      setIndex(0);
      setStartedAt(Date.now());
      setElapsed(0);
      setStage("playing");
    } catch (startError) {
      setError(errorMessage(startError, m.quiz.errorCreate));
    } finally {
      setCreating(false);
      setMaterialsLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const topic = params.get("topicId");
    const existingQuiz = params.get("quizId");
    const diagnosticParam = params.get("diagnosticId");
    if (topic) setTopicId(topic);
    if (diagnosticParam) setDiagnosticId(diagnosticParam);
    if (existingQuiz) {
      void startExistingQuiz(existingQuiz);
    } else {
      void loadMaterials();
    }
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleMaterial(id: string) {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  async function createQuiz() {
    setError(null);
    if (!topicId && selectedIds.length === 0) {
      setError(m.quiz.selectAtLeastOne);
      return;
    }
    setCreating(true);
    try {
      const created = await apiFetch<Quiz>("/quizzes", {
        method: "POST",
        body: topicId ? { topicId, count } : { materialIds: selectedIds, count },
      });
      const started = await apiFetch<QuizStartResponse>(
        `/quizzes/${created.id}/start`,
        { method: "POST" },
      );
      if (started.questions.length === 0) {
        setError(m.quiz.emptyQuestions);
        return;
      }
      setQuiz(created);
      setAttemptId(started.attemptId);
      setQuestions(started.questions);
      setAnswers({});
      setMultiAnswers({});
      setTextAnswers({});
      setIndex(0);
      setStartedAt(Date.now());
      setElapsed(0);
      setStage("playing");
    } catch (createError) {
      setError(errorMessage(createError, m.quiz.errorCreate));
    } finally {
      setCreating(false);
    }
  }

  async function submitAnswers() {
    if (!quiz || !attemptId) return;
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
        return { questionId: question.id, choice: answers[question.id] ?? 0 };
      });
      const quizResult = await apiFetch<QuizResult>(
        `/quizzes/${quiz.id}/answers`,
        { method: "POST", body: { attemptId, answers: answerList } },
      );
      setResult(quizResult);
      setStage("result");
    } catch (submitError) {
      setError(errorMessage(submitError, m.quiz.errorSubmit));
    } finally {
      setSubmitting(false);
    }
  }

  function resetQuiz() {
    setStage("setup");
    setQuiz(null);
    setAttemptId(null);
    setQuestions([]);
    setAnswers({});
    setMultiAnswers({});
    setTextAnswers({});
    setIndex(0);
    setResult(null);
    setError(null);
    setStartedAt(null);
    setElapsed(0);
    setDiagnosticId(null);
    setDiagnostic(null);
    setDiagnosticError(null);
    setHints({});
    setHintLoading({});
    setHintError({});
  }

  useEffect(() => {
    if (stage !== "result" || !diagnosticId) return;
    let cancelled = false;
    setDiagnosticLoading(true);
    setDiagnosticError(null);
    apiFetch<DiagnosticAssessment>(`/diagnostics/${diagnosticId}`)
      .then((data) => {
        if (!cancelled) setDiagnostic(data);
      })
      .catch((diagnosticFailure) => {
        if (!cancelled) setDiagnosticError(errorMessage(diagnosticFailure, m.quiz.diagnosticPlanError));
      })
      .finally(() => {
        if (!cancelled) setDiagnosticLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stage, diagnosticId, m.quiz.diagnosticPlanError]);

  async function requestHint(item: QuizQuestion) {
    if (!quiz) return;
    const draft = (textAnswers[item.id] ?? "").trim();
    if (draft.length === 0) {
      setHintError((current) => ({ ...current, [item.id]: m.quiz.stagedHintNeedText }));
      return;
    }
    setHintLoading((current) => ({ ...current, [item.id]: true }));
    setHintError((current) => ({ ...current, [item.id]: null }));
    try {
      const response = await apiFetch<StagedHintResponse>(`/quizzes/${quiz.id}/hint`, {
        method: "POST",
        body: { questionId: item.id, text: draft },
      });
      setHints((current) => ({
        ...current,
        [item.id]: { hint: response.hint, nextSteps: response.nextSteps ?? [] },
      }));
    } catch (hintFailure) {
      setHintError((current) => ({
        ...current,
        [item.id]: errorMessage(hintFailure, m.quiz.stagedHintError),
      }));
    } finally {
      setHintLoading((current) => ({ ...current, [item.id]: false }));
    }
  }

  async function createSuggestedPlan() {
    if (!diagnosticId) return;
    setPlanLoading(true);
    setDiagnosticError(null);
    try {
      const plan = await apiFetch<DiagnosticPlanResponse>(`/diagnostics/${diagnosticId}/plan`, {
        method: "POST",
        body: {},
      });
      router.push(`/a/exam-prep/${plan.planId}`);
    } catch (planFailure) {
      setDiagnosticError(errorMessage(planFailure, m.quiz.diagnosticPlanError));
      setPlanLoading(false);
    }
  }

  function isAnswered(item: QuizQuestion): boolean {
    if (item.type === "multi") return (multiAnswers[item.id] ?? []).length > 0;
    if (item.type === "short" || item.type === "essay") return (textAnswers[item.id] ?? "").trim().length > 0;
    return answers[item.id] !== undefined;
  }

  function toggleChoice(item: QuizQuestion, choiceIndex: number) {
    if (item.type === "multi") {
      setMultiAnswers((current) => {
        const selected = current[item.id] ?? [];
        const next = selected.includes(choiceIndex)
          ? selected.filter((value) => value !== choiceIndex)
          : [...selected, choiceIndex];
        return { ...current, [item.id]: next };
      });
      return;
    }
    setAnswers((current) => ({ ...current, [item.id]: choiceIndex }));
  }

  function typeLabel(item: QuizQuestion): string {
    if (item.type === "multi") return m.quiz.typeMulti;
    if (item.type === "short") return m.quiz.typeShort;
    if (item.type === "essay") return m.quiz.typeEssay;
    return m.quiz.typeSingle;
  }

  const question = questions[index];
  const answeredCount = questions.filter(isAnswered).length;

  function formatElapsed(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  const progressPercent = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  return (
    <div className="page-container">
      <PageHeader
        icon="quiz"
        title={m.quiz.title}
        description={m.quiz.subtitle}
        actions={
          stage !== "setup" ? (
            <Button variant="ghost" size="sm" onClick={resetQuiz} icon={<Icon name="plus" size={14} />}>
              {m.quiz.newQuiz}
            </Button>
          ) : undefined
        }
      />

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="quiz-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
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
            {topicId ? (
              <div className="mb-4 flex items-start gap-3 rounded-[14px] border border-aqua/30 bg-aqua-soft/60 p-4 text-xs leading-6 text-text">
                <Icon name="target" size={18} className="mt-0.5 shrink-0 text-aqua" />
                <p>
                  <span className="font-bold">{m.quiz.topicModeTitle}: </span>
                  {m.quiz.topicModeBody}
                </p>
              </div>
            ) : null}

            <div className={cn("grid items-start gap-5", !topicId && "lg:grid-cols-[1.35fr_1fr]")}>
              {!topicId ? (
                <Reveal y={12}>
                  <section className="surface-card relative overflow-hidden p-5 sm:p-6">
                    <div
                      aria-hidden
                      className="pointer-events-none absolute -end-16 -top-20 h-48 w-48 rounded-full bg-primary/12 blur-3xl"
                    />
                    <div className="relative flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
                        <Icon name="book" size={19} />
                      </span>
                      <div>
                        <h2 className="text-base font-extrabold text-text">{m.quiz.setupTitle}</h2>
                        <p className="mt-1 text-xs leading-6 text-text-muted">{m.quiz.materialsLabel}</p>
                      </div>
                    </div>

                    {materialsLoading ? (
                      <div className="mt-5">
                        <SkeletonRows rows={4} />
                      </div>
                    ) : materialsError ? (
                      <Alert
                        tone="error"
                        className="mt-4"
                        action={
                          <Button size="sm" variant="ghost" onClick={() => void loadMaterials()}>
                            {m.common.retry}
                          </Button>
                        }
                      >
                        {materialsError}
                      </Alert>
                    ) : materials.length === 0 ? (
                      <EmptyState
                        icon="book"
                        className="mt-4"
                        title={m.quiz.noMaterials}
                        description={m.quiz.noMaterialsBody}
                        action={
                          <Link href="/a/materials" className={buttonClasses({ size: "sm" })}>
                            {m.quiz.goMaterials}
                          </Link>
                        }
                      />
                    ) : (
                      <ul className="relative mt-4 flex max-h-[420px] flex-col gap-2 overflow-y-auto pe-1">
                        {materials.map((material) => {
                          const selected = selectedIds.includes(material.id);
                          return (
                            <li key={material.id}>
                              <label
                                className={cn(
                                  "flex cursor-pointer items-center gap-3 rounded-[13px] border px-3.5 py-3 text-xs transition-all",
                                  selected
                                    ? "border-primary/45 bg-primary-soft/70 text-text"
                                    : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => toggleMaterial(material.id)}
                                  className="h-4 w-4 shrink-0 accent-primary"
                                />
                                <Icon
                                  name="file"
                                  size={15}
                                  className={cn("shrink-0", selected ? "text-link" : "text-text-muted")}
                                />
                                <span className="min-w-0 flex-1 truncate font-semibold">
                                  {material.title || m.materials.noTitle}
                                </span>
                                <span className="shrink-0 text-[10px] text-text-muted tabular-nums">
                                  {formatBytes(material.sizeBytes, locale)}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </Reveal>
              ) : null}

              <Reveal y={12} delay={topicId ? 0 : 0.05}>
                <section className="surface-card relative overflow-hidden p-5 sm:p-6">
                  <div
                    aria-hidden
                    className="pointer-events-none absolute -start-14 -bottom-20 h-48 w-48 rounded-full bg-gold/12 blur-3xl"
                  />
                  <div className="relative">
                    <fieldset>
                      <legend className="flex items-center gap-2 text-sm font-bold text-text">
                        <Icon name="layers" size={16} className="text-accent" />
                        {m.quiz.countLabel}
                      </legend>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        {COUNT_OPTIONS.map((option) => {
                          const active = count === option;
                          return (
                            <button
                              key={option}
                              type="button"
                              onClick={() => setCount(option)}
                              aria-pressed={active}
                              className={cn(
                                "relative flex h-14 flex-col items-center justify-center rounded-[14px] border text-sm font-extrabold transition-all active:scale-[0.97]",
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

                    <div className="mt-4 flex items-start gap-2.5 rounded-[14px] border border-dashed border-border-strong/70 bg-surface-2/40 px-3.5 py-3 text-xs leading-6 text-text-muted">
                      <Icon name="bulb" size={15} className="mt-1 shrink-0 text-accent" />
                      <p>{m.quiz.tip}</p>
                    </div>

                    <Button
                      className="mt-5"
                      fullWidth
                      size="lg"
                      loading={creating}
                      onClick={() => void createQuiz()}
                      disabled={!topicId && materials.length === 0}
                      icon={<Icon name="spark" size={17} />}
                    >
                      {creating ? m.quiz.creating : m.quiz.create}
                    </Button>
                  </div>
                </section>
              </Reveal>
            </div>
          </motion.div>
        ) : null}

        {stage === "playing" && question ? (
          <motion.div
            key="playing"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
            className="mx-auto max-w-3xl"
          >
            <div className="surface-card relative overflow-hidden p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge tone="primary">
                    {fill(m.quiz.question, {
                      current: formatNumber(index + 1, locale),
                      total: formatNumber(questions.length, locale),
                    })}
                  </Badge>
                  <Badge tone="neutral">{typeLabel(question)}</Badge>
                </div>
                <div
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2/70 px-3 py-1 text-[11px] font-bold text-text-muted tabular-nums"
                  role="timer"
                  aria-label={m.quiz.elapsed}
                  title={m.quiz.elapsed}
                  dir="ltr"
                >
                  <Icon name="clock" size={13} className="text-link" />
                  {formatElapsed(elapsed)}
                </div>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3"
                  role="progressbar"
                  aria-label={m.quiz.progressLabel}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPercent}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua transition-[width] duration-500"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="shrink-0 text-xs font-bold text-text tabular-nums">
                  {formatPercent(progressPercent, 0, locale)}
                </span>
              </div>

              <div
                className="mt-3 flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label={m.quiz.questionNav}
              >
                {questions.map((item, itemIndex) => {
                  const answered = isAnswered(item);
                  const current = itemIndex === index;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setIndex(itemIndex)}
                      aria-label={fill(m.quiz.question, {
                        current: formatNumber(itemIndex + 1, locale),
                        total: formatNumber(questions.length, locale),
                      })}
                      aria-current={current ? "step" : undefined}
                      className={cn(
                        "grid h-8 w-8 place-items-center rounded-[10px] border text-[11px] font-bold tabular-nums transition-all active:scale-95",
                        current
                          ? "border-primary bg-gradient-to-br from-primary to-iris text-white shadow-sm"
                          : answered
                            ? "border-aqua/40 bg-aqua-soft text-aqua"
                            : "border-border bg-surface-2/50 text-text-muted hover:border-primary/40 hover:text-text",
                      )}
                    >
                      {formatNumber(itemIndex + 1, locale)}
                    </button>
                  );
                })}
                <span className="ms-auto hidden items-center gap-1.5 text-[11px] text-text-muted sm:inline-flex">
                  <span className="h-2 w-2 rounded-full bg-aqua" aria-hidden />
                  {m.quiz.yourAnswer}
                </span>
              </div>
            </div>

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
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-gold-soft px-3 py-1 text-[11px] font-bold text-accent">
                    <Icon name="quiz" size={12} />
                    {typeLabel(question)}
                  </span>
                  <div className="mt-3 text-base font-bold leading-8 text-text sm:text-lg">
                    <RichText content={question.prompt} />
                  </div>

                  {question.type === "multi" ? (
                    <p className="mt-3 flex items-start gap-2 rounded-[12px] bg-iris-soft/50 px-3 py-2 text-xs leading-6 text-text-muted">
                      <Icon name="info" size={14} className="mt-1 shrink-0 text-iris" />
                      {m.quiz.multiHint}
                    </p>
                  ) : null}
                  {question.type === "essay" && question.rubric ? (
                    <div className="mt-3 rounded-[12px] border border-border bg-surface-2/60 p-3.5 text-xs leading-6 text-text-muted">
                      <span className="font-bold text-text">{m.quiz.rubricTitle}: </span>
                      {question.rubric}
                    </div>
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
                    <div className="mt-5 space-y-3">
                      <textarea
                        value={textAnswers[question.id] ?? ""}
                        onChange={(event) =>
                          setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))
                        }
                        placeholder={m.quiz.essayPlaceholder}
                        aria-label={m.quiz.typeEssay}
                        rows={6}
                        className="w-full rounded-[14px] border border-border bg-surface-2/50 px-4 py-3 text-sm leading-7 text-text placeholder:text-text-muted/70 transition-colors focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
                      />
                      {quiz ? (
                        <div className="rounded-[12px] border border-border bg-surface-2/40 p-3">
                          <div>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              loading={Boolean(hintLoading[question.id])}
                              onClick={() => void requestHint(question)}
                            >
                              {hintLoading[question.id] ? m.quiz.stagedHintLoading : m.quiz.stagedHintButton}
                            </Button>
                          </div>
                          <p className="mt-1 text-[11px] leading-5 text-text-muted">{m.quiz.stagedHintNote}</p>
                          {hintError[question.id] ? (
                            <p className="mt-2 text-xs font-semibold text-danger" role="alert">
                              {hintError[question.id]}
                            </p>
                          ) : null}
                          {hints[question.id] ? (
                            <div className="mt-3 space-y-2 rounded-[10px] border border-accent/30 bg-gold-soft p-3 text-xs leading-6 text-text">
                              <p>{hints[question.id]?.hint}</p>
                              {(hints[question.id]?.nextSteps ?? []).length > 0 ? (
                                <div>
                                  <p className="font-bold">{m.quiz.stagedHintSteps}:</p>
                                  <ul className="list-inside list-disc">
                                    {hints[question.id]?.nextSteps.map((step, stepIndex) => (
                                      <li key={`${question.id}-step-${stepIndex}`}>{step}</li>
                                    ))}
                                  </ul>
                                </div>
                              ) : null}
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-link underline"
                                onClick={() => {
                                  setHints((current) => {
                                    const next = { ...current };
                                    delete next[question.id];
                                    return next;
                                  });
                                }}
                              >
                                {m.quiz.stagedHintClose}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
                    <Button
                      variant="ghost"
                      onClick={() => setIndex((current) => Math.max(0, current - 1))}
                      disabled={index === 0}
                      icon={<Icon name="chevron" size={15} className="rotate-180 rtl:rotate-0" />}
                    >
                      {m.common.previous}
                    </Button>
                    <span className="hidden text-[11px] text-text-muted sm:inline">
                      {answeredCount === questions.length ? m.quiz.review : m.quiz.yourAnswer}
                    </span>
                    <Button
                      size="lg"
                      loading={submitting}
                      disabled={!isAnswered(question)}
                      onClick={() => {
                        if (index < questions.length - 1) {
                          setIndex(index + 1);
                        } else {
                          void submitAnswers();
                        }
                      }}
                      icon={
                        index < questions.length - 1 ? (
                          <Icon name="chevron" size={16} className="rtl:rotate-180" />
                        ) : undefined
                      }
                    >
                      {index < questions.length - 1
                        ? m.quiz.next
                        : submitting
                          ? m.quiz.submitting
                          : m.quiz.submit}
                    </Button>
                  </div>
                </div>
              </motion.section>
            </AnimatePresence>
          </motion.div>
        ) : null}

        {stage === "playing" && !question ? (
          <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <EmptyState
              className="mt-6"
              title={m.quiz.emptyQuestions}
              action={
                <Button size="sm" onClick={resetQuiz}>
                  {m.quiz.newQuiz}
                </Button>
              }
            />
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
                  <Icon name="trophy" size={12} />
                  {m.quiz.resultTitle}
                </p>
                <div className="mt-5 flex justify-center">
                  <div className="relative">
                    <MasteryRing
                      value={result.score}
                      label={m.quiz.scoreRing}
                      size={148}
                      stroke={12}
                    />
                    <div className="absolute inset-0 grid place-items-center">
                      <div className="text-center">
                        <div className="text-3xl font-extrabold text-text tabular-nums">
                          {formatPercent(result.score, 0, locale)}
                        </div>
                        <div className="mt-0.5 text-[10px] font-semibold text-text-muted">{m.quiz.score}</div>
                      </div>
                    </div>
                  </div>
                </div>
                <p className="mt-4 text-sm font-semibold text-text">
                  {fill(m.quiz.correctOf, {
                    correct: formatNumber(result.correct, locale),
                    total: formatNumber(result.total, locale),
                  })}
                </p>
                <div className="mx-auto mt-4 flex max-w-md flex-wrap justify-center gap-2">
                  {result.masteryDelta !== 0 ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2/70 px-3 py-1.5 text-[11px] font-semibold text-text-muted">
                      <Icon name="trend" size={13} className="text-link" />
                      {m.quiz.masteryDelta}:{" "}
                      <span className="font-bold text-text tabular-nums">
                        {signedMasteryPercent(result.masteryDelta, locale)}
                      </span>
                    </span>
                  ) : null}
                  {result.topicMastery ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-gold-soft px-3 py-1.5 text-[11px] font-semibold text-text">
                      <Icon name="target" size={13} className="text-accent" />
                      {m.quiz.topicMastery}:{" "}
                      <span className="font-bold text-text tabular-nums">
                        {formatPercent(result.topicMastery.score, 0, locale)}
                      </span>
                    </span>
                  ) : null}
                </div>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <Link href="/a/chat" className={buttonClasses({ size: "md" })}>
                    {m.quiz.practiceInChat}
                  </Link>
                  <Button variant="secondary" onClick={resetQuiz} icon={<Icon name="refresh" size={15} />}>
                    {m.quiz.newQuiz}
                  </Button>
                </div>
              </div>
            </section>

            {diagnosticId ? (
              <section className="surface-card mt-6 p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
                  <Icon name="target" size={17} className="text-link" />
                  {m.quiz.diagnosticResultTitle}
                </h2>
                {diagnosticLoading ? (
                  <div className="mt-4">
                    <SkeletonRows rows={2} />
                  </div>
                ) : diagnosticError ? (
                  <Alert tone="error" className="mt-3">
                    {diagnosticError}
                  </Alert>
                ) : diagnostic ? (
                  <div className="mt-3 space-y-3">
                    {(diagnostic.weakTopics ?? []).length > 0 ? (
                      <div>
                        <p className="text-xs font-bold text-text">{m.quiz.diagnosticWeak}</p>
                        <ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-6 text-text-muted">
                          {diagnostic.weakTopics.map((topic, topicIndex) => (
                            <li key={`weak-${topicIndex}`}>
                              <span className="font-semibold text-text">{topic.title}</span>
                              {topic.summary ? ` — ${topic.summary}` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {diagnostic.suggestedPlanId ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-aqua">{m.quiz.diagnosticPlanReady}</span>
                        <Link
                          href={`/a/exam-prep/${diagnostic.suggestedPlanId}`}
                          className={buttonClasses({ size: "sm" })}
                        >
                          {m.quiz.diagnosticOpenPlan}
                        </Link>
                      </div>
                    ) : (
                      <Button loading={planLoading} onClick={() => void createSuggestedPlan()}>
                        {planLoading ? m.quiz.diagnosticCreatingPlan : m.quiz.diagnosticCreatePlan}
                      </Button>
                    )}
                  </div>
                ) : null}
              </section>
            ) : null}

            {result.explanations.length > 0 ? (
              <div className="mt-6 flex flex-col gap-3">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
                  <Icon name="layers" size={17} className="text-link" />
                  {m.quiz.review}
                  <Badge tone="neutral">{formatNumber(result.explanations.length, locale)}</Badge>
                </h2>
                {result.explanations.map((explanation, explanationIndex) => {
                  const related = questions.find((item) => item.id === explanation.questionId);
                  const questionNumber = related ? questions.indexOf(related) + 1 : explanationIndex + 1;
                  return (
                    <Reveal key={explanation.questionId} y={10} delay={Math.min(explanationIndex * 0.04, 0.2)}>
                      <article
                        className={cn(
                          "surface-card relative overflow-hidden p-4 sm:p-5",
                          explanation.correct === true && "border-aqua/35",
                          explanation.correct === false && "border-danger/30",
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "absolute inset-y-0 start-0 w-1",
                            explanation.correct === null
                              ? "bg-accent"
                              : explanation.correct
                                ? "bg-aqua"
                                : "bg-danger",
                          )}
                        />
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-[11px] font-extrabold text-text-muted tabular-nums">
                              {formatNumber(questionNumber, locale)}
                            </span>
                            <p className="min-w-0 flex-1 text-sm font-bold leading-7 text-text">
                              {related?.prompt ?? m.quiz.unanswered}
                            </p>
                          </div>
                          {explanation.correct === null ? (
                            <Badge tone="warning">{m.quiz.pendingGrading}</Badge>
                          ) : (
                            <Badge tone={explanation.correct ? "success" : "danger"}>
                              {explanation.correct ? m.quiz.right : m.quiz.wrong}
                            </Badge>
                          )}
                        </div>
                        {explanation.why ? (
                          <div className="mt-3 flex items-start gap-2.5 rounded-[12px] bg-surface-2/60 p-3 text-xs leading-6 text-text-muted sm:ms-9">
                            <Icon name="bulb" size={14} className="mt-1 shrink-0 text-accent" />
                            <p>
                              <span className="font-bold text-text">{m.quiz.explanation}: </span>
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
    </div>
  );
}
