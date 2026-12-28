"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Icon, type IconName } from "@/components/ui/Icon";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { cn } from "@/lib/cn";
import { useMessages } from "@/lib/locale-context";
import type { AdminMember } from "@/lib/types";
import type { AdminTab } from "./panels/shared";

export interface AdminTabItem {
  value: AdminTab;
  label: string;
  icon: IconName;
}

/** گروه‌بندی ناوبری کنسول ادمین بر اساس دامنه: کاربران، مالی، سیستم. */
export function buildAdminGroups(tabs: AdminTabItem[]): Array<{ id: string; label: string; items: AdminTabItem[] }> {
  const pick = (values: AdminTab[]) =>
    values
      .map((value) => tabs.find((tab) => tab.value === value))
      .filter((item): item is AdminTabItem => Boolean(item));
  return [
    { id: "general", label: "نمای کلی و اطلاع‌رسانی", items: pick(["overview", "broadcast", "audit"]) },
    {
      id: "people",
      label: "کاربران و دسترسی",
      items: pick(["users", "roleRequests", "family", "team", "support"]),
    },
    { id: "finance", label: "مالی و فروش", items: pick(["paymentCards", "payments", "orders", "refunds", "plans", "coupons"]) },
    { id: "system", label: "سیستم و محتوا", items: pick(["school", "konkur", "notebook", "counsel", "videos", "videoAi", "ai", "flags", "settings"]) },
  ];
}

export function AdminSidebar({
  tabs,
  tab,
  hrefFor,
  onNavigate,
  member,
  onLogout,
}: {
  tabs: AdminTabItem[];
  tab: AdminTab;
  hrefFor: (value: AdminTab) => string;
  onNavigate?: () => void;
  member: AdminMember | null;
  onLogout: () => void;
}) {
  const m = useMessages();
  const groups = buildAdminGroups(tabs);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[72px] shrink-0 items-center gap-2.5 border-b border-border/70 px-5">
        <Logo />
        <span className="rounded-full border border-primary/25 bg-primary-soft px-2.5 py-0.5 text-[10px] font-bold text-link">
          {m.admin.title}
        </span>
      </div>

      <nav aria-label={m.admin.title} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3">
        {groups.map((group) => (
          <div key={group.id}>
            <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-text-muted/80">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map(({ value, label, icon }) => {
                const active = tab === value;
                return (
                  <Link
                    key={value}
                    href={hrefFor(value)}
                    replace
                    scroll={false}
                    aria-current={active ? "page" : undefined}
                    onClick={onNavigate}
                    className={cn(
                      "relative flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-start text-[13px] transition-colors",
                      active
                        ? "border border-primary/25 bg-primary-soft font-bold text-text"
                        : "border border-transparent text-text-muted hover:bg-surface-2/80 hover:text-text",
                    )}
                  >
                    <Icon
                      name={icon}
                      size={17}
                      className={cn("shrink-0", active ? "text-link" : "text-text-muted")}
                    />
                    <span className="truncate">{label}</span>
                  </Link>
                );
              })}
              {group.id === "system" ? (
                <Link
                  href="/admin/content"
                  className="flex w-full items-center gap-2.5 rounded-[12px] border border-transparent px-3 py-2.5 text-start text-[13px] text-text-muted transition-colors hover:bg-surface-2/80 hover:text-text"
                >
                  <Icon name="book" size={17} className="shrink-0" />
                  <span className="truncate">{m.contentAdmin.title}</span>
                </Link>
              ) : null}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-2 border-t border-border/70 p-3">
        <div className="flex items-center gap-2 rounded-[13px] border border-border bg-surface-2/60 px-3 py-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-primary to-iris text-white">
            <Icon name="shield" size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-text">{m.admin.title}</p>
            {member ? (
              <Badge tone="primary" className="mt-0.5">
                {m.labels.roles[member.role]}
              </Badge>
            ) : null}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 px-1 lg:hidden">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center gap-2 rounded-[12px] px-3 py-2 text-xs font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
        >
          <Icon name="logout" size={15} />
          {m.common.logout}
        </button>
      </div>
    </div>
  );
}
