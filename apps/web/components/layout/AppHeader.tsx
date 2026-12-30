"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { UserAvatar } from "@/components/ui/Avatar";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { cn } from "@/lib/cn";
import { useLocale, useMessages } from "@/lib/locale-context";
import { iconForPlan, planDisplayName } from "@/lib/plan";
import type { User } from "@/lib/types";
import type { Crumb } from "./nav";
import { NotificationBell } from "./NotificationBell";

/** هدر اپ: مسیر صفحه، جستجوی سراسری، وضعیت اشتراک و منوی حساب. */
export function AppHeader({
  user,
  crumbs,
  title,
  onOpenMenu,
  onOpenSearch,
  onLogout,
  sidebarCollapsed,
  onToggleSidebar,
}: {
  user: User | null;
  crumbs: Crumb[];
  title: string;
  onOpenMenu: () => void;
  onOpenSearch: () => void;
  onLogout: () => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}) {
  const m = useMessages();
  const locale = useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const planLabel = planDisplayName(user?.plan, m.shell);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const menuLink =
    "flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2.5 text-start text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text";

  return (
    <header className="sticky top-0 z-30 isolate">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 start-0 end-[-100vw] -z-10 bg-bg/80 backdrop-blur-xl"
      />
      <div className="flex h-14 items-center gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:h-[72px] lg:px-8">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={m.shell.menu}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-[12px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text lg:hidden"
        >
          <Icon name="menu" size={20} />
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={m.shell.sidebarToggle}
          title={m.shell.sidebarToggle}
          aria-pressed={sidebarCollapsed}
          className="hidden h-10 w-10 shrink-0 place-items-center rounded-[12px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text lg:grid"
        >
          <Icon name="panel" size={20} />
        </button>

        <div className="min-w-0 flex-1">
          <nav aria-label={m.shell.breadcrumbLabel} className="hidden items-center gap-1.5 text-xs text-text-muted lg:flex">
            {crumbs.map((crumb, index) => (
              <span key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
                {index > 0 ? (
                  <Icon
                    name="chevron"
                    size={12}
                    className={cn("opacity-50", locale === "fa" ? "" : "rotate-180")}
                  />
                ) : null}
                {crumb.href ? (
                  <Link href={crumb.href} className="transition-colors hover:text-text">
                    {crumb.label}
                  </Link>
                ) : (
                  <span className={cn(index === crumbs.length - 1 && "font-semibold text-text")}>
                    {crumb.label}
                  </span>
                )}
              </span>
            ))}
          </nav>
          <p className="truncate text-sm font-extrabold text-text lg:hidden">{title}</p>
        </div>

        <button
          type="button"
          onClick={onOpenSearch}
          className="group hidden h-10 items-center gap-2.5 rounded-full border border-border bg-surface-2/60 px-3.5 text-xs text-text-muted transition-all hover:border-primary/35 hover:bg-surface sm:flex sm:w-56 lg:w-64"
        >
          <Icon name="search" size={16} />
          <span className="min-w-0 flex-1 truncate text-start">{m.shell.searchPlaceholder}</span>
          <span className="kbd hidden lg:inline-flex">Ctrl K</span>
        </button>
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label={m.shell.openSearch}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-2 hover:text-text sm:hidden"
        >
          <Icon name="search" size={19} />
        </button>

        <NotificationBell />

        <Link
          href="/a/billing"
          className="order-1 hidden items-center gap-1.5 rounded-full border border-primary/25 bg-primary-soft px-3 py-1.5 text-[11px] font-bold text-text transition-colors hover:border-primary/45 sm:inline-flex"
        >
          <Icon name={iconForPlan(user?.plan)} size={13} className="text-link" />
          {planLabel}
        </Link>

        <div className="hidden items-center gap-1 lg:flex">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>

        <div className="relative order-2 shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={m.shell.profileMenu}
            className="flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full border border-transparent p-0.5 transition-colors hover:border-border hover:bg-surface-2 md:min-h-0 md:min-w-0 md:justify-start"
          >
            <UserAvatar
              avatar={user?.avatar}
              name={user?.name}
              fallback={locale === "en" ? "D" : "د"}
              size={36}
            />
              <span className="hidden max-w-28 truncate pe-1 text-xs font-bold text-text lg:inline">
                {user?.name ?? m.shell.user}
              </span>
              <Icon name="chevron" size={12} className="hidden text-text-muted lg:block" />
          </button>
          <AnimatePresence>
            {menuOpen ? (
              <motion.div
                role="menu"
                aria-label={m.shell.profileMenu}
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                className="absolute end-0 top-[calc(100%+10px)] z-50 w-64 overflow-hidden rounded-[18px] border border-border bg-surface p-2 shadow-lg"
              >
                <div className="mb-1 rounded-[13px] bg-surface-2/70 px-3 py-3">
                  <p className="truncate text-sm font-bold text-text">{user?.name ?? m.shell.user}</p>
                  <p className="mt-0.5 text-[11px] text-text-muted">{user?.phone}</p>
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary-soft px-2 py-0.5 text-[10px] font-bold text-link">
                    <Icon name={iconForPlan(user?.plan)} size={11} />
                    {planLabel}
                  </p>
                </div>
                <Link href="/a/profile" role="menuitem" onClick={() => setMenuOpen(false)} className={menuLink}>
                  <Icon name="user" size={16} />
                  {m.nav.profile}
                </Link>
                <Link href="/a/billing" role="menuitem" onClick={() => setMenuOpen(false)} className={menuLink}>
                  <Icon name="credit" size={16} />
                  {m.nav.billing}
                </Link>
                {user?.role === "admin" ? (
                  <Link href="/admin" role="menuitem" onClick={() => setMenuOpen(false)} className={menuLink}>
                    <Icon name="admin" size={16} />
                    {m.nav.admin}
                  </Link>
                ) : null}
                <div className="my-1.5 border-t border-border/70" />
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 lg:hidden">
                  <LanguageSwitcher />
                  <ThemeToggle className="grid h-9 w-9 place-items-center rounded-[11px] text-text-muted hover:bg-surface-2 hover:text-text" />
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className={cn(menuLink, "text-danger hover:bg-danger/10 hover:text-danger")}
                >
                  <Icon name="logout" size={16} />
                  {m.common.logout}
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
