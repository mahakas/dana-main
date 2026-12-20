import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { getServerLocale } from "@/lib/locale-server";

/**
 * صفحهٔ آفلاین که service worker در قطعی شبکه برمی‌گرداند. هنگام نصب worker
 * با زبان کاربر پیش‌کش می‌شود و به نشست وابسته نیست.
 */

export default async function OfflinePage() {
  const { locale, messages: m } = await getServerLocale();
  return (
    <main className="grid min-h-dvh place-items-center bg-hero-glow px-4">
      <Card className="relative w-full max-w-md overflow-hidden text-center">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-20 start-1/2 h-44 w-56 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl rtl:translate-x-1/2"
        />
        <div className="relative">
        <div className="flex justify-center">
          <Logo />
        </div>
        <span className="mx-auto mt-5 grid h-12 w-12 place-items-center rounded-[15px] bg-gold-soft text-accent">
          <Icon name="alert" size={22} />
        </span>
        <h1 className="mt-4 text-lg font-extrabold text-text">
          {locale === "en" ? "You are offline" : "اینترنت قطع است"}
        </h1>
        <p className="mt-2 text-sm leading-7 text-text-muted">{m.install.offlineHint}</p>
        <Link href="/a/chat" className={buttonClasses({ className: "mt-6", fullWidth: true })}>
          {m.common.retry}
        </Link>
        </div>
      </Card>
    </main>
  );
}
