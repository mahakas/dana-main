import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const API_INTERNAL_URL = (process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001").replace(/\/+$/, "");

/** مبدأ یک URL مطلق (بدون مسیر) یا رشته خالی؛ ورودی CSP فقط همین مبدأ است. */
function originOf(value: string | undefined): string {
  if (!value) return "";
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["three"],
  experimental: {
    // آپلود فایل از مرورگر به API از همین پروکسی عبور می‌کند؛ سقف پیش‌فرض Next
    // ۱۰ مگابایت است و فایل‌های درسی بزرگ‌تر (PDF ۱۳ مگابایتی) را ناقص می‌برد.
    // مقدار از همان MAX_UPLOAD_MB سرور خوانده می‌شود به‌علاوهٔ چند مگابایت برای
    // سربرگ‌های multipart.
    middlewareClientMaxBodySize: `${Number(process.env.MAX_UPLOAD_MB ?? 20) + 5}mb`,
  },
  // دسترسی زندهٔ توسعه از دامنهٔ Tailscale (پراکسی محلی هاست را ۱۲۷.۰.۰.۱ می‌کند).
  allowedDevOrigins: ["dana.tail634400.ts.net", "127.0.0.1", "localhost"],
  async headers() {
    // CSP: فقط منابع هم‌خاستگاه به‌علاوهٔ مبدأ API/آپلود مستقیم که واقعاً لازم است.
    // 'unsafe-eval' فقط در حالت توسعه (HMR/React Refresh) مجاز است؛ 'unsafe-inline'
    // برای اسکریپت بوت‌استرپ Next و استایل‌های درون‌خطی لازم است (nonce مرحله بعد).
    const connectSources = [
      "'self'",
      originOf(process.env.NEXT_PUBLIC_API_URL),
      originOf(process.env.S3_PUBLIC_ENDPOINT),
      ...(isDev ? ["http://localhost:3001", "http://127.0.0.1:3001", "ws:", "wss:"] : []),
    ].filter(Boolean);
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "media-src 'self' blob:",
      "worker-src 'self'",
      "manifest-src 'self'",
      `connect-src ${connectSources.join(" ")}`,
    ].join("; ");
    const securityHeaders = [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
      // میکروفون فقط برای خاستگاه خود سایت (امتحان شفاهی فاز ۴)؛ دوربین/موقعیت همچنان بسته.
      { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
      // HSTS فقط وقتی واقعاً روی HTTPS منتشر می‌شود؛ روی سرور توسعهٔ HTTP نباید مرورگر را قفل کند.
      ...(isDev
        ? []
        : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
    ];
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        // سرویس‌ورکر و manifest باید هم‌خاستگاه و بدون کش طولانی سرو شوند.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/.well-known/assetlinks.json",
        destination: "/api/assetlinks",
      },
      // درخواست‌های مرورگر به API از همان دامنهٔ وب بروند؛ فقط سرور می‌داند
      // API واقعاً کجاست (در داکر: http://api:3001، روی هاست: 127.0.0.1:3001).
      {
        source: "/v1/:path*",
        destination: `${API_INTERNAL_URL}/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
