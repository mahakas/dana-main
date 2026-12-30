import type { MetadataRoute } from "next";
import { localeDir } from "@/lib/i18n";
import { getServerLocale } from "@/lib/locale-server";

// مانیفست بر اساس کوکی زبان و تنظیم english_enabled ادمین ساخته می‌شود؛
// پس نباید در build ثابت شود (سند Next.js: فایل manifest پیش‌فرض کش می‌شود مگر با Dynamic API).
export const dynamic = "force-dynamic";

/**
 * مانیفست نصب PWA در زبان فعال کاربر: فقط دیکشنری همان زبان از سرور خوانده
 * می‌شود و اگر ادمین انگلیسی را خاموش کرده باشد، سرور فارسی برمی‌گرداند.
 *
 * آیکون‌های PNG ۱۹۲ و ۵۱۲ (any) و ۵۱۲ maskable شرط نصب Chromium/Android و
 * پیش‌نیاز TWA هستند؛ SVG فقط برای مرورگرهای جدیدتر به‌عنوان مکمل می‌آید.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { locale, messages } = await getServerLocale();
  return {
    id: "/a/chat",
    name: messages.meta.manifestName,
    short_name: messages.meta.manifestShortName,
    description: messages.meta.manifestDescription,
    lang: locale,
    dir: localeDir(locale),
    start_url: "/a/chat",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    background_color: "#070b18",
    theme_color: "#070b18",
    categories: ["education", "productivity"],
    prefer_related_applications: false,
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
    screenshots: [
      {
        src: "/screenshots/dashboard.png",
        sizes: "1440x900",
        type: "image/png",
        form_factor: "wide",
        label: messages.meta.manifestName,
      },
      {
        src: "/screenshots/chat.png",
        sizes: "1440x900",
        type: "image/png",
        form_factor: "wide",
        label: messages.nav.chat,
      },
    ],
    shortcuts: [
      {
        name: messages.nav.chat,
        url: "/a/chat",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: messages.nav.materials,
        url: "/a/materials",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: messages.nav.examArchive,
        url: "/a/exam-archive",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
