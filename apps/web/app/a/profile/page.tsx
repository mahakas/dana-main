"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { AvatarArt, UserAvatar, type AvatarChoice } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { DateField } from "@/components/ui/DateField";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { apiFetch } from "@/lib/api";
import {
  DEFAULT_A11Y_SETTINGS,
  loadA11ySettings,
  saveA11ySettings,
  type A11ySettings,
} from "@/lib/a11y";
import { deleteAccount, logoutAll } from "@/lib/auth";
import { badgeLabel } from "@/lib/badges";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber, normalizeBirthYear } from "@/lib/format";
import { isoToJalali } from "@/lib/jalali";
import { planDisplayName } from "@/lib/plan";
import { useLocale, useMessages } from "@/lib/locale-context";
import { saveUser } from "@/lib/session";
import { useHydrated } from "@/lib/use-hydrated";
import type { ConsentItem, DailyChallenge, GamificationStatus, ParentTeacherMeta, User } from "@/lib/types";

export default function ProfilePage() {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const hydrated = useHydrated();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("");
  const [email, setEmail] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [avatar, setAvatar] = useState<AvatarChoice | null>(null);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarSaved, setAvatarSaved] = useState(false);
  const [dailyChallenge, setDailyChallenge] = useState<DailyChallenge | null>(null);
  const [dailyEnabled, setDailyEnabled] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [answeringDaily, setAnsweringDaily] = useState(false);
  const [gamification, setGamification] = useState<GamificationStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [understoodDelete, setUnderstoodDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [consents, setConsents] = useState<ConsentItem[] | null>(null);
  const [consentsError, setConsentsError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [a11y, setA11y] = useState<A11ySettings>(DEFAULT_A11Y_SETTINGS);

  useEffect(() => {
    if (hydrated) setA11y(loadA11ySettings());
  }, [hydrated]);

  function toggleA11y(key: keyof A11ySettings) {
    const next = { ...a11y, [key]: !a11y[key] };
    setA11y(next);
    saveA11ySettings(next);
  }

  useEffect(() => {
    let cancelled = false;
    apiFetch<User>("/me")
      .then((fresh) => {
        if (cancelled) return;
        setUser(fresh);
        saveUser(fresh);
        setName(fresh.name ?? "");
        setGrade(fresh.grade ?? "");
        setEmail(fresh.email ?? "");
        setBirthYear(fresh.birthYear ? String(fresh.birthYear) : "");
        setBirthDate(fresh.birthDate ?? "");
        setParentEmail(fresh.parentEmail ?? "");
        setAvatar(fresh.avatar ?? null);
      })
      .catch((loadFailure: unknown) => {
        if (!cancelled) setLoadError(errorMessage(loadFailure, m.profile.loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // رضایت‌نامه‌های ثبت‌شده برای بخش حریم خصوصی؛ خطا فقط همان کارت را خالی می‌گذارد.
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ items: ConsentItem[] }>("/me/consents")
      .then((result) => {
        if (!cancelled) setConsents(result.items);
      })
      .catch((consentFailure: unknown) => {
        if (!cancelled) setConsentsError(errorMessage(consentFailure, m.profile.consentsError));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // کارت گیمیفیکیشن (فاز ۷): فقط وقتی تنظیم ادمین روشن است نشان داده می‌شود.
  useEffect(() => {
    let cancelled = false;
    apiFetch<ParentTeacherMeta>("/meta/parent-teacher")
      .then(async (meta) => {
        if (cancelled || !meta.gamificationEnabled) return;
        const status = await apiFetch<GamificationStatus>("/gamification/streak");
        if (cancelled) return;
        setGamification(status);
        if (meta.dailyChallengeEnabled) {
          setDailyEnabled(true);
          try {
            const daily = await apiFetch<{ enabled: boolean; challenge: DailyChallenge | null }>(
              "/gamification/daily-challenge/today",
            );
            if (!cancelled) setDailyChallenge(daily.challenge);
          } catch {
            if (!cancelled) setDailyError(m.gamification.dailyLoadError);
          }
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleDailyAnswer(choice: number) {
    setAnsweringDaily(true);
    setDailyError(null);
    try {
      const answered = await apiFetch<DailyChallenge>("/gamification/daily-challenge/answer", {
        method: "POST",
        body: { choice },
      });
      setDailyChallenge(answered);
      const status = await apiFetch<GamificationStatus>("/gamification/streak").catch(() => null);
      if (status) setGamification(status);
    } catch (answerError) {
      setDailyError(errorMessage(answerError, m.gamification.dailyAnswerError));
    } finally {
      setAnsweringDaily(false);
    }
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    const payload: {
      name?: string;
      grade?: string;
      email?: string;
      birthYear?: number;
      birthDate?: string;
      parentEmail?: string;
    } = {};
    if (name.trim()) payload.name = name.trim();
    if (grade.trim()) payload.grade = grade.trim();
    if (email.trim()) payload.email = email.trim();
    if (birthDate.trim()) {
      payload.birthDate = birthDate.trim();
    } else if (birthYear.trim()) {
      const year = normalizeBirthYear(birthYear);
      if (year !== null) payload.birthYear = year;
    }
    if (parentEmail.trim()) payload.parentEmail = parentEmail.trim();
    try {
      const fresh = await apiFetch<User>("/me", { method: "PATCH", body: payload });
      setUser(fresh);
      saveUser(fresh);
      setSaved(true);
    } catch (saveFailure) {
      setSaveError(errorMessage(saveFailure, m.profile.saveError));
    } finally {
      setSaving(false);
    }
  }

  // آواتار جدا از فرم ذخیره می‌شود تا انتخاب کاربر فوری بماند.
  async function handleAvatar(choice: AvatarChoice | null) {
    if (savingAvatar || choice === avatar) return;
    setSavingAvatar(true);
    setAvatarError(null);
    setAvatarSaved(false);
    try {
      const fresh = await apiFetch<User>("/me", { method: "PATCH", body: { avatar: choice } });
      setUser(fresh);
      saveUser(fresh);
      setAvatar(fresh.avatar ?? null);
      setAvatarSaved(true);
    } catch (avatarFailure) {
      setAvatarError(errorMessage(avatarFailure, m.profile.avatarError));
    } finally {
      setSavingAvatar(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    setExportError(null);
    try {
      const data = await apiFetch<Record<string, unknown>>("/me/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `dana-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportFailure) {
      setExportError(errorMessage(exportFailure, m.profile.exportError));
    } finally {
      setExporting(false);
    }
  }

  async function handleLogoutAll() {
    await logoutAll();
    router.replace("/login");
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAccount();
      router.replace("/login");
    } catch (deleteFailure) {
      setDeleteError(errorMessage(deleteFailure, m.profile.deleteError));
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6 md:px-6">
        <p role="status" className="text-sm text-text-muted">
          {m.common.loading}
        </p>
      </div>
    );
  }

  const roleLabel =
    user?.role === "parent"
      ? m.profile.roleParent
      : user?.role === "teacher"
        ? m.profile.roleTeacher
        : user?.role === "admin"
          ? m.profile.roleAdmin
          : m.profile.roleStudent;

  return (
    <div className="page-container">
      <div className="mx-auto max-w-3xl">
        <PageHeader icon="user" title={m.profile.title} description={m.profile.subtitle} />

        <AnimatePresence initial={false}>
          {loadError ? (
            <motion.div
              key="profile-load-error"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mb-4"
            >
              <Alert tone="error">{loadError}</Alert>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="space-y-5">
          <Reveal y={10}>
            <Card className="relative overflow-hidden">
              <div
                aria-hidden
                className="pointer-events-none absolute -end-16 -top-20 h-44 w-44 rounded-full bg-primary/12 blur-3xl"
              />
              <div className="relative mb-4 flex items-center gap-3.5">
                <UserAvatar
                  avatar={avatar}
                  name={user?.name}
                  fallback={locale === "en" ? "U" : "د"}
                  size={48}
                  rounded="rounded-[15px]"
                  className="bg-gradient-to-br from-primary via-iris to-aqua text-base text-white shadow-glow"
                />
                <div className="min-w-0">
                  <p className="truncate text-base font-extrabold text-text">{user?.name || "—"}</p>
                  <p className="mt-0.5 text-xs text-text-muted">{roleLabel}</p>
                </div>
              </div>
              <dl className="relative grid grid-cols-2 gap-2.5 text-sm [&>div]:rounded-[14px] [&>div]:border [&>div]:border-border [&>div]:bg-surface-2/45 [&>div]:p-3.5">
                <div>
                  <dt className="text-xs text-text-muted">{m.profile.phoneLabel}</dt>
                  <dd className="mt-1 font-bold text-text">
                    <span dir="ltr">{user?.phone ?? "—"}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-text-muted">{m.profile.planLabel}</dt>
                  <dd className="mt-1">
                    <Badge tone="primary">{planDisplayName(user?.plan, m.shell)}</Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-text-muted">{m.profile.roleLabel}</dt>
                  <dd className="mt-1 font-bold text-text">{roleLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-text-muted">{m.profile.memberSince}</dt>
                  <dd className="mt-1 font-bold text-text">
                    {user ? formatDate(user.createdAt, locale) : "—"}
                  </dd>
                </div>
              </dl>
            </Card>
          </Reveal>

          <Reveal y={10} delay={0.03}>
            <Card>
              <CardTitle className="flex items-center gap-2">
                <Icon name="user" size={17} className="text-link" />
                {m.profile.avatarTitle}
              </CardTitle>
              <CardDescription>{m.profile.avatarBody}</CardDescription>
              <div className="mt-4 flex flex-wrap items-start gap-3">
                {(["female", "male"] as const).map((choice) => {
                  const selected = avatar === choice;
                  return (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => void handleAvatar(choice)}
                      aria-pressed={selected}
                      disabled={savingAvatar}
                      className={cn(
                        "group flex w-[104px] flex-col items-center gap-2 rounded-[18px] border p-3 transition-all",
                        selected
                          ? "border-primary/50 bg-primary-soft/60 shadow-card"
                          : "border-border bg-surface-2/45 hover:border-primary/35 hover:bg-primary-soft/30",
                        savingAvatar && "opacity-70",
                      )}
                    >
                      <span
                        className={cn(
                          "h-16 w-16 overflow-hidden rounded-full ring-2 ring-offset-2 ring-offset-surface transition-all",
                          selected ? "ring-primary" : "ring-transparent group-hover:ring-primary/25",
                        )}
                      >
                        <AvatarArt choice={choice} />
                      </span>
                      <span className="text-xs font-bold text-text">
                        {choice === "female" ? m.profile.avatarFemale : m.profile.avatarMale}
                      </span>
                      {selected ? (
                        <span className="flex items-center gap-1 text-[10px] font-bold text-link">
                          <Icon name="check" size={12} />
                          {m.profile.avatarSelected}
                        </span>
                      ) : (
                        <span className="text-[10px] text-text-muted">{m.profile.avatarPick}</span>
                      )}
                    </button>
                  );
                })}
                {avatar ? (
                  <button
                    type="button"
                    onClick={() => void handleAvatar(null)}
                    disabled={savingAvatar}
                    className="ms-auto self-center text-xs font-bold text-text-muted underline-offset-4 transition-colors hover:text-danger hover:underline"
                  >
                    {m.profile.avatarClear}
                  </button>
                ) : null}
              </div>
              {avatarError ? (
                <Alert tone="error" className="mt-3">
                  {avatarError}
                </Alert>
              ) : null}
              {avatarSaved ? (
                <Alert tone="success" className="mt-3">
                  {m.profile.avatarSaved}
                </Alert>
              ) : null}
            </Card>
          </Reveal>

          {gamification ? (
            <Reveal y={10} delay={0.03}>
              <Card>
                <CardTitle className="flex items-center gap-2">
                  <Icon name="flame" size={18} className="text-streak" />
                  {m.gamification.title}
                </CardTitle>
                <div className="mt-4 grid grid-cols-3 gap-2.5 text-center [&>div]:rounded-[14px] [&>div]:border [&>div]:border-border [&>div]:bg-surface-2/45 [&>div]:p-3.5">
                  <div>
                    <p className="text-2xl font-extrabold text-text tabular-nums">
                      <Icon name="flame" size={20} className="inline text-streak" /> {formatNumber(gamification.streakDays, locale)}
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      {m.gamification.streakLabel} ({formatNumber(gamification.streakDays, locale)})
                    </p>
                  </div>
                  <div>
                    <p className="text-2xl font-extrabold text-text tabular-nums">{formatNumber(gamification.longestStreak, locale)}</p>
                    <p className="mt-1 text-xs text-text-muted">{m.gamification.longestLabel}</p>
                  </div>
                  <div>
                    <p className="text-2xl font-extrabold text-text tabular-nums">{formatNumber(gamification.xp, locale)}</p>
                    <p className="mt-1 text-xs text-text-muted">{m.gamification.xpLabel}</p>
                  </div>
                </div>
                <h3 className="mt-5 flex items-center gap-2 text-sm font-extrabold text-text">
                  <Icon name="award" size={16} className="text-accent" />
                  {m.gamification.badgesTitle}
                </h3>
                {gamification.earnedBadges.length === 0 ? (
                  <p className="mt-2 text-sm text-text-muted">{m.gamification.noBadges}</p>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {gamification.earnedBadges.map((badge) => (
                      <Badge key={badge.code} tone="primary">
                        {badgeLabel(
                          m.gamification as unknown as Record<string, unknown>,
                          badge.code,
                          badge.titleFa,
                        )}
                      </Badge>
                    ))}
                  </div>
                )}
              </Card>
            </Reveal>
          ) : null}

          {dailyEnabled ? (
            <Reveal y={10} delay={0.04}>
              <Card>
                <CardTitle className="flex items-center gap-2">
                  <Icon name="target" size={17} className="text-link" />
                  {m.gamification.dailyTitle}
                </CardTitle>
                <CardDescription>{m.gamification.dailyBody}</CardDescription>
                {dailyError ? (
                  <div className="mt-3">
                    <Alert tone="error">{dailyError}</Alert>
                  </div>
                ) : null}
                {dailyChallenge ? (
                  <div className="mt-4">
                    <p className="text-base font-bold leading-8 text-text">{dailyChallenge.prompt}</p>
                    <div className="mt-3 space-y-2">
                      {dailyChallenge.choices.map((choice, index) => {
                        const completed = dailyChallenge.status === "completed";
                        const isCorrectChoice = completed && dailyChallenge.correctIndex === index;
                        const isChosen = completed && dailyChallenge.chosenIndex === index;
                        return (
                          <Button
                            key={`${dailyChallenge.id}-${index}`}
                            variant={isCorrectChoice ? "primary" : isChosen ? "danger" : "secondary"}
                            className="w-full justify-start text-start"
                            loading={answeringDaily}
                            disabled={completed || answeringDaily}
                            onClick={() => void handleDailyAnswer(index)}
                          >
                            {choice}
                          </Button>
                        );
                      })}
                    </div>
                    {dailyChallenge.status === "completed" ? (
                      <div className="mt-4 space-y-2">
                        <Alert tone={dailyChallenge.correct ? "success" : "info"}>
                          {dailyChallenge.correct ? m.gamification.dailyCorrect : m.gamification.dailyWrong}{" "}
                          {m.gamification.dailyXpAwarded} {formatNumber(dailyChallenge.xpAwarded ?? 0, locale)} XP
                        </Alert>
                        {dailyChallenge.explanation ? (
                          <p className="text-sm text-text-muted">{dailyChallenge.explanation}</p>
                        ) : null}
                        <p className="text-sm text-text-muted">{m.gamification.dailyDone}</p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            </Reveal>
          ) : null}

          <Reveal y={10} delay={0.05}>
            <Card>
              <CardTitle className="mb-4 flex items-center gap-2">
                <Icon name="edit" size={17} className="text-link" />
                {m.profile.formTitle}
              </CardTitle>
              <form onSubmit={handleSave} className="space-y-4" noValidate>
                <Input
                  label={m.profile.nameLabel}
                  placeholder={m.profile.namePlaceholder}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={80}
                />
                <Input
                  label={m.profile.gradeLabel}
                  placeholder={m.profile.gradePlaceholder}
                  value={grade}
                  onChange={(event) => setGrade(event.target.value)}
                  maxLength={40}
                />
                <Input
                  label={m.profile.emailLabel}
                  hint={m.profile.emailHint}
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={200}
                />
                <Input
                  label={m.profile.birthYearLabel}
                  hint={m.profile.birthYearHint}
                  placeholder={m.profile.birthYearPlaceholder}
                  inputMode="numeric"
                  dir="ltr"
                  value={birthYear}
                  onChange={(event) => setBirthYear(event.target.value)}
                  maxLength={4}
                />
                <DateField
                  label={m.profile.birthDateLabel}
                  hint={m.profile.birthDateHint}
                  locale={locale}
                  value={birthDate}
                  onChange={(iso) => {
                    setBirthDate(iso);
                    if (!iso) return;
                    const jalali = isoToJalali(iso);
                    if (jalali) {
                      setBirthYear(String(locale === "fa" ? jalali.jy : Number(iso.slice(0, 4))));
                    }
                  }}
                />
                <Input
                  label={m.profile.parentEmailLabel}
                  hint={m.profile.parentEmailHint}
                  type="email"
                  dir="ltr"
                  value={parentEmail}
                  onChange={(event) => setParentEmail(event.target.value)}
                  maxLength={200}
                />
                {saveError ? <Alert tone="error">{saveError}</Alert> : null}
                {saved ? <Alert tone="success">{m.profile.saved}</Alert> : null}
                <Button type="submit" loading={saving} disabled={!hydrated} icon={<Icon name="check" size={16} />}>
                  {m.profile.save}
                </Button>
              </form>
            </Card>
          </Reveal>

          <Reveal y={10} delay={0.055}>
            <Card>
              <CardTitle className="flex items-center gap-2">
                <Icon name="settings" size={17} className="text-iris" />
                {m.profile.a11yTitle}
              </CardTitle>
              <CardDescription>{m.profile.a11yBody}</CardDescription>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ["reduceMotion", m.profile.a11yReduceMotion, m.profile.a11yReduceMotionHint],
                    ["highContrast", m.profile.a11yHighContrast, m.profile.a11yHighContrastHint],
                    [
                      "comfortableReading",
                      m.profile.a11yComfortableReading,
                      m.profile.a11yComfortableReadingHint,
                    ],
                    ["focusMode", m.profile.a11yFocusMode, m.profile.a11yFocusModeHint],
                  ] as Array<[keyof A11ySettings, string, string]>
                ).map(([key, label, hint]) => {
                  const active = a11y[key];
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        disabled={!hydrated}
                        onClick={() => toggleA11y(key)}
                        className={cn(
                          "flex w-full items-start justify-between gap-3 rounded-[14px] border p-3 text-start transition-colors disabled:opacity-60",
                          active
                            ? "border-primary/35 bg-primary-soft/60"
                            : "border-border hover:bg-surface-2",
                        )}
                      >
                        <span className="min-w-0">
                          <span className="block text-xs font-extrabold text-text">{label}</span>
                          <span className="mt-0.5 block text-[11px] leading-5 text-text-muted">{hint}</span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors",
                            active
                              ? "justify-end border-primary bg-primary"
                              : "justify-start border-border-strong bg-surface-2",
                          )}
                        >
                          <span className="h-3.5 w-3.5 rounded-full bg-white shadow-sm" />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-[11px] leading-5 text-text-muted">{m.profile.a11yLocalNote}</p>
            </Card>
          </Reveal>

          <Reveal y={10} delay={0.06}>
            <Card>
              <CardTitle className="flex items-center gap-2">
                <Icon name="lock" size={17} className="text-aqua" />
                {m.profile.privacyTitle}
              </CardTitle>
              <CardDescription>{m.profile.privacyBody}</CardDescription>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  loading={exporting}
                  icon={<Icon name="download" size={16} />}
                  onClick={() => void handleExport()}
                >
                  {m.profile.exportData}
                </Button>
                {exportError ? <span className="text-xs text-danger">{exportError}</span> : null}
              </div>

              <h3 className="mt-5 text-sm font-extrabold text-text">{m.profile.consentsTitle}</h3>
              {consentsError ? (
                <p className="mt-2 text-xs text-text-muted">{consentsError}</p>
              ) : consents === null ? (
                <p className="mt-2 text-xs text-text-muted">{m.common.loading}</p>
              ) : consents.length === 0 ? (
                <p className="mt-2 text-xs text-text-muted">{m.profile.consentsEmpty}</p>
              ) : (
                <ul className="mt-2 divide-y divide-border/60">
                  {consents.map((item) => (
                    <li
                      key={`${item.document}-${item.version}-${item.acceptedAt}`}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <span className="font-semibold text-text">
                        {m.profile.consentDocs[item.document] ?? item.document}{" "}
                        <span className="text-text-muted">v{item.version}</span>
                      </span>
                      <span className="text-text-muted">{formatDate(item.acceptedAt, locale)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </Reveal>

          <Reveal y={10} delay={0.06}>
            <Card>
              <CardTitle className="flex items-center gap-2">
                <Icon name="shield" size={17} className="text-iris" />
                {m.profile.sessionsTitle}
              </CardTitle>
              <CardDescription>{m.profile.sessionsBody}</CardDescription>
              {confirmLogoutAll ? (
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[13px] border border-danger/25 bg-danger/5 p-3">
                  <span className="text-sm font-bold text-text">{m.profile.logoutAllConfirm}</span>
                  <Button variant="danger" size="sm" onClick={handleLogoutAll}>
                    {m.common.confirm}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmLogoutAll(false)}>
                    {m.common.cancel}
                  </Button>
                </div>
              ) : (
                <Button
                  variant="secondary"
                  className="mt-4"
                  icon={<Icon name="shield" size={16} />}
                  onClick={() => setConfirmLogoutAll(true)}
                >
                  {m.profile.logoutAll}
                </Button>
              )}
            </Card>
          </Reveal>

          <Reveal y={10} delay={0.07}>
            <Card className="relative overflow-hidden border-danger/35">
              <div
                aria-hidden
                className="pointer-events-none absolute -end-16 -bottom-20 h-44 w-44 rounded-full bg-danger/10 blur-3xl"
              />
              <div className="relative">
                <CardTitle className="flex items-center gap-2 text-danger">
                  <Icon name="alert" size={17} />
                  {m.profile.deleteTitle}
                </CardTitle>
                <CardDescription>{m.profile.deleteBody}</CardDescription>
                <label className="mt-4 flex items-start gap-2.5 rounded-[13px] border border-danger/20 bg-danger/5 p-3 text-sm text-text">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 shrink-0 accent-danger"
                    checked={understoodDelete}
                    onChange={(event) => setUnderstoodDelete(event.target.checked)}
                  />
                  {m.profile.deleteUnderstand}
                </label>
                {deleteError ? (
                  <Alert tone="error" className="mt-4">
                    {deleteError}
                  </Alert>
                ) : null}
                <Button
                  variant="danger"
                  className="mt-4"
                  icon={<Icon name="trash" size={16} />}
                  disabled={!understoodDelete}
                  loading={deleting}
                  onClick={handleDelete}
                >
                  {m.profile.deleteAction}
                </Button>
              </div>
            </Card>
          </Reveal>
        </div>
      </div>
    </div>
  );
}
