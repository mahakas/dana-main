"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { cn } from "@/lib/cn";
import { useMessages } from "@/lib/locale-context";

/** هدر شیشه‌ای لندینگ با ناوبری لنگر و منوی موبایل. */
export function LandingHeader() {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 12);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = [
    { href: "#features", label: m.nav.features },
    { href: "#showcase", label: m.landing.screenshotsKicker },
    { href: "#how", label: m.landing.howKicker },
    { href: "#faq", label: m.nav.faq },
    { href: "/install", label: m.install.guideLink },
  ];

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-all duration-300",
        scrolled
          ? "border-b border-border/60 bg-bg/75 shadow-sm backdrop-blur-xl"
          : "border-b border-transparent bg-transparent",
      )}
    >
      <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-3 px-4 sm:px-6 lg:h-[72px]">
        <div className="shrink-0">
          <Logo showTagline />
        </div>

        <nav aria-label={m.nav.home} className="hidden items-center gap-1 lg:flex">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-full px-3.5 py-2 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2/70 hover:text-text"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-1 sm:flex">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
          <Link
            href="/login"
            className="hidden text-[13px] font-semibold text-text-muted transition-colors hover:text-text sm:inline-flex"
          >
            {m.nav.login}
          </Link>
          <Link href="/login" className={buttonClasses({ size: "sm", className: "hidden sm:inline-flex" })}>
            {m.nav.start}
          </Link>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-label={open ? m.common.close : m.shell.menu}
            className="grid h-10 w-10 place-items-center rounded-[12px] border border-border bg-surface/70 text-text transition-colors hover:bg-surface-2 lg:hidden"
          >
            <Icon name={open ? "close" : "menu"} size={19} />
          </button>
        </div>
      </div>

      {open ? (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="border-t border-border/70 bg-bg/95 px-4 pb-5 pt-3 backdrop-blur-xl lg:hidden"
        >
          <nav aria-label={m.nav.home} className="grid gap-1">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center rounded-[12px] px-3 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
            <div className="flex items-center gap-1">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
            <Link
              href="/login"
              className={buttonClasses({ size: "sm" })}
              onClick={() => setOpen(false)}
            >
              {m.nav.start}
              <Icon name="arrow" size={15} className="rotate-180 rtl:rotate-0" />
            </Link>
          </div>
        </motion.div>
      ) : null}
    </header>
  );
}
