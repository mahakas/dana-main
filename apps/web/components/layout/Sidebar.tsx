"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import type { User } from "@/lib/types";
import { useMessages, useLocale } from "@/lib/locale-context";
import { iconForPlan } from "@/lib/plan";
import { cn } from "@/lib/cn";
import { buildNavGroups, isNavActive } from "./nav";
import { Icon } from "@/components/ui/Icon";
import { Logo, LogoMark } from "@/components/ui/Logo";

export function SidebarContent({
  user,
  pathname,
  variant = "desktop",
  onNavigate,
  collapsed = false,
}: {
  user: User | null;
  pathname: string;
  variant?: "desktop" | "drawer";
  onNavigate?: () => void;
  /** نوار کناری جمع‌شده: فقط آیکون‌ها و عرض کم. */
  collapsed?: boolean;
}) {
  const m = useMessages();
  const locale = useLocale();
  const isCollapsed = variant === "desktop" && collapsed;
  const groups = buildNavGroups(m).filter((group) => group.id !== "account");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const activeGroupId = groups.find((group) =>
    group.items.some((item) => isNavActive(pathname, item.href)),
  )?.id ?? (isNavActive(pathname, "/admin") ? "admin" : undefined);
  const planLabel = user?.plan && user.plan !== "free" ? user.plan : m.shell.planFree;

  useEffect(() => {
    if (!activeGroupId) return;
    setOpenGroups((current) =>
      current[activeGroupId] ? current : { ...current, [activeGroupId]: true },
    );
  }, [pathname, activeGroupId]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "relative isolate flex h-[72px] shrink-0 items-center gap-2",
          isCollapsed ? "justify-center px-2" : "justify-between px-5",
        )}
      >
        {variant !== "drawer" ? (
          // پس‌زمینه و خط پایین هدر تا لبهٔ صفحه ادامه می‌یابد تا نوار بالا یکدست باشد.
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-[-100vw] end-0 -z-10 bg-bg/80"
          />
        ) : null}
        {isCollapsed ? (
          <Link href="/a" aria-label={m.common.appName} title={m.common.appName}>
            <LogoMark />
          </Link>
        ) : (
          <Logo href="/a" showTagline />
        )}
        {variant === "drawer" ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label={m.shell.closeDrawer}
            className="grid h-10 w-10 place-items-center rounded-[12px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          >
            <Icon name="close" size={19} />
          </button>
        ) : null}
      </div>

      <nav aria-label={m.shell.menu} className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-4">
        {groups.map((group) => {
          const expanded = isCollapsed
            ? true
            : (openGroups[group.id] ?? group.items.some((item) => isNavActive(pathname, item.href)));
          const listId = `nav-group-${variant}-${group.id}`;

          return (
            <div key={group.id} className={cn(isCollapsed ? "mb-2" : "mb-5")}>
              {isCollapsed ? null : (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={listId}
                  onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !expanded }))}
                  className="flex w-full items-center justify-between gap-2 rounded-[10px] px-3 pb-1.5 text-start text-[10px] font-bold uppercase tracking-[0.14em] text-text-muted/80 transition-colors hover:text-text"
                >
                  <span>{group.label}</span>
                  <Icon
                    name="chevron"
                    size={14}
                    className={cn("shrink-0 transition-transform duration-200", expanded && "rotate-180")}
                  />
                </button>
              )}
              <ul
                id={listId}
                hidden={!expanded}
                className={cn("space-y-0.5", expanded && !isCollapsed && "mt-1")}
              >
                {group.items.map((item) => {
                  const active = isNavActive(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        title={isCollapsed ? item.label : undefined}
                        className={cn(
                          "group relative flex min-h-10 items-center gap-3 rounded-[12px] px-3 py-2 text-[13px] transition-colors",
                          isCollapsed && "justify-center px-0",
                          active
                            ? "font-bold text-text"
                            : "font-medium text-text-muted hover:bg-surface-2/80 hover:text-text",
                        )}
                      >
                        {active ? (
                          <motion.span
                            layoutId={`nav-active-${variant}`}
                            className="absolute inset-0 rounded-[12px] border border-primary/25 bg-primary-soft shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]"
                            transition={{ type: "spring", stiffness: 420, damping: 34 }}
                          />
                        ) : null}
                        <Icon
                          name={item.icon}
                          size={18}
                          className={cn(
                            "relative shrink-0 transition-colors",
                            active ? "text-link" : "text-text-muted group-hover:text-text",
                          )}
                        />
                        <span className={cn("relative truncate", isCollapsed && "sr-only")}>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {user?.role === "admin" ? (
          isCollapsed ? (
            <Link
              href="/admin"
              title={m.nav.admin}
              className="mb-2 flex min-h-10 items-center justify-center rounded-[12px] text-text-muted transition-colors hover:bg-surface-2/80 hover:text-text"
            >
              <Icon name="admin" size={18} />
            </Link>
          ) : (
          <div className="mb-5">
            <button
              type="button"
              aria-expanded={openGroups.admin ?? activeGroupId === "admin"}
              aria-controls={`nav-group-${variant}-admin`}
              onClick={() => setOpenGroups((current) => ({
                ...current,
                admin: !(current.admin ?? activeGroupId === "admin"),
              }))}
              className="flex w-full items-center justify-between gap-2 rounded-[10px] px-3 pb-1.5 text-start text-[10px] font-bold uppercase tracking-[0.14em] text-text-muted/80 transition-colors hover:text-text"
            >
              <span>{m.nav.admin}</span>
              <Icon name="chevron" size={14} className={cn("shrink-0 transition-transform duration-200", (openGroups.admin ?? activeGroupId === "admin") && "rotate-180")} />
            </button>
            <div id={`nav-group-${variant}-admin`} hidden={!(openGroups.admin ?? activeGroupId === "admin")} className="mt-1">
              <Link
                href="/admin"
                onClick={onNavigate}
                className="flex min-h-10 items-center gap-3 rounded-[12px] px-3 py-2 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2/80 hover:text-text"
              >
                <Icon name="admin" size={18} />
                <span className="truncate">{m.nav.admin}</span>
              </Link>
            </div>
          </div>
          )
        ) : null}
      </nav>

      {isCollapsed ? (
        <div className="flex shrink-0 flex-col items-center gap-2 p-2">
          <Link
            href="/a/billing"
            title={`${m.shell.planCardUpgrade} · ${planLabel}`}
            aria-label={`${m.shell.planCardUpgrade} · ${planLabel}`}
            className="grid h-10 w-10 place-items-center rounded-[13px] bg-gradient-to-br from-primary to-iris text-white shadow-glow transition-all hover:brightness-110 active:scale-95"
          >
            <Icon name={iconForPlan(user?.plan)} size={18} />
          </Link>
          <Link
            href="/a/support"
            title={m.shell.supportTitle}
            aria-label={`${m.shell.supportTitle} · ${m.shell.supportHint}`}
            className="grid h-10 w-10 place-items-center rounded-[13px] border border-border/70 bg-surface/55 text-text-muted transition-colors hover:border-primary/35 hover:text-link"
          >
            <Icon name="podcast" size={18} />
          </Link>
        </div>
      ) : (
      <div className="shrink-0 space-y-2.5 p-3 [@media(max-height:740px)]:space-y-1.5 [@media(max-height:740px)]:p-2">
        <div className="relative overflow-hidden rounded-[18px] border border-primary/20 bg-gradient-to-br from-primary-soft/75 via-surface-2/85 to-iris-soft/55 p-4 shadow-card [@media(max-height:740px)]:p-2.5">
          <div
            aria-hidden
            className="pointer-events-none absolute -end-8 -top-10 h-28 w-28 rounded-full bg-primary/25 blur-2xl"
          />
          <div className="relative flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-[13px] bg-gradient-to-br from-primary to-iris text-white shadow-glow [@media(max-height:740px)]:h-8 [@media(max-height:740px)]:w-8">
              <Icon name={iconForPlan(user?.plan)} size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-extrabold text-text">{m.shell.planProTitle}</p>
              <p className="truncate text-[10px] font-medium text-text-muted">
                {m.profile.planLabel}: <span className="font-bold text-text">{planLabel}</span>
              </p>
            </div>
          </div>
          <p className="relative mt-2.5 text-[10px] leading-5 text-text-muted [@media(max-height:740px)]:mt-1">{m.shell.planCardHint}</p>
          <Link
            href="/a/billing"
            onClick={onNavigate}
            className="relative mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-primary to-iris text-[11px] font-bold text-white shadow-glow transition-all hover:brightness-110 active:scale-[0.99] [@media(max-height:740px)]:mt-1.5 [@media(max-height:740px)]:h-8"
          >
            {m.shell.planCardUpgrade}
            <Icon name="arrow" size={13} className={locale === "fa" ? "rotate-180" : undefined} />
          </Link>
        </div>

        <Link
          href="/a/support"
          onClick={onNavigate}
          aria-label={`${m.shell.supportTitle} · ${m.shell.supportHint}`}
          className="group flex items-center gap-2.5 rounded-[16px] border border-border/70 bg-surface/55 p-2.5 transition-colors hover:border-primary/35 hover:bg-primary-soft/45 [@media(max-height:740px)]:p-1.5"
        >
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link [@media(max-height:740px)]:h-8 [@media(max-height:740px)]:w-8">
            <Icon name="podcast" size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-bold text-text">{m.shell.supportTitle}</span>
            <span className="mt-0.5 block truncate text-[10px] text-text-muted">{m.shell.supportHint}</span>
          </span>
          <Icon name="arrow" size={16} className={cn("shrink-0 text-text-muted transition-transform group-hover:text-link", locale === "fa" ? "rotate-180 group-hover:-translate-x-0.5" : "group-hover:translate-x-0.5")} />
        </Link>
      </div>
      )}
    </div>
  );
}
