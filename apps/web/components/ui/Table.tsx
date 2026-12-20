import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Table({
  children,
  className,
  caption,
}: {
  children: ReactNode;
  className?: string;
  caption?: string;
}) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-border bg-surface">
      <table
        className={cn("w-full min-w-[560px] border-collapse text-sm", className)}
      >
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    </div>
  );
}

export function Th({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        "border-b border-border bg-surface-2/70 px-4 py-3 text-start text-[11px] font-bold uppercase tracking-wide text-text-muted",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <td
      className={cn(
        "border-b border-border/70 px-4 py-3 text-start align-middle last:border-b-0",
        className,
      )}
    >
      {children}
    </td>
  );
}
