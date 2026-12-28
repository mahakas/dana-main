"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { AdminSupportRequest, SupportCategory, SupportStatus } from "@/lib/types";

interface SupportPage {
  items: AdminSupportRequest[];
  total: number;
  counts: Record<SupportStatus, number>;
}

type SupportAction = "answered" | "closed" | "open";

const PAGE_SIZE = 12;
const FILTERS: Array<"" | SupportStatus> = ["", "open", "answered", "closed"];
const CATEGORIES: Array<"" | SupportCategory> = [
  "",
  "account",
  "billing",
  "learning",
  "technical",
  "privacy",
  "other",
];

const STATUS_TONE: Record<SupportStatus, BadgeTone> = {
  open: "warning",
  answered: "success",
  closed: "neutral",
};

/** صندوق پشتیبانی در پنل ادمین: دید و رسیدگی به درخواست‌ها با فیلتر، پاسخ و ثبت وضعیت. */
export function SupportRequestsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [filter, setFilter] = useState<"" | SupportStatus>("open");
  const [category, setCategory] = useState<"" | SupportCategory>("");
  const [sort, setSort] = useState<"newest" | "oldest">("oldest");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<AdminSupportRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<SupportStatus, number>>({
    open: 0,
    answered: 0,
    closed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);

  async function load(reset: boolean) {
    if (reset) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(reset ? 0 : items.length),
        sort,
      });
      if (filter) params.set("status", filter);
      if (category) params.set("category", category);
      if (debouncedSearch) params.set("q", debouncedSearch);
      const page = await apiFetch<SupportPage>(`/admin/support-requests?${params.toString()}`);
      setItems((current) => (reset ? page.items : [...current, ...page.items]));
      setTotal(page.total);
      setCounts(page.counts);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.supportError));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, category, sort, debouncedSearch]);

  const statusLabel = (value: SupportStatus): string =>
    value === "open" ? m.support.statusOpen : value === "answered" ? m.support.statusAnswered : m.support.statusClosed;

  const categoryLabel = (value: SupportCategory): string =>
    value === "account"
      ? m.support.categoryAccount
      : value === "billing"
        ? m.support.categoryBilling
        : value === "learning"
          ? m.support.categoryLearning
          : value === "technical"
            ? m.support.categoryTechnical
            : value === "privacy"
              ? m.support.categoryPrivacy
              : m.support.categoryOther;

  function ageHours(iso: string): number {
    const created = new Date(iso).getTime();
    if (Number.isNaN(created)) return 0;
    return Math.max(0, Math.floor((Date.now() - created) / 36e5));
  }

  function ageLabel(iso: string): string {
    const hours = ageHours(iso);
    if (hours < 1) return m.admin.supportAgeNow;
    if (hours < 48) return m.admin.supportAgeHours.replace("{hours}", formatNumber(hours, locale));
    return m.admin.supportAgeDays.replace("{days}", formatNumber(Math.floor(hours / 24), locale));
  }

  function insertCanned(id: string, text: string) {
    setNotes((current) => ({
      ...current,
      [id]: current[id] ? `${current[id]}\n\n${text}` : text,
    }));
  }

  function toggleExpanded(id: string) {
    setConfirmCloseId(null);
    setExpandedId((current) => (current === id ? null : id));
  }

  async function submit(item: AdminSupportRequest, action: SupportAction) {
    const reason = (reasons[item.id] ?? "").trim();
    if (reason.length < 5) {
      setError(m.admin.supportReasonRequired);
      return;
    }
    const note = (notes[item.id] ?? "").trim();
    if (action === "answered" && !note) {
      setError(m.admin.supportNoteRequired);
      return;
    }
    if (action === "closed" && confirmCloseId !== item.id) {
      setConfirmCloseId(item.id);
      setError(null);
      return;
    }
    setBusyId(item.id);
    setError(null);
    try {
      await apiFetch(`/admin/support-requests/${item.id}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
        body: { status: action, ...(action !== "open" && note ? { note } : {}) },
      });
      toast(action === "open" ? m.admin.supportReopened : m.admin.supportDone, "success");
      setNotes((current) => ({ ...current, [item.id]: "" }));
      setConfirmCloseId(null);
      setExpandedId(null);
      await load(true);
    } catch (updateError) {
      setError(errorMessage(updateError, m.admin.supportError));
    } finally {
      setBusyId(null);
    }
  }

  const cannedReplies = [
    m.admin.supportCannedThanks,
    m.admin.supportCannedNeedInfo,
    m.admin.supportCannedFixed,
    m.admin.supportCannedBilling,
    m.admin.supportCannedClosing,
  ];

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{m.admin.supportTitle}</CardTitle>
          <CardDescription>{m.admin.supportHint}</CardDescription>
        </div>
        <Button size="sm" variant="ghost" onClick={() => void load(true)} disabled={loading}>
          {m.admin.supportRefresh}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={m.admin.supportTitle}>
        {FILTERS.map((value) => {
          const count = value ? counts[value] : counts.open + counts.answered + counts.closed;
          return (
            <button
              key={value || "all"}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-bold transition-colors",
                filter === value
                  ? "border-primary/30 bg-primary-soft text-text"
                  : "border-border text-text-muted hover:bg-surface-2 hover:text-text",
              )}
            >
              {`${value === "" ? m.admin.supportFilterAll : statusLabel(value)} (${formatNumber(count, locale)})`}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={m.admin.supportSearchPlaceholder}
            aria-label={m.admin.supportSearchPlaceholder}
            className="h-9 text-xs"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="support-category" className="text-[11px] font-semibold text-text-muted">
            {m.admin.supportCategoryFilter}
          </label>
          <select
            id="support-category"
            value={category}
            onChange={(event) => setCategory(event.target.value as "" | SupportCategory)}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          >
            {CATEGORIES.map((value) => (
              <option key={value || "all"} value={value}>
                {value === "" ? m.admin.supportCategoryAll : categoryLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="support-sort" className="text-[11px] font-semibold text-text-muted">
            {m.admin.supportSortLabel}
          </label>
          <select
            id="support-sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as "newest" | "oldest")}
            className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
          >
            <option value="newest">{m.admin.supportSortNewest}</option>
            <option value="oldest">{m.admin.supportSortOldest}</option>
          </select>
        </div>
      </div>

      {error ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-4">
          <SkeletonRows rows={4} />
        </div>
      ) : items.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon="chat"
            title={filter || category || debouncedSearch ? m.admin.supportFilteredEmpty : m.admin.supportEmpty}
          />
        </div>
      ) : (
        <>
          <p className="mt-4 text-[11px] text-text-muted">
            {m.admin.supportShown
              .replace("{shown}", formatNumber(items.length, locale))
              .replace("{total}", formatNumber(total, locale))}
          </p>
          <ul className="mt-2 space-y-3">
            {items.map((item) => {
              const hours = ageHours(item.createdAt);
              const overdue = item.status === "open" && hours >= 48;
              const dueSoon = item.status === "open" && hours >= 24 && !overdue;
              const expanded = expandedId === item.id;
              return (
                <li
                  key={item.id}
                  className={cn(
                    "rounded-[14px] border p-4",
                    overdue ? "border-danger/40" : "border-border",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-text">{item.subject}</p>
                      <p className="mt-0.5 text-[11px] text-text-muted">
                        {item.userName ?? "—"} · <bdi dir="ltr">{item.userPhone ?? "—"}</bdi> ·{" "}
                        {formatDateTime(item.createdAt, locale)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {overdue ? <Badge tone="danger">{m.admin.supportOverdue}</Badge> : null}
                      {dueSoon ? <Badge tone="warning">{m.admin.supportDueSoon}</Badge> : null}
                      <Badge tone="primary">{categoryLabel(item.category)}</Badge>
                      <Badge tone={STATUS_TONE[item.status]}>{statusLabel(item.status)}</Badge>
                    </div>
                  </div>

                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-[11px] text-text-muted sm:grid-cols-2">
                    <div className="flex gap-1">
                      <dt className="font-bold">{m.admin.supportUserEmailLabel}:</dt>
                      <dd dir="ltr">{item.userEmail ?? "—"}</dd>
                    </div>
                    <div className="flex gap-1">
                      <dt className="font-bold">{m.admin.supportContactEmail}:</dt>
                      <dd dir="ltr">{item.contactEmail ?? "—"}</dd>
                    </div>
                    <div className="flex gap-1">
                      <dt className="font-bold">{m.admin.supportAge}:</dt>
                      <dd>{ageLabel(item.createdAt)}</dd>
                    </div>
                    <div className="flex gap-1">
                      <dt className="font-bold">{m.admin.supportUpdatedAt}:</dt>
                      <dd>{formatDateTime(item.updatedAt, locale)}</dd>
                    </div>
                    {item.handledByName ? (
                      <div className="flex gap-1 sm:col-span-2">
                        <dt className="font-bold">{m.admin.supportHandledByLabel}:</dt>
                        <dd>{item.handledByName}</dd>
                      </div>
                    ) : null}
                  </dl>

                  <p className="mt-3 whitespace-pre-line text-sm leading-7 text-text">{item.message}</p>

                  {item.userReply ? (
                    <div className="mt-3 rounded-[12px] border border-aqua/25 bg-aqua-soft/40 p-3">
                      <p className="text-[11px] font-bold text-aqua">
                        {m.admin.supportUserReply}
                        {item.userRepliedAt ? ` · ${formatDateTime(item.userRepliedAt, locale)}` : ""}
                      </p>
                      <p className="mt-1 whitespace-pre-line text-sm leading-6 text-text">{item.userReply}</p>
                    </div>
                  ) : null}

                  {item.adminNote ? (
                    <div className="mt-3 rounded-[12px] border border-primary/20 bg-primary-soft/40 p-3">
                      <p className="text-[11px] font-bold text-link">{m.support.adminNoteLabel}</p>
                      <p className="mt-1 whitespace-pre-line text-sm leading-6 text-text">{item.adminNote}</p>
                    </div>
                  ) : null}

                  <div className="mt-3">
                    <Button size="sm" variant="ghost" onClick={() => toggleExpanded(item.id)}>
                      {expanded ? m.admin.supportCollapse : m.admin.supportOpenAction}
                    </Button>
                  </div>

                  {expanded ? (
                    <div className="mt-2 rounded-[12px] border border-border bg-surface-2/40 p-3">
                      <p className="text-[11px] font-bold text-text-muted">{m.admin.supportCannedTitle}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {cannedReplies.map((text) => (
                          <button
                            key={text}
                            type="button"
                            onClick={() => insertCanned(item.id, text)}
                            className="max-w-full truncate rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] text-text-muted transition-colors hover:border-primary/30 hover:text-text"
                          >
                            {text}
                          </button>
                        ))}
                      </div>

                      <div className="mt-3">
                        <Textarea
                          aria-label={m.admin.supportNoteLabel}
                          placeholder={m.admin.supportNotePlaceholder}
                          rows={3}
                          maxLength={1000}
                          hint={`${(notes[item.id] ?? "").length}/1000`}
                          value={notes[item.id] ?? ""}
                          onChange={(event) =>
                            setNotes((current) => ({ ...current, [item.id]: event.target.value }))
                          }
                        />
                      </div>

                      <div className="mt-2 max-w-md">
                        <Input
                          label={m.admin.supportReasonLabel}
                          value={reasons[item.id] ?? ""}
                          maxLength={500}
                          onChange={(event) =>
                            setReasons((current) => ({ ...current, [item.id]: event.target.value }))
                          }
                        />
                      </div>

                      {confirmCloseId === item.id ? (
                        <p className="mt-2 text-xs font-bold text-danger">
                          {m.admin.supportConfirmClose.replace("{subject}", item.subject)}
                        </p>
                      ) : null}

                      <div className="mt-3 flex flex-wrap gap-2">
                        {item.status !== "open" ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busyId === item.id}
                            onClick={() => void submit(item, "open")}
                          >
                            {m.admin.supportReopen}
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          loading={busyId === item.id}
                          onClick={() => void submit(item, "answered")}
                        >
                          {m.admin.supportReply}
                        </Button>
                        <Button
                          size="sm"
                          variant={confirmCloseId === item.id ? "danger" : "secondary"}
                          loading={busyId === item.id}
                          onClick={() => void submit(item, "closed")}
                        >
                          {confirmCloseId === item.id
                            ? m.admin.supportConfirmCloseAction
                            : (notes[item.id] ?? "").trim()
                              ? m.admin.supportReplyAndClose
                              : m.admin.supportClose}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {items.length < total ? (
            <div className="mt-4 flex justify-center">
              <Button size="sm" variant="secondary" loading={loadingMore} onClick={() => void load(false)}>
                {m.admin.supportLoadMore}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
