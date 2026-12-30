"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";

/**
 * بازخورد به پاسخ معلم: مفید/نامفید با یک کلیک ثبت می‌شود و برای پاسخ
 * نامفید، کادر توضیح اختیاری باز می‌شود. ارسال دوباره همان ردیف را به‌روز می‌کند.
 */
export function MessageFeedback({
  messageId,
  initial,
  disabled,
}: {
  messageId: string;
  initial?: { rating: number; comment: string | null } | null;
  disabled?: boolean;
}) {
  const m = useMessages();
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(nextRating: number, nextComment: string | null) {
    setBusy(true);
    setError(null);
    try {
      const saved = await apiFetch<{ rating: number; comment: string | null }>(
        `/chat/messages/${messageId}/feedback`,
        {
          method: "PUT",
          body: {
            rating: nextRating,
            ...(nextComment && nextComment.trim() ? { comment: nextComment.trim() } : {}),
          },
        },
      );
      setRating(saved.rating);
      setComment(saved.comment ?? "");
      setEditing(saved.rating === -1 && !(saved.comment ?? "").trim());
    } catch (saveError) {
      setError(errorMessage(saveError, m.chat.feedbackError));
    } finally {
      setBusy(false);
    }
  }

  const buttonClass = (active: boolean, tone: "up" | "down") =>
    cn(
      "inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border text-[11px] font-semibold transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:w-auto sm:px-3",
      active
        ? tone === "up"
          ? "border-success/45 bg-success/10 text-success"
          : "border-danger/45 bg-danger/10 text-danger"
        : "border-border/80 bg-surface text-text-muted hover:border-primary/35 hover:bg-primary-soft hover:text-link",
    );

  return (
    <div className={cn("flex min-w-0 flex-col gap-2", editing && "w-full")}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={m.chat.feedbackAria}>
        <button
          type="button"
          aria-pressed={rating === 1}
          aria-label={m.chat.feedbackHelpful}
          title={m.chat.feedbackHelpful}
          disabled={disabled || busy}
          onClick={() => void save(1, comment)}
          className={buttonClass(rating === 1, "up")}
        >
          <Icon name="award" size={15} />
          <span className="sr-only sm:not-sr-only">{m.chat.feedbackHelpful}</span>
        </button>
        <button
          type="button"
          aria-pressed={rating === -1}
          aria-label={m.chat.feedbackNotHelpful}
          title={m.chat.feedbackNotHelpful}
          disabled={disabled || busy}
          onClick={() => void save(-1, comment)}
          className={buttonClass(rating === -1, "down")}
        >
          <Icon name="alert" size={15} />
          <span className="sr-only sm:not-sr-only">{m.chat.feedbackNotHelpful}</span>
        </button>
        {rating !== null ? (
          <span aria-live="polite" className="text-[11px] text-text-muted">
            {m.chat.feedbackThanks}
          </span>
        ) : null}
      </div>

      {rating === -1 && editing ? (
        <form
          className="flex w-full max-w-md flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            void save(-1, comment);
          }}
        >
          <div className="w-full sm:min-w-0 sm:flex-1">
            <Input
              label={m.chat.feedbackCommentLabel}
              placeholder={m.chat.feedbackCommentPlaceholder}
              value={comment}
              maxLength={500}
              onChange={(event) => setComment(event.target.value)}
              className="h-12 text-base sm:h-10 sm:text-sm"
            />
          </div>
          <Button size="sm" variant="secondary" type="submit" loading={busy} className="w-full sm:w-auto">
            {m.chat.feedbackCommentSave}
          </Button>
        </form>
      ) : rating === -1 && comment.trim() ? (
        <p className="flex items-center gap-1.5 text-[11px] text-text-muted">
          <Icon name="check" size={12} className="text-success" />
          {m.chat.feedbackCommentSaved}
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="font-bold text-link hover:underline"
          >
            {m.chat.feedbackCommentEdit}
          </button>
        </p>
      ) : null}

      {error ? <p className="text-[11px] text-danger">{error}</p> : null}
    </div>
  );
}
