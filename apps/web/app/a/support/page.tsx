"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { apiFetch } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { SupportCategory, SupportRequest, SupportStatus } from "@/lib/types";
import { useHydrated } from "@/lib/use-hydrated";

const CATEGORIES: SupportCategory[] = [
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

function scrollToId(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export default function SupportPage() {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const s = m.support;

  const [faqQuery, setFaqQuery] = useState("");
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const [category, setCategory] = useState<SupportCategory>("technical");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ subject?: string; message?: string }>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<SupportRequest | null>(null);

  const [items, setItems] = useState<SupportRequest[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);

  const faqs = useMemo(
    () =>
      [
        { q: s.faq1Q, a: s.faq1A },
        { q: s.faq2Q, a: s.faq2A },
        { q: s.faq3Q, a: s.faq3A },
        { q: s.faq4Q, a: s.faq4A },
        { q: s.faq5Q, a: s.faq5A },
        { q: s.faq6Q, a: s.faq6A },
      ].map((item, index) => ({ ...item, index })),
    [s],
  );

  const filteredFaqs = useMemo(() => {
    const needle = faqQuery.trim().toLowerCase();
    if (!needle) return faqs;
    return faqs.filter((item) => `${item.q} ${item.a}`.toLowerCase().includes(needle));
  }, [faqQuery, faqs]);

  const categoryLabel = (value: SupportCategory): string =>
    value === "account"
      ? s.categoryAccount
      : value === "billing"
        ? s.categoryBilling
        : value === "learning"
          ? s.categoryLearning
          : value === "technical"
            ? s.categoryTechnical
            : value === "privacy"
              ? s.categoryPrivacy
              : s.categoryOther;

  const statusLabel = (value: SupportStatus): string =>
    value === "open" ? s.statusOpen : value === "answered" ? s.statusAnswered : s.statusClosed;

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ items: SupportRequest[] }>("/support/requests")
      .then((result) => {
        if (!cancelled) setItems(result.items);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setItemsError(errorMessage(loadError, s.myLoadError));
      })
      .finally(() => {
        if (!cancelled) setItemsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleReply(item: SupportRequest) {
    const text = (replyTexts[item.id] ?? "").trim();
    if (text.length < 5) {
      setReplyError(s.userReplyRequired);
      return;
    }
    setReplyBusyId(item.id);
    setReplyError(null);
    try {
      const updated = await apiFetch<SupportRequest>(`/support/requests/${item.id}/reply`, {
        method: "PATCH",
        body: { message: text },
      });
      setItems((current) => current.map((row) => (row.id === item.id ? updated : row)));
      setReplyTexts((current) => ({ ...current, [item.id]: "" }));
      setReplyOpenId(null);
    } catch (replyFailure) {
      setReplyError(errorMessage(replyFailure, s.userReplyError));
    } finally {
      setReplyBusyId(null);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const errors: { subject?: string; message?: string } = {};
    if (subject.trim().length < 3) errors.subject = s.subjectError;
    if (message.trim().length < 10) errors.message = s.messageError;
    setFieldErrors(errors);
    if (errors.subject || errors.message) return;

    setSending(true);
    setSendError(null);
    setSent(null);
    try {
      const created = await apiFetch<SupportRequest>("/support/requests", {
        method: "POST",
        body: {
          category,
          subject: subject.trim(),
          message: message.trim(),
        },
      });
      setSent(created);
      setItems((current) => [created, ...current]);
      setSubject("");
      setMessage("");
      setFieldErrors({});
    } catch (submitError) {
      setSendError(errorMessage(submitError, s.sendError));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="page-container">
      <div className="mx-auto max-w-4xl">
        <PageHeader icon="podcast" title={s.title} description={s.subtitle} />

        <Reveal y={10}>
          <Card className="relative overflow-hidden">
            <div
              aria-hidden
              className="pointer-events-none absolute -end-16 -top-20 h-44 w-44 rounded-full bg-primary/15 blur-3xl"
            />
            <div className="relative">
              <CardTitle className="text-lg">{s.heroTitle}</CardTitle>
              <p className="mt-2 max-w-2xl text-sm leading-7 text-text-muted">{s.heroBody}</p>
              <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
                <Link
                  href="/a/chat"
                  className="group flex items-center gap-3 rounded-[14px] border border-border bg-surface-2/45 p-3.5 transition-colors hover:border-primary/35 hover:bg-primary-soft/40"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-primary-soft text-link">
                    <Icon name="chat" size={18} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-text">{s.quickChat}</span>
                    <span className="mt-0.5 block text-[11px] text-text-muted">{s.quickChatHint}</span>
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => scrollToId("support-faq")}
                  className="group flex items-center gap-3 rounded-[14px] border border-border bg-surface-2/45 p-3.5 text-start transition-colors hover:border-primary/35 hover:bg-primary-soft/40"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent">
                    <Icon name="quiz" size={18} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-text">{s.quickFaq}</span>
                    <span className="mt-0.5 block text-[11px] text-text-muted">{s.quickFaqHint}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollToId("support-form")}
                  className="group flex items-center gap-3 rounded-[14px] border border-border bg-surface-2/45 p-3.5 text-start transition-colors hover:border-primary/35 hover:bg-primary-soft/40"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-aqua-soft text-aqua">
                    <Icon name="send" size={18} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-text">{s.quickForm}</span>
                    <span className="mt-0.5 block text-[11px] text-text-muted">{s.quickFormHint}</span>
                  </span>
                </button>
              </div>
              <p className="mt-4 flex items-center gap-1.5 text-[11px] text-text-muted">
                <Icon name="clock" size={13} />
                {s.responseNote}
              </p>
            </div>
          </Card>
        </Reveal>

        <section id="support-faq" className="mt-5 scroll-mt-24">
          <Reveal y={10} delay={0.03}>
            <Card>
              <CardTitle className="flex items-center gap-2">
                <Icon name="quiz" size={17} className="text-accent" />
                {s.faqTitle}
              </CardTitle>
              <div className="relative mt-4">
                <span className="pointer-events-none absolute inset-y-0 start-3.5 grid place-items-center text-text-muted">
                  <Icon name="search" size={16} />
                </span>
                <Input
                  aria-label={s.faqSearch}
                  placeholder={s.faqSearch}
                  value={faqQuery}
                  onChange={(event) => setFaqQuery(event.target.value)}
                  className="ps-10"
                />
              </div>
              {filteredFaqs.length === 0 ? (
                <p className="mt-4 text-sm text-text-muted">{s.faqEmpty}</p>
              ) : (
                <ul className="mt-3 divide-y divide-border/70">
                  {filteredFaqs.map((item) => {
                    const expanded = openFaq === item.index;
                    return (
                      <li key={item.q}>
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={`support-faq-${item.index}`}
                          onClick={() => setOpenFaq(expanded ? null : item.index)}
                          className="flex w-full items-center justify-between gap-3 px-1 py-3.5 text-start transition-colors hover:text-link"
                        >
                          <span className="text-sm font-bold text-text">{item.q}</span>
                          <Icon
                            name="chevron"
                            size={15}
                            className={`shrink-0 text-text-muted transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
                          />
                        </button>
                        {expanded ? (
                          <p
                            id={`support-faq-${item.index}`}
                            className="px-1 pb-4 text-sm leading-7 text-text-muted"
                          >
                            {item.a}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </Reveal>
        </section>

        <section id="support-form" className="mt-5 scroll-mt-24">
          <Reveal y={10} delay={0.05}>
            <Card>
              <CardTitle className="flex items-center gap-2">
                <Icon name="send" size={17} className="text-link" />
                {s.formTitle}
              </CardTitle>
              <CardDescription>{s.formBody}</CardDescription>

              {sent ? (
                <div className="mt-4 space-y-2">
                  <Alert tone="success">
                    <span className="font-bold">{s.sentTitle}</span>{" "}
                    {fill(s.sentBody, { reference: sent.id.slice(0, 8) })}
                  </Alert>
                </div>
              ) : null}
              {sendError ? (
                <Alert tone="error" className="mt-4">
                  {sendError}
                </Alert>
              ) : null}

              <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                <label className="flex w-full flex-col gap-1.5">
                  <span className="text-sm font-semibold text-text">{s.categoryLabel}</span>
                  <select
                    value={category}
                    onChange={(event) => setCategory(event.target.value as SupportCategory)}
                    className="h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-3.5 text-sm text-text transition-all duration-200 hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12"
                  >
                    {CATEGORIES.map((value) => (
                      <option key={value} value={value}>
                        {categoryLabel(value)}
                      </option>
                    ))}
                  </select>
                </label>

                <Input
                  label={s.subjectLabel}
                  placeholder={s.subjectPlaceholder}
                  value={subject}
                  maxLength={120}
                  error={fieldErrors.subject}
                  onChange={(event) => setSubject(event.target.value)}
                />
                <Textarea
                  label={s.messageLabel}
                  placeholder={s.messagePlaceholder}
                  value={message}
                  maxLength={2000}
                  error={fieldErrors.message}
                  hint={s.messageHint}
                  onChange={(event) => setMessage(event.target.value)}
                />

                <Button
                  type="submit"
                  loading={sending}
                  disabled={!hydrated}
                  icon={<Icon name="send" size={16} />}
                >
                  {s.send}
                </Button>
              </form>
            </Card>
          </Reveal>
        </section>

        <section className="mt-5">
          <Reveal y={10} delay={0.07}>
            <Card>
              <CardTitle className="flex items-center gap-2">
                <Icon name="clock" size={17} className="text-iris" />
                {s.myTitle}
              </CardTitle>
              {itemsError ? (
                <Alert tone="error" className="mt-4">
                  {itemsError}
                </Alert>
              ) : null}
              {itemsLoading ? (
                <p role="status" className="mt-4 text-sm text-text-muted">
                  {m.common.loading}
                </p>
              ) : items.length === 0 ? (
                <p className="mt-4 text-sm text-text-muted">{s.myEmpty}</p>
              ) : (
                <ul className="mt-3 divide-y divide-border/70">
                  {items.map((item) => (
                    <li key={item.id} className="py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-text">{item.subject}</p>
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            {categoryLabel(item.category)} · {formatDateTime(item.createdAt, locale)}
                          </p>
                        </div>
                        <Badge tone={STATUS_TONE[item.status]}>{statusLabel(item.status)}</Badge>
                      </div>
                      {item.userReply ? (
                        <div className="mt-2.5 rounded-[12px] border border-aqua/25 bg-aqua-soft/40 p-3">
                          <p className="text-[11px] font-bold text-aqua">
                            {s.userReplyTitle}
                            {item.userRepliedAt ? ` · ${formatDateTime(item.userRepliedAt, locale)}` : ""}
                          </p>
                          <p className="mt-1 whitespace-pre-line text-sm leading-6 text-text">{item.userReply}</p>
                        </div>
                      ) : null}
                      {item.adminNote ? (
                        <div className="mt-2.5 rounded-[12px] border border-primary/20 bg-primary-soft/40 p-3">
                          <p className="text-[11px] font-bold text-link">{s.adminNoteLabel}</p>
                          <p className="mt-1 whitespace-pre-line text-sm leading-6 text-text">{item.adminNote}</p>
                        </div>
                      ) : null}
                      {item.status !== "closed" ? (
                        <div className="mt-3">
                          {replyOpenId === item.id ? (
                            <div className="space-y-2">
                              <Textarea
                                aria-label={s.userReplyLabel}
                                placeholder={s.userReplyPlaceholder}
                                hint={s.userReplyHint}
                                rows={3}
                                maxLength={2000}
                                value={replyTexts[item.id] ?? ""}
                                onChange={(event) =>
                                  setReplyTexts((current) => ({ ...current, [item.id]: event.target.value }))
                                }
                              />
                              {replyError ? <Alert tone="error">{replyError}</Alert> : null}
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  size="sm"
                                  loading={replyBusyId === item.id}
                                  onClick={() => void handleReply(item)}
                                >
                                  {s.userReplySend}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setReplyOpenId(null);
                                    setReplyError(null);
                                  }}
                                >
                                  {m.common.cancel}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Icon name="edit" size={14} />}
                              onClick={() => {
                                setReplyOpenId(item.id);
                                setReplyError(null);
                              }}
                            >
                              {s.userReplyOpen}
                            </Button>
                          )}
                        </div>
                      ) : (
                        <p className="mt-2.5 text-[11px] text-text-muted">{s.userReplyClosed}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </Reveal>
        </section>

        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/a/chat" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <Icon name="chat" size={15} />
            {s.quickChat}
          </Link>
          <Link href="/a/profile" className={buttonClasses({ variant: "ghost", size: "sm" })}>
            <Icon name="user" size={15} />
            {s.profileLink}
          </Link>
        </div>
      </div>
    </div>
  );
}
