"use client";

import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { localeDir } from "./i18n";
import type { Locale, Messages } from "./i18n";

interface LocaleContextValue {
  locale: Locale;
  dir: "rtl" | "ltr";
  messages: Messages;
  enabledLocales: Locale[];
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

interface LocaleProviderProps {
  locale: Locale;
  enabledLocales: Locale[];
  messages: Messages;
  children: ReactNode;
}

export function LocaleProvider({ locale, enabledLocales, messages, children }: LocaleProviderProps) {
  const value: LocaleContextValue = {
    locale,
    dir: localeDir(locale),
    messages,
    enabledLocales,
  };
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/** دیکشنری زبان فعال؛ فقط همین زبان از سرور آمده است. */
export function useMessages(): Messages {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useMessages must be used inside LocaleProvider");
  return ctx.messages;
}

export function useLocale(): Locale {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useLocale must be used inside LocaleProvider");
  return ctx.locale;
}

export function useEnabledLocales(): Locale[] {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useEnabledLocales must be used inside LocaleProvider");
  return ctx.enabledLocales;
}
