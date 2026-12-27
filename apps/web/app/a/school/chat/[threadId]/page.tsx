"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import type {
  SchoolChatMessage,
  SchoolChatResponse,
  SchoolSendResponse,
  SchoolTeachingStyle,
  SchoolThreadSummary,
} from "@/lib/school-types";

const STYLES: SchoolTeachingStyle[] = ["simple", "complete", "concise", "example", "socratic"];

const selectClass =
  "h-10 rounded-[11px] border border-border bg-surface-2/45 px-3 text-xs text-text focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

export default function SchoolChatPage() {
  const m = useMessages();
  const t = m.school;
  const params = useParams<{ threadId: string }>();
  const threadId = params?.threadId ?? "";
  const [thread, setThread] = useState<SchoolThreadSummary | null>(null);
  const [messages, setMessages] = useState<SchoolChatMessage[]>([]);
  const [style, setStyle] = useState<SchoolTeachingStyle>("simple");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [outsidePermissionFor, setOutsidePermissionFor] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<{ style: SchoolTeachingStyle; reason: string } | null>(null);
  const [styleBusy, setStyleBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const styleLabels: Record<SchoolTeachingStyle, string> = {
    simple: t.styleSimple,
    complete: t.styleComplete,
    concise: t.styleConcise,
    example: t.styleExample,
    socratic: t.styleSocratic,
  };

  async function load() {
    if (!threadId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<SchoolChatResponse>(`/school/threads/${threadId}/messages`);
      setThread(data.thread);
      setMessages(data.messages);
      setStyle(data.thread.teachingStyle ?? "simple");
    } catch (loadError) {
      setError(errorMessage(loadError, t.threadNotFound));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  async function changeStyle(next: SchoolTeachingStyle) {
    setStyleBusy(true);
    setSendError(null);
    try {
      await apiFetch(`/school/threads/${threadId}/context`, {
        method: "PATCH",
        body: { teachingStyle: next },
      });
      setStyle(next);
      setSuggestion(null);
    } catch (changeError) {
      setSendError(errorMessage(changeError, m.common.error));
    } finally {
      setStyleBusy(false);
    }
  }

  async function send(contentOverride?: string, outside = false) {
    const content = (contentOverride ?? draft).trim();
    if (!content || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const result = await apiFetch<SchoolSendResponse>(`/school/threads/${threadId}/messages`, {
        method: "POST",
        body: { content, outside },
      });
      setMessages((current) => [...current, result.userMessage, result.message]);
      if (!contentOverride) setDraft("");
      setOutsidePermissionFor(
        result.outsideOffered && !outside ? content : null,
      );
      setSuggestion(
        result.suggestedStyle && result.suggestedStyle.style !== style ? result.suggestedStyle : null,
      );
    } catch (sendFailure) {
      setSendError(errorMessage(sendFailure, m.common.error));
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  if (loading && !thread) {
    return (
      <div className="page-container">
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      </div>
    );
  }

  if (error || !thread) {
    return (
      <div className="page-container">
        <Alert
          tone="error"
          action={
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              {m.common.retry}
            </Button>
          }
        >
          {error ?? t.threadNotFound}
        </Alert>
        <Link href="/a/school" className={buttonClasses({ variant: "ghost", size: "sm", className: "mt-4" })}>
          {t.title}
        </Link>
      </div>
    );
  }

  const scopeBits = [thread.chapterTitle, thread.lessonTitle].filter(Boolean);

  return (
    <div className="page-container">
      <PageHeader
        icon="chat"
        eyebrow={t.chatTitle}
        title={thread.bookTitle ?? thread.title}
        description={`${t.scope}: ${[thread.bookTitle, ...scopeBits].filter(Boolean).join(" / ") || "—"} · ${t.adminEdition} ${thread.edition ?? "—"}`}
        actions={
          <>
            {thread.bookId ? (
              <Link href={`/a/school/books/${thread.bookId}`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
                {t.chatBack}
              </Link>
            ) : null}
            <Link href="/a/chat" className={buttonClasses({ variant: "ghost", size: "sm" })}>
              {m.nav.chat}
            </Link>
          </>
        }
      />

      <Card className="flex min-h-[65dvh] flex-col p-0 sm:p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">{t.chatTitle}</Badge>
            <Badge>{t.scope}: {t.adminEdition} {thread.edition}</Badge>
            <Badge tone="neutral">{t.chapters}</Badge>
          </div>
          <label className="flex items-center gap-2 text-xs text-text-muted">
            <span>{t.style}</span>
            <select
              aria-label={t.style}
              value={style}
              disabled={styleBusy}
              onChange={(event) => void changeStyle(event.target.value as SchoolTeachingStyle)}
              className={selectClass}
            >
              {STYLES.map((item) => (
                <option key={item} value={item}>
                  {styleLabels[item]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
          {messages.length === 0 ? (
            <EmptyState icon="chat" title={t.chatTitle} description={t.messagePlaceholder} />
          ) : (
            messages.map((message) => {
              const isUser = message.role === "user";
              return (
                <div
                  key={message.id}
                  className={cn("flex flex-col", isUser ? "items-start" : "items-end")}
                >
                  <div
                    className={cn(
                      "max-w-[92%] whitespace-pre-wrap rounded-[16px] px-4 py-3 text-sm leading-8 sm:max-w-[82%]",
                      isUser
                        ? "bg-primary-soft/70 text-text"
                        : "border border-border bg-surface-2/60 text-text",
                    )}
                  >
                    {!isUser && message.meta.outsideBook ? (
                      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-warning">
                        <Icon name="alert" size={14} />
                        {t.outsideUsed}
                      </div>
                    ) : null}
                    {!isUser && message.meta.notFound ? (
                      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-warning">
                        <Icon name="info" size={14} />
                        {t.notFoundNotice}
                      </div>
                    ) : null}
                    <p className="break-words">{message.content}</p>
                    {!isUser && message.sources.length > 0 ? (
                      <div className="mt-3 border-t border-border/60 pt-2">
                        <p className="text-[11px] font-bold text-text-muted">{t.sources}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {message.sources.map((source) => (
                            <span
                              key={`${message.id}-${source.chunkId}`}
                              className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary-soft/50 px-2 py-0.5 text-[10px] text-text"
                              title={`${source.bookTitle} / ${source.chapterTitle} / ${source.lessonTitle}`}
                            >
                              <Icon name="book" size={11} />
                              {`[${source.index}] ${source.bookTitle} — ${source.lessonTitle}${source.page ? ` ص ${source.page}` : ""}`}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <span className="mt-1 px-1 text-[10px] text-text-muted">
                    {message.createdAt
                      ? new Intl.DateTimeFormat("fa-IR", { timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(message.createdAt))
                      : ""}
                  </span>
                </div>
              );
            })
          )}
          {sending ? (
            <div className="flex items-end">
              <div className="rounded-[16px] border border-border bg-surface-2/60 px-4 py-2.5 text-xs text-text-muted">
                {t.sending}
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        <div className="space-y-3 border-t border-border/70 px-4 py-4 sm:px-5">
          {sendError ? <Alert tone="error">{sendError}</Alert> : null}

          {suggestion ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[13px] border border-primary/25 bg-primary-soft/50 px-3.5 py-2.5 text-xs">
              <span>
                <span className="font-bold">{t.suggestion}: </span>
                {styleLabels[suggestion.style]} — {suggestion.reason}
              </span>
              <span className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={styleBusy} onClick={() => void changeStyle(suggestion.style)}>
                  {t.acceptSuggestion}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSuggestion(null)}>
                  {t.dismiss}
                </Button>
              </span>
            </div>
          ) : null}

          {outsidePermissionFor ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[13px] border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs leading-6">
              <span>{t.outsideOffer}</span>
              <Button
                size="sm"
                variant="secondary"
                loading={sending}
                onClick={() => void send(outsidePermissionFor, true)}
              >
                {t.outsideAsk}
              </Button>
            </div>
          ) : null}

          <div className="flex items-end gap-2">
            <textarea
              aria-label={t.messagePlaceholder}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              rows={2}
              maxLength={4000}
              placeholder={t.messagePlaceholder}
              className="min-h-[52px] flex-1 resize-none rounded-[14px] border border-border bg-surface-2/45 px-3.5 py-3 text-sm text-text placeholder:text-text-muted/65 focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
            />
            <Button
              loading={sending}
              disabled={draft.trim().length === 0}
              onClick={() => void send()}
              icon={<Icon name="send" size={16} />}
            >
              {t.send}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
