"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { AdminSupportRequest, SupportStatus } from "@/lib/types";

const FILTERS: Array<"" | SupportStatus> = ["", "open", "answered", "closed"];

const STATUS_TONE: Record<SupportStatus, BadgeTone> = {
  open: "warning",
  answered: "success",
  closed: "neutral",
};

/** صندوق پشتیبانی در پنل ادمین: دیدن درخواست‌ها و ثبت پاسخ با دلیل ادمین. */
export function SupportRequestsPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [filter, setFilter] = useState<"" | SupportStatus>("open");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<AdminSupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load(status: "" | SupportStatus, queryText = "") {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (queryText) params.set("q", queryText);
      const query = params.toString();
      const result = await apiFetch<{ items: AdminSupportRequest[] }>(
        `/admin/support-requests${query ? `?${query}` : ""}`,
      );
      setItems(result.items);
    } catch (loadError) {
      setError(errorMessage(loadError, m.admin.supportError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    void load(filter, debouncedSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, debouncedSearch]);

  const statusLabel = (value: SupportStatus): string =>
    value === "open" ? m.support.statusOpen : value === "answered" ? m.support.statusAnswered : m.support.statusClosed;

  const categoryLabel = (value: AdminSupportRequest["category"]): string =>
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

  async function update(item: AdminSupportRequest, status: SupportStatus) {
    if (reason.trim().length < 5) {
      setError(m.admin.supportReasonRequired);
      return;
    }
    setBusyId(item.id);
    setError(null);
    try {
      const note = notes[item.id]?.trim();
      await apiFetch(`/admin/support-requests/${item.id}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason.trim()) },
        body: { status, ...(note ? { note } : {}) },
      });
      toast(m.admin.supportDone, "success");
      setNotes((current) => ({ ...current, [item.id]: "" }));
      await load(filter, debouncedSearch);
    } catch (updateError) {
      setError(errorMessage(updateError, m.admin.supportError));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardTitle>{m.admin.supportTitle}</CardTitle>
      <CardDescription>{m.admin.supportHint}</CardDescription>

      <div className="mt-4 flex flex-wrap items-center gap-2">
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
        {FILTERS.map((value) => (
          <button
            key={value || "all"}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
              filter === value
                ? "border-primary/30 bg-primary-soft text-text"
                : "border-border text-text-muted hover:bg-surface-2 hover:text-text"
            }`}
          >
            {value === "" ? m.admin.supportFilterAll : statusLabel(value)}
          </button>
        ))}
      </div>

      <div className="mt-4 max-w-md">
        <Input
          label={m.admin.supportReasonLabel}
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>

      {error ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {loading ? (
        <p role="status" className="mt-4 text-sm text-text-muted">
          {m.common.loading}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">
          {filter || debouncedSearch ? m.admin.supportFilteredEmpty : m.admin.supportEmpty}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-[14px] border border-border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-text">{item.subject}</p>
                  <p className="mt-0.5 text-[11px] text-text-muted">
                    {item.userName ?? "—"} · <span dir="ltr">{item.userPhone ?? "—"}</span> ·{" "}
                    {formatDateTime(item.createdAt, locale)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge tone="primary">{categoryLabel(item.category)}</Badge>
                  <Badge tone={STATUS_TONE[item.status]}>{statusLabel(item.status)}</Badge>
                </div>
              </div>
              <p className="mt-3 whitespace-pre-line text-sm leading-7 text-text">{item.message}</p>
              {item.adminNote ? (
                <div className="mt-3 rounded-[12px] border border-primary/20 bg-primary-soft/40 p-3">
                  <p className="text-[11px] font-bold text-link">{m.support.adminNoteLabel}</p>
                  <p className="mt-1 text-sm leading-6 text-text">{item.adminNote}</p>
                </div>
              ) : null}
              <div className="mt-3 space-y-2.5">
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
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" loading={busyId === item.id} onClick={() => void update(item, "answered")}>
                    {m.admin.supportReply}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyId === item.id}
                    onClick={() => void update(item, "closed")}
                  >
                    {m.admin.supportClose}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
