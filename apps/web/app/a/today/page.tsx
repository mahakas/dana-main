"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  ConceptMapResponse,
  DailyReviewResponse,
  ExamPrep,
  OfflinePack,
  ReminderSettings,
} from "@/lib/types";

const PACK_STORAGE_KEY = "dana.offlinePack";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MAX_PER_WEEK = [1, 2, 3, 4, 5, 6, 7];

/** امروز: فهرست اولویت‌دار مرور روزانه، تنظیم یادآوری ملایم و نقشهٔ پیش‌نیاز مفاهیم. */
export default function TodayPage() {
  const m = useMessages();
  const locale = useLocale();
  const [review, setReview] = useState<DailyReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);
  const [savingReminders, setSavingReminders] = useState(false);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [plans, setPlans] = useState<ExamPrep[]>([]);
  const [planId, setPlanId] = useState("");
  const [map, setMap] = useState<ConceptMapResponse | null>(null);
  const [mapBusy, setMapBusy] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [pack, setPack] = useState<OfflinePack | null>(null);
  const [packBusy, setPackBusy] = useState(false);
  const [packMessage, setPackMessage] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [reviewData, reminderData, planData] = await Promise.all([
        apiFetch<DailyReviewResponse>("/daily-review"),
        apiFetch<ReminderSettings>("/reminders").catch(() => null),
        apiFetch<ExamPrep[]>("/exam-preps").catch(() => []),
      ]);
      setReview(reviewData);
      setReminders(reminderData);
      setPlans(planData);
    } catch (failure) {
      setLoadError(errorMessage(failure, m.today.loadError));
    } finally {
      setLoading(false);
    }
  }, [m.today.loadError]);

  useEffect(() => {
    void load();
    try {
      const stored = window.localStorage.getItem(PACK_STORAGE_KEY);
      if (stored) setPack(JSON.parse(stored) as OfflinePack);
    } catch {
      // بستهٔ ذخیره‌شدهٔ نامعتبر مانعی برای صفحه نیست.
    }
  }, [load]);

  async function downloadPack() {
    setPackBusy(true);
    setPackError(null);
    setPackMessage(null);
    try {
      const data = await apiFetch<OfflinePack>("/offline-pack");
      window.localStorage.setItem(PACK_STORAGE_KEY, JSON.stringify(data));
      setPack(data);
      setPackMessage(m.today.packSaved);
    } catch (failure) {
      setPackError(errorMessage(failure, m.today.packError));
    } finally {
      setPackBusy(false);
    }
  }

  function clearPack() {
    window.localStorage.removeItem(PACK_STORAGE_KEY);
    setPack(null);
    setPackMessage(m.today.packCleared);
    setPackError(null);
  }

  async function loadMap(examPrepId: string) {
    setMapError(null);
    if (!examPrepId) {
      setMap(null);
      return;
    }
    try {
      const data = await apiFetch<ConceptMapResponse>(`/concept-map?examPrepId=${examPrepId}`);
      setMap(data);
    } catch (failure) {
      setMapError(errorMessage(failure, m.today.mapLoadError));
    }
  }

  async function generateMap() {
    if (!planId) return;
    setMapBusy(true);
    setMapError(null);
    try {
      const data = await apiFetch<ConceptMapResponse>("/concept-map", {
        method: "POST",
        body: { examPrepId: planId },
      });
      setMap(data);
    } catch (failure) {
      setMapError(errorMessage(failure, m.today.mapError));
    } finally {
      setMapBusy(false);
    }
  }

  async function saveReminders() {
    if (!reminders) return;
    setSavingReminders(true);
    setReminderError(null);
    setReminderMessage(null);
    try {
      const saved = await apiFetch<ReminderSettings>("/reminders", {
        method: "PUT",
        body: {
          enabled: reminders.enabled,
          maxPerWeek: reminders.maxPerWeek,
          quietStart: reminders.quietStart,
          quietEnd: reminders.quietEnd,
        },
      });
      setReminders(saved);
      setReminderMessage(m.today.remindersSaved);
    } catch (failure) {
      setReminderError(errorMessage(failure, m.today.remindersError));
    } finally {
      setSavingReminders(false);
    }
  }

  function itemTitle(item: DailyReviewResponse["items"][number]): string {
    if (item.kind === "flashcards") return m.today.flashcardsTitle;
    if (item.kind === "mistakes") return m.today.mistakesTitle;
    if (item.kind === "weak_topic") return item.title || m.today.weakTopicTitle;
    return m.today.writingTitle;
  }

  function itemBody(item: DailyReviewResponse["items"][number]): string {
    if (item.kind === "flashcards") return fill(m.today.flashcardsCount, { count: formatNumber(item.count, locale) });
    if (item.kind === "mistakes") return fill(m.today.mistakesCount, { count: formatNumber(item.count, locale) });
    if (item.kind === "weak_topic") return m.today.weakTopicBody;
    return m.today.writingBody;
  }

  return (
    <div className="page-container">
      <PageHeader icon="sun" title={m.today.title} description={m.today.subtitle} />

      {loadError ? (
        <Alert tone="error" className="mb-4">
          {loadError}
        </Alert>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className="surface-card p-5 sm:p-6">
          <h2 className="text-base font-extrabold text-text">{m.today.title}</h2>
          {loading ? (
            <div className="mt-4">
              <SkeletonRows rows={3} />
            </div>
          ) : !review ? null : review.items.filter((item) => item.kind !== "writing").length === 0 ? (
            <EmptyState icon="check" title={m.today.emptyTitle} description={m.today.emptyBody} />
          ) : (
            <ul className="mt-4 flex flex-col gap-3">
              {review.items.map((item, index) => (
                <li
                  key={`${item.kind}-${index}`}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-[14px] border border-border bg-surface-2/35 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-text">{itemTitle(item)}</span>
                      {item.kind === "weak_topic" ? <Badge tone="warning">{m.today.weakTopicTitle}</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs leading-6 text-text-muted">{itemBody(item)}</p>
                    {item.sample.length > 0 ? (
                      <ul className="mt-1.5 list-disc space-y-0.5 pe-5 text-[11px] text-text-muted">
                        {item.sample.map((sample, sampleIndex) => (
                          <li key={sampleIndex}>{sample}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <Link href={item.href} className={buttonClasses({ size: "sm", variant: "secondary" })}>
                    {m.today.open}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-5">
          <section className="surface-card p-5 sm:p-6">
            <h2 className="text-base font-extrabold text-text">{m.today.remindersTitle}</h2>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.today.remindersHint}</p>
            {!reminders ? (
              <p className="mt-3 text-xs text-text-muted">{m.common.loading}</p>
            ) : !reminders.available ? (
              <p className="mt-3 rounded-[12px] border border-dashed border-border bg-surface-2/40 px-3 py-2.5 text-xs text-text-muted">
                {m.today.remindersOffByAdmin}
              </p>
            ) : (
              <>
                {reminderError ? (
                  <Alert tone="error" className="mt-3">
                    {reminderError}
                  </Alert>
                ) : null}
                {reminderMessage ? (
                  <Alert tone="success" className="mt-3">
                    {reminderMessage}
                  </Alert>
                ) : null}
                <label className="mt-4 flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={reminders.enabled}
                    onChange={(event) =>
                      setReminders((current) => (current ? { ...current, enabled: event.target.checked } : current))
                    }
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span>{m.today.remindersEnable}</span>
                </label>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
                    {m.today.remindersMaxLabel}
                    <select
                      value={reminders.maxPerWeek}
                      onChange={(event) =>
                        setReminders((current) =>
                          current ? { ...current, maxPerWeek: Number(event.target.value) } : current,
                        )
                      }
                      className="h-11 rounded-[12px] border border-border bg-surface-2/50 px-3 text-sm text-text focus:border-primary focus:outline-none"
                    >
                      {MAX_PER_WEEK.map((value) => (
                        <option key={value} value={value}>
                          {formatNumber(value, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
                    {m.today.remindersQuietStart}
                    <select
                      value={reminders.quietStart}
                      onChange={(event) =>
                        setReminders((current) =>
                          current ? { ...current, quietStart: Number(event.target.value) } : current,
                        )
                      }
                      className="h-11 rounded-[12px] border border-border bg-surface-2/50 px-3 text-sm text-text focus:border-primary focus:outline-none"
                    >
                      {HOURS.map((hour) => (
                        <option key={hour} value={hour}>
                          {formatNumber(hour, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
                    {m.today.remindersQuietEnd}
                    <select
                      value={reminders.quietEnd}
                      onChange={(event) =>
                        setReminders((current) =>
                          current ? { ...current, quietEnd: Number(event.target.value) } : current,
                        )
                      }
                      className="h-11 rounded-[12px] border border-border bg-surface-2/50 px-3 text-sm text-text focus:border-primary focus:outline-none"
                    >
                      {HOURS.map((hour) => (
                        <option key={hour} value={hour}>
                          {formatNumber(hour, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-text-muted">
                    {m.today.remindersLastSent}:{" "}
                    {reminders.lastSentAt ? formatDateTime(reminders.lastSentAt, locale) : m.today.remindersNever}
                  </span>
                  <Button size="sm" loading={savingReminders} onClick={() => void saveReminders()}>
                    {m.today.remindersSave}
                  </Button>
                </div>
              </>
            )}
          </section>

          <section className="surface-card p-5 sm:p-6">
            <h2 className="text-base font-extrabold text-text">{m.today.packTitle}</h2>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.today.packHint}</p>
            {packError ? (
              <Alert tone="error" className="mt-3">
                {packError}
              </Alert>
            ) : null}
            {packMessage ? (
              <Alert tone="success" className="mt-3">
                {packMessage}
              </Alert>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" loading={packBusy} onClick={() => void downloadPack()}>
                {packBusy ? m.today.packDownloading : m.today.packDownload}
              </Button>
              {pack ? (
                <Button size="sm" variant="ghost" onClick={clearPack}>
                  {m.today.packClear}
                </Button>
              ) : null}
            </div>
            {pack ? (
              <div className="mt-3 rounded-[12px] border border-border bg-surface-2/40 px-3 py-2.5 text-[11px] leading-6 text-text-muted">
                <p className="font-bold text-text">
                  {m.today.packSavedAt}: {formatDateTime(pack.generatedAt, locale)} ·{" "}
                  {fill(m.today.packSize, { size: formatNumber(Math.ceil(pack.sizeBytes / 1024), locale) })}
                </p>
                <p>
                  {fill(m.today.packSummary, {
                    cards: formatNumber(pack.flashcards.length, locale),
                    mistakes: formatNumber(pack.mistakes.length, locale),
                    lessons: formatNumber(pack.lessons.length, locale),
                  })}
                </p>
              </div>
            ) : null}
          </section>

          <section className="surface-card p-5 sm:p-6">
            <h2 className="text-base font-extrabold text-text">{m.today.mapTitle}</h2>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.today.mapHint}</p>
            {mapError ? (
              <Alert tone="error" className="mt-3">
                {mapError}
              </Alert>
            ) : null}
            {plans.length === 0 ? (
              <p className="mt-3 text-xs text-text-muted">{m.today.mapEmpty}</p>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="flex min-w-[160px] flex-1 flex-col gap-1.5 text-xs font-semibold text-text-muted">
                    {m.today.mapSelectPlan}
                    <select
                      value={planId}
                      onChange={(event) => {
                        const next = event.target.value;
                        setPlanId(next);
                        void loadMap(next);
                      }}
                      className="h-11 rounded-[12px] border border-border bg-surface-2/50 px-3 text-sm text-text focus:border-primary focus:outline-none"
                    >
                      <option value="">—</option>
                      {plans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={mapBusy}
                    disabled={!planId}
                    onClick={() => void generateMap()}
                  >
                    {mapBusy ? m.today.mapGenerating : m.today.mapGenerate}
                  </Button>
                </div>
                {map ? (
                  map.links.length === 0 ? (
                    <p className="mt-3 text-xs text-text-muted">{m.today.mapEmpty}</p>
                  ) : (
                    <>
                      <p className="mt-3 text-[11px] text-text-muted">{m.today.mapWeakNote}</p>
                      <ul className="mt-2 flex flex-col gap-2">
                        {map.links.map((link, index) => (
                          <li
                            key={`${link.topic}-${link.prerequisite}-${index}`}
                            className={cn(
                              "rounded-[12px] border px-3 py-2 text-xs leading-6",
                              link.isWeak
                                ? "border-warning/40 bg-warning/10 text-text"
                                : "border-border bg-surface-2/35 text-text-muted",
                            )}
                          >
                            {fill(m.today.mapNeeds, { topic: link.topic, prereq: link.prerequisite })}
                          </li>
                        ))}
                      </ul>
                    </>
                  )
                ) : null}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
