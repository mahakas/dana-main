"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { clearSession, logout, readToken, readUser, refreshSession } from "@/lib/auth";
import { subscribeSessionEvents } from "@/lib/session-channel";
import { cn } from "@/lib/cn";
import { useLocale, useMessages } from "@/lib/locale-context";
import { saveUser, USER_UPDATED_EVENT } from "@/lib/session";
import type { User } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { IconName } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { ScrollProgress } from "@/components/motion/ScrollProgress";
import { AppHeader } from "./AppHeader";
import { CommandPalette } from "./CommandPalette";
import { SidebarContent } from "./Sidebar";
import { isNavActive, resolvePage } from "./nav";

function AuthGate({ onLogin }: { onLogin: () => void }) {
  const m = useMessages();
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden bg-bg px-4 py-10">
      <div aria-hidden className="absolute inset-0 bg-hero-glow" />
      <div aria-hidden className="absolute inset-0 bg-grid opacity-70" />
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.2, 0, 0, 1] }}
        className="surface-card relative w-full max-w-md p-7 text-center sm:p-9"
      >
        <div className="flex justify-center">
          <Logo />
        </div>
        <div className="mx-auto mt-6 grid h-14 w-14 place-items-center rounded-2xl border border-primary/25 bg-primary-soft text-link shadow-glow">
          <Icon name="lock" size={26} />
        </div>
        <h1 className="mt-5 text-xl font-extrabold text-text">{m.shell.authTitle}</h1>
        <p className="mt-2 text-sm leading-7 text-text-muted">{m.shell.authBody}</p>
        <Button fullWidth size="lg" className="mt-7" onClick={onLogin}>
          {m.shell.authCta}
        </Button>
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-1.5 text-xs text-text-muted transition-colors hover:text-text"
        >
          <Icon name="arrow" size={13} />
          {m.common.back}
        </Link>
      </motion.div>
    </div>
  );
}

const mobileNav: Array<{ href: string; labelKey: "dashboard" | "school" | "chat" | "materials" | "quiz"; icon: IconName }> = [
  { href: "/a", labelKey: "dashboard", icon: "home" },
  { href: "/a/school", labelKey: "school", icon: "school" },
  { href: "/a/chat", labelKey: "chat", icon: "chat" },
  { href: "/a/materials", labelKey: "materials", icon: "book" },
  { href: "/a/quiz", labelKey: "quiz", icon: "quiz" },
];

/** پوستهٔ اپ: سایدبار گروه‌بندی‌شده دسکتاپ، هدر، ناوبری پایین موبایل، کشوی «بیشتر» و جستجوی سراسری. */
export function Shell({ children }: { children: ReactNode }) {
  const m = useMessages();
  const locale = useLocale();
  const pathname = usePathname() || "/a";
  const router = useRouter();
  const [authState, setAuthState] = useState<"checking" | "guest" | "authed">("checking");
  const [user, setUser] = useState<User | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // وضعیت باز/بسته بودن نوار کناری بین بازدیدها حفظ می‌شود؛ خواندن در effect تا
  // HTML سرور و کلاینت یکی بمانند.
  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem("dana:sidebar-collapsed") === "1");
    } catch {
      // دسترسی به حافظه ممکن نیست؛ پیش‌فرض باز می‌ماند.
    }
  }, []);

  function toggleSidebar() {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem("dana:sidebar-collapsed", next ? "1" : "0");
      } catch {
        // ذخیره نشد؛ فقط همین نشست تغییر می‌کند.
      }
      return next;
    });
  }

  useEffect(() => {
    let cancelled = false;
    async function restoreSession(): Promise<void> {
      // توکن فقط در حافظه است؛ پس از رفرش یا بازشدن تب تازه با کوکی refresh گرفته می‌شود.
      const outcome = readToken() ? "ok" : await refreshSession();
      if (cancelled) return;
      if (outcome === "offline" && readUser()) {
        // آفلاین بودن دلیل خروج از حساب نیست؛ با داده ذخیره‌شده ادامه می‌دهیم.
        setUser(readUser());
        setAuthState("authed");
        return;
      }
      if (outcome !== "ok") {
        setAuthState("guest");
        return;
      }
      setUser(readUser());
      setAuthState("authed");
      try {
        const fresh = await apiFetch<User>("/me");
        if (cancelled) return;
        setUser(fresh);
        saveUser(fresh);
      } catch (error: unknown) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          clearSession();
          setAuthState("guest");
        }
        // خطای شبکه: نشست محلی معتبر می‌ماند و از داده ذخیره‌شده استفاده می‌کنیم.
      }
    }
    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  // همگام‌سازی نشست بین تب‌ها: ورود در یک تب، تب‌های دیگر را وارد می‌کند و
  // خروج/انقضا آن‌ها را به صفحهٔ ورود می‌برد.
  useEffect(() => {
    function goToLogin(): void {
      clearSession({ broadcast: false });
      setUser(null);
      setAuthState("guest");
      router.replace("/login");
    }

    function onLocalExpired(): void {
      goToLogin();
    }

    // تغییر پروفایل نمایشی (نام، آواتار) در همین تب فوراً در هدر دیده شود.
    function onUserUpdated(event: Event): void {
      const detail = (event as CustomEvent<User>).detail;
      if (detail) setUser(detail);
    }

    const unsubscribe = subscribeSessionEvents((event) => {
      if (event.type === "logout" || event.type === "expired") {
        goToLogin();
        return;
      }
      if (event.type === "login") {
        if (readToken()) return;
        void (async () => {
          const outcome = await refreshSession();
          if (outcome !== "ok") return;
          setUser(readUser());
          setAuthState("authed");
          try {
            const fresh = await apiFetch<User>("/me");
            setUser(fresh);
            saveUser(fresh);
          } catch {
            // دادهٔ ذخیره‌شده کافی است؛ درخواست بعدی نشست را تازه می‌کند.
          }
        })();
      }
    });

    window.addEventListener("dana:session-expired", onLocalExpired);
    window.addEventListener(USER_UPDATED_EVENT, onUserUpdated);
    return () => {
      unsubscribe();
      window.removeEventListener("dana:session-expired", onLocalExpired);
      window.removeEventListener(USER_UPDATED_EVENT, onUserUpdated);
    };
  }, [router]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawerOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ثبت زمان مطالعه: فقط وقتی صفحه visible است heartbeat می‌رود (MDN Page Visibility)
  // و هنگام پنهان‌شدن/بسته‌شدن همان بازه یک‌جا فرستاده می‌شود.
  useEffect(() => {
    if (authState !== "authed") return;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let visibleSince: number | null = document.visibilityState === "visible" ? Date.now() : null;

    function flush() {
      if (visibleSince === null) return;
      const seconds = Math.floor((Date.now() - visibleSince) / 1000);
      visibleSince = Date.now();
      if (seconds < 5) return;
      void apiFetch("/study/heartbeat", { method: "POST", body: { seconds } }).catch(() => undefined);
    }
    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        flush();
        visibleSince = null;
      } else if (document.visibilityState === "visible") {
        visibleSince = Date.now();
      }
    }
    void (async () => {
      try {
        const meta = await apiFetch<{ studyTimeEnabled?: boolean }>("/meta/parent-teacher");
        if (cancelled || !meta.studyTimeEnabled) return;
      } catch {
        return;
      }
      document.addEventListener("visibilitychange", onVisibilityChange);
      window.addEventListener("pagehide", flush);
      timer = setInterval(flush, 60_000);
    })();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flush);
      if (timer) clearInterval(timer);
    };
  }, [authState]);

  async function handleLogout() {
    await logout();
    setAuthState("guest");
    router.replace("/login");
  }

  if (authState === "checking") {
    return (
      <div className="grid min-h-dvh place-items-center bg-bg">
        <div className="flex flex-col items-center gap-3 text-text-muted" role="status">
          <span className="relative grid h-12 w-12 place-items-center">
            <span aria-hidden className="absolute inset-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
            <span className="text-sm font-extrabold text-link">{m.common.appName.charAt(0)}</span>
          </span>
          <span className="text-xs">{m.common.loading}</span>
        </div>
      </div>
    );
  }

  if (authState === "guest") {
    return <AuthGate onLogin={() => router.push("/login")} />;
  }

  const page = resolvePage(pathname, m, user?.role);

  return (
    <div className="relative isolate min-h-dvh bg-bg">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-app-glow" />
      <ScrollProgress />
      <a
        href="#main"
        className="sr-only z-[95] rounded-md bg-primary px-4 py-2 text-sm font-bold text-white focus:not-sr-only focus:fixed focus:start-2 focus:top-2"
      >
        {m.shell.skipLink}
      </a>

      <div className="mx-auto flex min-h-dvh w-full max-w-[1500px]">
        <aside
          className={cn(
            "sticky top-0 hidden h-dvh shrink-0 bg-bg-muted/45 backdrop-blur-xl lg:flex lg:flex-col",
            sidebarCollapsed ? "w-[76px]" : "w-[240px]",
          )}
        >
          <SidebarContent user={user} pathname={pathname} collapsed={sidebarCollapsed} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <AppHeader
            user={user}
            crumbs={page.crumbs}
            title={page.title}
            onOpenMenu={() => setDrawerOpen(true)}
            onOpenSearch={() => setSearchOpen(true)}
            onLogout={() => void handleLogout()}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={toggleSidebar}
          />

          <main id="main" className="bottom-nav-offset min-w-0 flex-1 lg:pb-0">
            {children}
          </main>
        </div>
      </div>

      {/* ناوبری پایین موبایل */}
      <nav
        aria-label={m.shell.menu}
        className="glass-panel fixed inset-x-0 bottom-0 z-40 border-x-0 border-b-0 lg:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <ul className="grid grid-cols-5">
          {mobileNav.map((item) => {
            const active = isNavActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold transition-colors",
                    active ? "text-link" : "text-text-muted",
                  )}
                >
                  {active ? (
                    <motion.span
                      layoutId="mobile-nav-active"
                      className="absolute top-0 h-[3px] w-8 rounded-b-full bg-gradient-to-r from-primary to-iris"
                    />
                  ) : null}
                  <span
                    className={cn(
                      "grid h-8 w-10 place-items-center rounded-[11px] transition-colors",
                      active && "bg-primary-soft",
                    )}
                  >
                    <Icon name={item.icon} size={19} />
                  </span>
                  {m.nav[item.labelKey]}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-haspopup="dialog"
              className="flex min-h-[58px] w-full flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold text-text-muted transition-colors"
            >
              <span className="grid h-8 w-10 place-items-center rounded-[11px]">
                <Icon name="menu" size={19} />
              </span>
              {m.nav.more}
            </button>
          </li>
        </ul>
      </nav>

      {/* کشوی منوی موبایل و تبلت */}
      <AnimatePresence>
        {drawerOpen ? (
          <motion.div
            className="fixed inset-0 z-[70] lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <button
              type="button"
              aria-label={m.shell.closeDrawer}
              onClick={() => setDrawerOpen(false)}
              className="absolute inset-0 bg-overlay/65 backdrop-blur-sm"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label={m.shell.moreTitle}
              initial={{ x: locale === "fa" ? 56 : -56, opacity: 0.6 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: locale === "fa" ? 56 : -56, opacity: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              className="absolute inset-y-0 start-0 flex w-[min(280px,84vw)] flex-col border-e border-border bg-bg shadow-lg"
            >
              <SidebarContent
                user={user}
                pathname={pathname}
                variant="drawer"
                onNavigate={() => setDrawerOpen(false)}
              />
            </motion.aside>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
