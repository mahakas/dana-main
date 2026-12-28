"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/api";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  CounselDispute,
  CounselProgram,
  CounselProfile,
  CounselRecommendation,
} from "@/lib/types";

function csv(value: string): string[] {
  return value
    .split(/[،,]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseIntOrNull(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

const QUALITY_TONE: Record<CounselRecommendation["dataQuality"], BadgeTone> = {
  verified: "success",
  demo: "warning",
  insufficient: "neutral",
};

export default function CounselPage() {
  const m = useMessages();
  const t = m.counsel;
  const a = m.counselAdmin;
  const locale = useLocale();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recommending, setRecommending] = useState(false);

  const [profile, setProfile] = useState<CounselProfile | null>(null);
  const [consent, setConsent] = useState(false);
  const [interests, setInterests] = useState("");
  const [preferredFields, setPreferredFields] = useState("");
  const [preferredCities, setPreferredCities] = useState("");
  const [rankEstimate, setRankEstimate] = useState("");
  const [examPercent, setExamPercent] = useState("");
  const [priorityField, setPriorityField] = useState("");
  const [priorityCity, setPriorityCity] = useState("");
  const [priorityCost, setPriorityCost] = useState("");
  const [province, setProvince] = useState("");

  const [programs, setPrograms] = useState<CounselProgram[]>([]);
  const [fieldFilter, setFieldFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [appliedField, setAppliedField] = useState("");
  const [appliedCity, setAppliedCity] = useState("");

  const [recommendation, setRecommendation] = useState<CounselRecommendation | null>(null);
  const [history, setHistory] = useState<CounselRecommendation[]>([]);
  const [disputes, setDisputes] = useState<CounselDispute[]>([]);

  const [disputeProgramId, setDisputeProgramId] = useState<string | null>(null);
  const [disputeKind, setDisputeKind] = useState<"data_error" | "source_issue" | "other">("data_error");
  const [disputeMessage, setDisputeMessage] = useState("");
  const [sendingDispute, setSendingDispute] = useState(false);

  const applyProfile = useCallback((next: CounselProfile) => {
    setProfile(next);
    setConsent(Boolean(next.consent));
    setInterests((next.interests ?? []).join("، "));
    setPreferredFields((next.preferredFields ?? []).join("، "));
    setPreferredCities((next.preferredCities ?? []).join("، "));
    setRankEstimate(next.selfReported?.rankEstimate != null ? String(next.selfReported.rankEstimate) : "");
    setExamPercent(next.selfReported?.examPercent != null ? String(next.selfReported.examPercent) : "");
    setPriorityField(next.priorities?.field != null ? String(next.priorities.field) : "");
    setPriorityCity(next.priorities?.city != null ? String(next.priorities.city) : "");
    setPriorityCost(next.priorities?.cost != null ? String(next.priorities.cost) : "");
    setProvince(next.constraints?.province ?? "");
  }, []);

  const loadPrograms = useCallback(
    async (field: string, city: string) => {
      const params = new URLSearchParams({ limit: "60" });
      if (field.trim()) params.set("field", field.trim());
      if (city.trim()) params.set("city", city.trim());
      const response = await apiFetch<{ items: CounselProgram[] }>(`/counsel/programs?${params.toString()}`);
      setPrograms(response.items);
    },
    [],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDisabled(false);
    try {
      const [profileRes, programsRes, recsRes, disputesRes] = await Promise.all([
        apiFetch<{ profile: CounselProfile }>("/counsel/profile"),
        apiFetch<{ items: CounselProgram[] }>("/counsel/programs?limit=60"),
        apiFetch<{ items: CounselRecommendation[] }>("/counsel/recommendations"),
        apiFetch<{ items: CounselDispute[] }>("/counsel/disputes"),
      ]);
      applyProfile(profileRes.profile);
      setPrograms(programsRes.items);
      setHistory(recsRes.items);
      setDisputes(disputesRes.items);
      const first = recsRes.items[0];
      if (first) setRecommendation(first);
    } catch (loadError) {
      const message = errorMessage(loadError, t.errorLoad);
      setError(message);
      if (message.includes("غیرفعال") || message.includes("disabled")) setDisabled(true);
    } finally {
      setLoading(false);
    }
  }, [applyProfile, t.errorLoad]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const kindLabel = useMemo(
    () => ({
      data_error: t.kindDataError,
      source_issue: t.kindOutdated,
      other: t.kindOther,
    }),
    [t.kindDataError, t.kindOutdated, t.kindOther],
  );

  async function saveProfile(): Promise<void> {
    if (!consent) {
      toast(t.consentRequired, "error");
      return;
    }
    setSaving(true);
    try {
      const selfReported: Record<string, number> = {};
      const rank = parseIntOrNull(rankEstimate);
      const percent = parseIntOrNull(examPercent);
      if (rank != null) selfReported.rankEstimate = Math.max(1, Math.round(rank));
      if (percent != null) selfReported.examPercent = Math.max(0, Math.min(100, percent));
      const priorities: Record<string, number> = {};
      const pf = parseIntOrNull(priorityField);
      const pc = parseIntOrNull(priorityCity);
      const pco = parseIntOrNull(priorityCost);
      if (pf != null) priorities.field = Math.max(1, Math.min(5, Math.round(pf)));
      if (pc != null) priorities.city = Math.max(1, Math.min(5, Math.round(pc)));
      if (pco != null) priorities.cost = Math.max(1, Math.min(5, Math.round(pco)));
      const constraints: Record<string, unknown> = {};
      if (province.trim()) constraints.province = province.trim();
      const response = await apiFetch<{ profile: CounselProfile }>("/counsel/profile", {
        method: "PUT",
        body: {
          consent: true,
          interests: csv(interests),
          preferredFields: csv(preferredFields),
          preferredCities: csv(preferredCities),
          selfReported,
          priorities,
          constraints,
        },
      });
      applyProfile(response.profile);
      toast(t.saved, "success");
    } catch (saveError) {
      toast(errorMessage(saveError, t.errorSave), "error");
    } finally {
      setSaving(false);
    }
  }

  async function deleteProfile(): Promise<void> {
    if (!window.confirm(t.consentHint)) return;
    setSaving(true);
    try {
      const response = await apiFetch<{ profile: CounselProfile }>("/counsel/profile", { method: "DELETE" });
      applyProfile(response.profile);
      setRecommendation(null);
      toast(t.deleted, "success");
    } catch (deleteError) {
      toast(errorMessage(deleteError, t.errorSave), "error");
    } finally {
      setSaving(false);
    }
  }

  async function getRecommendations(): Promise<void> {
    if (!profile?.consent) {
      toast(t.consentRequired, "error");
      return;
    }
    setRecommending(true);
    try {
      const response = await apiFetch<{ recommendation: CounselRecommendation }>("/counsel/recommendations", {
        method: "POST",
        body: {},
      });
      setRecommendation(response.recommendation);
      setHistory((prev) => [response.recommendation, ...prev].slice(0, 20));
      toast(t.created, "success");
    } catch (recError) {
      toast(errorMessage(recError, t.errorRecommend), "error");
    } finally {
      setRecommending(false);
    }
  }

  async function submitDispute(): Promise<void> {
    if (!disputeProgramId) return;
    if (disputeMessage.trim().length < 10) {
      toast(t.disputeMessage, "error");
      return;
    }
    setSendingDispute(true);
    try {
      await apiFetch("/counsel/disputes", {
        method: "POST",
        body: { programId: disputeProgramId, kind: disputeKind, message: disputeMessage.trim() },
      });
      const disputesRes = await apiFetch<{ items: CounselDispute[] }>("/counsel/disputes");
      setDisputes(disputesRes.items);
      setDisputeMessage("");
      setDisputeProgramId(null);
      toast(t.disputeSent, "success");
    } catch (disputeError) {
      toast(errorMessage(disputeError, t.errorSave), "error");
    } finally {
      setSendingDispute(false);
    }
  }

  function applyFilters(): void {
    setAppliedField(fieldFilter);
    setAppliedCity(cityFilter);
    void loadPrograms(fieldFilter, cityFilter).catch((filterError: unknown) => {
      setError(errorMessage(filterError, t.errorLoad));
    });
  }

  function resetFilters(): void {
    setFieldFilter("");
    setCityFilter("");
    setAppliedField("");
    setAppliedCity("");
    void loadPrograms("", "").catch((filterError: unknown) => {
      setError(errorMessage(filterError, t.errorLoad));
    });
  }

  const uncertaintyText =
    recommendation && typeof recommendation.uncertainty?.text === "string"
      ? (recommendation.uncertainty.text as string)
      : null;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader icon="compass" title={t.title} description={t.subtitle} />

      {error ? (
        <Alert tone={disabled ? "warning" : "error"} className="mb-4">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      ) : disabled ? null : (
        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle>{t.profileTitle}</CardTitle>
            <CardDescription>{t.consentHint}</CardDescription>
            <label className="mt-4 flex items-start gap-2.5 rounded-[13px] border border-border bg-surface-2/30 p-3.5 text-sm leading-6">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>{t.consentLabel}</span>
            </label>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Input
                label={t.interests}
                value={interests}
                onChange={(event) => setInterests(event.target.value)}
              />
              <Input
                label={t.preferredFields}
                value={preferredFields}
                onChange={(event) => setPreferredFields(event.target.value)}
              />
              <Input
                label={t.preferredCities}
                value={preferredCities}
                onChange={(event) => setPreferredCities(event.target.value)}
              />
            </div>

            <div className="mt-4">
              <p className="mb-2 text-sm font-semibold text-text">{t.selfReported}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={t.rankEstimate}
                  inputMode="numeric"
                  value={rankEstimate}
                  onChange={(event) => setRankEstimate(event.target.value)}
                />
                <Input
                  label={t.examPercent}
                  inputMode="decimal"
                  value={examPercent}
                  onChange={(event) => setExamPercent(event.target.value)}
                />
              </div>
            </div>

            <div className="mt-4">
              <p className="mb-2 text-sm font-semibold text-text">{t.priorities}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Input
                  label={t.priorityField}
                  inputMode="numeric"
                  value={priorityField}
                  onChange={(event) => setPriorityField(event.target.value)}
                />
                <Input
                  label={t.priorityCity}
                  inputMode="numeric"
                  value={priorityCity}
                  onChange={(event) => setPriorityCity(event.target.value)}
                />
                <Input
                  label={t.priorityCost}
                  inputMode="numeric"
                  value={priorityCost}
                  onChange={(event) => setPriorityCost(event.target.value)}
                />
              </div>
            </div>

            <div className="mt-4">
              <p className="mb-2 text-sm font-semibold text-text">{t.constraints}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={t.province}
                  value={province}
                  onChange={(event) => setProvince(event.target.value)}
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <Button loading={saving} onClick={() => void saveProfile()}>
                <Icon name="check" size={15} />
                {saving ? t.saving : t.save}
              </Button>
              <Button
                variant="ghost"
                loading={recommending}
                disabled={!consent}
                onClick={() => void getRecommendations()}
              >
                <Icon name="spark" size={15} />
                {recommending ? t.recommending : t.getRecommendations}
              </Button>
              <Button variant="ghost" onClick={() => void deleteProfile()}>
                <Icon name="trash" size={15} />
                {t.deleteProfile}
              </Button>
            </div>
          </Card>

          {recommendation ? (
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle>{t.recommendationsTitle}</CardTitle>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge tone={QUALITY_TONE[recommendation.dataQuality]}>
                      {recommendation.label === "VERIFIED_SOURCE"
                        ? t.labelVerified
                        : recommendation.label === "DEMO_PROVISIONAL"
                          ? t.labelDemoProvisional
                          : t.labelInsufficient}
                    </Badge>
                    {recommendation.provisional ? <Badge tone="warning">{t.labelDemoProvisional}</Badge> : null}
                    <span className="text-xs text-text-muted">
                      {formatDate(recommendation.createdAt, locale)}
                    </span>
                  </div>
                </div>
              </div>

              {recommendation.provisional ? (
                <Alert tone="warning" className="mt-4">
                  {t.provisionalNote}
                </Alert>
              ) : null}
              <p className="mt-3 text-xs leading-6 text-text-muted">{t.disclaimer}</p>
              {uncertaintyText ? (
                <div className="mt-3 rounded-[13px] border border-border bg-surface-2/30 p-3.5">
                  <p className="text-xs font-bold text-text">{t.uncertainty}</p>
                  <p className="mt-1 text-xs leading-6 text-text-muted">{uncertaintyText}</p>
                </div>
              ) : null}

              {recommendation.options.length === 0 ? (
                <EmptyState icon="compass" title={t.noOptions} className="mt-4" />
              ) : (
                <div className="mt-4 flex flex-col gap-3">
                  {recommendation.options.map((option) => (
                    <div
                      key={option.programId}
                      className="rounded-[14px] border border-border bg-surface-2/30 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-extrabold text-text">{option.titleFa}</p>
                          <p className="mt-0.5 text-xs text-text-muted">
                            {option.university} — {option.city}
                            {option.city && option.province ? ` (${option.province})` : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={option.source.label === "OFFICIAL" ? "success" : "warning"}>
                            {option.source.label === "OFFICIAL" ? a.labelOfficial : option.source.label === "DEMO" ? a.labelDemo : option.source.label}
                          </Badge>
                          <Badge tone="primary">
                            {t.score}: {formatNumber(option.score, locale)}
                          </Badge>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-2 text-xs leading-6 text-text sm:grid-cols-2">
                        <p>
                          <span className="font-bold">{a.studyField}:</span> {option.studyField || a.none}
                        </p>
                        <p>
                          <span className="font-bold">{a.degreeLevel}:</span> {option.degreeLevel}
                        </p>
                        <p>
                          <span className="font-bold">{a.capacity}:</span>{" "}
                          {option.capacity != null ? formatNumber(option.capacity, locale) : a.none}
                        </p>
                        <p>
                          <span className="font-bold">
                            {a.cutoffRankMin}–{a.cutoffRankMax}:
                          </span>{" "}
                          {option.cutoffRankMin != null || option.cutoffRankMax != null
                            ? `${option.cutoffRankMin != null ? formatNumber(option.cutoffRankMin, locale) : "?"} – ${
                                option.cutoffRankMax != null ? formatNumber(option.cutoffRankMax, locale) : "?"
                              }`
                            : a.none}
                        </p>
                        <p>
                          <span className="font-bold">{t.sourceLabel}:</span> {option.source.title} ({option.source.code})
                        </p>
                        <p>
                          <span className="font-bold">{t.validUntil}:</span>{" "}
                          {option.validUntil ? formatDate(option.validUntil, locale) : a.none}
                        </p>
                      </div>

                      {option.provisional ? (
                        <p className="mt-3 rounded-[11px] border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-6 text-text">
                          {t.provisionalNote}
                        </p>
                      ) : null}

                      <div className="mt-3 grid gap-3 text-xs leading-6 sm:grid-cols-2">
                        <div>
                          <p className="font-bold text-text">{t.reasons}</p>
                          <ul className="mt-1 list-disc space-y-1 ps-5 text-text-muted">
                            {option.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-bold text-text">{t.strengths}</p>
                          <ul className="mt-1 list-disc space-y-1 ps-5 text-text-muted">
                            {option.strengths.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-bold text-text">{t.weaknesses}</p>
                          <ul className="mt-1 list-disc space-y-1 ps-5 text-text-muted">
                            {option.weaknesses.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-bold text-text">{t.tradeoffs}</p>
                          <ul className="mt-1 list-disc space-y-1 ps-5 text-text-muted">
                            {option.tradeoffs.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="mt-3 text-xs leading-6 text-text-muted">
                        <span className="font-bold text-text">{t.uncertainty}:</span> {option.uncertainty}
                      </div>

                      <div className="mt-3">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setDisputeProgramId(disputeProgramId === option.programId ? null : option.programId);
                            setDisputeMessage("");
                          }}
                        >
                          <Icon name="flag" size={14} />
                          {t.disputeButton}
                        </Button>
                      </div>

                      {disputeProgramId === option.programId ? (
                        <div className="mt-3 rounded-[13px] border border-border bg-surface p-3.5">
                          <p className="text-xs font-bold text-text">{t.disputeTitle}</p>
                          <label className="mt-2 flex flex-col gap-1.5 text-xs font-semibold text-text">
                            {a.kind}
                            <select
                              className="h-10 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
                              value={disputeKind}
                              onChange={(event) =>
                                setDisputeKind(event.target.value as "data_error" | "source_issue" | "other")
                              }
                            >
                              <option value="data_error">{kindLabel.data_error}</option>
                              <option value="source_issue">{kindLabel.source_issue}</option>
                              <option value="other">{kindLabel.other}</option>
                            </select>
                          </label>
                          <div className="mt-2">
                            <Textarea
                              label={t.disputeMessage}
                              rows={2}
                              value={disputeMessage}
                              onChange={(event) => setDisputeMessage(event.target.value)}
                            />
                          </div>
                          <div className="mt-2 flex gap-2">
                            <Button size="sm" loading={sendingDispute} onClick={() => void submitDispute()}>
                              {t.disputeSubmit}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setDisputeProgramId(null)}>
                              {a.none === "—" ? "×" : a.none}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>{t.catalogTitle}</CardTitle>
                <CardDescription>{t.disclaimer}</CardDescription>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Input
                label={t.searchField}
                value={fieldFilter}
                onChange={(event) => setFieldFilter(event.target.value)}
              />
              <Input
                label={t.searchCity}
                value={cityFilter}
                onChange={(event) => setCityFilter(event.target.value)}
              />
              <div className="flex gap-2">
                <Button onClick={applyFilters}>
                  <Icon name="search" size={15} />
                  {t.filter}
                </Button>
                <Button variant="ghost" onClick={resetFilters}>
                  {t.resetFilters}
                </Button>
              </div>
            </div>
            {appliedField || appliedCity ? (
              <p className="mt-2 text-xs text-text-muted">
                {t.searchField}: {appliedField || a.none} — {t.searchCity}: {appliedCity || a.none}
              </p>
            ) : null}

            {programs.length === 0 ? (
              <EmptyState icon="compass" title={t.catalogEmpty} className="mt-4" />
            ) : (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {programs.map((program) => {
                  const label = program.source?.label ?? "DEMO";
                  return (
                    <div
                      key={program.id}
                      className="rounded-[14px] border border-border bg-surface-2/30 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-extrabold text-text">{program.titleFa}</p>
                          <p className="mt-0.5 text-xs text-text-muted">
                            {program.university} — {program.city || a.none}
                          </p>
                        </div>
                        <Badge tone={label === "OFFICIAL" ? "success" : "warning"}>
                          {label === "OFFICIAL" ? a.labelOfficial : label === "DEMO" ? a.labelDemo : label}
                        </Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs leading-6 text-text-muted">
                        <p>
                          <span className="font-bold text-text">{a.studyField}:</span>{" "}
                          {program.studyField || a.none}
                        </p>
                        <p>
                          <span className="font-bold text-text">{a.degreeLevel}:</span>{" "}
                          {program.degreeLevel}
                        </p>
                        <p>
                          <span className="font-bold text-text">{a.capacity}:</span>{" "}
                          {program.capacity != null ? formatNumber(program.capacity, locale) : a.none}
                        </p>
                        <p>
                          <span className="font-bold text-text">{t.sourceLabel}:</span>{" "}
                          {program.source?.code ?? a.none}
                        </p>
                        <p>
                          <span className="font-bold text-text">{t.validUntil}:</span>{" "}
                          {program.source?.effectiveTo
                            ? formatDate(program.source.effectiveTo, locale)
                            : a.none}
                        </p>
                        <p>
                          <span className="font-bold text-text">v</span> {program.version}
                        </p>
                      </div>
                      {program.provisional || program.source?.sourceKind !== "official" ? (
                        <p className="mt-3 rounded-[11px] border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] leading-6 text-text">
                          {t.provisionalNote}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardTitle>{t.historyTitle}</CardTitle>
              {history.length === 0 ? (
                <EmptyState icon="clock" title={t.historyEmpty} className="mt-4" />
              ) : (
                <div className="mt-4 flex flex-col gap-2">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRecommendation(item)}
                      className={`flex w-full items-center justify-between gap-2 rounded-[12px] border px-3.5 py-2.5 text-start text-xs transition-colors ${
                        recommendation?.id === item.id
                          ? "border-primary/40 bg-primary-soft"
                          : "border-border bg-surface-2/30 hover:border-border-strong"
                      }`}
                    >
                      <span>
                        <span className="block font-bold text-text">
                          {item.label === "VERIFIED_SOURCE"
                            ? t.labelVerified
                            : item.label === "DEMO_PROVISIONAL"
                              ? t.labelDemoProvisional
                              : t.labelInsufficient}
                        </span>
                        <span className="text-text-muted">{formatDate(item.createdAt, locale)}</span>
                      </span>
                      <Badge tone={QUALITY_TONE[item.dataQuality]}>
                        {formatNumber(item.options.length, locale)}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardTitle>{t.disputesTitle}</CardTitle>
              {disputes.length === 0 ? (
                <EmptyState icon="flag" title={t.disputesEmpty} className="mt-4" />
              ) : (
                <div className="mt-4 flex flex-col gap-2">
                  {disputes.map((dispute) => (
                    <div
                      key={dispute.id}
                      className="rounded-[12px] border border-border bg-surface-2/30 p-3.5 text-xs leading-6"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-text-muted">
                        <Badge
                          tone={
                            dispute.status === "open"
                              ? "warning"
                              : dispute.status === "resolved"
                                ? "success"
                                : "neutral"
                          }
                        >
                          {dispute.status === "open"
                            ? a.statusOpen
                            : dispute.status === "resolved"
                              ? a.statusResolved
                              : a.statusRejected}
                        </Badge>
                        <span>{kindLabel[dispute.kind as keyof typeof kindLabel] ?? dispute.kind}</span>
                        <span>{formatDate(dispute.createdAt, locale)}</span>
                      </div>
                      <p className="mt-1.5 text-text">{dispute.message}</p>
                      {dispute.resolution ? (
                        <p className="mt-1 text-text-muted">
                          {a.resolution}: {dispute.resolution}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
