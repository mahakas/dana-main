"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MasteryRing } from "@/components/charts/MasteryRing";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Logo } from "@/components/ui/Logo";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { errorMessage, formatDate, formatNumber, formatPercent } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { ExamTopic, SharedExamPrep } from "@/lib/types";

/**
 * نمای عمومی فقط‌خواندنی برنامه اشتراکی (سند ۰۱ §۳.۴ بند ۵): بدون ورود هم باز
 * می‌شود و سرور فقط عنوان، موضوع‌ها و پیشرفت را می‌دهد — نه فایل‌ها و نه داده
 * صاحب برنامه. مسیر بیرون از /a است تا گیت ورود آن را قفل نکند.
 */
export default function SharedExamPrepPage() {
  const m = useMessages();
  const locale = useLocale();
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [plan, setPlan] = useState<SharedExamPrep | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const loaded = await apiFetch<SharedExamPrep>(`/exam-preps/shared/${token}`, { auth: false });
        if (!cancelled) setPlan(loaded);
      } catch (loadError) {
        if (!cancelled) setError(errorMessage(loadError, m.sharedExam.errorLoad));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // یک‌بار برای همین توکن
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function masteryBadge(topic: ExamTopic) {
    if (topic.mastery === "mastered") return <Badge tone="success">{m.sharedExam.masteryMastered}</Badge>;
    if (topic.mastery === "learning") return <Badge tone="warning">{m.sharedExam.masteryLearning}</Badge>;
    return <Badge tone="neutral">{m.sharedExam.masteryNew}</Badge>;
  }

  return (
    <div className="relative min-h-dvh overflow-hidden bg-bg">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-hero-glow opacity-70" />
      <div className="relative mx-auto w-full max-w-page px-4 pb-12 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3 py-5">
          <Logo showTagline />
          <Link href="/login" className={buttonClasses({ size: "sm" })}>
            {m.sharedExam.loginCta}
          </Link>
        </header>

        <div className="mx-auto max-w-3xl">
          <PageHeader icon="send" eyebrow={m.sharedExam.readonlyNote} title={m.sharedExam.title} description={m.sharedExam.subtitle} />

          <AnimatePresence initial={false}>
            {error ? (
              <motion.div
                key="shared-error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mb-4"
              >
                <Alert tone="error">{error}</Alert>
              </motion.div>
            ) : null}
          </AnimatePresence>

      {loading ? (
        <div className="surface-card p-6">
          <SkeletonRows rows={5} />
        </div>
      ) : !plan ? (
        error ? null : (
          <EmptyState icon="calendar" title={m.sharedExam.errorLoad} />
        )
      ) : (
        <>
          <Reveal y={12}>
            <section className="surface-card relative overflow-hidden p-5 sm:p-7">
              <div
                aria-hidden
                className="pointer-events-none absolute -end-20 -top-24 h-56 w-56 rounded-full bg-primary/15 blur-3xl"
              />
              <div className="relative flex flex-wrap items-center gap-5">
                <div className="relative shrink-0">
                  <MasteryRing value={plan.progress.averageMasteryScore} label={m.sharedExam.progressTitle} size={112} stroke={10} />
                  <div className="pointer-events-none absolute inset-0 grid place-items-center">
                    <span className="text-xl font-extrabold text-text tabular-nums">
                      {formatPercent(plan.progress.averageMasteryScore, 0, locale)}
                    </span>
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
                      <Icon name="calendar" size={20} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-lg font-extrabold text-text">{plan.title}</h2>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-text-muted">
                        <Icon name="clock" size={13} className="text-accent" />
                        {m.sharedExam.examDate}: {formatDate(plan.examDate, locale)}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-text-muted">
                    {fill(m.examPrep.masteredCount, { count: formatNumber(plan.progress.masteredCount, locale) })} ·{" "}
                    {fill(m.examPrep.topicsCount, { count: formatNumber(plan.progress.totalTopics, locale) })} ·{" "}
                    {m.examPrep.averageMastery}: {formatPercent(plan.progress.averageMasteryScore, 0, locale)}
                  </p>
                  <div
                    className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-surface-3"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(plan.progress.averageMasteryScore)}
                    aria-label={m.sharedExam.progressTitle}
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua transition-[width] duration-700"
                      style={{ width: `${Math.max(0, Math.min(100, plan.progress.averageMasteryScore))}%` }}
                    />
                  </div>
                </div>
              </div>
            </section>
          </Reveal>

          <section className="mt-8">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-extrabold text-text">
              <Icon name="layers" size={18} className="text-link" />
              {m.sharedExam.topicsTitle}
              <Badge tone="primary">{formatNumber(plan.topics.length, locale)}</Badge>
            </h2>
            <ul className="flex flex-col gap-3">
              {plan.topics.map((topic, index) => (
                <li key={topic.id}>
                  <Reveal y={8} delay={Math.min(index * 0.03, 0.18)}>
                    <article className="surface-card p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-primary-soft text-[11px] font-extrabold text-link tabular-nums">
                            {formatNumber(index + 1, locale)}
                          </span>
                          <p className="min-w-0 font-bold text-text">{topic.title}</p>
                        </div>
                        {masteryBadge(topic)}
                      </div>
                      {topic.summary ? (
                        <p className="mt-2 text-xs leading-6 text-text-muted">{topic.summary}</p>
                      ) : null}
                      <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Icon name="calendar" size={12} className="text-link" />
                          {topic.studyDate ? formatDate(topic.studyDate, locale) : m.examPrep.noStudyDate}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Icon name="clock" size={12} className="text-accent" />
                          {fill(m.sharedExam.minutesValue, { minutes: formatNumber(topic.estMinutes, locale) })}
                        </span>
                      </p>
                    </article>
                  </Reveal>
                </li>
              ))}
            </ul>
          </section>

          <Reveal y={10}>
            <Card className="mt-8 text-center">
              <p className="text-sm leading-7 text-text-muted">{m.sharedExam.readonlyNote}</p>
              <Link href="/login" className={buttonClasses({ className: "mt-3" })}>
                {m.sharedExam.loginCta}
              </Link>
            </Card>
          </Reveal>
        </>
      )}
        </div>
      </div>
    </div>
  );
}
