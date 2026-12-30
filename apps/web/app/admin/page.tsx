"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AuthMethodSwitch } from "@/components/auth/AuthMethodSwitch";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { AdminSidebar, type AdminTabItem } from "@/features/admin/AdminSidebar";
import { BillingPanels } from "@/features/admin/BillingPanels";
import { CardToCardPanel } from "@/features/admin/panels/CardToCardPanel";
import { SystemPanels } from "@/features/admin/SystemPanels";
import { AdminBroadcastPanel, AdminOverviewPanel } from "@/features/admin/panels/OverviewPanels";
import { AuditPanel } from "@/features/admin/panels/AuditPanel";
import { FeedbackPanel } from "@/features/admin/panels/FeedbackPanel";
import { SupportRequestsPanel } from "@/features/admin/panels/SupportPanels";
import { AiGatewayPanel } from "@/features/admin/panels/AiGatewayPanels";
import { SchoolPanel } from "@/features/admin/panels/SchoolPanel";
import { KonkurPanel } from "@/features/admin/panels/KonkurPanel";
import { CounselPanel } from "@/features/admin/panels/CounselPanel";
import { VideoLibraryPanel } from "@/features/admin/panels/VideoLibraryPanel";
import { VideoAiPanel } from "@/features/admin/panels/VideoAiPanel";
import { NotebookPanel } from "@/features/admin/panels/NotebookPanel";
import { UsersPanels } from "@/features/admin/UsersPanels";
import type { AdminTab } from "@/features/admin/panels/shared";
import { ApiError, apiFetch } from "@/lib/api";
import { clearSession, logout, readToken, refreshSession } from "@/lib/auth";
import { subscribeSessionEvents } from "@/lib/session-channel";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import type { AdminMember, AdminOverview } from "@/lib/types";

type AuthStage = "checking" | "guest" | "member" | "denied" | "error";

/** کنسول ادمین: احراز هویت سمت سرور + پوستهٔ گروه‌بندی‌شده و ماژول‌های کاربران/مالی/سیستم. */
export default function AdminPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-bg" />}>
      <AdminConsole />
    </Suspense>
  );
}

/** تب فعال از آدرس خوانده می‌شود تا هر تب لینک مستقل و قابل اشتراک داشته باشد. */
function AdminConsole() {
  const m = useMessages();
  const searchParams = useSearchParams();
  const [authStage, setAuthStage] = useState<AuthStage>("checking");
  const [member, setMember] = useState<AdminMember | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tabBadges, setTabBadges] = useState<Partial<Record<AdminTab, number>>>({});

  async function checkAuth() {
    if (!readToken()) {
      const outcome = await refreshSession();
      if (outcome === "expired") {
        setAuthStage("guest");
        return;
      }
      if (outcome === "offline") {
        setAuthError(m.common.error);
        setAuthStage("error");
        return;
      }
    }
    setAuthStage("checking");
    setAuthError(null);
    try {
      const result = await apiFetch<AdminMember>("/admin/me");
      setMember(result);
      setAuthStage("member");
    } catch (authFailure) {
      if (authFailure instanceof ApiError && authFailure.status === 401) {
        clearSession();
        setAuthStage("guest");
      } else if (authFailure instanceof ApiError && authFailure.status === 403) {
        setAuthStage("denied");
      } else {
        setAuthError(errorMessage(authFailure, m.common.error));
        setAuthStage("error");
      }
    }
  }

  useEffect(() => {
    void checkAuth();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeSessionEvents((event) => {
      if (event.type === "logout" || event.type === "expired") {
        clearSession({ broadcast: false });
        setMember(null);
        setAuthStage("guest");
      } else if (event.type === "login" && !readToken()) {
        void checkAuth();
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogout() {
    await logout();
    setMember(null);
    setAuthStage("guest");
  }

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const allAdminTabs: AdminTabItem[] = [
    { value: "overview", label: m.admin.tabs.overview, icon: "grid" },
    { value: "broadcast", label: m.admin.tabs.broadcast, icon: "bell" },
    { value: "audit", label: m.admin.tabs.audit, icon: "file" },
    { value: "feedback", label: m.admin.tabs.feedback, icon: "chat" },
    { value: "users", label: m.admin.tabs.users, icon: "users" },
    { value: "roleRequests", label: m.admin.tabs.roleRequests, icon: "shield" },
    { value: "support", label: m.admin.tabs.support, icon: "podcast" },
    { value: "school", label: m.admin.tabs.school, icon: "school" },
    { value: "notebook", label: m.admin.tabs.notebook, icon: "bookmark" },
    { value: "konkur", label: m.admin.tabs.konkur, icon: "quiz" },
    { value: "counsel", label: m.admin.tabs.counsel, icon: "compass" },
    { value: "videos", label: m.admin.tabs.videos, icon: "play" },
    { value: "videoAi", label: m.admin.tabs.videoAi, icon: "spark" },
    { value: "ai", label: m.admin.tabs.ai, icon: "spark" },
    { value: "family", label: m.admin.tabs.family, icon: "home" },
    { value: "team", label: m.admin.tabs.team, icon: "user" },
    { value: "paymentCards", label: m.admin.tabs.paymentCards, icon: "credit" },
    { value: "payments", label: m.admin.tabs.payments, icon: "credit" },
    { value: "orders", label: m.admin.tabs.orders, icon: "file" },
    { value: "refunds", label: m.admin.tabs.refunds, icon: "refresh" },
    { value: "plans", label: m.admin.tabs.plans, icon: "layers" },
    { value: "coupons", label: m.admin.tabs.coupons, icon: "award" },
    { value: "flags", label: m.admin.tabs.flags, icon: "flag" },
    { value: "settings", label: m.admin.tabs.settings, icon: "settings" },
  ];

  // RBAC-01 Phase 3: فیلتر نمایش تب‌ها بر اساس permissions مؤثر از /v1/admin/me.
  // امنیت واقعی همچنان در API اعمال می‌شود.
  const requiredPermissionByTab: Partial<Record<AdminTab, string>> = {
    overview: "users.read",
    broadcast: "settings.write",
    audit: "audit.read",
    feedback: "content.read",
    users: "users.read",
    roleRequests: "users.role",
    support: "support.read",
    ai: "ai.read",
    school: "school.read",
    counsel: "content.read",
    videos: "content.read",
    videoAi: "content.read",
    family: "users.read",
    team: "admins.read",
    paymentCards: "payments.read",
    payments: "payments.read",
    orders: "payments.read",
    refunds: "payments.read",
    plans: "plans.read",
    coupons: "coupons.read",
    flags: "flags.read",
    settings: "settings.read",
  };
  const adminTabs: AdminTabItem[] =
    member && member.role !== "owner" && Array.isArray(member.permissions)
      ? allAdminTabs.filter((item) => {
          const required = requiredPermissionByTab[item.value];
          return !required || member.permissions.includes(required);
        })
      : allAdminTabs;

  const fallbackTab: AdminTab = adminTabs[0]?.value ?? "overview";
  const requestedTab = searchParams.get("tab");
  const tab: AdminTab = adminTabs.some((item) => item.value === requestedTab)
    ? (requestedTab as AdminTab)
    : fallbackTab;

  // شمار کارهای در انتظار کنار تب‌های سایدبار (پشتیبانی، درخواست نقش، بازپرداخت، سفارش).
  // تب‌هایی که مجوزشان را نداریم یا خطا می‌دهند بی‌نشان می‌مانند.
  useEffect(() => {
    if (authStage !== "member") return;
    let cancelled = false;
    apiFetch<AdminOverview>("/admin/overview")
      .then((data) => {
        if (cancelled) return;
        setTabBadges({
          support: data.tasks.openSupport,
          roleRequests: data.tasks.pendingRoleRequests,
          refunds: data.tasks.pendingRefunds,
          orders: data.tasks.pendingOrders,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [authStage, tab]);

  const tabHref = (value: AdminTab) => `/admin?tab=${value}`;

  function closeMenu() {
    setMenuOpen(false);
  }

  const activeTab = adminTabs.find((item) => item.value === tab);

  return (
    <div className="admin-scope min-h-dvh bg-bg">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-app-glow" />

      <header
        className={cn(
          "sticky top-0 z-30 border-b border-border/70 bg-bg/85 backdrop-blur-xl",
          authStage === "member" && "lg:hidden",
        )}
      >
        <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-2 px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {authStage === "member" ? (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label={m.shell.menu}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-[12px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text lg:hidden"
              >
                <Icon name="menu" size={20} />
              </button>
            ) : null}
            <Logo className="min-h-12" />
            <span className="hidden rounded-full border border-primary/25 bg-primary-soft px-3 py-0.5 text-[11px] font-bold text-link sm:inline">
              {m.admin.title}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="hidden items-center gap-1.5 sm:flex">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
            {authStage === "member" ? (
              <>
                {member ? (
                  <Badge tone="primary" className="hidden sm:inline-flex">
                    {m.labels.roles[member.role]}
                  </Badge>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={m.common.logout}
                  onClick={() => void handleLogout()}
                >
                  <Icon name="logout" size={15} />
                  <span className="hidden min-[430px]:inline">{m.common.logout}</span>
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main
        className={cn(
          authStage === "member" ? "w-full" : "mx-auto w-full max-w-page px-4 py-8 md:px-6",
        )}
      >
        {authStage === "checking" ? (
          <div className="flex flex-col items-center gap-3 py-24 text-text-muted" role="status">
            <span
              aria-hidden
              className="h-8 w-8 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
            />
            <span className="text-sm">{m.common.loading}</span>
          </div>
        ) : authStage === "guest" ? (
          <div className="mx-auto max-w-md">
            <div className="flex justify-center">
              <Logo showTagline />
            </div>
            <div className="surface-card mt-6 p-6 sm:p-8">
              <span className="grid h-12 w-12 place-items-center rounded-[14px] border border-primary/25 bg-primary-soft text-link">
                <Icon name="lock" size={22} />
              </span>
              <h1 className="mt-4 text-xl font-extrabold text-text">{m.auth.adminTitle}</h1>
              <p className="mt-1.5 text-sm leading-7 text-text-muted">{m.auth.adminSubtitle}</p>
              <div className="mt-6">
                <AuthMethodSwitch onSuccess={() => void checkAuth()} />
              </div>
              <p className="mt-5 border-t border-border/70 pt-4 text-center text-[11px] text-text-muted">
                {m.auth.adminNote}
              </p>
            </div>
            <div className="mt-4 text-center">
              <Link href="/" className="text-xs text-text-muted transition-colors hover:text-text">
                {m.common.back}
              </Link>
            </div>
          </div>
        ) : authStage === "denied" ? (
          <div className="mx-auto max-w-md">
            <EmptyState
              icon="shield"
              title={m.admin.accessDenied}
              action={
                <Button variant="ghost" onClick={() => void handleLogout()}>
                  {m.common.logout}
                </Button>
              }
            />
          </div>
        ) : authStage === "error" ? (
          <div className="mx-auto max-w-lg">
            <h1 className="mb-4 text-2xl font-extrabold text-text">{m.admin.title}</h1>
            <Alert
              tone="error"
              action={
                <Button size="sm" variant="ghost" onClick={() => void checkAuth()}>
                  {m.common.retry}
                </Button>
              }
            >
              {authError ?? m.common.error}
            </Alert>
            <div className="mt-4 text-center">
              <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
                {m.common.logout}
              </Button>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[1480px]">
            <aside className="sticky top-0 hidden h-dvh w-[272px] shrink-0 flex-col border-e border-border/70 bg-bg-muted/40 backdrop-blur-xl lg:flex">
              <AdminSidebar
                tabs={adminTabs}
                tab={tab}
                hrefFor={tabHref}
                onNavigate={closeMenu}
                member={member}
                onLogout={() => void handleLogout()}
                badges={tabBadges}
              />
            </aside>

            {menuOpen ? (
              <div className="fixed inset-0 z-50 lg:hidden">
                <button
                  type="button"
                  aria-label={m.shell.closeMenu}
                  onClick={() => setMenuOpen(false)}
                  className="absolute inset-0 bg-[#030712]/65 backdrop-blur-sm"
                />
                <aside
                  role="dialog"
                  aria-modal="true"
                  aria-label={m.admin.title}
                  className="absolute inset-y-0 start-0 flex w-[300px] max-w-[88%] flex-col border-e border-border bg-bg shadow-lg"
                >
                  <AdminSidebar
                    tabs={adminTabs}
                    tab={tab}
                    hrefFor={tabHref}
                    onNavigate={closeMenu}
                    member={member}
                    onLogout={() => void handleLogout()}
                    badges={tabBadges}
                  />
                </aside>
              </div>
            ) : null}

            <div className="min-w-0 flex-1">
              <header className="sticky top-0 z-30 hidden h-[72px] items-center gap-3 border-b border-border/70 bg-bg/80 px-6 backdrop-blur-xl lg:flex xl:px-8">
                <div className="flex min-w-0 items-center gap-2 text-xs text-text-muted">
                  <span>{m.admin.title}</span>
                  <Icon name="chevron" size={13} className="-rotate-90 opacity-60 rtl:rotate-90" />
                  <span className="font-bold text-text">{activeTab?.label}</span>
                </div>
                <div className="flex-1" />
                <LanguageSwitcher className="shrink-0" />
                <ThemeToggle className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text" />
                {member ? (
                  <Badge tone="primary" className="shrink-0">
                    {m.labels.roles[member.role]}
                  </Badge>
                ) : null}
                <Button variant="ghost" size="sm" onClick={() => void handleLogout()} className="shrink-0">
                  <Icon name="logout" size={15} />
                  {m.common.logout}
                </Button>
              </header>

              <div className="mx-auto w-full max-w-page px-4 py-6 md:px-6 lg:py-8">
                <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <span className="grid h-11 w-11 place-items-center rounded-[14px] border border-primary/20 bg-primary-soft text-link">
                      <Icon name={activeTab?.icon ?? "admin"} size={21} />
                    </span>
                    <div>
                      <h1 className="text-xl font-extrabold text-text sm:text-2xl">{activeTab?.label ?? m.admin.title}</h1>
                      <p className="mt-1 text-xs leading-6 text-text-muted sm:text-sm">{m.admin.subtitle}</p>
                    </div>
                  </div>
                  <Link
                    href="/a"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-text-muted transition-colors hover:border-primary/35 hover:text-text sm:min-h-0"
                  >
                    <Icon name="home" size={14} />
                    {m.nav.dashboard}
                  </Link>
                </div>

                <nav
                  aria-label={m.admin.title}
                  className="mb-5 flex flex-nowrap gap-1.5 overflow-x-auto border-b border-border/70 pb-2 lg:hidden"
                >
                  {adminTabs.map(({ value, label, icon }) => (
                    <Link
                      key={value}
                      href={tabHref(value)}
                      replace
                      scroll={false}
                      aria-current={tab === value ? "page" : undefined}
                      className={cn(
                        "inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-[11px] px-3.5 py-2 text-[13px] transition-colors",
                        tab === value
                          ? "border border-primary/25 bg-primary-soft font-bold text-text"
                          : "border border-transparent text-text-muted hover:bg-surface-2 hover:text-text",
                      )}
                    >
                      <Icon name={icon} size={15} />
                      {label}
                    </Link>
                  ))}
                </nav>

                <section className="min-w-0">
                  {tab === "overview" ? <AdminOverviewPanel tabHref={tabHref} /> : null}
                  {tab === "broadcast" ? <AdminBroadcastPanel /> : null}
                  {tab === "audit" ? <AuditPanel /> : null}
                  <BillingPanels tab={tab} currentUserId={member?.userId ?? null} />
                  {tab === "paymentCards" ? <CardToCardPanel /> : null}
                  <UsersPanels tab={tab} />
                  {tab === "support" ? <SupportRequestsPanel /> : null}
                  {tab === "feedback" ? <FeedbackPanel /> : null}
                  {tab === "school" ? <SchoolPanel /> : null}
                  {tab === "notebook" ? <NotebookPanel /> : null}
                  {tab === "konkur" ? <KonkurPanel /> : null}
                  {tab === "counsel" ? <CounselPanel /> : null}
                  {tab === "videos" ? <VideoLibraryPanel /> : null}
                  {tab === "videoAi" ? <VideoAiPanel /> : null}
                  {tab === "ai" ? <AiGatewayPanel /> : null}
                  <SystemPanels
                    tab={tab}
                    canManageTeam={member?.role === "owner"}
                    currentUserId={member?.userId ?? null}
                  />
                </section>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
