import Link from "next/link";
import { InstallGuide } from "@/components/pwa/InstallPrompt";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { getServerLocale } from "@/lib/locale-server";

export async function generateMetadata() {
  const { messages: m } = await getServerLocale();
  return { title: m.install.guideLink, description: m.install.body };
}

export default async function InstallPage() {
  const { messages: m } = await getServerLocale();
  return (
    <div className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-bg/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-4 px-5">
          <Logo showTagline />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeToggle />
            <Link
              href="/login"
              className="text-sm font-medium text-text-muted transition-colors hover:text-text"
            >
              {m.nav.login}
            </Link>
          </div>
        </div>
      </header>
      <main className="page-container">
        <div className="mx-auto max-w-3xl">
          <span className="eyebrow mb-3">PWA · {m.common.appName}</span>
          <h1 className="text-2xl font-extrabold tracking-tight text-text sm:text-3xl">{m.install.title}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-7 text-text-muted">{m.install.body}</p>
          <div className="mt-6">
            <InstallGuide />
          </div>
        </div>
      </main>
    </div>
  );
}
