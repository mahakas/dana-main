"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { UserAvatar } from "@/components/ui/Avatar";
import { Skeleton } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatNumber } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { LeaderboardResponse } from "@/lib/types";

/** کارت جدول امتیاز داشبورد: ۵ نفر اول و رتبهٔ خود کاربر. */
export function LeaderboardCard() {
  const m = useMessages();
  const locale = useLocale();
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<LeaderboardResponse>("/gamification/leaderboard")
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <section className="surface-card p-5 text-xs text-text-muted sm:p-6">{m.leaderboard.error}</section>
    );
  }
  if (!data) {
    return (
      <section className="surface-card p-5 sm:p-6" aria-busy="true">
        <Skeleton className="h-5 w-32" />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      </section>
    );
  }
  if (!data.enabled) return null;

  const top = data.items.slice(0, 5);

  return (
    <section className="surface-card p-5 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
          <Icon name="trophy" size={18} className="text-accent" />
          {m.leaderboard.title}
        </h2>
      </div>
      <p className="mt-1 text-[11px] text-text-muted">{m.leaderboard.hint}</p>

      {top.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-border bg-surface-2/40 px-4 py-6 text-center text-xs text-text-muted">
          {m.leaderboard.empty}
        </p>
      ) : (
        <ul className="mt-4 space-y-1.5">
          {top.map((entry) => (
            <li
              key={`${entry.rank}-${entry.name}`}
              className={cn(
                "flex items-center gap-2.5 rounded-[12px] px-2 py-1.5",
                entry.isMe ? "bg-primary-soft/60" : "hover:bg-surface-2/60",
              )}
            >
              <span
                className={cn(
                  "grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-extrabold tabular-nums",
                  entry.rank === 1
                    ? "bg-gold-soft text-accent"
                    : entry.rank === 2
                      ? "bg-surface-2 text-text"
                      : entry.rank === 3
                        ? "bg-warning/15 text-warning"
                        : "text-text-muted",
                )}
              >
                {formatNumber(entry.rank, locale)}
              </span>
              <UserAvatar avatar={entry.avatar} name={entry.name} size={26} />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-text">
                {entry.name || "—"}
                {entry.isMe ? (
                  <span className="ms-1.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold text-link">
                    {m.leaderboard.you}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-[11px] font-bold tabular-nums text-text-muted">
                {formatNumber(entry.xp, locale)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {data.me ? (
        <p className="mt-3 border-t border-border/70 pt-3 text-[11px] font-semibold text-text-muted">
          {fill(m.leaderboard.myRank, {
            rank: formatNumber(data.me.rank, locale),
            xp: formatNumber(data.me.xp, locale),
          })}
        </p>
      ) : null}
    </section>
  );
}
