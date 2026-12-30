"use client";

import { useRouter } from "next/navigation";
import { useEnabledLocales, useLocale, useMessages } from "@/lib/locale-context";
import { LOCALE_COOKIE } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { cn } from "@/lib/cn";

const LABEL_LOCALE: Locale[] = ["fa", "en"];

export function LanguageSwitcher({ className }: { className?: string }) {
  const m = useMessages();
  const locale = useLocale();
  const enabled = useEnabledLocales();
  const router = useRouter();

  if (enabled.length < 2) return null;

  function pick(next: Locale) {
    if (next === locale) return;
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
    router.refresh();
  }

  return (
    <div
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full border border-border bg-surface-2/80 p-0.5",
        className,
      )}
      role="group"
      aria-label={m.common.language}
    >
      {LABEL_LOCALE.map((code) => {
        const active = code === locale;
        const label = code === "fa" ? m.common.languageFa : m.common.languageEn;
        return (
          <button
            key={code}
            type="button"
            aria-pressed={active}
            onClick={() => pick(code)}
            className={cn(
              "min-h-12 rounded-full px-3 text-[11px] font-bold transition-all sm:min-h-8 sm:px-2.5",
              active
                ? "bg-primary text-white shadow-sm"
                : "text-text-muted hover:bg-surface hover:text-text",
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
