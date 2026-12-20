import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "@/components/ui/Icon";

/** سربرگ استاندارد صفحه‌های اپ: آیکون، عنوان، توضیح و اقدام‌ها. */
export function PageHeader({
  icon,
  title,
  description,
  actions,
  eyebrow,
  className,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3.5">
        {icon ? (
          <span className="mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-[14px] border border-primary/20 bg-primary-soft text-link shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]">
            <Icon name={icon} size={21} />
          </span>
        ) : null}
        <div className="min-w-0">
          {eyebrow ? (
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.12em] text-link">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="text-xl font-extrabold tracking-tight text-text sm:text-2xl">{title}</h1>
          {description ? (
            <p className="mt-1.5 max-w-2xl text-sm leading-7 text-text-muted">{description}</p>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
