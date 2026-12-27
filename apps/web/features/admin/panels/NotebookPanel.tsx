"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { errorMessage, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";

interface NotebookStats {
  notes: number;
  folders: number;
  attachments: number;
  activeUsers: number;
  trashedNotes: number;
  revisions: number;
  links: number;
  notes7d: number;
  notes30d: number;
  edited7d: number;
  activeUsers7d: number;
  activeUsers30d: number;
}

/** کارت آمار تجمیعی: فقط شمارش، نه محتوا. */
function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: number;
  hint?: string;
  icon: "bookmark" | "users" | "file" | "layers" | "refresh" | "clock";
}) {
  const locale = useLocale();
  return (
    <div className="rounded-[14px] border border-border bg-surface-2/40 p-4">
      <div className="flex items-center gap-2 text-[11px] font-semibold text-text-muted">
        <Icon name={icon} size={14} className="text-link" />
        <span>{label}</span>
      </div>
      <p className="tabular mt-2 text-2xl font-extrabold text-text">{formatNumber(value, locale)}</p>
      {hint ? <p className="mt-1 text-[11px] leading-5 text-text-muted">{hint}</p> : null}
    </div>
  );
}

export function NotebookPanel() {
  const m = useMessages();
  const t = m.notebookAdmin;
  const [stats, setStats] = useState<NotebookStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<NotebookStats>("/admin/notebook/stats");
      setStats(data);
    } catch (loadError) {
      setError(errorMessage(loadError, t.errorLoad));
    } finally {
      setLoading(false);
    }
  }, [t.errorLoad]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5 rounded-[14px] border border-aqua/25 bg-aqua-soft/40 p-3.5 text-xs leading-6 text-text-muted">
        <Icon name="lock" size={15} className="mt-0.5 shrink-0 text-aqua" />
        <span>{t.privacyNotice}</span>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {loading ? (
        <Card>
          <SkeletonRows rows={4} />
        </Card>
      ) : !stats ? (
        <Card>
          <p className="text-sm text-text-muted">{t.empty}</p>
        </Card>
      ) : (
        <>
          <section aria-labelledby="notebook-totals">
            <h2 id="notebook-totals" className="mb-2.5 text-sm font-extrabold text-text">
              {t.totalsTitle}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label={t.notes} value={stats.notes} icon="bookmark" />
              <StatCard label={t.activeUsers} value={stats.activeUsers} icon="users" />
              <StatCard label={t.folders} value={stats.folders} icon="layers" />
              <StatCard label={t.attachments} value={stats.attachments} icon="file" />
            </div>
          </section>

          <section aria-labelledby="notebook-activity">
            <h2 id="notebook-activity" className="mb-2.5 text-sm font-extrabold text-text">
              {t.activityTitle}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label={t.notes7d} value={stats.notes7d} hint={t.last7} icon="clock" />
              <StatCard label={t.notes30d} value={stats.notes30d} hint={t.last30} icon="clock" />
              <StatCard label={t.edited7d} value={stats.edited7d} hint={t.last7} icon="refresh" />
              <StatCard label={t.activeUsers7d} value={stats.activeUsers7d} hint={t.last7} icon="users" />
            </div>
          </section>

          <section aria-labelledby="notebook-housekeeping">
            <h2 id="notebook-housekeeping" className="mb-2.5 text-sm font-extrabold text-text">
              {t.housekeepingTitle}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label={t.revisions} value={stats.revisions} icon="layers" />
              <StatCard label={t.links} value={stats.links} icon="layers" />
              <StatCard label={t.trashedNotes} value={stats.trashedNotes} hint={t.trashedHint} icon="file" />
              <StatCard label={t.activeUsers30d} value={stats.activeUsers30d} hint={t.last30} icon="users" />
            </div>
          </section>

          <Card>
            <p className="text-xs leading-6 text-text-muted">{t.settingsHint}</p>
          </Card>
        </>
      )}
    </div>
  );
}
