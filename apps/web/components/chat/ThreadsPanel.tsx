"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { formatDate, formatNumber } from "@/lib/format";
import { useHydrated } from "@/lib/use-hydrated";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { ChatThread } from "@/lib/types";

export interface ThreadsPanelProps {
  threads: ChatThread[];
  activeId: string | null;
  loading: boolean;
  error: string | null;
  creating: boolean;
  search: string;
  onSearch: (value: string) => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRetry: () => void;
  onRename: (id: string, title: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onTogglePin: (id: string, pinned: boolean) => Promise<boolean>;
  /** در کشوی موبایل، دکمهٔ بستن در هدر پنل نمایش داده می‌شود. */
  onClose?: () => void;
}

interface ThreadSection {
  id: "pinned" | "rest" | "search";
  label: string;
  icon?: IconName;
  items: ChatThread[];
}

/**
 * پنل اختصاصی گفتگوها: جستجو/ساخت گفتگوی جدید، تفکیک پین‌شده‌ها از بقیه،
 * نمایش گفتگوی فعال، و عملیات واقعی هر گفتگو (پین، تغییر نام، حذف).
 * داده‌ها همان خروجی API واقعی `/chat/threads` هستند.
 */
export function ThreadsPanel({
  threads,
  activeId,
  loading,
  error,
  creating,
  search,
  onSearch,
  onSelect,
  onNew,
  onRetry,
  onRename,
  onDelete,
  onTogglePin,
  onClose,
}: ThreadsPanelProps) {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const query = search.trim();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // جستجو سمت سرور انجام می‌شود؛ threads همین حالا فیلترشده از API آمده است.
  const filtered = threads;
  const pinnedThreads = filtered.filter((thread) => thread.pinnedAt);
  const restThreads = filtered.filter((thread) => !thread.pinnedAt);
  const sections: ThreadSection[] = [];
  if (query) {
    if (filtered.length > 0) {
      sections.push({ id: "search", label: m.chat.searchResults, items: filtered });
    }
  } else {
    if (pinnedThreads.length > 0) {
      sections.push({ id: "pinned", label: m.chat.pinnedSection, icon: "pin", items: pinnedThreads });
    }
    if (restThreads.length > 0) {
      sections.push({ id: "rest", label: m.chat.threadsSection, items: restThreads });
    }
  }

  // بستن منوی سه‌نقطه با Escape و برگرداندن فوکوس به دکمه‌اش (الگوی منوی WAI-ARIA).
  useEffect(() => {
    const openId = openMenuId;
    if (!openId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenMenuId(null);
      menuButtonRefs.current[openId]?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openMenuId]);

  async function submitRename(id: string) {
    const title = draftTitle.trim();
    if (!title || title.length > 120) return;
    setBusyId(id);
    const ok = await onRename(id, title);
    setBusyId(null);
    if (ok) setEditingId(null);
  }

  async function submitDelete(id: string) {
    setBusyId(id);
    const ok = await onDelete(id);
    setBusyId(null);
    if (ok) setConfirmingId(null);
  }

  async function submitTogglePin(thread: ChatThread) {
    setBusyId(thread.id);
    const ok = await onTogglePin(thread.id, !thread.pinned);
    setBusyId(null);
    if (ok) setOpenMenuId(null);
  }

  const menuItemClasses =
    "flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-start text-xs font-medium text-text transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 disabled:opacity-50";

  return (
    <div className="relative flex h-full w-full min-w-0 flex-col">
      {openMenuId !== null ? (
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setOpenMenuId(null)}
          className="fixed inset-0 z-20 cursor-default"
        />
      ) : null}

      <div className="relative z-30 shrink-0 border-b border-border/70 px-4 pb-4 pt-5 sm:px-5 sm:pb-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex min-w-0 items-center gap-3 text-lg font-extrabold text-text sm:text-xl">
            <span
              aria-hidden
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-primary-soft text-link"
            >
              <Icon name="chat" size={19} />
            </span>
            <span className="truncate">{m.chat.threads}</span>
            {threads.length > 0 ? <Badge tone="primary">{formatNumber(threads.length, locale)}</Badge> : null}
          </h2>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              autoFocus
              aria-label={m.common.close}
              title={m.common.close}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-[11px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text sm:h-9 sm:w-9"
            >
              <Icon name="close" size={17} />
            </button>
          ) : null}
        </div>

        <Button
          fullWidth
          size="md"
          className="mt-5"
          onClick={onNew}
          loading={creating}
          icon={<Icon name="plus" size={15} />}
        >
          {m.chat.newThread}
        </Button>

        <div className="relative mt-3.5">
          <Icon
            name="search"
            size={14}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-text-muted"
          />
          <input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder={m.chat.searchThreads}
            aria-label={m.chat.searchThreads}
            className="h-11 w-full rounded-[12px] border border-border bg-surface-2/60 pe-10 ps-10 text-sm text-text transition-colors placeholder:text-text-muted/70 focus:border-primary/50 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
          {search.length > 0 ? (
            <button
              type="button"
              onClick={() => onSearch("")}
              aria-label={m.chat.clearSearch}
              title={m.chat.clearSearch}
              className="absolute end-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface hover:text-text"
            >
              <Icon name="close" size={13} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="relative min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto px-3.5 py-4 sm:px-4">
        {loading ? (
          <div className="space-y-2.5 px-0.5" role="status" aria-label={m.common.loading}>
            {[0, 1, 2, 3, 4].map((item) => (
              <div
                key={item}
                className="flex items-center gap-3 rounded-[16px] border border-border/70 bg-surface/60 p-3"
              >
                <span className="h-9 w-9 shrink-0 animate-pulse rounded-[10px] bg-surface-2" />
                <span className="min-w-0 flex-1 space-y-1.5">
                  <span className="block h-2.5 w-3/4 animate-pulse rounded-full bg-surface-2" />
                  <span className="block h-2 w-1/2 animate-pulse rounded-full bg-surface-2/70" />
                </span>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="px-0.5">
            <Alert
              tone="error"
              action={
                <Button size="sm" variant="ghost" onClick={onRetry}>
                  {m.common.retry}
                </Button>
              }
            >
              {error}
            </Alert>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mx-0.5 mt-3 rounded-[18px] border border-dashed border-border-strong/70 bg-surface/40 px-4 py-8 text-center">
            <span className="mx-auto grid h-11 w-11 place-items-center rounded-[14px] bg-surface-2 text-text-muted">
              <Icon name={query ? "search" : "chat"} size={18} />
            </span>
            <p className="mt-3 text-xs font-semibold leading-6 text-text-muted">
              {query ? m.chat.noThreadMatches : m.chat.emptyThreads}
            </p>
            {!query ? (
              <p className="mt-1 text-[11px] leading-5 text-text-muted/85">{m.chat.emptyThreadsBody}</p>
            ) : (
              <button
                type="button"
                onClick={() => onSearch("")}
                className="mt-3 inline-flex h-8 items-center rounded-full border border-border bg-surface px-3 text-[11px] font-semibold text-text-muted transition-colors hover:border-primary/35 hover:text-link"
              >
                {m.chat.clearSearch}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {sections.map((section) => (
              <div key={section.id}>
                <div className="flex items-center justify-between gap-2 px-2 pb-2.5 text-[11px] font-bold text-text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    {section.icon ? <Icon name={section.icon} size={11} /> : null}
                    {section.label}
                  </span>
                  <span className="rounded-full border border-border/70 bg-surface-2/70 px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums">
                    {formatNumber(section.items.length, locale)}
                  </span>
                </div>
                <ul className="space-y-2">
                  {section.items.map((thread) => {
                    const active = thread.id === activeId;
                    const busy = busyId === thread.id;
                    const menuOpen = openMenuId === thread.id;
                    const pinLabel = thread.pinned ? m.chat.unpinThread : m.chat.pinThread;
                    return (
                      <Fragment key={thread.id}>
                        <li className="relative">
                          <div
                            className={cn(
                              "group relative flex w-full min-w-0 items-center gap-1.5 rounded-[18px] border p-1.5 transition-all",
                              active
                                ? "border-primary/35 bg-surface shadow-[0_12px_30px_-22px_rgb(var(--primary)/0.7)]"
                                : "border-border/70 bg-surface/55 hover:border-border-strong hover:bg-surface/90",
                            )}
                          >
                            {active ? (
                              <span
                                aria-hidden
                                className="absolute inset-y-3 start-0 w-[3px] rounded-full bg-gradient-to-b from-primary to-iris"
                              />
                            ) : null}
                            <button
                              type="button"
                              onClick={() => onSelect(thread.id)}
                              aria-current={active ? "true" : undefined}
                              data-thread-id={thread.id}
                              className={cn(
                                "flex min-h-[58px] min-w-0 flex-1 items-center gap-3 rounded-[13px] px-2.5 py-2.5 text-start transition-colors",
                                active ? "font-bold text-text" : "text-text-muted group-hover:text-text",
                              )}
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "grid h-10 w-10 shrink-0 place-items-center rounded-[13px] transition-colors",
                                  active ? "bg-primary-soft text-link" : "bg-surface-2 text-text-muted group-hover:text-text",
                                )}
                              >
                                <Icon name="chat" size={17} />
                              </span>
                              <span className="flex min-w-0 flex-1 flex-col justify-center gap-1">
                                <span className="flex min-w-0 items-center gap-1.5 text-sm leading-5">
                                  {thread.pinned ? (
                                    <Icon
                                      name="pin"
                                      size={12}
                                      className="shrink-0 text-link"
                                      fill="currentColor"
                                    />
                                  ) : null}
                                  <span className="truncate">{thread.title ?? m.chat.newThreadTitle}</span>
                                </span>
                                <span className="flex items-center gap-1.5 text-[11px] font-normal leading-4 text-text-muted">
                                  <Icon name="clock" size={11} className="shrink-0" />
                                  <span className="truncate">
                                    {formatDate(thread.lastMessageAt ?? thread.createdAt, locale)}
                                  </span>
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-pressed={thread.pinned}
                              aria-label={pinLabel}
                              title={pinLabel}
                              disabled={busy}
                              onClick={() => void submitTogglePin(thread)}
                              className={cn(
                                "hidden h-8 w-8 shrink-0 place-items-center rounded-[10px] transition-colors disabled:opacity-50 sm:grid",
                                thread.pinned
                                  ? "text-primary hover:bg-surface"
                                  : "text-text-muted opacity-0 hover:bg-surface hover:text-text group-hover:opacity-100 focus-visible:opacity-100",
                              )}
                            >
                              <Icon name="pin" size={13} fill={thread.pinned ? "currentColor" : "none"} />
                            </button>
                            <div className="relative shrink-0">
                              <button
                                type="button"
                                ref={(element) => {
                                  menuButtonRefs.current[thread.id] = element;
                                }}
                                aria-haspopup="menu"
                                aria-expanded={menuOpen}
                                aria-label={m.chat.threadMenu}
                                title={m.chat.threadMenu}
                                disabled={busy}
                                onClick={() => setOpenMenuId(menuOpen ? null : thread.id)}
                                className={cn(
                                  "grid h-9 w-9 place-items-center rounded-[11px] transition-colors disabled:opacity-50",
                                  menuOpen
                                    ? "bg-surface-2 text-text"
                                    : "text-text-muted hover:bg-surface-2 hover:text-text",
                                )}
                              >
                                <Icon name="dots" size={14} />
                              </button>
                              {menuOpen ? (
                                <div
                                  role="menu"
                                  aria-label={m.chat.threadMenu}
                                  className="absolute end-0 top-11 z-30 w-48 rounded-[14px] border border-border bg-surface p-1.5 shadow-lg"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={busy}
                                    className={menuItemClasses}
                                    onClick={() => void submitTogglePin(thread)}
                                  >
                                    <Icon
                                      name="pin"
                                      size={13}
                                      fill={thread.pinned ? "currentColor" : "none"}
                                      className={thread.pinned ? "text-primary" : undefined}
                                    />
                                    {pinLabel}
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={busy}
                                    className={menuItemClasses}
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setConfirmingId(null);
                                      setEditingId(thread.id);
                                      setDraftTitle(thread.title ?? "");
                                    }}
                                  >
                                    <Icon name="edit" size={13} />
                                    {m.chat.renameThread}
                                  </button>
                                  <div className="my-1 border-t border-border" role="separator" />
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={busy}
                                    className={cn(menuItemClasses, "text-danger hover:bg-danger/10")}
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setEditingId(null);
                                      setConfirmingId(thread.id);
                                    }}
                                  >
                                    <Icon name="trash" size={13} />
                                    {m.chat.deleteThread}
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </div>

                          {editingId === thread.id ? (
                            <form
                              className="mt-1.5 flex items-center gap-1.5 rounded-[12px] border border-primary/25 bg-surface p-1.5 shadow-sm"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void submitRename(thread.id);
                              }}
                            >
                              <input
                                autoFocus
                                value={draftTitle}
                                maxLength={120}
                                onChange={(event) => setDraftTitle(event.target.value)}
                                aria-label={m.chat.renameThread}
                                className="h-9 min-w-0 flex-1 rounded-[9px] border border-border bg-surface-2/60 px-2.5 text-xs text-text focus:border-primary focus:bg-surface focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={busy || !draftTitle.trim() || !hydrated}
                                className="h-9 shrink-0 rounded-[9px] bg-primary px-2.5 text-[11px] font-bold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
                              >
                                {m.common.save}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setEditingId(null)}
                                className="h-9 shrink-0 rounded-[9px] px-2 text-[11px] text-text-muted transition-colors hover:text-text disabled:opacity-50"
                              >
                                {m.common.cancel}
                              </button>
                            </form>
                          ) : null}

                          {confirmingId === thread.id ? (
                            <div className="mt-1.5 flex items-center gap-2 rounded-[12px] border border-danger/25 bg-danger/5 px-2.5 py-2 text-[11px] text-text-muted">
                              <span className="flex-1 leading-5">{m.chat.deleteThreadConfirm}</span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void submitDelete(thread.id)}
                                className="shrink-0 rounded-[9px] bg-danger px-2.5 py-1.5 font-bold text-white transition-all hover:brightness-110 disabled:opacity-50"
                              >
                                {m.common.delete}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmingId(null)}
                                className="shrink-0 rounded-[9px] px-2 py-1.5 transition-colors hover:text-text disabled:opacity-50"
                              >
                                {m.common.cancel}
                              </button>
                            </div>
                          ) : null}
                        </li>
                      </Fragment>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
