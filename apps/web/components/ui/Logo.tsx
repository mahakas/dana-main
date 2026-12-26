"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { useMessages } from "@/lib/locale-context";

export function LogoMark({
  className,
  size = "md",
}: {
  className?: string;
  /** sm برای آواتار پیام‌ها، md برای هدر/سایدبار، lg برای کارت‌های شاخص مانند خوش‌آمد چت */
  size?: "sm" | "md" | "lg";
}) {
  const m = useMessages();
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden bg-gradient-to-br from-primary via-[rgb(var(--primary-hover))] to-iris font-extrabold text-white shadow-glow",
        size === "lg" && "h-16 w-16 rounded-[22px] text-2xl",
        size === "md" && "h-10 w-10 rounded-[13px] text-base",
        size === "sm" && "h-8 w-8 rounded-[10px] text-xs",
        className,
      )}
    >
      <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.35),transparent_55%)]" />
      <span className="relative">{m.common.appName.charAt(0)}</span>
    </span>
  );
}

export function Logo({
  href = "/",
  showTagline = false,
  className,
}: {
  href?: string;
  showTagline?: boolean;
  className?: string;
}) {
  const m = useMessages();
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5", className)} aria-label={m.common.appName}>
      <LogoMark />
      <span className="flex flex-col leading-tight">
        <span className="text-lg font-extrabold tracking-tight text-text">{m.common.appName}</span>
        {showTagline ? (
          <span className="text-[10px] font-medium text-text-muted">{m.common.tagline}</span>
        ) : null}
      </span>
    </Link>
  );
}
