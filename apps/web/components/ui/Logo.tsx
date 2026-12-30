"use client";

import Image from "next/image";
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
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-[13px] shadow-glow",
        size === "lg" && "h-16 w-16 rounded-[22px]",
        size === "md" && "h-10 w-10",
        size === "sm" && "h-8 w-8 rounded-[10px]",
        className,
      )}
    >
      {/* نشان رسمی دانا (کتاب باز + جرقهٔ طلایی) روی تایل گرادیان برند */}
      <Image src="/brand/dana-logo.svg" alt="" width={128} height={128} className="h-full w-full" priority={size === "lg"} />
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
