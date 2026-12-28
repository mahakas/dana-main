"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { apiFetch, apiFetchBlob } from "@/lib/api";
import { errorMessage, formatDateTime, formatNumber, initialOf, normalizeDigits } from "@/lib/format";
import { planDisplayName } from "@/lib/plan";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  LinkedParent,
  ParentalControls,
  ParentChild,
  ParentChildDetail,
  ParentTeacherMeta,
} from "@/lib/types";

/**
 * داشبورد والد (فاز ۷، سند ۰۱ §۳٫۱۰ و سند ۰۲ §۶٫۷).
 *
 * والد فقط فرزندان لینک‌شده را می‌بیند (دسترسی رابطه‌محور سمت سرور) و محتوای
 * پیام‌های فرزند هرگز نمایش داده نمی‌شود. دانش‌آموز در همین صفحه کد لینک
 * یک‌بارمصرف می‌سازد و والدهای لینک‌شده‌اش را می‌بیند و لغو می‌کند.
 */

async function downloadReport(path: string, filename: string): Promise<void> {
  const blob = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ParentPage() {
  const m = useMessages();
  const locale = useLocale();
  const [meta, setMeta] = useState<ParentTeacherMeta | null>(null);
  const [children, setChildren] = useState<ParentChild[]>([]);
  const [parents, setParents] = useState<LinkedParent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [linking, setLinking] = useState(false);
  const [myCode, setMyCode] = useState<{ code: string; expiresAt: string | null } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [selected, setSelected] = useState<ParentChildDetail | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [confirmParentRevokeId, setConfirmParentRevokeId] = useState<string | null>(null);
  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [consentEmail, setConsentEmail] = useState("");
  const [controls, setControls] = useState<ParentalControls | null>(null);
  const [topicsInput, setTopicsInput] = useState("");
  const [crisisAlerts, setCrisisAlerts] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [metaResult, childrenResult, parentsResult] = await Promise.all([
        apiFetch<ParentTeacherMeta>("/meta/parent-teacher").catch(() => null),
        apiFetch<{ items: ParentChild[] }>("/family/children"),
        apiFetch<{ items: LinkedParent[] }>("/family/parents"),
      ]);
      setMeta(metaResult);
      setChildren(childrenResult.items);
      setParents(parentsResult.items);
    } catch (loadError) {
      setError(errorMessage(loadError, m.parentDash.loadError));
    } finally {
      setLoading(false);
    }
  }, [m.parentDash.loadError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleRedeem(event: FormEvent) {
    event.preventDefault();
    setLinking(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch("/family/link-codes/redeem", {
        method: "POST",
        body: { phone: normalizeDigits(phone), code: normalizeDigits(code) },
      });
      setCode("");
      setPhone("");
      setSuccess(m.parentDash.linked);
      await loadAll();
    } catch (linkError) {
      setError(errorMessage(linkError, m.parentDash.linkError));
    } finally {
      setLinking(false);
    }
  }

  async function handleGenerateCode() {
    setGenerating(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await apiFetch<{ code: string; expiresAt: string | null }>("/family/link-codes", {
        method: "POST",
        body: {},
      });
      setMyCode(created);
    } catch (genError) {
      setError(errorMessage(genError, m.parentDash.linkError));
    } finally {
      setGenerating(false);
    }
  }

  async function openDetail(childId: string) {
    setDetailId(childId);
    setError(null);
    try {
      const detail = await apiFetch<ParentChildDetail>(`/family/children/${childId}`);
      setSelected(detail);
      const nextControls = await apiFetch<ParentalControls>(`/family/children/${childId}/controls`).catch(
        () => null,
      );
      setControls(nextControls);
      setTopicsInput(nextControls?.blockedTopics.join("، ") ?? "");
      setCrisisAlerts(nextControls?.crisisAlertsEnabled ?? true);
    } catch (detailError) {
      setError(errorMessage(detailError, m.parentDash.detailLoadError));
    } finally {
      setDetailId(null);
    }
  }

  async function revokeChild(childId: string) {
    setBusyId(childId);
    setError(null);
    try {
      await apiFetch(`/family/children/${childId}`, { method: "DELETE" });
      setConfirmRevokeId(null);
      if (selected?.child.id === childId) setSelected(null);
      setSuccess(m.parentDash.revoked);
      await loadAll();
    } catch (revokeError) {
      setError(errorMessage(revokeError, m.parentDash.linkError));
    } finally {
      setBusyId(null);
    }
  }

  async function revokeParent(parentId: string) {
    setBusyId(parentId);
    setError(null);
    try {
      await apiFetch(`/family/parents/${parentId}`, { method: "DELETE" });
      setConfirmParentRevokeId(null);
      setSuccess(m.parentDash.revoked);
      await loadAll();
    } catch (revokeError) {
      setError(errorMessage(revokeError, m.parentDash.linkError));
    } finally {
      setBusyId(null);
    }
  }

  async function grantConsent(childId: string) {
    setBusyId(childId);
    setError(null);
    try {
      const consentResult = await apiFetch<{ emailSent?: boolean }>(`/family/children/${childId}/consent`, {
        method: "POST",
        body: { ...(consentEmail.trim() ? { parentEmail: consentEmail.trim() } : {}) },
      });
      setSuccess(consentResult.emailSent ? m.parentDash.consentDoneEmailSent : m.parentDash.consentDoneEmailNotSent);
      await loadAll();
      await openDetail(childId);
    } catch (consentError) {
      setError(errorMessage(consentError, m.parentDash.linkError));
    } finally {
      setBusyId(null);
    }
  }

  async function transferSubscription(childId: string) {
    setBusyId(childId);
    setError(null);
    try {
      await apiFetch(`/family/children/${childId}/transfer-subscription`, { method: "POST", body: {} });
      setConfirmTransferId(null);
      setSuccess(m.parentDash.transferDone);
      await loadAll();
      await openDetail(childId);
    } catch (transferError) {
      setError(errorMessage(transferError, m.parentDash.transferError));
    } finally {
      setBusyId(null);
    }
  }

  async function saveControls(childId: string) {
    setBusyId(`${childId}:controls`);
    setError(null);
    setSuccess(null);
    try {
      const blockedTopics = topicsInput
        .split(/[،,\n]/)
        .map((topic) => topic.trim())
        .filter((topic) => topic.length > 0);
      const result = await apiFetch<ParentalControls>(`/family/children/${childId}/controls`, {
        method: "PATCH",
        body: { blockedTopics, crisisAlertsEnabled: crisisAlerts },
      });
      setControls(result);
      setTopicsInput(result.blockedTopics.join("، "));
      setCrisisAlerts(result.crisisAlertsEnabled);
      setSuccess(m.parentDash.controlsSaved);
    } catch (controlsError) {
      setError(errorMessage(controlsError, m.parentDash.controlsError));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleWeeklyDigest(childId: string, enabled: boolean) {
    setBusyId(`${childId}:digest`);
    setError(null);
    setSuccess(null);
    try {
      const result = await apiFetch<{ weeklyDigestEnabled: boolean }>(`/family/children/${childId}/notifications`, {
        method: "PATCH",
        body: { weeklyDigest: enabled },
      });
      setSuccess(result.weeklyDigestEnabled ? m.parentDash.weeklyDigestEnabledSuccess : m.parentDash.weeklyDigestDisabledSuccess);
      await loadAll();
      await openDetail(childId);
    } catch (digestError) {
      setError(errorMessage(digestError, m.parentDash.weeklyDigestUpdateError));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownload(childId: string, format: "pdf" | "docx") {
    setBusyId(`${childId}:${format}`);
    setError(null);
    try {
      await downloadReport(
        `/family/children/${childId}/report?format=${format}`,
        format === "pdf" ? "child-report.pdf" : "child-report.docx",
      );
    } catch (downloadError) {
      setError(errorMessage(downloadError, m.parentDash.detailLoadError));
    } finally {
      setBusyId(null);
    }
  }

  const masteryLabel = (mastery: string): string =>
    mastery === "mastered"
      ? m.examPrep.masteryMastered
      : mastery === "learning"
        ? m.examPrep.masteryLearning
        : m.examPrep.masteryNew;

  const parentDisabled = meta !== null && !meta.parentEnabled;

  return (
    <div className="page-container">
      <PageHeader icon="users" title={m.parentDash.title} description={m.parentDash.subtitle} />

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="parent-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="error">{error}</Alert>
          </motion.div>
        ) : null}
        {success ? (
          <motion.div
            key="parent-success"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="success">{success}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <div className="space-y-5">
      {parentDisabled ? (
        <Card>
          <CardTitle>{m.parentDash.disabledTitle}</CardTitle>
          <CardDescription>{m.parentDash.disabledBody}</CardDescription>
        </Card>
      ) : null}

      {selected ? (
        <Reveal y={12}>
        <Card className="relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>
              {selected.child.name ?? ""} · {selected.child.grade ?? ""}
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              {m.parentDash.backButton}
            </Button>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-2.5 text-sm md:grid-cols-4 [&>div]:rounded-[14px] [&>div]:border [&>div]:border-border [&>div]:bg-surface-2/45 [&>div]:p-3.5">
            <div>
              <dt className="text-xs text-text-muted">{m.parentDash.streakLabel}</dt>
              <dd className="mt-1 font-bold">
                <Icon name="flame" size={15} className="inline text-streak" /> {formatNumber(selected.streakDays, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">{m.parentDash.xpLabel}</dt>
              <dd className="mt-1 font-bold">{formatNumber(selected.xp, locale)}</dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">{m.parentDash.topicsLabel}</dt>
              <dd className="mt-1 font-bold">
                {formatNumber(selected.progress.masteredCount, locale)} {m.parentDash.masteredLabel} /{" "}
                {formatNumber(selected.progress.totalTopics, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">{m.parentDash.studyWeekLabel}</dt>
              <dd className="mt-1 font-bold">
                {formatNumber(selected.totalStudyMinutesLast7Days ?? 0, locale)} {m.gamification.studyMinutesUnit}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">{m.parentDash.planLabel}</dt>
              <dd className="mt-1">
                <Badge tone="primary">{planDisplayName(selected.progress.plan, { planFree: m.parentDash.planFree, planPlus: m.shell.planPlus, planPro: m.shell.planPro })}</Badge>
              </dd>
            </div>
          </dl>

          {selected.consent.needsConsent ? (
            <div className="mt-5 rounded-[14px] border border-accent/30 bg-gold-soft/60 p-4">
              <p className="text-sm font-bold text-text">{m.parentDash.consentNeeded}</p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <Input
                  label={m.parentDash.consentEmailLabel}
                  type="email"
                  dir="ltr"
                  value={consentEmail}
                  onChange={(event) => setConsentEmail(event.target.value)}
                  maxLength={200}
                />
                <Button
                  size="sm"
                  loading={busyId === selected.child.id}
                  onClick={() => void grantConsent(selected.child.id)}
                >
                  {m.parentDash.consentButton}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={busyId === `${selected.child.id}:pdf`}
              onClick={() => void handleDownload(selected.child.id, "pdf")}
            >
              {m.parentDash.exportPdf}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={busyId === `${selected.child.id}:docx`}
              onClick={() => void handleDownload(selected.child.id, "docx")}
            >
              {m.parentDash.exportDocx}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={busyId === `${selected.child.id}:digest`}
              disabled={meta?.weeklyDigestEnabled === false}
              onClick={() => void toggleWeeklyDigest(selected.child.id, !selected.weeklyDigestEnabled)}
            >
              {selected.weeklyDigestEnabled ? m.parentDash.weeklyDigestDisable : m.parentDash.weeklyDigestEnable}
            </Button>
            {meta?.subscriptionTransferEnabled !== false ? (
              confirmTransferId === selected.child.id ? (
                <>
                  <span className="self-center text-sm font-bold text-text">{m.parentDash.transferConfirm}</span>
                  <Button variant="danger" size="sm" loading={busyId === selected.child.id} onClick={() => void transferSubscription(selected.child.id)}>
                    {m.common.confirm}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmTransferId(null)}>
                    {m.common.cancel}
                  </Button>
                </>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setConfirmTransferId(selected.child.id)}>
                  {m.parentDash.transferButton}
                </Button>
              )
            ) : null}
          </div>
          {meta?.weeklyDigestEnabled === false ? (
            <p className="mt-3 text-xs text-text-muted">{m.parentDash.weeklyDigestOffByAdmin}</p>
          ) : null}

          <div className="mt-5 rounded-[14px] border border-border bg-surface-2/40 p-4">
            <p className="text-sm font-extrabold text-text">{m.parentDash.controlsTitle}</p>
            <p className="mt-1 text-xs text-text-muted">{m.parentDash.controlsHint}</p>
            <div className="mt-3">
              <Input
                label={m.parentDash.controlsTopicsLabel}
                value={topicsInput}
                onChange={(event) => setTopicsInput(event.target.value)}
                placeholder={m.parentDash.controlsTopicsPlaceholder}
                maxLength={800}
              />
            </div>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={crisisAlerts}
                onChange={(event) => setCrisisAlerts(event.target.checked)}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                {m.parentDash.controlsCrisisLabel}
                <span className="mt-0.5 block text-xs text-text-muted">{m.parentDash.controlsCrisisHint}</span>
              </span>
            </label>
            <Button
              className="mt-3"
              size="sm"
              loading={busyId === `${selected.child.id}:controls`}
              onClick={() => void saveControls(selected.child.id)}
            >
              {m.parentDash.controlsSave}
            </Button>
            {controls?.updatedAt ? (
              <p className="mt-2 text-xs text-text-muted">
                {m.parentDash.controlsUpdatedAt}: {formatDateTime(controls.updatedAt, locale)}
              </p>
            ) : null}
          </div>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.parentDash.topicsTitle}</h3>
          {selected.topics.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">{m.parentDash.noTopics}</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm">
              {selected.topics.map((topic, index) => (
                <li key={`${topic.title}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-surface-2/55 px-3 py-2">
                  <span>
                    {topic.title} <span className="text-text-muted">({topic.prepTitle})</span>
                  </span>
                  <span>
                    {formatNumber(topic.masteryScore, locale)}٪ · {masteryLabel(topic.mastery)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.parentDash.recentQuizzesTitle}</h3>
          {selected.recentQuizzes.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">{m.parentDash.noQuizzes}</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm">
              {selected.recentQuizzes.map((quiz, index) => (
                <li key={`${quiz.title}-${index}`} className="flex items-center justify-between gap-2 rounded-[12px] bg-surface-2/55 px-3 py-2">
                  <span>{quiz.title}</span>
                  <span>{quiz.score === null ? "—" : `${formatNumber(quiz.score, locale)}٪`}</span>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.parentDash.activityTitle}</h3>
          <div className="mt-3 flex h-24 items-end gap-2" role="img" aria-label={m.parentDash.activityTitle}>
            {selected.activityLast7Days.map((day) => {
              const max = Math.max(1, ...selected.activityLast7Days.map((entry) => entry.events));
              const height = Math.max(8, Math.round((day.events / max) * 100));
              return (
                <div key={day.day} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[11px] font-bold text-text">{formatNumber(day.events, locale)}</span>
                  <div className="w-full rounded-t bg-primary" style={{ height: `${height}%` }} />
                  <span className="text-[10px] text-text-muted">{day.day.slice(5)}</span>
                </div>
              );
            })}
          </div>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.parentDash.studyTitle}</h3>
          <ul className="mt-2 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            {(selected.studyTimeLast7Days ?? []).map((day) => (
              <li key={day.day} className="flex items-center justify-between rounded-[12px] bg-surface-2/55 px-3 py-2">
                <span className="text-text-muted">{day.day}</span>
                <span className="font-bold text-text">
                  {formatNumber(day.minutes, locale)} {m.gamification.studyMinutesUnit}
                </span>
              </li>
            ))}
          </ul>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.parentDash.lastDigestTitle}</h3>
          {selected.lastDigest ? (
            <div className="mt-2 rounded-[13px] border border-border bg-surface-2/45 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-text">{selected.lastDigest.title}</p>
                <span className="text-xs text-text-muted">{formatDateTime(selected.lastDigest.createdAt, locale)}</span>
              </div>
              {selected.lastDigest.body ? (
                <p className="mt-2 whitespace-pre-line text-sm leading-7 text-text">{selected.lastDigest.body}</p>
              ) : null}
            </div>
          ) : (
            <p className="mt-2 text-sm text-text-muted">{m.parentDash.noDigest}</p>
          )}

          <p className="mt-4 text-sm text-text-muted">
            {m.parentDash.usageTitle}: {formatNumber(selected.usageLast30Days.events, locale)} {m.parentDash.eventsLabel}
          </p>
        </Card>
        </Reveal>
      ) : (
        <>
          <Reveal y={12}>
          <Card>
            <CardTitle>{m.parentDash.childrenTitle}</CardTitle>
            {loading ? (
              <p role="status" className="mt-3 text-sm text-text-muted">
                {m.common.loading}
              </p>
            ) : children.length === 0 ? (
              <CardDescription>{m.parentDash.noChildren}</CardDescription>
            ) : (
              <ul className="mt-4 space-y-3">
                {children.map((child) => (
                  <li key={child.linkId} className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-surface-2/35 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-extrabold text-primary">
                        {initialOf(child.child.name, locale === "en" ? "S" : "د")}
                      </span>
                      <div>
                        <p className="text-sm font-bold text-text">
                          {child.child.name ?? ""} {child.child.grade ? `· ${child.child.grade}` : ""}
                        </p>
                        <p className="text-xs text-text-muted">
                          <Icon name="flame" size={12} className="inline text-streak" /> {formatNumber(child.streakDays, locale)}{" "}
                          {m.parentDash.streakLabel} · {formatNumber(child.xp, locale)} {m.parentDash.xpLabel} ·{" "}
                          {formatNumber(child.progress.masteredCount, locale)}/{formatNumber(child.progress.totalTopics, locale)}{" "}
                          {m.parentDash.topicsLabel} · {formatNumber(child.studyMinutesLast7Days ?? 0, locale)}{" "}
                          {m.gamification.studyMinutesUnit}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {child.consent.needsConsent ? <Badge tone="warning">{m.parentDash.consentNeeded}</Badge> : null}
                      <Button variant="secondary" size="sm" loading={detailId === child.child.id} onClick={() => void openDetail(child.child.id)}>
                        {m.parentDash.viewButton}
                      </Button>
                      {confirmRevokeId === child.child.id ? (
                        <>
                          <span className="text-xs font-bold text-text">{m.parentDash.revokeConfirm}</span>
                          <Button variant="danger" size="sm" loading={busyId === child.child.id} onClick={() => void revokeChild(child.child.id)}>
                            {m.common.confirm}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirmRevokeId(null)}>
                            {m.common.cancel}
                          </Button>
                        </>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => setConfirmRevokeId(child.child.id)}>
                          {m.parentDash.revokeButton}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          </Reveal>

          {!parentDisabled ? (
            <Reveal y={12} delay={0.04}>
            <Card>
              <CardTitle>{m.parentDash.addChildTitle}</CardTitle>
              <CardDescription>{m.parentDash.addChildHint}</CardDescription>
              <form onSubmit={handleRedeem} className="mt-4 flex flex-wrap items-end gap-3" noValidate>
                <Input
                  label={m.parentDash.phoneLabel}
                  inputMode="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  maxLength={11}
                  required
                />
                <Input
                  label={m.parentDash.codeLabel}
                  inputMode="numeric"
                  dir="ltr"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  maxLength={6}
                  required
                />
                <Button type="submit" loading={linking}>
                  {m.parentDash.addButton}
                </Button>
              </form>
            </Card>
            </Reveal>
          ) : null}

          <Reveal y={12} delay={0.08}>
          <Card>
            <CardTitle>{m.parentDash.myCodeTitle}</CardTitle>
            <CardDescription>{m.parentDash.myCodeHint}</CardDescription>
            {myCode ? (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <span className="text-xs text-text-muted">{m.parentDash.codeLabelOnce}</span>
                <span dir="ltr" className="rounded-md bg-primary-soft px-4 py-2 text-xl font-extrabold tracking-[0.3em] text-primary">
                  {myCode.code}
                </span>
                <span className="text-xs text-text-muted">
                  {m.parentDash.expiresLabel}: {formatDateTime(myCode.expiresAt, locale)}
                </span>
              </div>
            ) : (
              <div className="mt-4">
                <Button variant="secondary" loading={generating} disabled={parentDisabled} onClick={() => void handleGenerateCode()}>
                  {m.parentDash.generateCodeButton}
                </Button>
              </div>
            )}
            <h3 className="mt-6 text-sm font-extrabold text-text">{m.parentDash.parentsTitle}</h3>
            {parents.length === 0 ? (
              <p className="mt-2 text-sm text-text-muted">{m.parentDash.noParents}</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {parents.map((entry) => (
                  <li key={entry.linkId} className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-surface-2/55 px-3 py-2 text-sm">
                    <span className="font-bold text-text">{entry.parent.name ?? ""}</span>
                    {confirmParentRevokeId === entry.parent.id ? (
                      <span className="flex items-center gap-2">
                        <Button variant="danger" size="sm" loading={busyId === entry.parent.id} onClick={() => void revokeParent(entry.parent.id)}>
                          {m.common.confirm}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmParentRevokeId(null)}>
                          {m.common.cancel}
                        </Button>
                      </span>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => setConfirmParentRevokeId(entry.parent.id)}>
                        {m.parentDash.revokeButton}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          </Reveal>
        </>
      )}
      </div>
    </div>
  );
}
