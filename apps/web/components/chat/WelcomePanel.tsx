"use client";

import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { useLocale, useMessages } from "@/lib/locale-context";
import { Icon, type IconName } from "@/components/ui/Icon";
import { RobotAvatar } from "@/components/ui/RobotAvatar";

interface Suggestion {
  text: string;
  icon: IconName;
  tone: string;
}

/**
 * حالت خوش‌آمد چت وقتی هنوز پیامی در گفتگو نیست؛ فقط سه پیشنهاد واقعی
 * موجود در دیکشنری را نشان می‌دهد و با کلیک همان مسیر ارسال واقعی اجرا می‌شود.
 */
export function WelcomePanel({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  const m = useMessages();
  const locale = useLocale();
  const suggestions: Suggestion[] = [
    { text: m.chat.suggestion1, icon: "spark", tone: "bg-primary-soft text-link" },
    { text: m.chat.suggestion2, icon: "layers", tone: "bg-iris-soft text-iris" },
    { text: m.chat.suggestion3, icon: "file", tone: "bg-aqua-soft text-aqua" },
  ];

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.2, 0, 0, 1] }}
      className="relative mx-auto w-full max-w-2xl overflow-hidden rounded-[26px] border border-border/80 bg-surface/75 px-5 py-8 text-center shadow-[0_28px_70px_-46px_rgb(var(--overlay)/0.55)] backdrop-blur-sm sm:px-9 sm:py-10"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 start-1/2 h-56 w-80 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl rtl:translate-x-1/2"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-24 end-0 h-44 w-44 rounded-full bg-iris/10 blur-3xl"
      />
      <div className="relative">
        <div className="relative mx-auto w-fit">
          <RobotAvatar size="lg" className="ring-4 ring-primary/10" />
          <span
            aria-hidden
            className="absolute -bottom-1 -end-1 grid h-7 w-7 place-items-center rounded-full border-2 border-surface bg-surface-2 text-link shadow-sm"
          >
            <Icon name="spark" size={14} />
          </span>
        </div>

        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-surface-2/70 px-3 py-1 text-[10.5px] font-bold text-text-muted">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-aqua" />
          {m.chat.teacher}
        </p>
        <h2 className="mt-3 text-xl font-extrabold text-text sm:text-2xl">{m.chat.welcomeTitle}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-7 text-text-muted">{m.chat.welcomeBody}</p>

        <div className="mt-7 flex items-center justify-center gap-2.5 text-[10.5px] font-bold text-text-muted">
          <span aria-hidden className="h-px w-8 bg-border" />
          <span>{m.chat.suggestionsTitle}</span>
          <span aria-hidden className="h-px w-8 bg-border" />
        </div>

        <div className="mt-3 grid w-full grid-cols-1 gap-2 min-[1280px]:grid-cols-3">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion.text}
              type="button"
              onClick={() => onSuggestion(suggestion.text)}
              className="group flex h-full items-start gap-2.5 rounded-[16px] border border-border bg-surface/85 p-3 text-start text-xs leading-6 text-text-muted transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:text-text hover:shadow-[0_16px_34px_-24px_rgb(var(--primary)/0.55)] active:scale-[0.98]"
            >
              <span
                aria-hidden
                className={cn("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[9px]", suggestion.tone)}
              >
                <Icon name={suggestion.icon} size={14} />
              </span>
              <span className="min-w-0 flex-1 font-semibold">{suggestion.text}</span>
              <Icon
                name="chevron"
                size={13}
                className={cn(
                  "mt-1 shrink-0 text-text-muted/60 transition-colors group-hover:text-link",
                  locale === "fa" ? "rotate-90" : "-rotate-90",
                )}
              />
            </button>
          ))}
        </div>
      </div>
    </motion.section>
  );
}
