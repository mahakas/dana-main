"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { KonkurAdminStats, KonkurBlueprint } from "@/lib/types";

const STATUS_TONE: Record<KonkurBlueprint["status"], BadgeTone> = {
  draft: "neutral",
  published: "success",
  retired: "warning",
};

/**
 * تب ادمین شبیه‌ساز کنکور (DANA-KONKUR-18).
 *
 * - آمار فقط تجمیعی است؛ هیچ متن پاسخ یا شناسهٔ دانش‌آموز در این تب خوانده نمی‌شود.
 * - انتشار و بازنشستگی دلیل اجباری دارند و در audit ثبت می‌شوند.
 * - نسخهٔ منتشرشده ویرایش نمی‌شود؛ فقط نسخهٔ تازه ساخته می‌شود.
 */
export function KonkurPanel() {
  const m = useMessages();
  const t = m.konkurAdmin;
  const locale = useLocale();
  const { toast } = useToast();

  const [stats, setStats] = useState<KonkurAdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [items, setItems] = useState<KonkurBlueprint[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      setStats(await apiFetch<KonkurAdminStats>("/admin/konkur/stats"));
    } catch (loadError) {
      setStatsError(errorMessage(loadError, t.errorLoad));
    } finally {
      setStatsLoading(false);
    }
  }, [t.errorLoad]);

  const loadList = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const response = await apiFetch<{ items: KonkurBlueprint[] }>("/admin/konkur/blueprints");
      setItems(response.items);
    } catch (loadError) {
      setListError(errorMessage(loadError, t.errorLoad));
    } finally {
      setListLoading(false);
    }
  }, [t.errorLoad]);

  useEffect(() => {
    void loadStats();
    void loadList();
  }, [loadStats, loadList]);

  async function act(blueprint: KonkurBlueprint, action: "publish" | "retire" | "backfill-snapshot") {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      toast(t.reasonHint, "error");
      return;
    }
    const confirmed = window.confirm(
      action === "publish"
        ? t.publishConfirm
        : action === "retire"
          ? t.retireConfirm
          : t.backfillConfirm,
    );
    if (!confirmed) return;
    setBusyId(blueprint.id);
    try {
      await apiFetch(`/admin/konkur/blueprints/${blueprint.id}/${action}`, {
        method: "POST",
        headers: { "x-admin-reason": encodeHeaderValue(trimmed) },
      });
      toast(t.actionDone, "success");
      setReason("");
      await Promise.all([loadStats(), loadList()]);
    } catch (actionError) {
      toast(errorMessage(actionError, t.actionFailed), "error");
    } finally {
      setBusyId(null);
    }
  }

  const statTiles: Array<{ key: keyof KonkurAdminStats; label: string; icon: "quiz" | "check" | "target" | "clock" | "users" | "alert" | "file" | "trend" }> = [
    { key: "blueprints", label: t.statsBlueprints, icon: "quiz" },
    { key: "published", label: t.statsPublished, icon: "check" },
    { key: "attempts", label: t.statsAttempts, icon: "target" },
    { key: "inProgress", label: t.statsInProgress, icon: "clock" },
    { key: "graded", label: t.statsGraded, icon: "check" },
    { key: "students", label: t.statsStudents, icon: "users" },
    { key: "avgScore", label: t.statsAvgScore, icon: "trend" },
    { key: "graded7d", label: t.statsGraded7d, icon: "clock" },
    { key: "openAnomalies", label: t.statsOpenAnomalies, icon: "alert" },
    { key: "answerItems", label: t.statsAnswerItems, icon: "file" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5 rounded-[14px] border border-aqua/25 bg-aqua-soft/40 p-3.5 text-xs leading-6 text-text-muted">
        <Icon name="lock" size={15} className="mt-0.5 shrink-0 text-aqua" />
        <span>{t.privacyNotice}</span>
      </div>

      {statsError ? <Alert tone="error">{statsError}</Alert> : null}

      <section aria-labelledby="konkur-totals">
        <h2 id="konkur-totals" className="mb-2.5 text-sm font-extrabold text-text">
          {t.totalsTitle}
        </h2>
        {statsLoading ? (
          <Card>
            <SkeletonRows rows={3} />
          </Card>
        ) : stats ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {statTiles.map((tile) => (
              <div key={tile.key} className="rounded-[14px] border border-border bg-surface-2/40 p-4">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-text-muted">
                  <Icon name={tile.icon} size={14} className="text-link" />
                  <span>{tile.label}</span>
                </div>
                <p className="tabular mt-2 text-2xl font-extrabold text-text">
                  {formatNumber(stats[tile.key], locale)}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="konkur-blueprints">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h2 id="konkur-blueprints" className="text-sm font-extrabold text-text">
            {t.blueprintsTitle}
          </h2>
          <Button size="sm" variant="ghost" onClick={() => void loadList()} icon={<Icon name="refresh" size={14} />}>
            {m.common.retry}
          </Button>
        </div>

        <div className="mb-3 flex flex-col gap-1.5">
          <label htmlFor="konkur-reason" className="text-[11px] font-bold text-text">
            {t.reasonLabel}
          </label>
          <input
            id="konkur-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={t.reasonHint}
            className="w-full rounded-[11px] border border-border bg-surface px-3 py-2 text-xs text-text outline-none placeholder:text-text-muted/70 focus:border-primary/40"
          />
        </div>

        {listError ? <Alert tone="error">{listError}</Alert> : null}

        {listLoading ? (
          <Card>
            <SkeletonRows rows={4} />
          </Card>
        ) : items.length === 0 ? (
          <Card>
            <p className="text-sm text-text-muted">{t.blueprintsEmpty}</p>
          </Card>
        ) : (
          <div className="overflow-x-auto rounded-[14px] border border-border">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="bg-surface-2/60 text-[11px] text-text-muted">
                <tr>
                  <th className="p-2.5 text-start font-semibold">{t.colTitle}</th>
                  <th className="p-2.5 text-start font-semibold">{t.colVersion}</th>
                  <th className="p-2.5 text-start font-semibold">{t.colStatus}</th>
                  <th className="p-2.5 text-start font-semibold">{t.colQuestions}</th>
                  <th className="p-2.5 text-start font-semibold">{t.colDuration}</th>
                  <th className="p-2.5 text-start font-semibold">{t.colUpdated}</th>
                  <th className="p-2.5 text-start font-semibold">{t.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((blueprint) => (
                  <tr key={blueprint.id} className="border-t border-border">
                    <td className="p-2.5">
                      <span className="block font-bold text-text">
                        {locale === "en" ? blueprint.titleEn : blueprint.titleFa}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-text-muted">
                        {blueprint.slug} · {blueprint.examGroup}
                      </span>
                    </td>
                    <td className="tabular p-2.5 text-text-muted">{formatNumber(blueprint.version, locale)}</td>
                    <td className="p-2.5">
                      <Badge tone={STATUS_TONE[blueprint.status]}>
                        {blueprint.status === "draft"
                          ? t.statusDraft
                          : blueprint.status === "published"
                            ? t.statusPublished
                            : t.statusRetired}
                      </Badge>
                    </td>
                    <td className="tabular p-2.5 text-text-muted">{formatNumber(blueprint.totalQuestions, locale)}</td>
                    <td className="tabular p-2.5 text-text-muted">{formatNumber(blueprint.durationMin, locale)}</td>
                    <td className="p-2.5 text-text-muted">{formatDateTime(blueprint.updatedAt, locale)}</td>
                    <td className="p-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {blueprint.status === "draft" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId === blueprint.id}
                            disabled={busyId !== null}
                            onClick={() => void act(blueprint, "publish")}
                          >
                            {t.publish}
                          </Button>
                        ) : null}
                        {blueprint.status === "published" && blueprint.hasSnapshot === false ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId === blueprint.id}
                            disabled={busyId !== null}
                            onClick={() => void act(blueprint, "backfill-snapshot")}
                          >
                            {t.backfill}
                          </Button>
                        ) : null}
                        {blueprint.status === "published" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId === blueprint.id}
                            disabled={busyId !== null}
                            onClick={() => void act(blueprint, "retire")}
                          >
                            {t.retire}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
