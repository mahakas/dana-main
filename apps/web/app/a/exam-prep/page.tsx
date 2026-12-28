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
import type { ExamPrep, Material, Paged } from "@/lib/types";

function daysUntil(dateStr: string): number {
  const toMs = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year ?? 2000, (month ?? 1) - 1, day ?? 1);
  };
  return Math.round((toMs(dateStr) - toMs(new Date().toISOString().slice(0, 10))) / 86400000);
}

export default function ExamPrepListPage() {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const [plans, setPlans] = useState<ExamPrep[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [materialsLoading, setMaterialsLoading] = useState(true);
  const [materialsError, setMaterialsError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [examDate, setExamDate] = useState(
    () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadPlans() {
    setPlansLoading(true);
    setPlansError(null);
    try {
      setPlans(await apiFetch<ExamPrep[]>("/exam-preps"));
    } catch (loadError) {
      setPlansError(errorMessage(loadError, m.examPrep.errorLoad));
    } finally {
      setPlansLoading(false);
    }
  }

  async function loadMaterials() {
    setMaterialsLoading(true);
    setMaterialsError(null);
    try {
      const page = await apiFetch<Paged<Material>>("/materials?limit=50");
      setMaterials(page.items.filter((item) => item.status === "ready"));
    } catch (loadError) {
      setMaterialsError(errorMessage(loadError, m.examPrep.errorMaterials));
    } finally {
      setMaterialsLoading(false);
    }
  }

  useEffect(() => {
    void loadPlans();
    void loadMaterials();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleMaterial(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  async function createPlan() {
    setError(null);
    if (!examDate) {
      setError(m.examPrep.examDateRequired);
      return;
    }
    if (selectedIds.length === 0) {
      setError(m.examPrep.selectAtLeastOne);
      return;
    }
    setCreating(true);
    try {
      const created = await apiFetch<ExamPrep>("/exam-preps", {
        method: "POST",
        body: {
          ...(title.trim() ? { title: title.trim() } : {}),
          examDate,
          materialIds: selectedIds,
        },
      });
      router.push(`/a/exam-prep/${created.id}`);
    } catch (createError) {
      setError(errorMessage(createError, m.examPrep.errorCreate));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="page-container">
      <PageHeader icon="calendar" title={m.examPrep.title} description={m.examPrep.subtitle} />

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
      </AnimatePresence>

      <div className="grid items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Reveal y={12}>
          <section className="surface-card relative overflow-hidden p-5 sm:p-6">
            <div
              aria-hidden
              className="pointer-events-none absolute -end-16 -top-24 h-52 w-52 rounded-full bg-primary/12 blur-3xl"
            />
            <div className="relative flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
                  <Icon name="calendar" size={19} />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-text">{m.examPrep.createTitle}</h2>
                  <p className="mt-1 text-xs leading-6 text-text-muted">{m.examPrep.materialsLabel}</p>
                </div>
              </div>
              {materials.length > 0 ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(materials.map((item) => item.id))}
                    className="rounded-md px-2 py-1 text-[11px] font-semibold text-link transition-colors hover:bg-primary-soft"
                  >
                    {m.podcasts.selectAll}
                  </button>
                  {selectedIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="rounded-md px-2 py-1 text-[11px] font-semibold text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
                    >
                      {m.podcasts.clearSelection}
                    </button>
                  ) : null}
                </div>
              ) : null}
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
                title={m.examPrep.noMaterials}
                description={m.examPrep.noMaterialsBody}
                action={
                  <Link href="/a/materials" className={buttonClasses({ size: "sm" })}>
                    {m.examPrep.goMaterials}
                  </Link>
                }
              />
            ) : (
              <ul className="relative mt-4 flex max-h-[360px] flex-col gap-2 overflow-y-auto pe-1">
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
                        <span className="hidden shrink-0 text-[10px] text-text-muted sm:inline">
                          {formatDate(material.createdAt, locale)}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </Reveal>

        <Reveal y={12} delay={0.05}>
          <section className="surface-card relative overflow-hidden p-5 sm:p-6">
            <div
              aria-hidden
              className="pointer-events-none absolute -start-14 -bottom-20 h-44 w-44 rounded-full bg-gold/12 blur-3xl"
            />
            <div className="relative flex flex-col gap-4">
              <Input
                label={m.examPrep.planTitleLabel}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={m.examPrep.planTitlePlaceholder}
              />
              <DateField
                label={m.examPrep.examDateLabel}
                value={examDate}
                onChange={setExamDate}
                locale={locale}
                allowFuture
              />
              <div className="flex items-center justify-between gap-2 rounded-[12px] border border-dashed border-border-strong/70 bg-surface-2/40 px-3 py-2.5 text-[11px] text-text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="clock" size={13} className="text-accent" />
                  {examDate ? formatDate(examDate, locale) : m.examPrep.examDateLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-text">
                  <Icon name="calendar" size={13} className="text-link" />
                  {examDate
                    ? daysUntil(examDate) <= 0
                      ? m.examPrep.examToday
                      : fill(m.examPrep.daysLeft, {
                          days: formatNumber(daysUntil(examDate), locale),
                        })
                    : "—"}
                </span>
              </div>
              <Button
                fullWidth
                size="lg"
                loading={creating}
                onClick={() => void createPlan()}
                disabled={materials.length === 0}
                icon={<Icon name="spark" size={17} />}
              >
                {creating ? m.examPrep.creating : m.examPrep.create}
              </Button>
            </div>
          </section>
        </Reveal>
      </div>

      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
            <Icon name="layers" size={18} className="text-link" />
            {m.examPrep.plansTitle}
            <Badge tone="primary">{formatNumber(plans.length, locale)}</Badge>
          </h2>
        </div>
        {plansLoading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="surface-card p-5">
                <SkeletonRows rows={2} />
              </div>
            ))}
          </div>
        ) : plansError ? (
          <Alert
            tone="error"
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
            title={m.examPrep.emptyPlans}
            description={m.examPrep.emptyPlansBody}
          />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {plans.map((plan, planIndex) => {
              const days = daysUntil(plan.examDate);
              const mastery = Math.max(0, Math.min(100, plan.progress.averageMasteryScore));
              return (
                <Reveal key={plan.id} y={10} delay={Math.min(planIndex * 0.04, 0.2)}>
                  <li className="h-full">
                    <Link
                      href={`/a/exam-prep/${plan.id}`}
                      className="surface-card surface-card-hover group relative flex h-full flex-col overflow-hidden p-5"
                    >
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -end-14 -top-16 h-36 w-36 rounded-full bg-primary/10 blur-2xl transition-opacity group-hover:opacity-100"
                      />
                      <div className="relative flex items-start gap-3">
                        <span
                          className={cn(
                            "grid h-11 w-11 shrink-0 place-items-center rounded-[14px]",
                            days <= 3
                              ? "bg-gold-soft text-accent"
                              : "bg-primary-soft text-link",
                          )}
                        >
                          <Icon name="calendar" size={20} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-sm font-extrabold text-text sm:text-base">
                            {plan.title}
                          </h3>
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            {formatDate(plan.examDate, locale)}
                          </p>
                        </div>
                        <Badge tone={days <= 0 ? "warning" : days <= 3 ? "warning" : "primary"}>
                          {days <= 0
                            ? m.examPrep.examToday
                            : fill(m.examPrep.daysLeft, { days: formatNumber(days, locale) })}
                        </Badge>
                      </div>

                      <div className="relative mt-4 flex items-center gap-4">
                        <MasteryRing
                          value={mastery}
                          label={m.examPrep.averageMastery}
                          size={68}
                          stroke={7}
                          className="shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-text-muted">{m.examPrep.averageMastery}</span>
                            <span className="font-extrabold text-text tabular-nums">
                              {formatPercent(plan.progress.averageMasteryScore, 0, locale)}
                            </span>
                          </div>
                          <div
                            className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-3"
                            role="progressbar"
                            aria-label={m.examPrep.averageMastery}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(plan.progress.averageMasteryScore)}
                          >
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua transition-[width] duration-700"
                              style={{ width: `${mastery}%` }}
                            />
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted">
                            <span className="inline-flex items-center gap-1">
                              <Icon name="layers" size={12} />
                              {fill(m.examPrep.topicsCount, {
                                count: formatNumber(plan.progress.totalTopics, locale),
                              })}
                            </span>
                            <span className="inline-flex items-center gap-1 text-aqua">
                              <Icon name="check" size={12} />
                              {fill(m.examPrep.masteredCount, {
                                count: formatNumber(plan.progress.masteredCount, locale),
                              })}
                            </span>
                          </div>
                        </div>
                      </div>

                      <span className="relative mt-4 inline-flex items-center gap-1.5 self-start rounded-lg bg-primary-soft px-3 py-1.5 text-xs font-bold text-link transition-colors group-hover:bg-gradient-to-r group-hover:from-primary group-hover:to-iris group-hover:text-white">
                        {m.examPrep.openPlan}
                        <Icon name="chevron" size={14} className="rtl:rotate-180" />
                      </span>
                    </Link>
                  </li>
                </Reveal>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
