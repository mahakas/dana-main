"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { UserAvatar } from "@/components/ui/Avatar";
import { apiFetch } from "@/lib/api";
import {
  auditActionLabel,
  auditActionVisual,
  auditDiffEntries,
  auditDiffKeyLabel,
  auditEntityLabel,
  formatAuditValue,
} from "@/lib/audit";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber, formatRelativeTime } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { AuditFilterOptions, AuditLogItem, AuditLogPage } from "@/lib/types";

/** کلاس کادر آیکن هر رخداد؛ رنگ فقط مکمل آیکن است، نه تنها نشانه. */
const ICON_TONE: Record<string, string> = {
  primary: "border-primary/25 bg-primary-soft text-link",
  success: "border-success/25 bg-success/10 text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  danger: "border-danger/25 bg-danger/10 text-danger",
  iris: "border-iris/25 bg-iris-soft text-iris",
  aqua: "border-aqua/25 bg-aqua-soft text-aqua",
  gold: "border-accent/25 bg-gold-soft text-accent",
  neutral: "border-border bg-muted text-text-muted",
};

const SELECT_CLASS =
  "h-10 w-full rounded-[12px] border border-border bg-surface-2/45 px-3 text-xs text-text transition-colors hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

/**
 * گزارش ممیزی ادمین: فهرست صفحه‌بندی‌شدهٔ اقدام‌های حساس از /v1/admin/audit
 * با فیلتر سمت سرور (جست‌وجو، اقدام، رکورد)، جزئیات هر رخداد و خروجی CSV.
 */
export function AuditPanel() {
  const m = useMessages();
  const locale = useLocale();
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [options, setOptions] = useState<AuditFilterOptions | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [action, setAction] = useState("");
  const [entity, setEntity] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const loadOptions = useCallback(async () => {
    try {
      setOptions(await apiFetch<AuditFilterOptions>("/admin/audit/filters"));
    } catch {
      // گزینه‌های فیلتر اختیاری‌اند؛ فهرست بدون آن‌ها هم کار می‌کند.
    }
  }, []);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  const load = useCallback(
    async (next: string | null) => {
      const requestId = ++requestRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ limit: "30" });
        if (next) params.set("cursor", next);
        if (debouncedSearch) params.set("q", debouncedSearch);
        if (action) params.set("action", action);
        if (entity) params.set("entity", entity);
        const result = await apiFetch<AuditLogPage>(`/admin/audit?${params.toString()}`);
        if (requestId !== requestRef.current) return;
        setItems((current) => (next ? [...current, ...result.items] : result.items));
        setCursor(result.nextCursor);
      } catch (loadError) {
        if (requestId === requestRef.current) setError(errorMessage(loadError, m.admin.auditError));
      } finally {
        if (requestId === requestRef.current) setLoading(false);
      }
    },
    [debouncedSearch, action, entity, m.admin.auditError],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  function refresh() {
    void load(null);
    void loadOptions();
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // کلیپ‌بورد در دسترس نیست؛ چیزی برای نمایش نیست.
    }
  }

  function exportCsv() {
    const header = [
      "id",
      "action",
      m.admin.auditEntity,
      "entityId",
      m.admin.auditActor,
      "ip",
      "createdAt",
      "diff",
    ];
    const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = items.map((item) =>
      [
        String(item.id),
        item.action,
        item.entity ?? "",
        item.entityId ?? "",
        item.actorName ?? item.actorId ?? "",
        item.ip ?? "",
        item.createdAt ?? "",
        JSON.stringify(item.diff ?? {}),
      ]
        .map(cell)
        .join(","),
    );
    const csv = `\uFEFF${[header.map(cell).join(","), ...rows].join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const hasFilters = Boolean(debouncedSearch || action || entity);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>{m.admin.auditTitle}</CardTitle>
          <CardDescription>{m.admin.auditHint}</CardDescription>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={refresh} loading={loading && items.length === 0}>
            <Icon name="refresh" size={14} />
            {m.admin.auditRefresh}
          </Button>
          <Button variant="secondary" size="sm" onClick={exportCsv} disabled={items.length === 0}>
            <Icon name="download" size={14} />
            {m.admin.auditExport}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_190px_170px]">
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={m.admin.auditSearchPlaceholder}
          aria-label={m.admin.auditSearchPlaceholder}
          className="h-10 text-xs"
        />
        <select
          value={action}
          onChange={(event) => setAction(event.target.value)}
          aria-label={m.admin.auditActionFilter}
          className={SELECT_CLASS}
        >
          <option value="">{m.admin.auditActionFilter}</option>
          {(options?.actions ?? []).map((option) => (
            <option key={option.action} value={option.action}>
              {auditActionLabel(option.action, m)} ({formatNumber(option.count, locale)})
            </option>
          ))}
        </select>
        <select
          value={entity}
          onChange={(event) => setEntity(event.target.value)}
          aria-label={m.admin.auditEntityFilter}
          className={SELECT_CLASS}
        >
          <option value="">{m.admin.auditEntityFilter}</option>
          {(options?.entities ?? []).map((option) => (
            <option key={option.entity} value={option.entity}>
              {auditEntityLabel(option.entity, m)} ({formatNumber(option.count, locale)})
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {loading && items.length === 0 ? (
        <p role="status" className="mt-4 text-sm text-text-muted">
          {m.common.loading}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">
          {hasFilters ? m.admin.auditFilteredEmpty : m.admin.auditEmpty}
        </p>
      ) : (
        <>
          <ul className="mt-4 border-t border-border/60">
            {items.map((entry) => {
              const open = expandedId === entry.id;
              const visual = auditActionVisual(entry.action);
              const entityLabel = auditEntityLabel(entry.entity, m);
              const diffEntries = auditDiffEntries(entry.diff);
              const actor =
                entry.actorName ??
                (entry.actorId
                  ? `${m.admin.auditDeletedActor} · ${entry.actorId.slice(0, 8)}`
                  : m.admin.auditSystemActor);
              return (
                <li key={entry.id} className="border-b border-border/60 last:border-0">
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : entry.id)}
                    aria-expanded={open}
                    className="flex w-full items-start gap-3 py-3 text-start transition-colors hover:bg-surface-2/40"
                  >
                    <span
                      className={cn(
                        "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border",
                        ICON_TONE[visual.tone] ?? ICON_TONE.neutral,
                      )}
                    >
                      <Icon name={visual.icon} size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-bold text-text">{auditActionLabel(entry.action, m)}</span>
                        {entityLabel ? <Badge tone="neutral">{entityLabel}</Badge> : null}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-muted">
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <UserAvatar avatar={entry.actorAvatar} name={entry.actorName} size={16} />
                          <span className="truncate">{actor}</span>
                        </span>
                        <span aria-hidden>·</span>
                        <time
                          dateTime={entry.createdAt ?? undefined}
                          title={formatDateTime(entry.createdAt, locale)}
                        >
                          {formatRelativeTime(entry.createdAt, locale)}
                        </time>
                      </span>
                    </span>
                    <span className="mt-1.5 flex shrink-0 items-center gap-1 text-[10px] text-text-muted">
                      <span className="hidden sm:inline">
                        {open ? m.admin.auditCloseDetails : m.admin.auditOpenDetails}
                      </span>
                      <Icon
                        name="chevron"
                        size={14}
                        className={cn("transition-transform", open ? "rotate-90" : "rtl:rotate-180")}
                      />
                    </span>
                  </button>

                  {open ? (
                    <div className="mb-3 ms-11 rounded-[12px] border border-border bg-surface-2/40 p-3">
                      {diffEntries.length > 0 ? (
                        <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
                          {diffEntries.map(([key, value]) => (
                            <div key={key} className="min-w-0">
                              <dt className="text-[10px] font-bold text-text-muted">
                                {auditDiffKeyLabel(key, m)}
                              </dt>
                              <dd className="mt-0.5 break-words text-xs leading-6 text-text" dir="auto">
                                {formatAuditValue(value, m)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="text-xs text-text-muted">{m.admin.auditNoDiff}</p>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/60 pt-2.5 text-[10px] text-text-muted">
                        <span>
                          {m.admin.auditActor}: <span className="text-text">{actor}</span>
                        </span>
                        <span>
                          {m.admin.auditExactTime}: {formatDateTime(entry.createdAt, locale)}
                        </span>
                        {entry.ip ? (
                          <span>
                            {m.admin.auditIp}: <span dir="ltr">{entry.ip}</span>
                          </span>
                        ) : null}
                        {entry.entityId ? (
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            {m.admin.auditRecordId}:
                            <code dir="ltr" className="truncate font-mono text-text">
                              {entry.entityId}
                            </code>
                            <button
                              type="button"
                              onClick={() => void copy(entry.entityId as string)}
                              className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[9px] font-semibold transition-colors hover:border-primary/35 hover:text-text"
                            >
                              {copied === entry.entityId ? m.common.copied : m.common.copy}
                            </button>
                          </span>
                        ) : null}
                      </div>

                      <details className="mt-2">
                        <summary className="cursor-pointer text-[10px] font-semibold text-text-muted">
                          {m.admin.auditRawJson}
                        </summary>
                        <pre
                          dir="ltr"
                          className="mt-1.5 max-h-56 overflow-auto rounded-[8px] bg-bg-muted p-2 text-[10px] leading-5"
                        >
                          {JSON.stringify(entry.diff ?? {}, null, 2)}
                        </pre>
                      </details>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-text-muted">
              {m.admin.auditResults.replace("{count}", formatNumber(items.length, locale))}
            </p>
            {cursor ? (
              <Button variant="secondary" size="sm" loading={loading} onClick={() => void load(cursor)}>
                <Icon name="refresh" size={14} />
                {m.admin.auditMore}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </Card>
  );
}
