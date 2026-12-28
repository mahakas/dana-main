"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { DateField } from "@/components/ui/DateField";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Table, Td, Th } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  CounselAdminStats,
  CounselDispute,
  CounselProgram,
  CounselSource,
} from "@/lib/types";

const SOURCE_TONE: Record<string, BadgeTone> = {
  draft: "neutral",
  approved: "success",
  retired: "warning",
};
const PROGRAM_TONE: Record<string, BadgeTone> = {
  draft: "neutral",
  published: "success",
  retired: "warning",
};

function csv(value: string): string[] {
  return value
    .split(/[،,]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function CounselPanel() {
  const m = useMessages();
  const t = m.counselAdmin;
  const locale = useLocale();
  const { toast } = useToast();

  const [stats, setStats] = useState<CounselAdminStats | null>(null);
  const [sources, setSources] = useState<CounselSource[]>([]);
  const [programs, setPrograms] = useState<CounselProgram[]>([]);
  const [disputes, setDisputes] = useState<CounselDispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resolutionDraft, setResolutionDraft] = useState<Record<string, string>>({});

  const [sourceForm, setSourceForm] = useState({
    code: "",
    title: "",
    publisher: "",
    sourceUrl: "",
    sourceKind: "official" as "official" | "demo",
    effectiveFrom: new Date().toISOString().slice(0, 10),
    effectiveTo: "",
  });
  const [programForm, setProgramForm] = useState({
    sourceId: "",
    slug: "",
    titleFa: "",
    titleEn: "",
    degreeLevel: "bachelor",
    studyField: "",
    university: "",
    city: "",
    province: "",
    capacity: "",
    cutoffRankMin: "",
    cutoffRankMax: "",
    prerequisites: "",
    notes: "",
  });
  const [creating, setCreating] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, sourcesRes, programsRes, disputesRes] = await Promise.all([
        apiFetch<CounselAdminStats>("/admin/counsel/stats"),
        apiFetch<{ items: CounselSource[] }>("/admin/counsel/sources"),
        apiFetch<{ items: CounselProgram[] }>("/admin/counsel/programs"),
        apiFetch<{ items: CounselDispute[] }>("/admin/counsel/disputes"),
      ]);
      setStats(statsRes);
      setSources(sourcesRes.items);
      setPrograms(programsRes.items);
      setDisputes(disputesRes.items);
      setProgramForm((prev) => (prev.sourceId ? prev : { ...prev, sourceId: sourcesRes.items[0]?.id ?? "" }));
    } catch (loadError) {
      setError(errorMessage(loadError, t.errorLoad));
    } finally {
      setLoading(false);
    }
  }, [t.errorLoad]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function needReason(): string | null {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      toast(t.reasonHint, "error");
      return null;
    }
    return trimmed;
  }

  async function act(path: string, confirmText: string, body?: unknown, auditReason?: string): Promise<void> {
    const trimmed = auditReason ?? needReason();
    if (!trimmed) return;
    if (!window.confirm(confirmText)) return;
    setBusyId(path);
    try {
      await apiFetch(path, {
        method: "POST",
        headers: { "x-admin-reason": encodeHeaderValue(trimmed) },
        body: body ?? {},
      });
      toast(t.actionDone, "success");
      await loadAll();
    } catch (actionError) {
      toast(errorMessage(actionError, t.actionFailed), "error");
    } finally {
      setBusyId(null);
    }
  }

  async function createSource(): Promise<void> {
    const trimmed = needReason();
    if (!trimmed) return;
    setCreating(true);
    try {
      await apiFetch("/admin/counsel/sources", {
        method: "POST",
        headers: { "x-admin-reason": encodeHeaderValue(trimmed) },
        body: {
          code: sourceForm.code.trim(),
          title: sourceForm.title.trim(),
          publisher: sourceForm.publisher.trim(),
          sourceUrl: sourceForm.sourceUrl.trim(),
          sourceKind: sourceForm.sourceKind,
          effectiveFrom: sourceForm.effectiveFrom,
          effectiveTo: sourceForm.effectiveTo.trim() || null,
        },
      });
      toast(t.sourceCreated, "success");
      setSourceForm((prev) => ({ ...prev, code: "", title: "", publisher: "", sourceUrl: "", effectiveTo: "" }));
      await loadAll();
    } catch (createError) {
      toast(errorMessage(createError, t.actionFailed), "error");
    } finally {
      setCreating(false);
    }
  }

  async function createProgram(): Promise<void> {
    const trimmed = needReason();
    if (!trimmed) return;
    setCreating(true);
    try {
      await apiFetch("/admin/counsel/programs", {
        method: "POST",
        headers: { "x-admin-reason": encodeHeaderValue(trimmed) },
        body: {
          sourceId: programForm.sourceId,
          slug: programForm.slug.trim(),
          titleFa: programForm.titleFa.trim(),
          titleEn: programForm.titleEn.trim(),
          degreeLevel: programForm.degreeLevel,
          studyField: programForm.studyField.trim(),
          university: programForm.university.trim(),
          city: programForm.city.trim(),
          province: programForm.province.trim(),
          capacity: programForm.capacity.trim() ? Number(programForm.capacity) : null,
          cutoffRankMin: programForm.cutoffRankMin.trim() ? Number(programForm.cutoffRankMin) : null,
          cutoffRankMax: programForm.cutoffRankMax.trim() ? Number(programForm.cutoffRankMax) : null,
          prerequisites: csv(programForm.prerequisites),
          notes: programForm.notes.trim(),
        },
      });
      toast(t.programCreated, "success");
      setProgramForm((prev) => ({
        ...prev,
        slug: "",
        titleFa: "",
        titleEn: "",
        studyField: "",
        university: "",
        city: "",
        province: "",
        capacity: "",
        cutoffRankMin: "",
        cutoffRankMax: "",
        prerequisites: "",
        notes: "",
      }));
      await loadAll();
    } catch (createError) {
      toast(errorMessage(createError, t.actionFailed), "error");
    } finally {
      setCreating(false);
    }
  }

  const tiles: Array<{ label: string; value: number }> = stats
    ? [
        { label: t.tilesSources, value: stats.sources },
        { label: t.tilesOfficial, value: stats.approvedSources },
        { label: t.tilesDemo, value: stats.demoSources },
        { label: t.tilesPrograms, value: stats.programs },
        { label: t.tilesPublished, value: stats.publishedPrograms },
        { label: t.tilesRecs, value: stats.recommendations },
        { label: t.tilesProvisional, value: stats.provisionalRecommendations },
        { label: t.tilesOpenDisputes, value: stats.openDisputes },
      ]
    : [];

  const statusLabel = (status: string): string => {
    const map: Record<string, string> = {
      draft: t.statusDraft,
      approved: t.statusApproved,
      retired: t.statusRetired,
      published: t.statusPublished,
      open: t.statusOpen,
      resolved: t.statusResolved,
      rejected: t.statusRejected,
    };
    return map[status] ?? status;
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-extrabold text-text">{t.title}</h1>
        <p className="mt-1 text-sm text-text-muted">{t.subtitle}</p>
      </div>
      <div className="flex items-start gap-2.5 rounded-[14px] border border-aqua/25 bg-aqua-soft/40 p-3.5 text-xs leading-6 text-text-muted">
        <Icon name="info" size={15} className="mt-0.5 shrink-0 text-aqua" />
        <span>{t.notice}</span>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}

      {stats ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map((tile) => (
            <div key={tile.label} className="rounded-[14px] border border-border bg-surface-2/40 p-4">
              <p className="text-[11px] font-semibold text-text-muted">{tile.label}</p>
              <p className="tabular mt-2 text-2xl font-extrabold text-text">{formatNumber(tile.value, locale)}</p>
            </div>
          ))}
        </div>
      ) : null}

      <Card>
        <label className="mb-1.5 block text-sm font-semibold text-text" htmlFor="counsel-admin-reason">
          {t.reasonPlaceholder}
        </label>
        <Input
          id="counsel-admin-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t.reasonPlaceholder}
          hint={t.reasonHint}
        />
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{t.sourcesTitle}</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => void loadAll()}>
            <Icon name="refresh" size={14} />
            {t.refresh}
          </Button>
        </div>
        {loading ? (
          <SkeletonRows rows={3} />
        ) : sources.length === 0 ? (
          <EmptyState icon="compass" title={t.sourcesEmpty} />
        ) : (
          <div className="mt-3">
            <Table>
              <thead>
                <tr>
                  <Th>{t.colCode}</Th>
                  <Th>{t.colTitle}</Th>
                  <Th>{t.colKind}</Th>
                  <Th>{t.colValidity}</Th>
                  <Th>{t.colStatus}</Th>
                  <Th>{t.colActions}</Th>
                </tr>
              </thead>
              <tbody>
                {sources.map((source) => (
                  <tr key={source.id}>
                    <Td className="font-mono text-xs">{source.code}</Td>
                    <Td>
                      <span className="font-semibold">{source.title}</span>
                      <p className="text-xs text-text-muted">{source.publisher}</p>
                    </Td>
                    <Td>
                      <Badge tone={source.sourceKind === "demo" ? "warning" : "primary"}>
                        {source.sourceKind === "demo" ? t.labelDemo : t.labelOfficial}
                      </Badge>
                    </Td>
                    <Td className="text-xs">
                      {source.effectiveFrom} → {source.effectiveTo ?? t.none}
                    </Td>
                    <Td>
                      <Badge tone={SOURCE_TONE[source.status] ?? "neutral"}>{statusLabel(source.status)}</Badge>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        {source.status === "draft" ? (
                          <Button
                            size="sm"
                            loading={busyId !== null}
                            onClick={() =>
                              void act(`/admin/counsel/sources/${source.id}/approve`, t.approveSourceConfirm, {
                                verificationNote: reason.trim(),
                              })
                            }
                          >
                            {t.approve}
                          </Button>
                        ) : null}
                        {source.status !== "retired" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId !== null}
                            onClick={() => void act(`/admin/counsel/sources/${source.id}/retire`, t.retireConfirm)}
                          >
                            {t.retire}
                          </Button>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}

        <div className="mt-5 rounded-[14px] border border-border bg-surface-2/30 p-4">
          <CardTitle as="h3">{t.newSource}</CardTitle>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              label={t.code}
              value={sourceForm.code}
              onChange={(event) => setSourceForm({ ...sourceForm, code: event.target.value })}
            />
            <Input
              label={t.name}
              value={sourceForm.title}
              onChange={(event) => setSourceForm({ ...sourceForm, title: event.target.value })}
            />
            <Input
              label={t.publisher}
              value={sourceForm.publisher}
              onChange={(event) => setSourceForm({ ...sourceForm, publisher: event.target.value })}
            />
            <Input
              label={t.sourceUrl}
              value={sourceForm.sourceUrl}
              onChange={(event) => setSourceForm({ ...sourceForm, sourceUrl: event.target.value })}
            />
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
              {t.sourceKind}
              <select
                className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
                value={sourceForm.sourceKind}
                onChange={(event) =>
                  setSourceForm({ ...sourceForm, sourceKind: event.target.value as "official" | "demo" })
                }
              >
                <option value="official">{t.official}</option>
                <option value="demo">{t.demo}</option>
              </select>
            </label>
            <DateField
              label={t.effectiveFrom}
              allowFuture
              locale={locale}
              value={sourceForm.effectiveFrom}
              onChange={(iso) => setSourceForm({ ...sourceForm, effectiveFrom: iso })}
            />
            <DateField
              label={`${t.effectiveTo} (${t.optional})`}
              allowFuture
              locale={locale}
              value={sourceForm.effectiveTo}
              onChange={(iso) => setSourceForm({ ...sourceForm, effectiveTo: iso })}
            />
          </div>
          <div className="mt-3">
            <Button loading={creating} onClick={() => void createSource()}>
              <Icon name="plus" size={15} />
              {t.createSource}
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t.programsTitle}</CardTitle>
        {loading ? (
          <SkeletonRows rows={3} />
        ) : programs.length === 0 ? (
          <EmptyState icon="school" title={t.programsEmpty} />
        ) : (
          <div className="mt-3">
            <Table>
              <thead>
                <tr>
                  <Th>{t.colTitle}</Th>
                  <Th>{t.source}</Th>
                  <Th>{t.studyField}</Th>
                  <Th>{t.city}</Th>
                  <Th>{t.colStatus}</Th>
                  <Th>{t.colActions}</Th>
                </tr>
              </thead>
              <tbody>
                {programs.map((program) => (
                  <tr key={program.id}>
                    <Td>
                      <span className="font-semibold">{program.titleFa}</span>
                      <p className="text-xs text-text-muted">{program.university}</p>
                    </Td>
                    <Td className="text-xs">
                      {program.source ? (
                        <>
                          <Badge tone={program.source.sourceKind === "official" ? "primary" : "warning"}>
                            {program.source.sourceKind === "official" ? t.labelOfficial : t.labelDemo}
                          </Badge>
                          <p className="mt-1 font-mono">{program.source.code}</p>
                        </>
                      ) : (
                        t.none
                      )}
                    </Td>
                    <Td>{program.studyField || t.none}</Td>
                    <Td>{program.city || t.none}</Td>
                    <Td>
                      <Badge tone={PROGRAM_TONE[program.status] ?? "neutral"}>{statusLabel(program.status)}</Badge>
                      <p className="mt-1 text-[11px] text-text-muted">v{program.version}</p>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        {program.status === "draft" ? (
                          <Button
                            size="sm"
                            loading={busyId !== null}
                            onClick={() =>
                              void act(`/admin/counsel/programs/${program.id}/publish`, t.publishConfirm)
                            }
                          >
                            {t.publish}
                          </Button>
                        ) : null}
                        {program.status !== "retired" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId !== null}
                            onClick={() =>
                              void act(`/admin/counsel/programs/${program.id}/retire`, t.retireConfirm)
                            }
                          >
                            {t.retire}
                          </Button>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}

        <div className="mt-5 rounded-[14px] border border-border bg-surface-2/30 p-4">
          <CardTitle as="h3">{t.newProgram}</CardTitle>
          <CardDescription>{t.notice}</CardDescription>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
              {t.source}
              <select
                className="h-11 rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm"
                value={programForm.sourceId}
                onChange={(event) => setProgramForm({ ...programForm, sourceId: event.target.value })}
              >
                <option value="">{t.select}</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.code} — {source.title}
                  </option>
                ))}
              </select>
            </label>
            <Input
              label={t.slug}
              value={programForm.slug}
              onChange={(event) => setProgramForm({ ...programForm, slug: event.target.value })}
            />
            <Input
              label={t.titleFa}
              value={programForm.titleFa}
              onChange={(event) => setProgramForm({ ...programForm, titleFa: event.target.value })}
            />
            <Input
              label={t.titleEn}
              value={programForm.titleEn}
              onChange={(event) => setProgramForm({ ...programForm, titleEn: event.target.value })}
            />
            <Input
              label={t.studyField}
              value={programForm.studyField}
              onChange={(event) => setProgramForm({ ...programForm, studyField: event.target.value })}
            />
            <Input
              label={t.university}
              value={programForm.university}
              onChange={(event) => setProgramForm({ ...programForm, university: event.target.value })}
            />
            <Input
              label={t.city}
              value={programForm.city}
              onChange={(event) => setProgramForm({ ...programForm, city: event.target.value })}
            />
            <Input
              label={t.province}
              value={programForm.province}
              onChange={(event) => setProgramForm({ ...programForm, province: event.target.value })}
            />
            <Input
              label={`${t.capacity} (${t.optional})`}
              inputMode="numeric"
              value={programForm.capacity}
              onChange={(event) => setProgramForm({ ...programForm, capacity: event.target.value })}
            />
            <Input
              label={t.cutoffRankMin}
              inputMode="numeric"
              value={programForm.cutoffRankMin}
              onChange={(event) => setProgramForm({ ...programForm, cutoffRankMin: event.target.value })}
            />
            <Input
              label={t.cutoffRankMax}
              inputMode="numeric"
              value={programForm.cutoffRankMax}
              onChange={(event) => setProgramForm({ ...programForm, cutoffRankMax: event.target.value })}
            />
            <Input
              label={t.prerequisites}
              value={programForm.prerequisites}
              onChange={(event) => setProgramForm({ ...programForm, prerequisites: event.target.value })}
            />
          </div>
          <div className="mt-3">
            <Textarea
              label={t.notesFa}
              rows={2}
              value={programForm.notes}
              onChange={(event) => setProgramForm({ ...programForm, notes: event.target.value })}
            />
          </div>
          <div className="mt-3">
            <Button loading={creating} onClick={() => void createProgram()}>
              <Icon name="plus" size={15} />
              {t.createProgram}
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t.disputesTitle}</CardTitle>
        {disputes.length === 0 ? (
          <EmptyState icon="alert" title={t.disputesEmpty} />
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            {disputes.map((dispute) => (
              <div key={dispute.id} className="rounded-[14px] border border-border bg-surface-2/30 p-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <Badge tone={dispute.status === "open" ? "warning" : dispute.status === "resolved" ? "success" : "neutral"}>
                    {statusLabel(dispute.status)}
                  </Badge>
                  <span>{dispute.kind}</span>
                  <span>{formatDate(dispute.createdAt, locale)}</span>
                  {dispute.programId ? <span className="font-mono">{dispute.programId.slice(0, 8)}</span> : null}
                </div>
                <p className="mt-2 text-sm leading-6 text-text">{dispute.message}</p>
                {dispute.resolution ? (
                  <p className="mt-1 text-xs text-text-muted">{t.resolution}: {dispute.resolution}</p>
                ) : null}
                {dispute.status === "open" ? (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <Input
                        label={t.resolution}
                        value={resolutionDraft[dispute.id] ?? ""}
                        onChange={(event) =>
                          setResolutionDraft({ ...resolutionDraft, [dispute.id]: event.target.value })
                        }
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        loading={busyId !== null}
                        onClick={() =>
                          void act(
                            `/admin/counsel/disputes/${dispute.id}/resolve`,
                            t.resolved,
                            { status: "resolved", resolution: (resolutionDraft[dispute.id] ?? "").trim() },
                            `پاسخ به اعتراض: ${(resolutionDraft[dispute.id] ?? "").trim().slice(0, 60)}`,
                          )
                        }
                      >
                        {t.resolve}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busyId !== null}
                        onClick={() =>
                          void act(
                            `/admin/counsel/disputes/${dispute.id}/resolve`,
                            t.rejected,
                            { status: "rejected", resolution: (resolutionDraft[dispute.id] ?? "").trim() },
                            `رد اعتراض: ${(resolutionDraft[dispute.id] ?? "").trim().slice(0, 60)}`,
                          )
                        }
                      >
                        {t.reject}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
