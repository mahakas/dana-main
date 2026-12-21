"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { AnimatedCounter } from "@/components/motion/AnimatedCounter";
import { Reveal } from "@/components/motion/Reveal";
import { MasteryRing } from "@/components/charts/MasteryRing";
import { apiFetch } from "@/lib/api";
import { badgeLabel } from "@/lib/badges";
import { cn } from "@/lib/cn";
import {
  buildRecentActivity,
  daysUntil,
  greetingKeyForHour,
  pickNextStep,
  tehranToday,
} from "@/lib/dashboard";
import { LeaderboardCard } from "./LeaderboardCard";
import {
  errorMessage,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
} from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { Messages } from "@/lib/i18n";
import type {
  ChatThread,
  DailyChallenge,
  DailyChallengeToday,
  ExamPrep,
  Flashcard,
  GamificationStatus,
  Material,
  MockExamSummary,
  Paged,
  ParentTeacherMeta,
  PodcastRecord,
  StudySummary,
  User,
} from "@/lib/types";

const StudyBarChart = dynamic(
  () => import("@/components/charts/StudyBarChart").then((mod) => mod.StudyBarChart),
  { ssr: false, loading: () => <Skeleton className="h-52 w-full" /> },
);

const MASTERY_TONE: Record<string, string> = {
  mastered: "bg-aqua",
  learning: "bg-primary",
  weak: "bg-warning",
  unseen: "bg-border-strong",
};

function activityIcon(kind: "chat" | "material" | "mock" | "podcast"): IconName {
  if (kind === "chat") return "chat";
  if (kind === "material") return "book";
  if (kind === "mock") return "clock";
  return "podcast";
}

const QUICK_LINKS: Array<{
  href: string;
  labelKey: keyof Messages["dashboard"];
  icon: IconName;
  tone: string;
}> = [
  { href: "/a/chat", labelKey: "quickChat", icon: "chat", tone: "bg-primary-soft text-link" },
  { href: "/a/materials", labelKey: "quickMaterial", icon: "upload", tone: "bg-aqua-soft text-aqua" },
  { href: "/a/quiz", labelKey: "quickQuiz", icon: "quiz", tone: "bg-iris-soft text-iris" },
  { href: "/a/flashcards", labelKey: "quickFlashcards", icon: "layers", tone: "bg-gold-soft text-accent" },
  { href: "/a/exam-prep", labelKey: "quickExamPrep", icon: "calendar", tone: "bg-primary-soft text-link" },
  { href: "/a/mock-exam", labelKey: "quickMock", icon: "clock", tone: "bg-iris-soft text-iris" },
  { href: "/a/podcasts", labelKey: "quickPodcast", icon: "podcast", tone: "bg-aqua-soft text-aqua" },
  { href: "/a/whiteboard", labelKey: "quickWhiteboard", icon: "board", tone: "bg-gold-soft text-accent" },
];

export function DashboardView() {
  const m = useMessages();
  const locale = useLocale();
  const d = m.dashboard;
  const [loading, setLoading] = useState(true);
  const [partialError, setPartialError] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [streak, setStreak] = useState<GamificationStatus | null>(null);
  const [study, setStudy] = useState<StudySummary | null>(null);
  const [plans, setPlans] = useState<ExamPrep[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [due, setDue] = useState<Flashcard[]>([]);
  const [mocks, setMocks] = useState<MockExamSummary[]>([]);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [podcasts, setPodcasts] = useState<PodcastRecord[]>([]);
  const [meta, setMeta] = useState<ParentTeacherMeta | null>(null);

  const [challenge, setChallenge] = useState<DailyChallenge | null>(null);
  const [challengeLoading, setChallengeLoading] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [answerBusy, setAnswerBusy] = useState<number | null>(null);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setPartialError(false);
    const results = await Promise.allSettled([
      apiFetch<User>("/me"),
      apiFetch<GamificationStatus>("/gamification/streak"),
      apiFetch<StudySummary>("/study/summary?days=7"),
      apiFetch<ExamPrep[]>("/exam-preps"),
      apiFetch<Paged<Material>>("/materials?limit=6"),
      apiFetch<Flashcard[]>("/flashcards/due?limit=20"),
      apiFetch<MockExamSummary[]>("/mock-exams"),
      apiFetch<Paged<ChatThread>>("/chat/threads?limit=6"),
      apiFetch<PodcastRecord[]>("/podcasts"),
      apiFetch<ParentTeacherMeta>("/meta/parent-teacher"),
    ]);
    const [u, s, st, ep, mat, fc, mk, th, pod, pt] = results;
    let failed = false;
    const take = <T,>(result: PromiseSettledResult<T>): T | null => {
      if (result.status === "fulfilled") return result.value;
      failed = true;
      return null;
    };
    const userValue = take(u);
    const streakValue = take(s);
    const studyValue = take(st);
    const plansValue = take(ep);
    const materialsValue = take(mat);
    const dueValue = take(fc);
    const mocksValue = take(mk);
    const threadsValue = take(th);
    const podcastsValue = take(pod);
    const metaValue = take(pt);
    if (userValue) setUser(userValue);
    setStreak(streakValue);
    setStudy(studyValue);
    setPlans(plansValue ?? []);
    setMaterials(materialsValue?.items ?? []);
    setDue(dueValue ?? []);
    setMocks(mocksValue ?? []);
    setThreads(threadsValue?.items ?? []);
    setPodcasts(podcastsValue ?? []);
    setMeta(metaValue);
    setPartialError(failed);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!meta || !meta.dailyChallengeEnabled || !meta.gamificationEnabled) return;
    let cancelled = false;
    setChallengeLoading(true);
    setChallengeError(null);
    apiFetch<DailyChallengeToday>("/gamification/daily-challenge/today")
      .then((result) => {
        if (cancelled) return;
        if (result.enabled) setChallenge(result.challenge);
      })
      .catch(() => {
        if (!cancelled) setChallengeError(d.challengeError);
      })
      .finally(() => {
        if (!cancelled) setChallengeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [meta, d.challengeError]);

  async function answerChallenge(choice: number) {
    if (answerBusy !== null || !challenge || challenge.status === "completed") return;
    setAnswerBusy(choice);
    setChallengeError(null);
    try {
      const updated = await apiFetch<DailyChallenge>("/gamification/daily-challenge/answer", {
        method: "POST",
        body: { choice },
      });
      setChallenge(updated);
      if (updated.correct && updated.xpAwarded) {
        setStreak((current) => (current ? { ...current, xp: current.xp + (updated.xpAwarded ?? 0) } : current));
      }
    } catch (answerError) {
      setChallengeError(errorMessage(answerError, m.common.error));
    } finally {
      setAnswerBusy(null);
    }
  }

  const today = useMemo(() => tehranToday(now ?? new Date()), [now]);
  const dueCount = due.length;

  const nextStep = useMemo(
    () => pickNextStep({ dueCount, plans, materialCount: materials.length, today }),
    [dueCount, plans, materials.length, today],
  );

  const upcomingPlan = useMemo(() => {
    const sorted = [...plans].sort((a, b) => a.examDate.localeCompare(b.examDate));
    return sorted.find((plan) => daysUntil(plan.examDate, today) >= 0) ?? sorted[0] ?? null;
  }, [plans, today]);

  const recent = useMemo(
    () => buildRecentActivity({ threads, materials, mocks, podcasts, limit: 6 }),
    [threads, materials, mocks, podcasts],
  );

  const overallMastery = useMemo(() => {
    const active = plans.filter((plan) => plan.progress.totalTopics > 0);
    if (active.length === 0) return null;
    const totalTopics = active.reduce((sum, plan) => sum + plan.progress.totalTopics, 0);
    const mastered = active.reduce((sum, plan) => sum + plan.progress.masteredCount, 0);
    const weighted = active.reduce(
      (sum, plan) => sum + plan.progress.averageMasteryScore * plan.progress.totalTopics,
      0,
    );
    return {
      percent: Math.round(weighted / Math.max(1, totalTopics)),
      mastered,
      totalTopics,
      plans: active.length,
    };
  }, [plans]);

  const hour = (now ?? new Date()).getHours();
  const greeting = d[greetingKeyForHour(hour)];
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? null;
  const gamificationOn = meta ? meta.gamificationEnabled : true;
  const studyOn = meta ? meta.studyTimeEnabled : true;

  const nextStepView = (() => {
    if (nextStep.kind === "flashcards") {
      return {
        icon: "layers" as IconName,
        title: d.nextFlashcards,
        body: fill(d.nextFlashcardsBody, { count: formatNumber(nextStep.count, locale) }),
        href: "/a/flashcards",
        tone: "from-gold-soft to-surface-2 text-accent",
      };
    }
    if (nextStep.kind === "exam") {
      return {
        icon: "calendar" as IconName,
        title: fill(d.nextExam, { title: nextStep.plan.title }),
        body: fill(d.nextExamBody, {
          percent: formatNumber(Math.round(nextStep.plan.progress.averageMasteryScore), locale),
        }),
        href: `/a/exam-prep/${nextStep.plan.id}`,
        tone: "from-primary-soft to-surface-2 text-link",
      };
    }
    if (nextStep.kind === "material") {
      return {
        icon: "upload" as IconName,
        title: d.nextMaterial,
        body: d.nextMaterialBody,
        href: "/a/materials",
        tone: "from-aqua-soft to-surface-2 text-aqua",
      };
    }
    return {
      icon: "chat" as IconName,
      title: d.nextChat,
      body: d.nextChatBody,
      href: "/a/chat",
      tone: "from-iris-soft to-surface-2 text-iris",
    };
  })();

  if (loading) {
    return (
      <div className="page-container space-y-6" aria-busy="true">
        <Skeleton className="h-44 w-full rounded-xl" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-28 w-full rounded-xl" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-5">
            <Skeleton className="h-64 w-full rounded-xl" />
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
          <div className="space-y-5">
            <Skeleton className="h-56 w-full rounded-xl" />
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container space-y-6">
      {/* هدر خوش‌آمد و پیشنهاد بعدی */}
      <Reveal y={10}>
        <section className="surface-card relative overflow-hidden p-5 sm:p-7">
          <div
            aria-hidden
            className="pointer-events-none absolute -end-16 -top-24 h-72 w-72 rounded-full bg-primary/25 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-28 start-1/4 h-64 w-64 rounded-full bg-iris/20 blur-3xl"
          />
          <div className="relative grid items-center gap-6 lg:grid-cols-[1.35fr_1fr]">
            <div>
              <span className="eyebrow">
                <Icon name="spark" size={13} />
                {now ? formatDate(now.toISOString(), locale) : m.nav.dashboard}
              </span>
              <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-text sm:text-[2rem] sm:leading-[1.35]">
                {firstName
                  ? fill(d.welcomeName, { greeting, name: firstName })
                  : fill(d.welcomeAnon, { greeting })}
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-7 text-text-muted">{d.subtitle}</p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Link href={nextStepView.href} className={buttonClasses({ size: "md" })}>
                  <Icon name={nextStepView.icon} size={17} />
                  {d.startNow}
                </Link>
                <Link href="/a/chat" className={buttonClasses({ variant: "ghost", size: "md" })}>
                  <Icon name="chat" size={17} />
                  {d.quickChat}
                </Link>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-lg border border-border bg-surface-2/70 p-4 backdrop-blur sm:p-5">
              <div className="flex items-center gap-2 text-[11px] font-bold text-text-muted">
                <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
                  <Icon name={nextStepView.icon} size={16} />
                </span>
                {d.nextTitle}
              </div>
              <p className="mt-3 text-base font-extrabold text-text">{nextStepView.title}</p>
              <p className="mt-1.5 text-xs leading-6 text-text-muted">{nextStepView.body}</p>
              <Link
                href={nextStepView.href}
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-link transition-opacity hover:opacity-80"
              >
                {d.startNow}
                <Icon name="arrow" size={14} className="rotate-180 rtl:rotate-0" />
              </Link>
            </div>
          </div>
        </section>
      </Reveal>

      {partialError ? (
        <Alert
          tone="warning"
          action={
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              {d.retry}
            </Button>
          }
        >
          {d.loadError}
        </Alert>
      ) : null}

      {/* کارت‌های آماری واقعی */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {gamificationOn ? (
          <div className="surface-card relative overflow-hidden p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-muted">{d.streakLabel}</span>
              <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-gold-soft text-accent">
                <Icon name="flame" size={18} />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-text">
              <AnimatedCounter
                value={streak?.streakDays ?? 0}
                format={(value) => formatNumber(Math.round(value), locale)}
              />
              <span className="ms-1.5 text-xs font-semibold text-text-muted">{d.streakUnit}</span>
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              {fill(d.longestStreak, { days: formatNumber(streak?.longestStreak ?? 0, locale) })}
            </p>
          </div>
        ) : null}

        {studyOn ? (
          <div className="surface-card relative overflow-hidden p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-muted">{d.studyTitle}</span>
              <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-aqua-soft text-aqua">
                <Icon name="clock" size={18} />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-text">
              <AnimatedCounter
                value={study?.totalMinutes ?? 0}
                format={(value) => formatNumber(Math.round(value), locale)}
              />
              <span className="ms-1.5 text-xs font-semibold text-text-muted">{d.studyMinutes}</span>
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              {d.studyToday}: {formatNumber(study?.todayMinutes ?? 0, locale)} {d.studyMinutes}
            </p>
          </div>
        ) : null}

        <Link href="/a/flashcards" className="surface-card surface-card-hover relative block overflow-hidden p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-text-muted">{d.dueTitle}</span>
            <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-iris-soft text-iris">
              <Icon name="layers" size={18} />
            </span>
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-text">
            <AnimatedCounter
              value={dueCount}
              format={(value) => formatNumber(Math.round(value), locale)}
            />
            <span className="ms-1.5 text-xs font-semibold text-text-muted">{d.dueUnit}</span>
          </p>
          <p className="mt-1 text-[11px] text-text-muted">
            {dueCount > 0 ? d.dueReview : d.dueEmpty}
          </p>
        </Link>

        {gamificationOn ? (
          <div className="surface-card relative overflow-hidden p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-muted">{d.xpLabel}</span>
              <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-primary-soft text-link">
                <Icon name="trophy" size={18} />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-text">
              <AnimatedCounter
                value={streak?.xp ?? 0}
                format={(value) => formatNumber(Math.round(value), locale)}
              />
            </p>
            <p className="mt-1 truncate text-[11px] text-text-muted">
              {streak?.earnedBadges.length
                ? streak.earnedBadges
                    .map((badge) =>
                      badgeLabel(
                        m.gamification as unknown as Record<string, unknown>,
                        badge.code,
                        badge.titleFa,
                      ),
                    )
                    .slice(0, 2)
                    .join(" · ")
                : m.gamification.noBadges}
            </p>
          </div>
        ) : null}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 space-y-5">
          {/* برنامه امروز / نزدیک‌ترین امتحان */}
          <Reveal y={12}>
            <section className="surface-card p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
                  <Icon name="calendar" size={18} className="text-link" />
                  {d.todayPlan}
                </h2>
                {plans.length > 0 ? (
                  <Link href="/a/exam-prep" className="text-xs font-bold text-link hover:opacity-80">
                    {d.viewAll}
                  </Link>
                ) : null}
              </div>

              {upcomingPlan ? (
                <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
                  <div className="flex items-center gap-3 sm:flex-col sm:gap-2">
                    <div className="relative">
                      <MasteryRing
                        value={upcomingPlan.progress.averageMasteryScore}
                        label={fill(d.mastery, {})}
                        size={96}
                        stroke={9}
                      />
                      <span className="absolute inset-0 grid place-items-center text-sm font-extrabold tabular-nums text-text">
                        {formatPercent(upcomingPlan.progress.averageMasteryScore, 0, locale)}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-text-muted">{d.mastery}</span>
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-text">{upcomingPlan.title}</h3>
                      {(() => {
                        const days = daysUntil(upcomingPlan.examDate, today);
                        const tone = days < 0 ? "neutral" : days <= 3 ? "warning" : "primary";
                        const label =
                          days < 0
                            ? d.examPassed
                            : days === 0
                              ? d.examToday
                              : fill(d.daysLeft, { days: formatNumber(days, locale) });
                        return <Badge tone={tone}>{label}</Badge>;
                      })()}
                    </div>
                    <p className="mt-1 text-xs text-text-muted">
                      {fill(d.topicsMastered, {
                        mastered: formatNumber(upcomingPlan.progress.masteredCount, locale),
                        total: formatNumber(upcomingPlan.progress.totalTopics, locale),
                      })}{" "}
                      · {d.examDate}: {formatDate(upcomingPlan.examDate, locale)}
                    </p>

                    {upcomingPlan.topics.length > 0 ? (
                      <ul className="mt-4 space-y-2.5">
                        {upcomingPlan.topics.slice(0, 4).map((topic) => (
                          <li key={topic.id}>
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="truncate font-semibold text-text">{topic.title}</span>
                              <span className="tabular shrink-0 text-text-muted">
                                {formatPercent(topic.masteryScore, 0, locale)}
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                              <div
                                className={cn(
                                  "h-full rounded-full transition-[width] duration-700",
                                  MASTERY_TONE[topic.mastery] ?? "bg-primary",
                                )}
                                style={{ width: `${Math.max(4, Math.min(100, topic.masteryScore))}%` }}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Link
                        href={`/a/exam-prep/${upcomingPlan.id}`}
                        className={buttonClasses({ size: "sm" })}
                      >
                        {d.continuePlan ?? d.todayPlan}
                        <Icon name="arrow" size={14} className="rotate-180 rtl:rotate-0" />
                      </Link>
                      <Link href="/a/quiz" className={buttonClasses({ variant: "ghost", size: "sm" })}>
                        {d.quickQuiz}
                      </Link>
                    </div>
                  </div>
                </div>
              ) : (
                <EmptyState
                  icon="calendar"
                  title={d.planEmpty}
                  description={d.planEmptyBody}
                  action={
                    <Link href="/a/exam-prep" className={buttonClasses({ size: "sm" })}>
                      <Icon name="plus" size={15} />
                      {d.createPlan}
                    </Link>
                  }
                />
              )}
            </section>
          </Reveal>

          {/* نمودار مطالعه واقعی */}
          {studyOn ? (
            <Reveal y={12}>
              <section className="surface-card p-5 sm:p-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
                    <Icon name="trend" size={18} className="text-aqua" />
                    {d.studyTitle}
                  </h2>
                  <div className="flex items-center gap-3 text-[11px] text-text-muted">
                    <span>
                      {d.studyTotal}:{" "}
                      <strong className="tabular text-text">
                        {formatNumber(study?.totalMinutes ?? 0, locale)} {d.studyMinutes}
                      </strong>
                    </span>
                    <span>
                      {d.studyToday}:{" "}
                      <strong className="tabular text-text">
                        {formatNumber(study?.todayMinutes ?? 0, locale)} {d.studyMinutes}
                      </strong>
                    </span>
                  </div>
                </div>
                {study && study.enabled && study.totalSeconds > 0 ? (
                  <StudyBarChart days={study.days} locale={locale} minutesLabel={d.studyMinutes} />
                ) : (
                  <div className="grid h-40 place-items-center rounded-lg border border-dashed border-border bg-surface-2/40 text-xs text-text-muted">
                    {d.studyEmpty}
                  </div>
                )}
              </section>
            </Reveal>
          ) : null}

          {/* فعالیت‌های اخیر */}
          <Reveal y={12}>
            <section className="surface-card p-5 sm:p-6">
              <h2 className="mb-4 flex items-center gap-2 text-base font-extrabold text-text">
                <Icon name="clock" size={18} className="text-iris" />
                {d.recentTitle}
              </h2>
              {recent.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-surface-2/40 px-5 py-8 text-center">
                  <p className="text-sm text-text-muted">{d.recentEmpty}</p>
                  <Link href="/a/chat" className={buttonClasses({ size: "sm", className: "mt-4" })}>
                    {d.recentEmptyCta}
                  </Link>
                </div>
              ) : (
                <ul
                  className={cn(
                    "divide-y divide-border/70",
                    // بیش از ۵ مورد: لیست اسکرول می‌خورد تا کارت بلند نشود.
                    recent.length > 5 && "max-h-[336px] overflow-y-auto overscroll-contain pe-1",
                  )}
                >
                  {recent.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        className="group flex items-center gap-3 rounded-[12px] px-2 py-3 transition-colors hover:bg-surface-2/70"
                      >
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border border-border bg-surface-2 text-text-muted transition-colors group-hover:border-primary/30 group-hover:text-link">
                          <Icon name={activityIcon(item.kind)} size={16} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-text">
                            {item.title || m.chat.newThreadTitle}
                          </p>
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            {item.kind === "chat"
                              ? d.recentChat
                              : item.kind === "material"
                                ? d.recentMaterial
                                : item.kind === "mock"
                                  ? d.recentMock
                                  : d.recentPodcast}{" "}
                            · {formatDateTime(item.at, locale)}
                          </p>
                        </div>
                        <Icon
                          name="chevron"
                          size={15}
                          className="shrink-0 text-text-muted opacity-50 rtl:rotate-180"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </Reveal>
        </div>

        <div className="min-w-0 space-y-5">
          {/* پیشرفت کلی */}
          {overallMastery ? (
            <Reveal y={12}>
              <section className="surface-card p-5 sm:p-6">
                <h2 className="mb-4 flex items-center gap-2 text-base font-extrabold text-text">
                  <Icon name="target" size={18} className="text-aqua" />
                  {d.progressTitle}
                </h2>
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    <MasteryRing
                      value={overallMastery.percent}
                      label={d.mastery}
                      size={92}
                      stroke={9}
                    />
                    <span className="absolute inset-0 grid place-items-center text-sm font-extrabold tabular-nums text-text">
                      {formatPercent(overallMastery.percent, 0, locale)}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-text-muted">{d.mastery}</p>
                    <p className="mt-1 text-sm font-bold text-text">
                      {fill(d.topicsMastered, {
                        mastered: formatNumber(overallMastery.mastered, locale),
                        total: formatNumber(overallMastery.totalTopics, locale),
                      })}
                    </p>
                    <Link
                      href="/a/exam-prep"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-link hover:opacity-80"
                    >
                      {d.viewAll}
                      <Icon name="arrow" size={13} className="rotate-180 rtl:rotate-0" />
                    </Link>
                  </div>
                </div>
                {streak?.earnedBadges.length ? (
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border/70 pt-4">
                    {streak.earnedBadges.slice(0, 6).map((badge) => (
                      <span
                        key={badge.code}
                        className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-gold-soft px-2.5 py-1 text-[10px] font-bold text-text"
                      >
                        <Icon name="award" size={12} className="text-accent" />
                        {badgeLabel(
                          m.gamification as unknown as Record<string, unknown>,
                          badge.code,
                          badge.titleFa,
                        )}
                      </span>
                    ))}
                  </div>
                ) : null}
              </section>
            </Reveal>
          ) : null}

          {/* چالش روزانه */}
          {meta?.gamificationEnabled && meta.dailyChallengeEnabled && (challenge || challengeLoading || challengeError) ? (
            <Reveal y={12}>
              <section className="surface-card relative overflow-hidden p-5 sm:p-6">
                <div
                  aria-hidden
                  className="pointer-events-none absolute -end-10 -top-12 h-36 w-36 rounded-full bg-accent/15 blur-2xl"
                />
                <h2 className="relative flex items-center gap-2 text-base font-extrabold text-text">
                  <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-gold-soft text-accent">
                    <Icon name="bulb" size={16} />
                  </span>
                  {d.challengeTitle}
                </h2>
                {challengeLoading ? (
                  <div className="mt-4 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : challengeError && !challenge ? (
                  <p className="relative mt-3 text-xs text-text-muted">{challengeError}</p>
                ) : challenge ? (
                  <div className="relative mt-3">
                    <p className="text-[11px] font-bold text-link">{challenge.title}</p>
                    <p className="mt-1.5 text-sm font-semibold leading-7 text-text">{challenge.prompt}</p>
                    <div className="mt-3 grid gap-2">
                      {challenge.choices.map((choice, index) => {
                        const completed = challenge.status === "completed";
                        const isChosen = challenge.chosenIndex === index;
                        const isCorrect = completed && challenge.correctIndex === index;
                        const isWrong = completed && isChosen && challenge.correctIndex !== index;
                        return (
                          <button
                            key={index}
                            type="button"
                            disabled={completed || answerBusy !== null}
                            onClick={() => void answerChallenge(index)}
                            className={cn(
                              "flex min-h-10 items-center justify-between gap-2 rounded-[12px] border px-3 py-2 text-start text-xs font-medium transition-all",
                              isCorrect
                                ? "border-success/50 bg-success/10 text-text"
                                : isWrong
                                  ? "border-danger/50 bg-danger/10 text-text"
                                  : "border-border bg-surface-2/50 text-text hover:border-primary/40 hover:bg-primary-soft/60 disabled:cursor-default disabled:opacity-70",
                            )}
                          >
                            <span>{choice}</span>
                            {answerBusy === index ? (
                              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                            ) : isCorrect ? (
                              <Icon name="check" size={15} className="shrink-0 text-success" />
                            ) : isWrong ? (
                              <Icon name="close" size={15} className="shrink-0 text-danger" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                    <AnimatePresence>
                      {challenge.status === "completed" ? (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="mt-3 rounded-[12px] border border-border bg-surface-2/60 p-3 text-xs leading-6 text-text"
                        >
                          <p className="font-bold">
                            {challenge.correct ? d.challengeCorrect : d.challengeWrong}
                          </p>
                          {challenge.explanation ? (
                            <p className="mt-1 text-text-muted">{challenge.explanation}</p>
                          ) : null}
                          <p className="mt-1.5 inline-flex items-center gap-1 font-bold text-accent">
                            <Icon name="trophy" size={13} />
                            {challenge.xpAwarded
                              ? fill(d.challengeXp, { xp: formatNumber(challenge.xpAwarded, locale) })
                              : d.challengeDone}
                          </p>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                    {challengeError && challenge ? (
                      <p className="mt-2 text-[11px] text-danger">{challengeError}</p>
                    ) : null}
                  </div>
                ) : null}
              </section>
            </Reveal>
          ) : null}

          <LeaderboardCard />

          {/* دسترسی سریع */}
          <Reveal y={12}>
            <section className="surface-card p-5 sm:p-6">
              <h2 className="mb-4 flex items-center gap-2 text-base font-extrabold text-text">
                <Icon name="grid" size={18} className="text-link" />
                {d.quickTitle}
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                {QUICK_LINKS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="group flex items-center gap-2.5 rounded-[13px] border border-border bg-surface-2/45 px-3 py-2.5 text-xs font-semibold text-text transition-all hover:-translate-y-0.5 hover:border-primary/35 hover:bg-surface-2"
                  >
                    <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-[10px]", item.tone)}>
                      <Icon name={item.icon} size={15} />
                    </span>
                    <span className="truncate">{d[item.labelKey] as string}</span>
                  </Link>
                ))}
              </div>
            </section>
          </Reveal>
        </div>
      </div>
    </div>
  );
}
