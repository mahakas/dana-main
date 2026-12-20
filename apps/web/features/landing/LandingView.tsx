import Link from "next/link";
import { HeroSceneMount } from "@/components/3d/HeroSceneMount";
import { Magnetic } from "@/components/motion/Magnetic";
import { Parallax } from "@/components/motion/Parallax";
import { Reveal } from "@/components/motion/Reveal";
import { Stagger, StaggerItem } from "@/components/motion/Stagger";
import { TiltCard } from "@/components/motion/TiltCard";
import { InstallPromptCard } from "@/components/pwa/InstallPrompt";
import { buttonClasses } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import type { Locale, Messages } from "@/lib/i18n";
import { DemoMarquee } from "./DemoMarquee";
import { LandingHeader } from "./LandingHeader";

const FEATURE_ICONS: IconName[] = ["chat", "book", "quiz", "layers", "board", "users"];
const SHOT_FILES = [
  "dashboard.png",
  "chat.png",
  "exam-prep.png",
  "quiz.png",
  "flashcards.png",
  "whiteboard.png",
];

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: Array<{ label: string; href: string }>;
}) {
  return (
    <div>
      <h3 className="text-xs font-extrabold uppercase tracking-[0.12em] text-text">{title}</h3>
      <ul className="mt-4 space-y-2.5">
        {links.map((link) => (
          <li key={`${link.href}-${link.label}`}>
            <Link
              href={link.href}
              className="text-[13px] text-text-muted transition-colors hover:text-text"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** صفحهٔ اصلی دانا: هیرو با صحنهٔ سه‌بعدی تنبل، پارالاکس چندلایه، قابلیت‌ها، نمای واقعی اپ، FAQ و فوتر کامل. */
export function LandingView({ m, locale }: { m: Messages; locale: Locale }) {
  const l = m.landing;
  const features = [
    { title: l.feature1Title, body: l.feature1Body },
    { title: l.feature2Title, body: l.feature2Body },
    { title: l.feature3Title, body: l.feature3Body },
    { title: l.feature4Title, body: l.feature4Body },
    { title: l.feature5Title, body: l.feature5Body },
    { title: l.feature6Title, body: l.feature6Body },
  ];
  const shots = [
    { title: l.shotDashboard, cap: l.shotDashboardCap },
    { title: l.shotChat, cap: l.shotChatCap },
    { title: l.shotExamPrep, cap: l.shotExamPrepCap },
    { title: l.shotQuiz, cap: l.shotQuizCap },
    { title: l.shotFlashcards, cap: l.shotFlashcardsCap },
    { title: l.shotWhiteboard, cap: l.shotWhiteboardCap },
  ];
  const how = [
    { title: l.how1Title, body: l.how1Body, icon: "upload" as IconName },
    { title: l.how2Title, body: l.how2Body, icon: "quiz" as IconName },
    { title: l.how3Title, body: l.how3Body, icon: "trend" as IconName },
  ];
  const faqs = [
    { q: l.faq1Q, a: l.faq1A },
    { q: l.faq2Q, a: l.faq2A },
    { q: l.faq3Q, a: l.faq3A },
    { q: l.faq4Q, a: l.faq4A },
  ];
  const trust = [l.trust1, l.trust2, l.trust3];

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-bg">
      <LandingHeader />

      {/* ============ هیرو ============ */}
      <section className="relative overflow-hidden pb-16 pt-24 sm:pb-24 lg:pb-28 lg:pt-32">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-hero-glow" />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-grid opacity-60" />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 start-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl rtl:translate-x-1/2"
        />

        <div className="relative mx-auto grid max-w-page items-center gap-10 px-5 sm:px-6 lg:grid-cols-[1.02fr_0.98fr] lg:gap-8">
          <div>
            <Reveal y={14}>
              <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary-soft px-3.5 py-1.5 text-xs font-bold text-link shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-aqua opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-aqua" />
                </span>
                <Icon name="spark" size={13} />
                {l.heroBadge}
              </span>
            </Reveal>

            <Reveal y={18} delay={0.06}>
              <h1 className="mt-5 text-balance text-[2.1rem] font-black leading-[1.45] tracking-tight text-text sm:text-[2.7rem] lg:text-[3.25rem] lg:leading-[1.4]">
                {l.heroTitlePrefix}{" "}
                <span className="relative inline-block">
                  <span className="text-gradient">{l.heroTitleHighlight}</span>
                  <svg
                    aria-hidden
                    viewBox="0 0 240 14"
                    className="absolute -bottom-1 start-0 h-3 w-full text-accent/70"
                    preserveAspectRatio="none"
                  >
                    <path
                      d="M3 10C60 2 170 2 237 8"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>{" "}
                {l.heroTitleSuffix}
              </h1>
            </Reveal>

            <Reveal y={18} delay={0.12}>
              <p className="mt-6 max-w-xl text-[15px] leading-8 text-text-muted sm:text-base sm:leading-9">
                {l.heroSub}
              </p>
            </Reveal>

            <Reveal y={16} delay={0.18}>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Magnetic>
                  <Link href="/login" className={buttonClasses({ size: "lg" })}>
                    {l.ctaPrimary}
                    <Icon name="arrow" size={18} className="rotate-180 rtl:rotate-0" />
                  </Link>
                </Magnetic>
                <a href="#how" className={buttonClasses({ variant: "ghost", size: "lg" })}>
                  <Icon name="play" size={16} className="text-link" />
                  {l.ctaSecondary}
                </a>
              </div>
            </Reveal>

            <Reveal y={14} delay={0.24}>
              <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2.5 text-xs font-medium text-text-muted">
                {[l.heroNote1, l.heroNote2, l.heroNote3].map((note) => (
                  <li key={note} className="flex items-center gap-1.5">
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-success/12 text-success">
                      <Icon name="check" size={12} />
                    </span>
                    {note}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>

          {/* صحنهٔ سه‌بعدی + کارت‌های شناور */}
          <Reveal y={24} delay={0.1} className="relative">
            <div className="relative mx-auto aspect-[1.08/1] w-full max-w-[560px]">
              <div
                aria-hidden
                className="absolute inset-[8%] rounded-full bg-gradient-to-tr from-primary/25 via-iris/15 to-aqua/20 blur-2xl"
              />
              <HeroSceneMount className="absolute inset-0" />

              {/* برچسب‌های شناور */}
              <Parallax speed={-22} className="absolute -start-1 top-[11%] z-20 hidden sm:block">
                <div className="glass-panel flex items-center gap-2 rounded-[15px] px-3.5 py-2.5 text-[11px] font-bold text-text shadow-md">
                  <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-gold-soft text-accent">
                    <Icon name="target" size={16} />
                  </span>
                  {l.heroFloatProgress}
                </div>
              </Parallax>

              <Parallax speed={30} className="absolute -end-1 top-[20%] z-20 hidden sm:block">
                <div className="glass-panel flex items-center gap-2 rounded-[15px] px-3.5 py-2.5 text-[11px] font-bold text-text shadow-md">
                  <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-gold-soft text-accent">
                    <Icon name="flame" size={16} />
                  </span>
                  {l.heroFloatStreak}
                </div>
              </Parallax>

              <Parallax speed={-16} className="absolute end-[6%] top-[3%] z-10 hidden md:block">
                <div className="rounded-full border border-aqua/30 bg-aqua-soft px-3 py-1.5 text-[10.5px] font-bold text-aqua shadow-sm backdrop-blur">
                  {l.heroFloatCard2}
                </div>
              </Parallax>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ نوار اعتماد ============ */}
      <div className="relative border-y border-border/60 bg-bg-muted/40">
        <div className="mx-auto flex max-w-page flex-wrap items-center justify-center gap-x-8 gap-y-3 px-5 py-5 text-xs text-text-muted sm:justify-between">
          <span className="flex items-center gap-2 font-bold text-text">
            <Icon name="shield" size={16} className="text-link" />
            {l.trustTitle}
          </span>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            {trust.map((item) => (
              <span key={item} className="flex items-center gap-1.5">
                <Icon name="check" size={14} className="text-aqua" />
                {item}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-page px-5 pt-8 empty:hidden sm:px-6">
        <InstallPromptCard />
      </div>

      {/* ============ قابلیت‌ها ============ */}
      <section id="features" className="relative scroll-mt-24 py-20 sm:py-24">
        <div className="mx-auto max-w-page px-5 sm:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="eyebrow">{l.featuresKicker}</span>
            <h2 className="section-title mt-3">{l.featuresTitle}</h2>
          </Reveal>

          <Stagger className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" step={0.07}>
            {features.map((feature, index) => (
              <StaggerItem key={feature.title} className="h-full">
                <TiltCard className="h-full" maxTilt={4}>
                  <article className="surface-card surface-card-hover group relative h-full overflow-hidden p-6">
                    <div
                      aria-hidden
                      className="pointer-events-none absolute -end-10 -top-12 h-32 w-32 rounded-full bg-primary/10 blur-2xl transition-opacity duration-300 group-hover:opacity-100 sm:opacity-0"
                    />
                    <span className="relative grid h-12 w-12 place-items-center rounded-[15px] border border-primary/20 bg-primary-soft text-link shadow-[inset_0_1px_0_rgb(255_255_255/0.1)]">
                      <Icon name={FEATURE_ICONS[index] ?? "spark"} size={22} />
                    </span>
                    <h3 className="relative mt-5 text-base font-extrabold text-text">{feature.title}</h3>
                    <p className="relative mt-2.5 text-[13px] leading-7 text-text-muted">{feature.body}</p>
                  </article>
                </TiltCard>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* ============ نمای واقعی اپ ============ */}
      <section id="showcase" className="relative scroll-mt-24 overflow-hidden border-y border-border/60 bg-bg-muted/35 py-20 sm:py-24">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-dots opacity-40" />
        <div className="relative mx-auto max-w-page px-5 sm:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="eyebrow">
              <Icon name="grid" size={13} />
              {l.screenshotsKicker}
            </span>
            <h2 className="section-title mt-3">{l.screenshotsTitle}</h2>
            <p className="mt-3 text-sm leading-7 text-text-muted">{l.screenshotsBody}</p>
          </Reveal>

          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {shots.map((shot, index) => (
              <Reveal key={shot.title} delay={(index % 3) * 0.06} y={20}>
                <figure className="group surface-card surface-card-hover overflow-hidden">
                  <div className="relative aspect-[16/10] overflow-hidden border-b border-border/70 bg-bg-muted">
                    <div className="absolute inset-x-0 top-0 z-10 flex h-7 items-center gap-1.5 border-b border-border/60 bg-surface/80 px-3 backdrop-blur">
                      <i className="h-2 w-2 rounded-full bg-danger/60" />
                      <i className="h-2 w-2 rounded-full bg-accent/70" />
                      <i className="h-2 w-2 rounded-full bg-aqua/60" />
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/screenshots/${SHOT_FILES[index]}`}
                      alt={`${shot.title} — ${shot.cap}`}
                      width={1440}
                      height={900}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover object-top pt-7 transition-transform duration-700 ease-premium group-hover:scale-[1.025]"
                    />
                  </div>
                  <figcaption className="p-4 sm:p-5">
                    <p className="text-sm font-extrabold text-text">{shot.title}</p>
                    <p className="mt-1 text-xs leading-6 text-text-muted">{shot.cap}</p>
                  </figcaption>
                </figure>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ============ نمونه‌های گفتگو (اسلاید متحرک) ============ */}
      <section id="demo" className="relative overflow-hidden py-16 sm:py-20">
        <div className="mx-auto max-w-page px-5 text-center sm:px-6">
          <Reveal>
            <span className="eyebrow">
              <Icon name="chat" size={13} />
              {l.demoStripTitle}
            </span>
            <p className="mt-3 text-sm leading-7 text-text-muted">{l.demoStripBody}</p>
          </Reveal>
        </div>

        <div className="mx-auto mt-10 max-w-page px-5 sm:px-6">
          <DemoMarquee title={l.demoStripTitle} samples={l.demoSamples} locale={locale} />
        </div>
      </section>

      {/* ============ چطور کار می‌کند ============ */}
      <section id="how" className="scroll-mt-24 py-20 sm:py-24">
        <div className="mx-auto max-w-page px-5 sm:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="eyebrow">{l.howKicker}</span>
            <h2 className="section-title mt-3">{l.howTitle}</h2>
          </Reveal>

          <div className="relative mt-12 grid gap-5 md:grid-cols-3">
            <div
              aria-hidden
              className="absolute inset-x-[18%] top-12 hidden h-px bg-gradient-to-r from-transparent via-border-strong to-transparent md:block"
            />
            {how.map((step, index) => (
              <Reveal key={step.title} delay={index * 0.08} y={16}>
                <div className="surface-card relative h-full p-6">
                  <div className="flex items-center justify-between">
                    <span className="grid h-12 w-12 place-items-center rounded-[15px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
                      <Icon name={step.icon} size={21} />
                    </span>
                    <span className="text-3xl font-black tabular-nums text-border-strong/80">
                      {(index + 1).toLocaleString(locale === "en" ? "en-US" : "fa-IR")}
                    </span>
                  </div>
                  <h3 className="mt-5 text-base font-extrabold text-text">{step.title}</h3>
                  <p className="mt-2.5 text-[13px] leading-7 text-text-muted">{step.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ============ FAQ ============ */}
      <section id="faq" className="scroll-mt-24 border-t border-border/60 py-20 sm:py-24">
        <div className="mx-auto max-w-page px-5 sm:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="eyebrow">{l.faqKicker}</span>
            <h2 className="section-title mt-3">{l.faqTitle}</h2>
          </Reveal>
          <div className="mx-auto mt-10 grid max-w-3xl gap-3">
            {faqs.map((item, index) => (
              <Reveal key={item.q} delay={index * 0.04} y={12}>
                <details
                  open={index === 0}
                  className="group surface-card overflow-hidden px-5 py-4 open:border-primary/30"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-bold text-text">
                    {item.q}
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border bg-surface-2 text-text-muted transition-transform duration-300 group-open:rotate-180 group-open:border-primary/30 group-open:text-link">
                      <Icon name="chevron" size={15} />
                    </span>
                  </summary>
                  <p className="mt-3 text-[13px] leading-7 text-text-muted">{item.a}</p>
                </details>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ============ CTA نهایی ============ */}
      <section className="pb-20 sm:pb-24">
        <div className="mx-auto max-w-page px-5 sm:px-6">
          <Reveal y={18}>
            <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-surface px-6 py-14 text-center shadow-lg sm:px-12 sm:py-16">
              <div aria-hidden className="absolute inset-0 bg-hero-glow" />
              <div aria-hidden className="absolute inset-0 bg-grid opacity-50" />
              <div
                aria-hidden
                className="absolute -top-24 start-1/2 h-64 w-[520px] -translate-x-1/2 rounded-full bg-primary/20 blur-3xl rtl:translate-x-1/2"
              />
              <div className="relative mx-auto max-w-2xl">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-[18px] bg-gradient-to-br from-primary via-iris to-aqua text-white shadow-glow">
                  <Icon name="spark" size={26} />
                </span>
                <h2 className="mt-6 text-balance text-2xl font-black leading-[1.5] text-text sm:text-3xl">
                  {l.finalTitle}
                </h2>
                <p className="mt-3 text-sm text-text-muted">{l.finalSub}</p>
                <div className="mt-8 flex justify-center">
                  <Magnetic>
                    <Link href="/login" className={buttonClasses({ size: "lg" })}>
                      {m.nav.start}
                      <Icon name="arrow" size={18} className="rotate-180 rtl:rotate-0" />
                    </Link>
                  </Magnetic>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ فوتر ============ */}
      <footer className="border-t border-border/60 bg-bg-muted/35 pb-8 pt-14">
        <div className="mx-auto max-w-page px-5 sm:px-6">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr]">
            <div>
              <Logo showTagline />
              <p className="mt-4 max-w-xs text-xs leading-6 text-text-muted">{l.footerAbout}</p>
              <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-[11px] text-text-muted">
                <Icon name="lock" size={13} className="text-aqua" />
                {m.auth.secureNote}
              </p>
            </div>
            <FooterColumn
              title={l.footerTools}
              links={[
                { label: m.nav.chat, href: "/a/chat" },
                { label: m.nav.examPrep, href: "/a/exam-prep" },
                { label: m.nav.quiz, href: "/a/quiz" },
                { label: m.nav.flashcards, href: "/a/flashcards" },
              ]}
            />
            <FooterColumn
              title={l.footerFamily}
              links={[
                { label: m.landing.footerParent, href: "/a/parent" },
                { label: m.landing.footerTeacher, href: "/a/teacher" },
                { label: m.nav.whiteboard, href: "/a/whiteboard" },
                { label: m.nav.podcasts, href: "/a/podcasts" },
              ]}
            />
            <FooterColumn
              title={l.footerAccount}
              links={[
                { label: l.footerApp, href: "/login" },
                { label: m.nav.billing, href: "/a/billing" },
                { label: m.nav.profile, href: "/a/profile" },
                { label: m.nav.dashboard, href: "/a" },
              ]}
            />
            <FooterColumn
              title={l.footerHelp}
              links={[
                { label: m.nav.features, href: "#features" },
                { label: m.nav.faq, href: "#faq" },
                { label: l.footerInstall, href: "/install" },
                { label: m.landing.showcaseKicker, href: "#showcase" },
              ]}
            />
          </div>
          <div className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-border/60 pt-6 text-[11px] text-text-muted sm:flex-row">
            <span>{l.footerRights}</span>
            <span className="flex items-center gap-2">
              <Icon name="shield" size={13} className="text-link" />
              {m.common.tagline}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
