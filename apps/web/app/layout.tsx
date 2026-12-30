import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/vazirmatn";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { ToastProvider } from "@/components/ui/Toast";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { LocaleProvider } from "@/lib/locale-context";
import { localeDir } from "@/lib/i18n";
import { getServerLocale } from "@/lib/locale-server";
import { headers } from "next/headers";

const themeScript = `(function(){try{var t=localStorage.getItem("dana.theme");if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t}}catch(e){}})();`;

// تنظیمات دسترس‌پذیری پیش از رنگ‌آمیزی اولین فریم اعمال می‌شوند تا صفحه نلرزد.
const a11yScript = `(function(){try{var raw=localStorage.getItem("dana.a11y");if(!raw)return;var s=JSON.parse(raw);if(!s||typeof s!=="object")return;var d=document.documentElement;if(s.reduceMotion===true)d.dataset.a11yMotion="reduce";if(s.highContrast===true)d.dataset.a11yContrast="high";if(s.comfortableReading===true)d.dataset.a11yReading="comfortable";if(s.focusMode===true)d.dataset.a11yFocus="mode"}catch(e){}})();`;

// رویداد beforeinstallprompt ممکن است پیش از hydration React برسد؛ همان‌جا
// نگه داشته می‌شود تا دکمهٔ نصب سفارشی از دست نرود (الگوی رسمی PWA).
const installPromptScript = `(function(){window.__danaInstallPrompt=null;window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__danaInstallPrompt=e;try{window.dispatchEvent(new Event("dana:installprompt"))}catch(_){}});})();`;

export async function generateMetadata(): Promise<Metadata> {
  const { messages: m } = await getServerLocale();
  return {
    title: {
      default: m.meta.title,
      template: `%s | ${m.common.appName}`,
    },
    description: m.meta.description,
    applicationName: m.common.appName,
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [
        { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        { url: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
      ],
      apple: [
        { url: "/icons/apple-touch-icon-180.png", sizes: "180x180", type: "image/png" },
      ],
    },
    appleWebApp: {
      capable: true,
      title: m.common.appName,
      statusBarStyle: "default",
    },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#070b18" },
    { media: "(prefers-color-scheme: light)", color: "#f5f7fc" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, enabledLocales, messages } = await getServerLocale();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={locale} dir={localeDir(locale)} data-theme="dark" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: installPromptScript }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: a11yScript }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: a11yScript }} />
      </head>
      <body className="min-h-dvh bg-bg text-text">
        <ServiceWorkerRegister />
        <LocaleProvider locale={locale} enabledLocales={enabledLocales} messages={messages}>
          <MotionProvider>
            <ToastProvider>{children}</ToastProvider>
          </MotionProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
