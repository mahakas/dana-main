"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDateTime, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { NotificationItem, NotificationsResponse } from "@/lib/types";

/**
 * زنگولهٔ اعلان هدر: شمار نخوانده‌ها، فهرست کوتاه و علامت‌زدن خوانده‌شده.
 * هر ۶۰ ثانیه و با برگشت به تب یا رویداد dana:notifications-updated تازه می‌شود.
 */
export function NotificationBell() {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const result = await apiFetch<NotificationsResponse>("/notifications?limit=20");
      setItems(result.items);
      setUnread(result.unread);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    const onFocus = () => void load();
    const onUpdate = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener("dana:notifications-updated", onUpdate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("dana:notifications-updated", onUpdate);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    void load();
    function onPointer(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, load]);

  async function markAll() {
    try {
      await apiFetch("/notifications/read-all", { method: "POST" });
    } catch {
      // بی‌صدا: فهرست بعدی وضعیت واقعی سرور را نشان می‌دهد.
    }
    await load();
  }

  async function openItem(item: NotificationItem) {
    if (!item.readAt) {
      try {
        await apiFetch(`/notifications/${item.id}/read`, { method: "PATCH" });
      } catch {
        // باز کردن لینک نباید به دلیل خطای علامت‌زدن متوقف شود.
      }
    }
    setOpen(false);
    void load();
    if (item.link && item.link.startsWith("/")) router.push(item.link);
  }

  return (
    <div className="relative shrink-0" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={m.notifications.aria}
        aria-haspopup="menu"
        aria-expanded={open}
        className="relative grid h-12 w-12 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-2 hover:text-text sm:h-10 sm:w-10"
      >
        <Icon name="bell" size={19} />
        {unread > 0 ? (
          <span className="absolute -end-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white">
            {unread > 9 ? "9+" : formatNumber(unread, locale)}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={m.notifications.title}
          className="absolute end-0 top-[calc(100%+10px)] z-50 w-[min(360px,88vw)] overflow-hidden rounded-[18px] border border-border bg-surface shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
            <span className="text-sm font-extrabold text-text">{m.notifications.title}</span>
            {unread > 0 ? (
              <button
                type="button"
                onClick={() => void markAll()}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-link hover:opacity-80"
              >
                <Icon name="check" size={13} />
                {m.notifications.markAll}
              </button>
            ) : null}
          </div>

          <div className="max-h-80 overflow-y-auto overscroll-contain">
            {error && items.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-text-muted">{m.notifications.error}</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-text-muted">{m.notifications.empty}</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void openItem(item)}
                      className={cn(
                        "flex w-full items-start gap-2.5 px-4 py-3 text-start transition-colors hover:bg-surface-2/70",
                        !item.readAt && "bg-primary-soft/30",
                      )}
                    >
                      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[9px] border border-border bg-surface-2 text-text-muted">
                        <Icon name="bell" size={13} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-text">{item.title}</span>
                        {item.body ? (
                          <span className="mt-0.5 line-clamp-2 block text-[11px] leading-5 text-text-muted">
                            {item.body}
                          </span>
                        ) : null}
                        <span className="mt-1 block text-[10px] text-text-muted">
                          {formatDateTime(item.createdAt, locale)}
                        </span>
                      </span>
                      {!item.readAt ? (
                        <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
