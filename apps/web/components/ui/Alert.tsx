import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./Icon";

export type AlertTone = "info" | "success" | "warning" | "error";

const tones: Record<AlertTone, { wrap: string; icon: string; name: IconName }> = {
  info: { wrap: "border-primary/25 bg-primary-soft/60 text-text", icon: "text-link", name: "spark" },
  success: {
    wrap: "border-success/30 bg-success/10 text-text",
    icon: "text-success",
    name: "check",
  },
  warning: {
    wrap: "border-warning/30 bg-warning/10 text-text",
    icon: "text-warning",
    name: "alert",
  },
  error: {
    wrap: "border-danger/30 bg-danger/10 text-text",
    icon: "text-danger",
    name: "alert",
  },
};

export function Alert({
  tone = "info",
  children,
  action,
  className,
  onClose,
  closeLabel,
}: {
  tone?: AlertTone;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
  onClose?: () => void;
  closeLabel?: string;
}) {
  const style = tones[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-[13px] border px-3.5 py-3 text-sm leading-7",
        style.wrap,
        className,
      )}
    >
      <Icon name={style.name} size={18} className={cn("mt-1 shrink-0", style.icon)} />
      <div className="min-w-0 flex-1">{children}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="mt-0.5 shrink-0 rounded p-1 text-text-muted transition-colors hover:bg-muted hover:text-text"
        >
          <Icon name="close" size={14} />
        </button>
      ) : null}
    </div>
  );
}
