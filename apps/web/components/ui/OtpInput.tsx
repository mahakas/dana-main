"use client";

import { useEffect, useRef } from "react";
import type { ClipboardEvent, KeyboardEvent } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { normalizeDigits } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useMessages, useLocale } from "@/lib/locale-context";

interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
}

/** ورودی کد ۶ رقمی با جابه‌جایی خودکار، paste و بازخورد حرکتی ملایم. */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled = false,
  autoFocus = false,
  invalid = false,
}: OtpInputProps) {
  const m = useMessages();
  const locale = useLocale();
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, index) => value[index] ?? "");

  useEffect(() => {
    if (autoFocus) refs.current[0]?.focus();
  }, [autoFocus]);

  function commit(nextDigits: string[]) {
    const next = nextDigits.join("");
    onChange(next);
    if (next.length === length) onComplete?.(next);
  }

  function handleChange(index: number, raw: string) {
    const digit = normalizeDigits(raw).slice(-1);
    if (!digit) return;
    const next = [...digits];
    next[index] = digit;
    commit(next);
    if (index < length - 1) refs.current[index + 1]?.focus();
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace") {
      event.preventDefault();
      const next = [...digits];
      if (next[index]) {
        next[index] = "";
        commit(next);
      } else if (index > 0) {
        next[index - 1] = "";
        commit(next);
        refs.current[index - 1]?.focus();
      }
    } else if (event.key === "ArrowLeft" && index < length - 1) {
      refs.current[index + 1]?.focus();
    } else if (event.key === "ArrowRight" && index > 0) {
      refs.current[index - 1]?.focus();
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = normalizeDigits(event.clipboardData.getData("text")).slice(0, length);
    if (!pasted) return;
    onChange(pasted);
    refs.current[Math.min(pasted.length, length - 1)]?.focus();
    if (pasted.length === length) onComplete?.(pasted);
  }

  return (
    <div dir="ltr" className="flex items-center justify-between gap-1.5 sm:justify-center sm:gap-2.5">
      {digits.map((digit, index) => (
        <motion.input
          key={index}
          ref={(element) => {
            refs.current[index] = element as HTMLInputElement | null;
          }}
          value={digit}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={handlePaste}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={1}
          animate={digit ? { scale: [1, 1.08, 1] } : { scale: 1 }}
          transition={{ duration: 0.18 }}
          aria-label={fill(m.auth.otpDigit, { n: (index + 1).toLocaleString(locale === "en" ? "en-US" : "fa-IR") })}
          aria-invalid={invalid || undefined}
          className={cn(
            "h-[52px] w-11 min-w-0 flex-1 rounded-[14px] border bg-surface text-center text-xl font-extrabold text-text shadow-[inset_0_1px_3px_rgb(2_6_23/0.05)] transition-all focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20 disabled:opacity-50 sm:h-14 sm:w-12 sm:flex-none",
            digit && "border-primary/50",
            invalid ? "border-danger" : "border-border",
          )}
        />
      ))}
    </div>
  );
}
