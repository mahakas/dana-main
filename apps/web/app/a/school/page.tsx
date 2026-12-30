"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { AcademicProfileForm } from "@/components/school/AcademicProfileForm";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { DateField } from "@/components/ui/DateField";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  SchoolBook,
  SchoolCalendarItem,
  SchoolDashboard,
  SchoolPlanResponse,
  SchoolProfile,
} from "@/lib/school-types";

const selectClass =
  "h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-3.5 text-sm text-text focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

function statusLabel(status: string, t: ReturnType<typeof useMessages>["school"]): string {
  switch (status) {
    case "secure":
      return t.secure;
    case "developing":
      return t.developing;
    case "weak":
      return t.weak;
    case "insufficient":
      return t.insufficient;
    default:
      return t.noEvidence;
  }
}

export default function SchoolPage() {
  const m = useMessages();
  const locale = useLocale();
  const t = m.school;
  const router = useRouter();
  const [dashboard, setDashboard] = useState<SchoolDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [books, setBooks] = useState<SchoolBook[]>([]);
  const [booksLoading, setBooksLoading] = useState(false);
  const [bookQuery, setBookQuery] = useState("");
  const [bookGrade, setBookGrade] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyBook, setBusyBook] = useState<string | null>(null);
  const [threadBusy, setThreadBusy] = useState(false);

  const [calendar, setCalendar] = useState<SchoolCalendarItem[]>([]);
  const [calKind, setCalKind] = useState<"exam" | "deadline" | "homework">("homework");
  const [calTitle, setCalTitle] = useState("");
  const [calDate, setCalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [calTime, setCalTime] = useState("18:00");
  const [calMinutes, setCalMinutes] = useState("30");
  const [calBusy, setCalBusy] = useState(false);

  const [dailyMinutes, setDailyMinutes] = useState("45");
  const [plan, setPlan] = useState<SchoolPlanResponse | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  async function loadBooks(query = bookQuery, grade = bookGrade) {
    setBooksLoading(true);
    try {
      const params = new URLSearchParams({ limit: "30" });
      if (query.trim()) params.set("q", query.trim());
      if (grade) params.set("grade", grade);
      const result = await apiFetch<{ items: SchoolBook[] }>(`/school/books?${params.toString()}`);
      setBooks(result.items);
    } catch (loadError) {
      setActionError(errorMessage(loadError, m.common.error));
    } finally {
      setBooksLoading(false);
    }
  }

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const next = await apiFetch<SchoolDashboard>("/school/dashboard");
      setDashboard(next);
    } catch (loadError) {
      setError(errorMessage(loadError, m.common.error));
    } finally {
      setLoading(false);
    }
  }

  async function loadCalendar() {
    try {
      const result = await apiFetch<{ items: SchoolCalendarItem[] }>("/school/calendar");
      setCalendar(result.items);
    } catch {
      // تقویم مکمل داشبورد است؛ خطای آن داشبورد را نمی‌خواباند.
    }
  }

  async function loadLatestPlan() {
    try {
      const latest = await apiFetch<SchoolPlanResponse>("/school/plan");
      setPlan(latest);
    } catch {
      // هنوز برنامه‌ای ساخته نشده است؛ داشبورد را متوقف نمی‌کند.
    }
  }

  useEffect(() => {
    void loadDashboard();
    void loadBooks("", "");
    void loadCalendar();
    void loadLatestPlan();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleSelection(book: SchoolBook) {
    setBusyBook(book.id);
    setActionError(null);
    try {
      if (book.selected) {
        await apiFetch(`/school/books/${book.id}/select`, { method: "DELETE" });
      } else {
        await apiFetch(`/school/books/${book.id}/select`, { method: "POST" });
      }
      await Promise.all([loadDashboard(), loadBooks()]);
    } catch (selectionError) {
      setActionError(errorMessage(selectionError, m.common.error));
    } finally {
      setBusyBook(null);
    }
  }

  async function startNextLessonThread() {
    if (!dashboard?.nextLesson || !dashboard.profile) return;
    setThreadBusy(true);
    setActionError(null);
    try {
      const next = dashboard.nextLesson;
      const thread = await apiFetch<{ id: string }>("/school/threads", {
        method: "POST",
        body: {
          bookId: next.bookId,
          chapterId: next.chapterId,
          lessonId: next.id,
          teachingStyle: dashboard.profile.teachingStyle,
          title: `${next.bookTitle} — ${next.title}`,
        },
      });
      router.push(`/a/school/chat/${thread.id}`);
    } catch (threadError) {
      setActionError(errorMessage(threadError, m.common.error));
    } finally {
      setThreadBusy(false);
    }
  }

  async function addCalendarItem() {
    if (calTitle.trim().length < 2) {
      setPlanError(t.calendarTitleLabel);
      return;
    }
    setCalBusy(true);
    setPlanError(null);
    try {
      await apiFetch("/school/calendar", {
        method: "POST",
        body: {
          kind: calKind,
          title: calTitle.trim(),
          dueDate: calDate,
          dueTime: calTime,
          estimatedMinutes: Number(calMinutes) || 30,
        },
      });
      setCalTitle("");
      await loadCalendar();
    } catch (calendarError) {
      setPlanError(errorMessage(calendarError, m.common.error));
    } finally {
      setCalBusy(false);
    }
  }

  async function markCalendarDone(id: string) {
    try {
      await apiFetch(`/school/calendar/${id}`, {
        method: "PATCH",
        body: { status: "done" },
      });
      await loadCalendar();
    } catch (markError) {
      setPlanError(errorMessage(markError, m.common.error));
    }
  }

  async function savePlanSettings() {
    const minutes = Math.min(480, Math.max(15, Number(dailyMinutes) || 45));
    setPlanBusy(true);
    try {
      await apiFetch("/school/plan/settings", { method: "PATCH", body: { dailyMinutes: minutes } });
      await buildPlan();
    } catch (settingsError) {
      setPlanError(errorMessage(settingsError, m.common.error));
      setPlanBusy(false);
    }
  }

  async function buildPlan() {
    setPlanBusy(true);
    setPlanError(null);
    try {
      const generated = await apiFetch<SchoolPlanResponse>("/school/plan?days=7", { method: "POST" });
      setPlan(generated);
    } catch (buildError) {
      setPlanError(errorMessage(buildError, m.common.error));
    } finally {
      setPlanBusy(false);
    }
  }

  async function completePlanItem(itemId: string) {
    try {
      await apiFetch(`/school/plan/items/${itemId}/complete`, { method: "POST", body: {} });
      setPlan((current) =>
        current
          ? {
              ...current,
              days: current.days.map((day) => ({
                ...day,
                items: day.items.map((item) =>
                  item.id === itemId ? { ...item, status: "done", completed_at: new Date().toISOString() } : item,
                ),
              })),
            }
          : current,
      );
    } catch (completeError) {
      setPlanError(errorMessage(completeError, m.common.error));
    }
  }

  function profileSaved(next: SchoolProfile) {
    setEditingProfile(false);
    setDashboard((current) => (current ? { ...current, profile: next } : current));
    void loadDashboard();
  }

  const profile = dashboard?.profile ?? null;
  const showProfileForm = profile && (!profile.completed || editingProfile);
  const periodLabel = (value: string | null | undefined) =>
    value === "primary" ? t.periodPrimary : value === "lower_secondary" ? t.periodLower : t.periodUpper;
  const branchLabel = (value: string | null | undefined) =>
    value === "theoretical"
      ? t.branchTheoretical
      : value === "technical_vocational"
        ? t.branchTechnical
        : value === "kar_danesh"
          ? t.branchKar
          : "—";
  const styleLabels: Record<string, string> = {
    simple: t.styleSimple,
    complete: t.styleComplete,
    concise: t.styleConcise,
    example: t.styleExample,
    socratic: t.styleSocratic,
  };
  const kindLabels = { exam: t.exam, deadline: t.deadline, homework: t.homework };

  return (
    <div className="page-container">
      <PageHeader icon="school" title={t.title} description={t.subtitle} />

      {actionError ? (
        <Alert tone="error" className="mb-4">
          {actionError}
        </Alert>
      ) : null}

      {loading && !dashboard ? (
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      ) : error ? (
        <Alert
          tone="error"
          action={
            <Button size="sm" variant="ghost" onClick={() => void loadDashboard()}>
              {m.common.retry}
            </Button>
          }
        >
          {error}
        </Alert>
      ) : dashboard && profile ? (
        <div className="space-y-5">
          {profile.completed && !editingProfile ? (
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <Badge tone="primary">{profile.province}</Badge>
                  <Badge>{profile.city}</Badge>
                  {profile.schoolName ? <Badge>{profile.schoolName}</Badge> : null}
                  <Badge>
                    {t.grade} {profile.gradeLevel && Number.isFinite(Number(profile.gradeLevel)) ? formatNumber(Number(profile.gradeLevel), locale) : profile.gradeLevel ?? "—"} ·{" "}
                    {periodLabel(profile.educationPeriod)}
                  </Badge>
                  {profile.studyBranch ? (
                    <Badge>
                      {branchLabel(profile.studyBranch)}
                      {profile.studyField ? ` / ${profile.studyField}` : ""}
                    </Badge>
                  ) : null}
                  <Badge tone="primary">{styleLabels[profile.teachingStyle] ?? profile.teachingStyle}</Badge>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setEditingProfile(true)}>
                  <Icon name="edit" size={15} />
                  {t.editProfile}
                </Button>
              </div>
            </Card>
          ) : null}

          {showProfileForm ? (
            <AcademicProfileForm
              profile={profile}
              onSaved={profileSaved}
              onCancel={profile.completed ? () => setEditingProfile(false) : undefined}
            />
          ) : null}

          {!profile.completed ? (
            <Alert tone="warning">{t.profileIncomplete}</Alert>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {[
                  { label: t.statsSelected, value: dashboard.stats.selectedBooks, tone: "text-link" },
                  { label: t.statsEvidence, value: dashboard.stats.evidenceCount, tone: "text-text" },
                  { label: t.statsSecure, value: dashboard.stats.secureLessons, tone: "text-success" },
                  { label: t.statsWeak, value: dashboard.stats.weakLessons, tone: "text-warning" },
                  { label: t.statsToday, value: `${formatNumber(dashboard.stats.todayDone, locale)}/${formatNumber(dashboard.stats.todayTasks, locale)}`, tone: "text-text" },
                ].map((item, index) => (
                  <Card key={item.label} className={cn("p-4", index === 4 && "col-span-2 sm:col-span-1")}>
                    <p className="text-xs text-text-muted">{item.label}</p>
                    <p className={cn("mt-2 text-2xl font-extrabold tabular-nums", item.tone)}>
                      {typeof item.value === "number" ? formatNumber(item.value, locale) : item.value}
                    </p>
                  </Card>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.4fr_1fr]">
                <Card>
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
                      <Icon name="compass" size={19} />
                    </span>
                    <div>
                      <CardTitle>{t.nextLesson}</CardTitle>
                      <CardDescription>{dashboard.limits.note}</CardDescription>
                    </div>
                  </div>
                  {dashboard.nextLesson ? (
                    <div className="mt-4 rounded-[14px] border border-primary/20 bg-primary-soft/40 p-4">
                      <p className="text-xs text-text-muted">{dashboard.nextLesson.bookTitle}</p>
                      <p className="mt-1 text-base font-extrabold text-text">{dashboard.nextLesson.title}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge tone={dashboard.nextLesson.masteryStatus === "weak" ? "warning" : "primary"}>
                          {statusLabel(dashboard.nextLesson.masteryStatus, t)}
                        </Badge>
                        <span className="text-xs text-text-muted">
                          {t.statsEvidence}: {formatNumber(dashboard.nextLesson.evidenceCount, locale)}
                        </span>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button loading={threadBusy} onClick={() => void startNextLessonThread()}>
                          <Icon name="chat" size={16} />
                          {t.startTutor}
                        </Button>
                        <Link
                          href={`/a/school/books/${dashboard.nextLesson.bookId}`}
                          className={buttonClasses({ variant: "ghost", size: "sm" })}
                        >
                          {t.openBook}
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 text-sm leading-7 text-text-muted">{t.noNextLesson}</p>
                  )}

                  <div className="mt-6 border-t border-border/70 pt-4">
                    <CardTitle as="h3" className="text-sm">
                      {t.recentThreads}
                    </CardTitle>
                    {dashboard.recentThreads.length === 0 ? (
                      <p className="mt-2 text-xs text-text-muted">{t.noThreads}</p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {dashboard.recentThreads.map((thread) => (
                          <li key={thread.id}>
                            <Link
                              href={`/a/school/chat/${thread.id}`}
                              className="flex items-center justify-between gap-3 rounded-[12px] border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs transition-colors hover:border-primary/35 hover:text-text"
                            >
                              <span className="min-w-0">
                                <span className="block truncate font-bold text-text">{thread.title}</span>
                                <span className="mt-0.5 block text-[11px] text-text-muted">
                                  {thread.bookTitle}
                                  {thread.lessonTitle ? ` · ${thread.lessonTitle}` : thread.chapterTitle ? ` · ${thread.chapterTitle}` : ""}
                                </span>
                              </span>
                              <Icon name="arrow" size={14} className="shrink-0 rtl:rotate-180" />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>

                <Card>
                  <CardTitle>{t.planTitle}</CardTitle>
                  <CardDescription>{t.planBody}</CardDescription>
                  {planError ? (
                    <Alert tone="error" className="mt-3">
                      {planError}
                    </Alert>
                  ) : null}
                  <div className="mt-4 flex flex-wrap items-end gap-2">
                    <label className="min-w-[120px] flex-1 basis-full text-xs font-semibold text-text-muted sm:basis-0">
                      {t.dailyMinutes}
                      <input
                        type="number"
                        min={15}
                        max={480}
                        value={dailyMinutes}
                        onChange={(event) => setDailyMinutes(event.target.value)}
                        className={cn(selectClass, "mt-1")}
                      />
                    </label>
                    <Button variant="secondary" size="sm" loading={planBusy} onClick={() => void savePlanSettings()}>
                      {t.saveSettings}
                    </Button>
                    <Button size="sm" loading={planBusy} onClick={() => void buildPlan()}>
                      {plan ? t.replan : t.buildPlan}
                    </Button>
                  </div>
                  {!plan ? (
                    <p className="mt-4 text-xs leading-6 text-text-muted">{t.noPlan}</p>
                  ) : (
                    <div className="mt-4 space-y-4">
                      <p className="text-[11px] text-text-muted">
                        {plan.run.algorithmVersion} · {plan.run.plannedMinutes}/{plan.run.capacityMinutes} {t.minutes}
                      </p>
                      {plan.days.map((day) => (
                        <div key={day.planDate}>
                          <p className="text-xs font-bold text-text">{formatDate(day.planDate, locale)}</p>
                          {day.items.length === 0 ? (
                            <p className="mt-1 text-[11px] text-text-muted">—</p>
                          ) : (
                            <ul className="mt-1.5 space-y-1.5">
                              {day.items.map((item) => (
                                <li
                                  key={item.id}
                                  className="flex items-start justify-between gap-2 rounded-[11px] border border-border bg-surface-2/40 px-3 py-2 text-xs"
                                >
                                  <span className="min-w-0">
                                    <span className={cn("block font-semibold", item.status === "done" ? "text-text-muted line-through" : "text-text")}>
                                      {item.title}
                                    </span>
                                    <span className="mt-0.5 block text-[10px] text-text-muted">
                                      {item.estimated_minutes} {t.minutes} · {item.reason_codes.join("، ")}
                                    </span>
                                  </span>
                                  {item.status !== "done" ? (
                                    <Button size="sm" variant="ghost" onClick={() => void completePlanItem(item.id)}>
                                      {t.markDone}
                                    </Button>
                                  ) : (
                                    <Badge tone="success">{t.markDone}</Badge>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                      {plan.run.unscheduledCount > 0 ? (
                        <Alert tone="warning">{`${t.unscheduled}: ${formatNumber(plan.run.unscheduledCount, locale)}`}</Alert>
                      ) : null}
                    </div>
                  )}

                  <div className="mt-6 border-t border-border/70 pt-4">
                    <CardTitle as="h3" className="text-sm">
                      {t.calendarTitle}
                    </CardTitle>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <select
                        aria-label={t.calendarKind}
                        value={calKind}
                        onChange={(event) => setCalKind(event.target.value as typeof calKind)}
                        className={selectClass}
                      >
                        <option value="homework">{t.homework}</option>
                        <option value="exam">{t.exam}</option>
                        <option value="deadline">{t.deadline}</option>
                      </select>
                      <Input
                        aria-label={t.calendarTitleLabel}
                        placeholder={t.calendarTitleLabel}
                        value={calTitle}
                        onChange={(event) => setCalTitle(event.target.value)}
                        className="!h-11"
                      />
                      <DateField
                        label={t.dueDate}
                        value={calDate}
                        onChange={setCalDate}
                        locale={locale}
                        allowFuture
                      />
                      <div className="flex gap-2 sm:col-span-2">
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <span className="text-xs font-semibold text-text-muted">{t.dueTime}</span>
                          <div className="flex gap-1.5">
                            <select
                              aria-label={t.dueTime}
                              value={calTime.split(":")[0]}
                              onChange={(event) => setCalTime(`${event.target.value}:${calTime.split(":")[1] ?? "00"}`)}
                              className={cn(selectClass, "min-w-0 flex-1 px-2")}
                            >
                              {Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0")).map((hour) => (
                                <option key={hour} value={hour}>
                                  {formatNumber(Number(hour), locale)}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label={t.timeMinute}
                              value={calTime.split(":")[1] ?? "00"}
                              onChange={(event) => setCalTime(`${calTime.split(":")[0] ?? "00"}:${event.target.value}`)}
                              className={cn(selectClass, "min-w-0 flex-1 px-2")}
                            >
                              {["00", "15", "30", "45"].map((minute) => (
                                <option key={minute} value={minute}>
                                  {formatNumber(Number(minute), locale)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <label className="flex w-24 shrink-0 flex-col gap-1.5">
                          <span className="text-xs font-semibold text-text-muted">{t.minutes}</span>
                          <Input
                            type="number"
                            min={5}
                            max={600}
                            aria-label={t.minutes}
                            value={calMinutes}
                            onChange={(event) => setCalMinutes(event.target.value)}
                            className="!h-11 min-w-0"
                          />
                        </label>
                      </div>
                    </div>
                    <Button className="mt-2" size="sm" loading={calBusy} onClick={() => void addCalendarItem()}>
                      <Icon name="plus" size={15} />
                      {t.addCalendar}
                    </Button>
                    {calendar.length === 0 ? (
                      <p className="mt-3 text-xs text-text-muted">{t.noCalendar}</p>
                    ) : (
                      <ul className="mt-3 space-y-1.5">
                        {calendar.slice(0, 8).map((item) => (
                          <li
                            key={item.id}
                            className="flex items-start justify-between gap-2 rounded-[11px] border border-border bg-surface-2/40 px-3 py-2 text-xs"
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-semibold text-text">{item.title}</span>
                              <span className="mt-0.5 block text-[10px] text-text-muted">
                                {kindLabels[item.kind]} · {formatDate(item.dueAt, locale)} · {item.estimatedMinutes} {t.minutes}
                              </span>
                            </span>
                            {item.status === "planned" && item.kind !== "exam" ? (
                              <Button size="sm" variant="ghost" onClick={() => void markCalendarDone(item.id)}>
                                {t.markDone}
                              </Button>
                            ) : (
                              <Badge tone={item.status === "done" ? "success" : "primary"}>
                                {item.status === "done" ? t.markDone : kindLabels[item.kind]}
                              </Badge>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>
              </div>
            </>
          )}

          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
                  <Icon name="book" size={19} />
                </span>
                <div>
                  <CardTitle>{t.libraryTitle}</CardTitle>
                  <CardDescription>{t.libraryBody}</CardDescription>
                </div>
              </div>
              <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
                <Input
                  aria-label={t.search}
                  placeholder={t.searchPlaceholder}
                  value={bookQuery}
                  onChange={(event) => setBookQuery(event.target.value)}
                  className="!h-11 w-full sm:!h-10 sm:w-56"
                />
                <select
                  aria-label={t.grade}
                  value={bookGrade}
                  onChange={(event) => setBookGrade(event.target.value)}
                  className={cn(selectClass, "!h-11 !w-auto sm:!h-10")}
                >
                  <option value="">{t.allGrades}</option>
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"].map((grade) => (
                    <option key={grade} value={grade}>
                      {grade}
                    </option>
                  ))}
                </select>
                <Button variant="secondary" size="sm" loading={booksLoading} onClick={() => void loadBooks()}>
                  <Icon name="search" size={15} />
                  {t.loadBooks}
                </Button>
              </div>
            </div>

            {booksLoading && books.length === 0 ? (
              <div className="mt-5">
                <SkeletonRows rows={3} />
              </div>
            ) : books.length === 0 ? (
              <EmptyState icon="book" className="mt-5" title={t.noBooks} description={t.noBooksBody} />
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {books.map((book) => (
                  <article
                    key={book.id}
                    className={cn(
                      "flex flex-col rounded-[15px] border p-4 transition-colors",
                      book.selected
                        ? "border-primary/35 bg-primary-soft/35"
                        : "border-border bg-surface-2/35",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-extrabold text-text">{book.title}</h3>
                        <p className="mt-0.5 text-xs text-text-muted">
                          {book.subject || "—"} · {t.grade} {book.gradeLevel} · {t.adminEdition} {book.edition}
                        </p>
                      </div>
                      <Badge tone={book.kind === "official" ? "primary" : "neutral"}>
                        {book.kind === "official" ? t.official : t.supplementary}
                      </Badge>
                    </div>
                    {book.description ? (
                      <p className="mt-2 line-clamp-2 text-xs leading-6 text-text-muted">{book.description}</p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                      <span>{book.chapterCount} {t.chapters}</span>
                      <span>·</span>
                      <span>{formatNumber(book.chunkCount, locale)} {t.adminChunks}</span>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Link
                        href={`/a/school/books/${book.id}`}
                        className={buttonClasses({ variant: "secondary", size: "sm" })}
                      >
                        {t.openBook}
                      </Link>
                      <Button
                        size="sm"
                        variant={book.selected ? "ghost" : "primary"}
                        loading={busyBook === book.id}
                        onClick={() => void toggleSelection(book)}
                      >
                        {book.selected ? t.removeBook : t.selectBook}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
