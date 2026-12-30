import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "soft";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  icon?: ReactNode;
}

const base =
  "group/btn relative inline-flex select-none items-center justify-center rounded-md font-bold transition-all duration-200 ease-premium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-gradient-to-br from-primary to-[rgb(var(--iris))] text-white shadow-[0_10px_28px_-12px_rgb(var(--primary)/0.75)] hover:shadow-[0_14px_34px_-12px_rgb(var(--primary)/0.85)] hover:brightness-110",
  secondary:
    "bg-primary-soft text-text border border-primary/25 hover:border-primary/45 hover:bg-primary-soft/80",
  soft: "bg-surface-2 text-text border border-border hover:bg-surface-3",
  ghost: "bg-transparent text-text border border-border hover:bg-muted hover:border-border-strong",
  danger: "bg-danger text-white hover:brightness-110 shadow-sm",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-12 px-3.5 text-xs gap-1.5 rounded-[11px] sm:h-9",
  md: "h-12 px-5 text-sm gap-2 sm:h-11",
  lg: "h-12 px-7 text-base gap-2.5",
};

/** کلاس‌های دکمه برای Link و عناصر غیر button. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
} = {}): string {
  return cn(base, variants[variant], sizes[size], fullWidth && "w-full", className);
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  fullWidth = false,
  icon,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, fullWidth, className })}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        icon
      )}
      {children}
    </button>
  );
}
