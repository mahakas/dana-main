import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./Icon";

export function StatCard({
  label,
  value,
  hint,
  icon,
  className,
  tone = "primary",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: IconName;
  className?: string;
  tone?: "primary" | "iris" | "aqua" | "gold";
}) {
  const iconTone = {
    primary: "bg-primary-soft text-link",
    iris: "bg-iris-soft text-iris",
    aqua: "bg-aqua-soft text-aqua",
    gold: "bg-gold-soft text-accent",
  }[tone];

  return (
    <div
      className={cn(
        "surface-card relative overflow-hidden p-4 sm:p-5",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-muted">{label}</span>
        {icon ? (
          <span className={cn("grid h-9 w-9 place-items-center rounded-[12px]", iconTone)}>
            <Icon name={icon} size={17} />
          </span>
        ) : null}
      </div>
      <div className="tabular mt-2.5 text-2xl font-extrabold tracking-tight text-text">{value}</div>
      {hint ? <p className="mt-1 text-[11px] leading-5 text-text-muted">{hint}</p> : null}
    </div>
  );
}
