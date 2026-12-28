"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { AuthMethodSwitch } from "@/components/auth/AuthMethodSwitch";
import { Icon, type IconName } from "@/components/ui/Icon";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { readToken, refreshSession } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { useLocale, useMessages } from "@/lib/locale-context";
import { subscribeSessionEvents } from "@/lib/session-channel";
import { safeNextPath } from "@/lib/session-redirect";

const POINTS: Array<{ key: "panelPoint1" | "panelPoint2" | "panelPoint3"; icon: IconName }> = [
  { key: "panelPoint1", icon: "chat" },
  { key: "panelPoint2", icon: "quiz" },
  { key: "panelPoint3", icon: "users" },
];

/** صفحهٔ ورود: پنل برند + فرم دو مرحله‌ای با انتقال کنترل‌شدهٔ OTP. */
export function LoginView() {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [method, setMethod] = useState<"sms" | "email">("sms");
  const [checkingSession, setCheckingSession] = useState(true);
  const showDevHint = process.env.NODE_ENV !== "production";

  // اگر روی این مرورگر نشست معتبری هست (مثلاً تب تازه یا برگشت به سایت)،
  // بی‌نیاز از شماره و کد مستقیم وارد برنامه می‌شویم.
  useEffect(() => {
    let cancelled = false;
    async function restore(): Promise<void> {
      const outcome = readToken() ? "ok" : await refreshSession();
      if (cancelled) return;
      if (outcome === "ok") {
        router.replace(safeNextPath(window.location.search));
        return;
      }
      setCheckingSession(false);
    }
    void restore();
    const unsubscribe = subscribeSessionEvents((event) => {
      if (event.type === "login") {
        void restore();
      } else if (event.type === "logout" || event.type === "expired") {
        setCheckingSession(false);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [router]);

  if (checkingSession) {
    return (
      <div className="grid min-h-dvh place-items-center bg-bg px-4">
        <div aria-hidden className="pointer-events-none fixed inset-0 bg-hero-glow opacity-70" />
        <div className="relative flex flex-col items-center gap-4 text-text-muted" role="status" aria-live="polite">
          <Logo />
          <span
            aria-hidden
            className="h-7 w-7 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
          />
          <p className="text-sm font-semibold">{m.auth.checkingSession}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-bg">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-hero-glow opacity-80" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-grid opacity-50" />

      <header className="relative z-20 mx-auto flex h-16 max-w-[1180px] items-center justify-between px-4 sm:px-6">
        <Logo showTagline />
        <div className="flex items-center gap-1.5">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>

      <main className="relative z-10 mx-auto grid max-w-[1180px] items-stretch gap-6 px-4 pb-12 pt-4 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:pt-8">
        {/* پنل برند */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.2, 0, 0, 1] }}
          className="relative hidden overflow-hidden rounded-2xl border border-border/70 bg-surface p-8 shadow-lg lg:flex lg:flex-col lg:justify-between"
        >
          <div aria-hidden className="absolute inset-0 bg-hero-glow" />
          <div aria-hidden className="absolute inset-0 bg-dots opacity-35" />
          <div
            aria-hidden
            className="absolute -end-24 -top-24 h-72 w-72 rounded-full bg-primary/25 blur-3xl"
          />
          <div
            aria-hidden
            className="absolute -bottom-24 -start-16 h-72 w-72 rounded-full bg-aqua/15 blur-3xl"
          />

          <div className="relative">
            <span className="eyebrow">
              <Icon name="spark" size={13} />
              {m.auth.panelBadge}
            </span>
            <h2 className="mt-5 max-w-md text-[1.8rem] font-black leading-[1.6] text-text">
              {m.auth.panelTitle}
            </h2>
            <p className="mt-4 max-w-md text-sm leading-8 text-text-muted">{m.auth.panelBody}</p>
          </div>

          <div className="relative mt-8 space-y-3">
            {POINTS.map((point, index) => (
              <motion.div
                key={point.key}
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.18 + index * 0.09, duration: 0.4, ease: [0.2, 0, 0, 1] }}
                className="glass-panel flex items-center gap-3 rounded-[16px] px-4 py-3"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
                  <Icon name={point.icon} size={17} />
                </span>
                <span className="text-[13px] font-semibold text-text">{m.auth[point.key]}</span>
              </motion.div>
            ))}
          </div>

          <div className="relative mt-8 flex items-center gap-6 border-t border-border/70 pt-5 text-[11px] font-semibold text-text-muted">
            <span className="flex items-center gap-1.5">
              <Icon name="shield" size={14} className="text-aqua" />
              {m.landing.trust1}
            </span>
            <span className="flex items-center gap-1.5">
              <Icon name="lock" size={14} className="text-aqua" />
              {m.auth.secureNote}
            </span>
          </div>
        </motion.section>

        {/* کارت فرم */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.06, ease: [0.2, 0, 0, 1] }}
          className="surface-card relative mx-auto flex w-full max-w-[480px] flex-col justify-center p-6 sm:p-9 lg:mx-0 lg:max-w-none"
        >
          {method === "sms" ? (
          <div className="mx-auto mb-7 flex w-full max-w-sm items-center gap-2">
            {(["phone", "code"] as const).map((item, index) => {
              const active = step === item;
              const done = item === "phone" && step === "code";
              return (
                <div key={item} className="flex flex-1 items-center gap-2">
                  <span
                    className={cn(
                      "flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-bold transition-colors",
                      active
                        ? "border-primary/35 bg-primary-soft text-link"
                        : done
                          ? "border-aqua/30 bg-aqua-soft text-aqua"
                          : "border-border bg-surface-2/60 text-text-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-5 w-5 place-items-center rounded-full text-[10px] font-extrabold",
                        active
                          ? "bg-gradient-to-br from-primary to-iris text-white"
                          : done
                            ? "bg-aqua text-[#04211c]"
                            : "bg-surface-3 text-text-muted",
                      )}
                    >
                      {done ? (
                        <Icon name="check" size={11} />
                      ) : (
                        (index + 1).toLocaleString(locale === "en" ? "en-US" : "fa-IR")
                      )}
                    </span>
                    {item === "phone" ? m.auth.stepPhone : m.auth.stepCode}
                  </span>
                  {index === 0 ? (
                    <span
                      aria-hidden
                      className={cn(
                        "h-px flex-1 transition-colors",
                        step === "code" ? "bg-aqua/50" : "bg-border",
                      )}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${method}-${step}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <h1 className="text-2xl font-black tracking-tight text-text">
                {method === "email"
                  ? m.auth.emailTitle
                  : step === "phone"
                    ? m.auth.title
                    : m.auth.otpTitle}
              </h1>
              <p className="mt-2 text-sm leading-7 text-text-muted">
                {method === "email"
                  ? m.auth.emailSubtitle
                  : step === "phone"
                    ? m.auth.subtitle
                    : m.auth.codeSubtitle}
              </p>
            </motion.div>
          </AnimatePresence>

          <div className="mt-6">
            <AuthMethodSwitch
              onSuccess={() => router.replace(safeNextPath(window.location.search))}
              onStepChange={setStep}
              onMethodChange={setMethod}
            />
          </div>

          {showDevHint ? (
            <p className="mt-6 flex items-start gap-2 rounded-[13px] border border-dashed border-border bg-surface-2/50 px-3.5 py-3 text-[11px] leading-6 text-text-muted">
              <Icon name="info" size={14} className="mt-1 shrink-0 text-accent" />
              {m.auth.devHint}
            </p>
          ) : null}

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-border/70 pt-5 text-xs">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-text-muted transition-colors hover:text-text"
            >
              <Icon name="arrow" size={14} />
              {m.auth.backHome}
            </Link>
            <Link href="/install" className="text-text-muted transition-colors hover:text-text">
              {m.install.guideLink}
            </Link>
          </div>
        </motion.section>
      </main>
    </div>
  );
}
