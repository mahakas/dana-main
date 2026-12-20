"use client";

import { useEffect } from "react";

/**
 * ثبت service worker فقط در بستر امن (HTTPS یا localhost). شکست ثبت نباید
 * صفحه را خراب کند؛ فقط در کنسول ثبت می‌شود.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    const secure =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    if (!secure) return;
    let cancelled = false;
    void (async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
        if (cancelled) return;
        // اگر نسخه تازه‌ای از worker منتظر ماند، فعال‌سازی را درخواست کن.
        if (registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
      } catch {
        // ثبت ناموفق: برنامه بدون آفلاین هم کار می‌کند.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
