"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { useMessages } from "@/lib/locale-context";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type InstallPromptWindow = Window & {
  __danaInstallPrompt?: BeforeInstallPromptEvent | null;
};

type Platform = "ios" | "android" | "desktop" | "standalone";

const DISMISS_KEY = "dana.install.dismissed";

function detectPlatform(): Platform {
  if (typeof window === "undefined") return "desktop";
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return "standalone";
  const ua = window.navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/android/i.test(ua)) return "android";
  return "desktop";
}

/** قلاب مشترک نصب: رویداد beforeinstallprompt و وضعیت نصب را نگه می‌دارد. */
export function usePwaInstall() {
  const [platform, setPlatform] = useState<Platform>("desktop");
  const [canPrompt, setCanPrompt] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    setPlatform(detectPlatform());
    try {
      setDismissed(window.localStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      // دسترسی به localStorage ممکن است در حالت خصوصی محدود باشد.
    }
    function capturePrompt(event: BeforeInstallPromptEvent) {
      setPromptEvent(event);
      setCanPrompt(true);
    }
    // اسکریپت head ممکن است رویداد را پیش از mount شدن این کامپوننت گرفته باشد.
    const early = (window as InstallPromptWindow).__danaInstallPrompt;
    if (early) capturePrompt(early);
    function onBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      capturePrompt(event as BeforeInstallPromptEvent);
    }
    function onCapturedPrompt() {
      const captured = (window as InstallPromptWindow).__danaInstallPrompt;
      if (captured) capturePrompt(captured);
    }
    function onInstalled() {
      setCanPrompt(false);
      setPromptEvent(null);
      setPlatform("standalone");
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("dana:installprompt", onCapturedPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("dana:installprompt", onCapturedPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    if (choice.outcome === "accepted") {
      setCanPrompt(false);
      setPromptEvent(null);
      return true;
    }
    return false;
  }, [promptEvent]);

  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // بی‌اهمیت
    }
  }, []);

  return { platform, canPrompt, dismissed, promptInstall, dismiss };
}

/** کارت نصب در صفحهٔ اصلی: فقط وقتی نصب ممکن/مفید است نمایش داده می‌شود. */
export function InstallPromptCard() {
  const m = useMessages();
  const { platform, canPrompt, dismissed, promptInstall, dismiss } = usePwaInstall();

  if (platform === "standalone" || dismissed) return null;
  // در دسکتاپ بدون رویداد نصب مرورگر، کارت را نشان نده تا صفحه شلوغ نشود.
  if (platform === "desktop" && !canPrompt) return null;

  return (
    <Card className="border-primary/30 bg-primary-soft/40" data-testid="install-prompt">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/15 text-link">
            <Icon name="phone" size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-text">{m.install.title}</h2>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.install.body}</p>
            {platform === "ios" ? (
              <ol className="mt-2 list-decimal space-y-1 ps-4 text-xs leading-6 text-text-muted">
                <li>{m.install.iosStep1}</li>
                <li>{m.install.iosStep2}</li>
                <li>{m.install.iosStep3}</li>
              </ol>
            ) : platform === "android" && !canPrompt ? (
              <p className="mt-2 text-xs leading-6 text-text-muted">{m.install.androidStep2}</p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrompt ? (
            <Button size="sm" onClick={() => void promptInstall()}>
              {m.install.installCta}
            </Button>
          ) : (
            <Link
              href="/install"
              className="text-xs font-bold text-link underline-offset-4 hover:underline"
            >
              {m.install.installCta}
            </Link>
          )}
          <Button size="sm" variant="ghost" onClick={dismiss}>
            {m.install.dismiss}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** راهنمای کامل نصب در /install با تشخیص خودکار پلتفرم. */
export function InstallGuide() {
  const m = useMessages();
  const { platform, canPrompt, promptInstall } = usePwaInstall();

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {platform === "standalone" ? (
        <Card className="border-success/30 bg-success/10 md:col-span-3">
          <p className="flex items-center gap-2 text-sm font-bold text-text">
            <Icon name="check" size={16} className="text-success" />
            {m.install.installed}
          </p>
        </Card>
      ) : null}
      <Card className={platform === "ios" ? "border-primary/50" : undefined}>
        <h2 className="text-sm font-extrabold text-text">{m.install.iosTitle}</h2>
        <ol className="mt-3 list-decimal space-y-2 ps-4 text-xs leading-6 text-text-muted">
          <li>{m.install.iosStep1}</li>
          <li>{m.install.iosStep2}</li>
          <li>{m.install.iosStep3}</li>
        </ol>
      </Card>
      <Card className={platform === "android" ? "border-primary/50" : undefined}>
        <h2 className="text-sm font-extrabold text-text">{m.install.androidTitle}</h2>
        <ol className="mt-3 list-decimal space-y-2 ps-4 text-xs leading-6 text-text-muted">
          <li>{m.install.androidStep1}</li>
          <li>{m.install.androidStep2}</li>
          <li>{m.install.androidStep3}</li>
        </ol>
        {canPrompt ? (
          <Button size="sm" className="mt-4" onClick={() => void promptInstall()}>
            {m.install.installCta}
          </Button>
        ) : null}
      </Card>
      <Card className={platform === "desktop" ? "border-primary/50" : undefined}>
        <h2 className="text-sm font-extrabold text-text">{m.install.desktopTitle}</h2>
        <ol className="mt-3 list-decimal space-y-2 ps-4 text-xs leading-6 text-text-muted">
          <li>{m.install.desktopStep1}</li>
        </ol>
        {canPrompt ? (
          <Button size="sm" className="mt-4" onClick={() => void promptInstall()}>
            {m.install.installCta}
          </Button>
        ) : null}
      </Card>
      <Card className="md:col-span-3">
        <div className="flex items-start gap-3">
          <Icon name="spark" size={18} className="mt-0.5 shrink-0 text-link" />
          <div className="space-y-1 text-xs leading-6 text-text-muted">
            <p>{m.install.offlineHint}</p>
            <p>
              <b className="text-text">{m.install.noteTitle}:</b> {m.install.noteBody}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
