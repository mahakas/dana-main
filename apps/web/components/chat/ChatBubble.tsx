"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { compressIndexRanges, groupChatSources } from "@/lib/chat-sources";
import { fill } from "@/lib/i18n";
import { formatNumber, formatTime } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { ChatSource } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Icon, type IconName } from "@/components/ui/Icon";
import { RobotAvatar } from "@/components/ui/RobotAvatar";
import { RichText } from "./RichText";

/** دکمهٔ عملیات زیر پاسخ معلم (کپی، توضیح بیشتر، مثال مشابه). */
export function ChatActionButton({
  icon,
  children,
  onClick,
  disabled,
}: {
  icon: IconName;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  const label = typeof children === "string" ? children : undefined;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-border/80 bg-surface text-[11px] font-semibold text-text-muted transition-all hover:border-primary/35 hover:bg-primary-soft hover:text-link active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:w-auto sm:px-3"
    >
      <Icon name={icon} size={15} />
      <span className="sr-only sm:not-sr-only">{children}</span>
    </button>
  );
}

function MaterialsRow({
  materials,
  alignEnd,
}: {
  materials: { id: string; title: string }[];
  alignEnd?: boolean;
}) {
  const m = useMessages();
  return (
    <div className={cn("mt-2 flex flex-wrap gap-1.5", alignEnd && "ltr:justify-end rtl:justify-start")}>
      {materials.map((material) => (
        <span
          key={material.id}
          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/25 bg-primary-soft px-2.5 py-1 text-[11px] font-bold text-text"
        >
          <Icon name="file" size={12} className="shrink-0 text-link" />
          <span className="truncate">
            {m.chat.attachedLabel}: {material.title}
          </span>
        </span>
      ))}
    </div>
  );
}

function SourcesCard({ sources }: { sources: ChatSource[] }) {
  const m = useMessages();
  const locale = useLocale();
  const number = (value: number) => formatNumber(value, locale);
  const separator = locale === "fa" ? "، " : ", ";
  const groups = groupChatSources(sources);
  // بازه‌ها در متن راست‌به‌چپ با «تا» خوانده می‌شوند تا ترتیب رقم‌ها جابه‌جا نشود.
  const rangeText = (from: number, to: number): string =>
    from === to
      ? number(from)
      : locale === "fa"
        ? `${number(from)} تا ${number(to)}`
        : `${number(from)}–${number(to)}`;
  return (
    <section
      aria-label={m.chat.sourcesTitle}
      className="mt-3 rounded-[16px] border border-border/80 bg-surface/75 p-3 sm:p-3.5"
    >
      <div className="flex items-center gap-2 text-[11px] font-extrabold text-text-muted">
        <span
          aria-hidden
          className="grid h-5 w-5 shrink-0 place-items-center rounded-[7px] bg-primary-soft text-link"
        >
          <Icon name="book" size={12} />
        </span>
        <span>{m.chat.sourcesTitle}</span>
        <span className="ms-auto rounded-full border border-border/80 bg-surface-2/70 px-2 py-0.5 text-[10px] font-bold tabular-nums text-text-muted">
          {formatNumber(groups.length, locale)}
        </span>
      </div>
      <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
        {groups.map((group) => (
          <li
            key={group.key}
            className="flex items-start gap-2 rounded-[12px] border border-border/70 bg-surface-2/50 px-2.5 py-2"
          >
            <span className="mt-0.5 grid h-5 min-w-5 shrink-0 place-items-center rounded-[7px] bg-primary-soft px-1 text-[10px] font-extrabold tabular-nums text-link">
              {compressIndexRanges(group.indices)
                .map((range) => rangeText(range.from, range.to))
                .join(separator)}
            </span>
            <span className="min-w-0 flex-1 break-words text-xs leading-5">
              <span className="font-semibold text-text">{group.title}</span>
              {group.pages.length > 0 ? (
                <span className="text-[10.5px] text-text-muted">
                  {" · "}
                  {fill(m.chat.sourcePages, {
                    pages: group.pages.map(number).join(separator),
                  })}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ChatBubble({
  role,
  content,
  name,
  streaming = false,
  partial = false,
  createdAt,
  sources,
  materials,
  actions,
  banner,
  className,
}: {
  role: "user" | "assistant";
  content: string;
  name: string;
  streaming?: boolean;
  partial?: boolean;
  /** نشان (مثلاً هشدار «پاسخ از خارج کتاب») بالای متن پاسخ. */
  banner?: ReactNode;
  /** زمان ثبت پیام (ISO)؛ در صورت وجود کنار نام نمایش داده می‌شود. */
  createdAt?: string;
  sources?: ChatSource[];
  materials?: { id: string; title: string }[];
  actions?: ReactNode;
  className?: string;
}) {
  const m = useMessages();
  const locale = useLocale();
  const isUser = role === "user";
  const time = createdAt ? formatTime(createdAt, locale) : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
      className={cn("flex w-full items-start gap-2.5 sm:gap-3.5", isUser ? "ltr:flex-row-reverse" : "rtl:flex-row-reverse", className)}
      role={isUser ? undefined : "article"}
      aria-label={isUser ? undefined : name}
      data-role={role}
    >
      {isUser ? (
        <span
          aria-hidden
          className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-accent to-streak text-xs font-extrabold text-on-accent shadow-sm sm:h-9 sm:w-9 sm:rounded-[12px]"
        >
          {name.trim().charAt(0) || m.chat.you.charAt(0)}
        </span>
      ) : (
        <RobotAvatar size="sm" className="mt-0.5" />
      )}
      <div className={cn("min-w-0 flex-1", isUser && "flex flex-col ltr:items-end rtl:items-start")}>
        <div
          className={cn(
            "mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 px-0.5 text-[11px]",
            isUser && "ltr:justify-end rtl:justify-start",
          )}
        >
          <span className={cn("font-extrabold", isUser ? "text-text-muted" : "text-text")}>{name}</span>
          {time ? (
            <time dateTime={createdAt} className="text-[10.5px] tabular-nums text-text-muted">
              {time}
            </time>
          ) : null}
          {partial ? <Badge tone="warning">{m.chat.partialReply}</Badge> : null}
        </div>

        {isUser ? (
          <div className="max-w-[min(100%,640px)] rounded-[20px] ltr:rounded-se-[6px] rtl:rounded-ss-[6px] border border-primary/25 bg-gradient-to-br from-primary-soft via-primary-soft/90 to-iris-soft/75 px-3.5 py-2.5 text-text shadow-[0_14px_32px_-24px_rgb(var(--primary)/0.6)] sm:px-4 sm:py-3">
            <RichText content={content} className="text-[13.5px] leading-7 sm:text-sm" />
          </div>
        ) : (
          <div
            className={cn(
              "surface-card relative rounded-[20px] ltr:rounded-ss-[6px] rtl:rounded-se-[6px] px-3.5 py-3 sm:px-5 sm:py-5",
              streaming && !content && "py-4 sm:py-4",
            )}
          >
            {banner ? <div className="mb-2">{banner}</div> : null}
            {content ? (
              <RichText content={content} className="text-[13.5px] leading-7 sm:text-sm" />
            ) : null}
            {streaming ? (
              content ? (
                <span className="caret" aria-hidden />
              ) : (
                <span
                  className="inline-flex items-center gap-2.5 py-0.5 text-xs font-semibold text-text-muted"
                  aria-label={m.chat.thinking}
                  role="status"
                >
                  <span
                    aria-hidden
                    className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-primary to-iris text-white"
                  >
                    <Icon name="spark" size={13} className="animate-pulse" />
                  </span>
                  <span>{m.chat.thinking}</span>
                  <span aria-hidden className="inline-flex items-center gap-1">
                    <span className="typing-dot" />
                    <span className="typing-dot" />
                    <span className="typing-dot" />
                  </span>
                </span>
              )
            ) : null}
          </div>
        )}

        {materials && materials.length > 0 ? (
          <MaterialsRow materials={materials} alignEnd={isUser} />
        ) : null}

        {!isUser && sources && sources.length > 0 ? <SourcesCard sources={sources} /> : null}

        {actions ? (
          <div
            className={cn("mt-2.5 flex flex-wrap items-center gap-1.5", isUser && "ltr:justify-end rtl:justify-start")}
            role="group"
            aria-label={isUser ? undefined : m.chat.answerActions}
          >
            {actions}
          </div>
        ) : null}
      </div>
    </motion.div>
  );
}
