import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import { getServerLocale } from "@/lib/locale-server";

export default async function NotFound() {
  const { messages: m } = await getServerLocale();
  return (
    <div className="grid min-h-dvh place-items-center bg-hero-glow px-4">
      <div className="text-center">
        <p className="text-gradient text-5xl font-extrabold">404</p>
        <h1 className="mt-3 text-xl font-extrabold text-text">{m.notFoundPage.title}</h1>
        <p className="mt-2 text-sm text-text-muted">{m.notFoundPage.body}</p>
        <Link href="/" className={buttonClasses({ className: "mt-6" })}>
          {m.notFoundPage.cta}
        </Link>
      </div>
    </div>
  );
}
