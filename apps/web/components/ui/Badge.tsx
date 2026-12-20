import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "danger" | "iris" | "aqua" | "gold";

const tones: Record<BadgeTone, { wrap: string; dot: string }> = {
  neutral: { wrap: "bg-muted text-text-muted border-border", dot: "bg-text-muted" },
  primary: { wrap: "bg-primary-soft text-text border-primary/25", dot: "bg-primary" },
  success: { wrap: "bg-success/10 text-text border-success/25", dot: "bg-success" },
  warning: { wrap: "bg-warning/10 text-text border-warning/25", dot: "bg-warning" },
  danger: { wrap: "bg-danger/10 text-text border-danger/25", dot: "bg-danger" },
  iris: { wrap: "bg-iris-soft text-text border-iris/25", dot: "bg-iris" },
  aqua: { wrap: "bg-aqua-soft text-text border-aqua/25", dot: "bg-aqua" },
  gold: { wrap: "bg-gold-soft text-text border-accent/25", dot: "bg-accent" },
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  const style = tones[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        style.wrap,
        className,
      )}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
      {children}
    </span>
  );
}
