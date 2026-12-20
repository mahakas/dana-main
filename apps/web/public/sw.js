/*
 * Service worker دست‌نویس دانا (سند ۰۵ §۸).
 * - پوستهٔ آفلاین و آیکون‌ها را کش می‌کند.
 * - ناوبری‌ها network-first هستند و در قطعی شبکه صفحهٔ /offline یا آخرین نسخهٔ کش‌شده را می‌دهند.
 * - فایل‌های استاتیک Next.js با اولویت شبکه و در قطعی شبکه از کش می‌آیند تا بعد از
 *   هر آپدیت، نسخهٔ کهنهٔ کد در گوشی اجرا نشود؛ آیکون‌ها cache-first هستند.
 * - درخواست‌های API (/v1 و /api)، احراز هویت و متدهای غیر GET هرگز کش نمی‌شوند.
 * نسخه را با هر تغییر رفتار کش افزایش دهید.
 */
const VERSION = "dana-shell-v3";
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const OFFLINE_URL = "/offline";

const PRECACHE = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon-180.png",
  "/icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.all(
        PRECACHE.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: "reload" }));
          } catch {
            // نبود یک فایل نباید نصب کل worker را متوقف کند.
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  // خروج/تغییر حساب: صفحه‌های کش‌شدهٔ کاربر قبلی نباید به کاربر بعدی نشان داده شوند.
  if (event.data && event.data.type === "CLEAR_PRIVATE_CACHE") {
    event.waitUntil(caches.delete(PAGE_CACHE));
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const outdated = keys.filter(
        (key) => key.startsWith("dana-shell-") && key !== STATIC_CACHE && key !== PAGE_CACHE,
      );
      await Promise.all(outdated.map((key) => caches.delete(key)));
      await self.clients.claim();
      // اگر نسخهٔ قبلی worker روی صفحه‌ای باز مانده بود، بعد از پاک‌شدن کش کهنه
      // صفحه را تازه‌سازی می‌کنیم تا کد قدیمی و جدید با هم قاطی نشوند.
      if (outdated.length > 0) {
        const clients = await self.clients.matchAll({ type: "window" });
        await Promise.all(
          clients.map((client) => client.navigate(client.url).catch(() => undefined)),
        );
      }
    })(),
  );
});

function isNextStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/");
}

function isCacheableAsset(url) {
  return url.pathname.startsWith("/icons/") || url.pathname === "/favicon.ico";
}

function matchesPrefix(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isPrivatePath(url) {
  // /a (اپ کاربر) و /shared (محتوای لینک‌دار) هرگز در کش عمومی نمی‌مانند؛
  // کش صفحه‌های احرازشده می‌تواند محتوای کاربر قبلی را به کاربر بعدی نشان دهد.
  return (
    url.pathname.startsWith("/v1/") ||
    url.pathname.startsWith("/api/") ||
    matchesPrefix(url.pathname, "/a") ||
    matchesPrefix(url.pathname, "/admin") ||
    matchesPrefix(url.pathname, "/shared") ||
    matchesPrefix(url.pathname, "/login") ||
    url.pathname.startsWith("/.well-known/")
  );
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response("آفلاین هستید.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
}

async function networkFirstAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response("", { status: 504, statusText: "offline" });
  }
}

async function cacheFirstAsset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    const cache = await caches.open(STATIC_CACHE);
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isPrivatePath(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
    return;
  }
  if (isNextStaticAsset(url)) {
    event.respondWith(networkFirstAsset(request));
    return;
  }
  if (isCacheableAsset(url)) {
    event.respondWith(cacheFirstAsset(request));
  }
});
