import { cn } from "@/lib/cn";
import { initialOf } from "@/lib/format";

export type AvatarChoice = "female" | "male";

/** دو آواتار تصویری (خانم و آقا) به‌صورت SVG درون‌خطی؛ بدون فایل تصویر خارجی. */
export function AvatarArt({ choice, className }: { choice: AvatarChoice; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("h-full w-full", className)}>
      {choice === "female" ? (
        <>
          <circle cx="32" cy="32" r="32" fill="#FCE7F3" />
          <path d="M10 64c1.5-11 10-18 22-18s20.5 7 22 18z" fill="#F472B6" />
          <path d="M27 42h10v9a5 5 0 0 1-10 0z" fill="#EAB08B" />
          <path
            d="M14 33c0-12 8-21 18-21s18 9 18 21v16c0 4-4 6-6 2l-1-16H21l-1 16c-2 4-6 2-6-2z"
            fill="#4A2B2A"
          />
          <ellipse cx="32" cy="30" rx="11" ry="13" fill="#F6C9A8" />
          <path d="M21 28c0-9 5-14 11-14s11 5 11 14c-3-5-7-7-11-7s-8 2-11 7z" fill="#4A2B2A" />
          <path d="M25 26.5c1.5-1 3.5-1 5 0" stroke="#4A2B2A" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          <path d="M34 26.5c1.5-1 3.5-1 5 0" stroke="#4A2B2A" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          <circle cx="27.5" cy="30.5" r="1.5" fill="#3B2B28" />
          <circle cx="36.5" cy="30.5" r="1.5" fill="#3B2B28" />
          <circle cx="24.5" cy="34.5" r="2" fill="#F3A6A6" opacity=".55" />
          <circle cx="39.5" cy="34.5" r="2" fill="#F3A6A6" opacity=".55" />
          <path d="M29 35.5c1.8 1.8 4.2 1.8 6 0" stroke="#C2685B" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="32" cy="32" r="32" fill="#DBEAFE" />
          <path d="M10 64c1.5-11 10-18 22-18s20.5 7 22 18z" fill="#3B82F6" />
          <path d="M27 42h10v9a5 5 0 0 1-10 0z" fill="#D9A071" />
          <circle cx="20.5" cy="31" r="2.4" fill="#E8B78C" />
          <circle cx="43.5" cy="31" r="2.4" fill="#E8B78C" />
          <ellipse cx="32" cy="30" rx="11.5" ry="13" fill="#E8B78C" />
          <path d="M20.5 30c0-10 5-15 11.5-15s11.5 5 11.5 15c-2-4-6-6-11.5-6s-9.5 2-11.5 6z" fill="#2F2A26" />
          <path d="M25 26.8c1.5-1 3.5-1 5 0" stroke="#2F2A26" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          <path d="M34 26.8c1.5-1 3.5-1 5 0" stroke="#2F2A26" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          <circle cx="27.5" cy="30.5" r="1.5" fill="#2C2320" />
          <circle cx="36.5" cy="30.5" r="1.5" fill="#2C2320" />
          <path d="M29 35.5c1.8 1.8 4.2 1.8 6 0" stroke="#B4705A" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** آواتار کاربر: تصویر انتخابی، و اگر انتخاب نکرده باشد حرف اول نام. */
export function UserAvatar({
  avatar,
  name,
  fallback = "د",
  size = 40,
  rounded = "rounded-full",
  className,
}: {
  avatar?: AvatarChoice | null;
  name?: string | null;
  fallback?: string;
  size?: number;
  rounded?: string;
  className?: string;
}) {
  if (avatar) {
    return (
      <span
        aria-hidden
        style={{ width: size, height: size }}
        className={cn("inline-grid shrink-0 place-items-center overflow-hidden", rounded, className)}
      >
        <AvatarArt choice={avatar} />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.34)) }}
      className={cn(
        "inline-grid shrink-0 place-items-center bg-gradient-to-br from-accent to-streak font-extrabold text-on-accent shadow-sm",
        rounded,
        className,
      )}
    >
      {initialOf(name, fallback)}
    </span>
  );
}
