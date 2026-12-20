import Image from "next/image";
import { cn } from "@/lib/cn";

/** آواتار تصویری ربات دانا، با اندازه‌های سازگار برای هدر، پیام و خوش‌آمدگویی. */
export function RobotAvatar({
  size = "md",
  className,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid shrink-0 place-items-center rounded-full border border-primary/25 bg-gradient-to-br from-surface via-primary-soft to-iris-soft shadow-glow",
        size === "sm" && "h-10 w-10 p-0.5",
        size === "md" && "h-14 w-14 p-0.5",
        size === "lg" && "h-20 w-20 p-1",
        className,
      )}
    >
      <Image
        src="/brand/dana-robot.png"
        alt=""
        width={160}
        height={160}
        priority={size === "lg"}
        className="h-full w-full rounded-full object-contain drop-shadow-[0_5px_10px_rgb(var(--primary)/0.22)]"
      />
    </span>
  );
}
