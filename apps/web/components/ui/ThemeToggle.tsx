"use client";

import { useEffect, useState } from "react";
import { useMessages } from "@/lib/locale-context";
import { Icon } from "./Icon";

type Theme = "dark" | "light";

/** تغییر پوسته؛ انتخاب در localStorage می‌ماند. */
export function ThemeToggle({ className }: { className?: string }) {
  const m = useMessages();
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    setTheme(current === "light" ? "light" : "dark");
  }, []);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem("dana.theme", next);
    } catch {
      // ذخیره نشد؛ مهم نیست.
    }
  }

  const label = theme === "dark" ? m.common.themeLight : m.common.themeDark;

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={
        className ??
        "grid h-12 w-12 place-items-center rounded-[12px] border border-transparent text-text-muted transition-all hover:border-border hover:bg-surface-2 hover:text-text sm:h-10 sm:w-10"
      }
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
    </button>
  );
}
