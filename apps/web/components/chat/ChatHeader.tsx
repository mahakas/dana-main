"use client";

import { fill } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import { Icon } from "@/components/ui/Icon";
import { RobotAvatar } from "@/components/ui/RobotAvatar";
import { cn } from "@/lib/cn";

export interface ChatHeaderProps {
  threadTitle: string | null;
  hasActiveThread: boolean;
  streaming: boolean;
  usage: { used: number; total: number } | null;
  threadCount: number;
  creatingThread: boolean;
  threadsOpen: boolean;
  onOpenThreads: () => void;
  onNewThread: () => void;
  /** راهنمای کوتاه زیر عنوان؛ از پایین چت‌باکس به اینجا منتقل شده تا فضا آزاد شود. */
  hint?: string;
}

/**
 * هدر فضای چت: هویت واقعی دانا (نام و نشان برند)، وضعیت زندهٔ پاسخ‌گویی،
 * گفتگوی جاری، سهمیهٔ پیام امروز و دکمهٔ گفتگوی جدید؛ همه از داده و state واقعی.
 */
export function ChatHeader({
  threadTitle,
  hasActiveThread,
  streaming,
  usage,
  threadCount,
  creatingThread,
  threadsOpen,
  onOpenThreads,
  onNewThread,
  hint,
}: ChatHeaderProps) {
  const m = useMessages();
  const locale = useLocale();
  const usagePercent = usage && usage.total > 0 ? Math.min(100, Math.max(0, (usage.used / usage.total) * 100)) : 0;

  return (
    <header className="relative z-20 shrink-0 border-b border-border/70 bg-surface/75 backdrop-blur-xl">
      <div className="flex h-[54px] items-center gap-2 px-3 sm:h-[76px] sm:gap-3 sm:px-5">
        <button
          type="button"
          onClick={onOpenThreads}
          aria-label={m.chat.showThreads}
          aria-haspopup="dialog"
          aria-expanded={threadsOpen}
          className="relative grid h-12 w-12 shrink-0 place-items-center rounded-[12px] border border-border bg-surface text-text-muted transition-colors hover:border-primary/40 hover:text-text md:hidden"
        >
          <Icon name="chat" size={17} />
          {threadCount > 0 ? (
            <span className="absolute -end-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9px] font-bold tabular-nums text-white">
              {formatNumber(threadCount, locale)}
            </span>
          ) : null}
        </button>

        <span aria-hidden className="relative h-9 w-9 shrink-0 sm:h-14 sm:w-14">
          <RobotAvatar size="md" className="!h-full !w-full" />
          <span
            className={cn(
              "absolute -bottom-0.5 -end-0.5 h-3 w-3 rounded-full border-2 border-surface",
              streaming ? "animate-pulse bg-gold" : "bg-aqua",
            )}
          />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-sm font-extrabold text-text sm:text-[15px]">{m.chat.teacher}</h1>
            <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-border/80 bg-surface-2/70 px-2 py-0.5 text-[10px] font-semibold text-text-muted xl:inline-flex">
              <span
                aria-hidden
                className={cn("h-1.5 w-1.5 rounded-full", streaming ? "animate-pulse bg-gold" : "bg-aqua")}
              />
              {streaming ? m.chat.statusStreaming : m.chat.statusReady}
            </span>
          </div>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-text-muted">
            <Icon name="chat" size={11} className="shrink-0 text-link" />
            <span className="truncate">
              {hasActiveThread ? (threadTitle ?? m.chat.newThreadTitle) : m.chat.subtitle}
            </span>
            {hint ? (
              <>
                <span aria-hidden className="hidden text-border-strong sm:inline">
                  ·
                </span>
                <span className="hidden truncate text-[10.5px] text-text-muted/80 sm:inline">{hint}</span>
              </>
            ) : null}
          </p>
        </div>

        {usage ? (
          <span
            title={m.chat.usageLabel}
            aria-label={m.chat.usageLabel}
            className="hidden shrink-0 items-center gap-2 rounded-full border border-border/80 bg-surface-2/60 px-2.5 py-1.5 text-[10.5px] font-semibold text-text-muted sm:inline-flex"
          >
            <Icon name="chat" size={12} className="shrink-0 text-link" />
            <span className="hidden whitespace-nowrap xl:inline">
              {fill(m.chat.usage, {
                used: formatNumber(usage.used, locale),
                total: formatNumber(usage.total, locale),
              })}
            </span>
            <span className="whitespace-nowrap tabular-nums xl:hidden">
              {fill(m.chat.usageCompact, {
                used: formatNumber(usage.used, locale),
                total: formatNumber(usage.total, locale),
              })}
            </span>
            <span aria-hidden className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-surface-3 xl:block">
              <span
                className="block h-full rounded-full bg-gradient-to-r from-primary to-iris"
                style={{ width: `${usagePercent}%` }}
              />
            </span>
          </span>
        ) : null}

        <button
          type="button"
          onClick={onNewThread}
          disabled={creatingThread}
          aria-label={m.chat.newThread}
          title={m.chat.newThread}
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center gap-1.5 rounded-[13px] border border-primary/25 bg-primary-soft text-[11px] font-bold text-link transition-colors hover:border-primary/45 hover:bg-primary-soft/80 disabled:cursor-not-allowed disabled:opacity-50 md:hidden"
        >
          {creatingThread ? (
            <span
              aria-hidden
              className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary"
            />
          ) : (
            <Icon name="plus" size={16} />
          )}
        </button>
      </div>
    </header>
  );
}
