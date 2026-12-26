import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./Icon";

export function EmptyState({
  title,
  description,
  action,
  icon = "spark",
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: IconName;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative flex flex-col items-center justify-center gap-3 overflow-hidden rounded-xl border border-dashed border-border-strong bg-surface/50 px-6 py-12 text-center",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-dots opacity-40" />
      <span className="relative grid h-14 w-14 place-items-center rounded-2xl border border-primary/20 bg-primary-soft text-link shadow-glow">
        <Icon name={icon} size={26} />
      </span>
      <p className="relative text-base font-extrabold text-text">{title}</p>
      {description ? (
        <p className="relative max-w-md text-sm leading-7 text-text-muted">{description}</p>
      ) : null}
      {action ? <div className="relative mt-2">{action}</div> : null}
    </div>
  );
}
