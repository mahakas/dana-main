"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { AdminFeedbackItem } from "@/lib/types";

interface FeedbackPage {
  items: AdminFeedbackItem[];
  total: number;
  counts: { new: number; reviewed: number; dismissed: number };
}

const PAGE_SIZE = 10;
const FILTERS: Array<"" | "new" | "reviewed" | "dismissed"> = ["", "new", "reviewed", "dismissed"];
const STATUS_TONE: Record<AdminFeedbackItem["status"], BadgeTone> = {
  new: "warning",
  reviewed: "success",
  dismissed: "neutral",
};

/** بازبینی نمونه‌های بازخورد دانش‌آموزان به پاسخ‌های معلم (حلقهٔ بازخورد). */
export function FeedbackPanel() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [filter, setFilter] = useState<"" | "new" | "reviewed" | "dismissed">("new");
  const [rating, setRating] = useState<"" | "up" | "down">("");
  const [items, setItems] = useState<AdminFeedbackItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ new: 0, reviewed: 0, dismissed: 0 });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (reset: boolean, currentLength: number) => {
      if (reset) {
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(reset ? 0 : currentLength),
        });
        if (filter) params.set("status", filter);
        if (rating) params.set("rating", rating);
        const page = await apiFetch<FeedbackPage>(`/admin/feedback?${params.toString()}`);
        setItems((current) => (reset ? page.items : [...current, ...page.items]));
        setTotal(page.total);
        setCounts(page.counts);
      } catch (loadError) {
        setError(errorMessage(loadError, m.admin.feedbackError));
      } finally {
        if (reset) setLoading(false);
        else setLoadingMore(false);
      }
    },
    [filter, rating, m.admin.feedbackError],
  );

  useEffect(() => {
    void load(true, 0);
  }, [load]);

  const statusLabel = (value: AdminFeedbackItem["status"]): string =>
    value === "new"
      ? m.admin.feedbackNew
      : value === "reviewed"
        ? m.admin.feedbackReviewed
        : m.admin.feedbackDismissed;

  async function update(item: AdminFeedbackItem, status: "reviewed" | "dismissed") {
    const reason = (reasons[item.id] ?? "").trim();
    if (reason.length < 5) {
      setError(m.admin.feedbackReasonRequired);
      return;
    }
    setBusyId(item.id);
    setError(null);
    try {
      await apiFetch(`/admin/feedback/${item.id}`, {
        method: "PATCH",
        headers: { "X-Admin-Reason": encodeHeaderValue(reason) },
        body: { status },
      });
      toast(m.admin.feedbackDone, "success");
      setReasons((current) => ({ ...current, [item.id]: "" }));
      await load(true, 0);
    } catch (updateError) {
      setError(errorMessage(updateError, m.admin.feedbackError));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{m.admin.feedbackTitle}</CardTitle>
          <CardDescription>{m.admin.feedbackHint}</CardDescription>
        </div>
        <Button size="sm" variant="ghost" onClick={() => void load(true, 0)} disabled={loading}>
          {m.admin.supportRefresh}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={m.admin.feedbackTitle}>
        {FILTERS.map((value) => {
          const count = value ? counts[value] : counts.new + counts.reviewed + counts.dismissed;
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
              {`${value === "" ? m.admin.feedbackFilterAll : statusLabel(value)} (${formatNumber(count, locale)})`}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-col gap-1 sm:w-56">
        <label htmlFor="feedback-rating-filter" className="text-[11px] font-semibold text-text-muted">
          {m.admin.feedbackRatingLabel}
        </label>
        <select
          id="feedback-rating-filter"
          value={rating}
          onChange={(event) => setRating(event.target.value as "" | "up" | "down")}
          className="h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none"
        >
          <option value="">{m.admin.feedbackRatingAll}</option>
          <option value="up">{m.admin.feedbackUp}</option>
          <option value="down">{m.admin.feedbackDown}</option>
        </select>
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
          <EmptyState icon="chat" title={m.admin.feedbackEmpty} />
        </div>
      ) : (
        <>
          <p className="mt-4 text-[11px] text-text-muted">
            {m.admin.feedbackShown
              .replace("{shown}", formatNumber(items.length, locale))
              .replace("{total}", formatNumber(total, locale))}
          </p>
          <ul className="mt-2 space-y-3">
            {items.map((item) => (
              <li key={item.id} className="rounded-[14px] border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-text">
                      {item.userName ?? "—"}{" "}
                      <bdi dir="ltr" className="text-[11px] font-normal text-text-muted">
                        {item.userPhone ?? ""}
                      </bdi>
                    </p>
                    <p className="mt-0.5 text-[11px] text-text-muted">
                      {m.admin.feedbackThread}: {item.threadTitle ?? "—"} ·{" "}
                      {formatDateTime(item.createdAt, locale)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Badge tone={item.rating === 1 ? "success" : "danger"}>
                      {item.rating === 1 ? m.admin.feedbackUp : m.admin.feedbackDown}
                    </Badge>
                    <Badge tone={STATUS_TONE[item.status]}>{statusLabel(item.status)}</Badge>
                  </div>
                </div>

                <div className="mt-3 rounded-[12px] border border-border bg-surface-2/40 p-3">
                  <p className="text-[11px] font-bold text-text-muted">{m.admin.feedbackMessage}</p>
                  <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-line text-xs leading-6 text-text">
                    {item.messageContent}
                  </p>
                </div>

                <div className="mt-2 rounded-[12px] border border-border/70 bg-surface-2/25 p-3">
                  <p className="text-[11px] font-bold text-text-muted">{m.admin.feedbackComment}</p>
                  <p className="mt-1 whitespace-pre-line text-sm leading-6 text-text">
                    {item.comment?.trim() ? item.comment : m.admin.feedbackNoComment}
                  </p>
                </div>

                {item.reviewedByName ? (
                  <p className="mt-2 text-[11px] text-text-muted">
                    {m.admin.supportHandledByLabel}: {item.reviewedByName}
                    {item.reviewedAt ? ` · ${formatDateTime(item.reviewedAt, locale)}` : ""}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div className="min-w-56 flex-1">
                    <Input
                      label={m.admin.feedbackReasonLabel}
                      value={reasons[item.id] ?? ""}
                      maxLength={500}
                      onChange={(event) =>
                        setReasons((current) => ({ ...current, [item.id]: event.target.value }))
                      }
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyId === item.id}
                    disabled={item.status === "reviewed"}
                    onClick={() => void update(item, "reviewed")}
                  >
                    {m.admin.feedbackMarkReviewed}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busyId === item.id}
                    disabled={item.status === "dismissed"}
                    onClick={() => void update(item, "dismissed")}
                  >
                    {m.admin.feedbackMarkDismissed}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {items.length < total ? (
            <div className="mt-4 flex justify-center">
              <Button
                size="sm"
                variant="secondary"
                loading={loadingMore}
                onClick={() => void load(false, items.length)}
              >
                {m.admin.supportLoadMore}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
