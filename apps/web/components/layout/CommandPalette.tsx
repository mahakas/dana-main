"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "@/components/ui/Icon";
import type { IconName } from "@/components/ui/Icon";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useMessages } from "@/lib/locale-context";
import type { ChatThread, Material, Paged } from "@/lib/types";
import { buildNavGroups } from "./nav";

interface ResultItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: IconName;
  href: string;
}

/**
 * جستجوی سراسری (Ctrl/Cmd+K): پرش سریع بین صفحه‌ها + جستجوی واقعی در
 * گفتگوها (API چت) و مواد درسی کاربر (فیلتر عنوان از API مواد).
 */
export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const m = useMessages();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);

  const pages = useMemo<ResultItem[]>(() => {
    const groups = buildNavGroups(m);
    return groups.flatMap((group) =>
      group.items.map((item) => ({
        id: `page-${item.href}`,
        group: group.label,
        label: item.label,
        icon: item.icon,
        href: item.href,
      })),
    );
  }, [m]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    setThreads([]);
    setSearching(false);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    let cancelled = false;
    apiFetch<Paged<Material>>("/materials?limit=50")
      .then((page) => {
        if (!cancelled) setMaterials(page.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open]);

  const trimmed = query.trim();

  useEffect(() => {
    if (!open || trimmed.length < 2) {
      setThreads([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      apiFetch<Paged<ChatThread>>(`/chat/threads?limit=6&q=${encodeURIComponent(trimmed)}`)
        .then((page) => {
          if (!cancelled) setThreads(page.items);
        })
        .catch(() => {
          if (!cancelled) setThreads([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, trimmed]);

  const results = useMemo<ResultItem[]>(() => {
    const lower = trimmed.toLowerCase();
    const pageMatches = pages.filter(
      (page) => !lower || page.label.toLowerCase().includes(lower) || page.href.toLowerCase().includes(lower),
    );
    const threadItems: ResultItem[] = threads.map((thread) => ({
      id: `thread-${thread.id}`,
      group: m.shell.searchThreads,
      label: thread.title || m.chat.newThreadTitle,
      icon: "chat",
      href: `/a/chat?thread=${encodeURIComponent(thread.id)}`,
    }));
    const materialItems: ResultItem[] =
      lower.length >= 2
        ? materials
            .filter((material) => material.title.toLowerCase().includes(lower))
            .slice(0, 5)
            .map((material) => ({
              id: `material-${material.id}`,
              group: m.shell.searchMaterials,
              label: material.title,
              icon: "file",
              href: `/a/materials?highlight=${encodeURIComponent(material.id)}`,
            }))
        : [];
    return [...pageMatches.slice(0, trimmed ? 8 : 20), ...threadItems, ...materialItems];
  }, [m, materials, pages, threads, trimmed]);

  useEffect(() => {
    setActive(0);
  }, [trimmed, threads.length]);

  const navigate = useCallback(
    (item: ResultItem | undefined) => {
      if (!item) return;
      onClose();
      router.push(item.href);
    },
    [onClose, router],
  );

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (results.length === 0 ? 0 : (index + 1) % results.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (results.length === 0 ? 0 : (index - 1 + results.length) % results.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      navigate(results[active]);
    }
  }

  let lastGroup = "";

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[90] flex items-start justify-center px-3 pt-[12vh] sm:px-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button
            type="button"
            aria-label={m.shell.closeSearch}
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-overlay/60 backdrop-blur-sm"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={m.shell.searchLabel}
            initial={{ opacity: 0, y: -10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            className="glass-panel relative w-full max-w-xl overflow-hidden rounded-xl shadow-lg"
          >
            <div className="flex items-center gap-3 border-b border-border/70 px-4">
              <Icon name="search" size={18} className="shrink-0 text-text-muted" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder={m.shell.searchType}
                aria-label={m.shell.searchLabel}
                role="combobox"
                aria-expanded="true"
                aria-controls="dana-search-results"
                className="h-14 min-w-0 flex-1 bg-transparent text-sm text-text placeholder:text-text-muted/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                className="kbd shrink-0"
                aria-label={m.shell.closeSearch}
              >
                Esc
              </button>
            </div>

            <div
              id="dana-search-results"
              role="listbox"
              className="max-h-[56vh] overflow-y-auto p-2"
            >
              {results.length === 0 ? (
                <p className="px-3 py-10 text-center text-sm text-text-muted">
                  {searching ? m.common.loading : m.shell.searchEmpty}
                </p>
              ) : (
                results.map((item, index) => {
                  const showGroup = item.group !== lastGroup;
                  lastGroup = item.group;
                  return (
                    <div key={item.id}>
                      {showGroup ? (
                        <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wider text-text-muted/80">
                          {item.group}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        role="option"
                        aria-selected={active === index}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => navigate(item)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-start text-sm transition-colors",
                          active === index
                            ? "bg-primary-soft text-text"
                            : "text-text-muted hover:bg-surface-2 hover:text-text",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-border bg-surface",
                            active === index && "border-primary/30 text-link",
                          )}
                        >
                          <Icon name={item.icon} size={15} />
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                        <Icon name="arrow" size={14} className="shrink-0 rotate-180 opacity-50 rtl:rotate-0" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border/70 px-4 py-2 text-[10px] text-text-muted">
              <span>{m.shell.searchHint}</span>
              {searching ? <span>{m.common.loading}</span> : <span className="kbd">Ctrl K</span>}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
