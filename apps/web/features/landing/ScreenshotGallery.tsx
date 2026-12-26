"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Reveal } from "@/components/motion/Reveal";
import { Icon } from "@/components/ui/Icon";
import { useMessages } from "@/lib/locale-context";

export interface Shot {
  title: string;
  cap: string;
}

/**
 * گالری اسکرین‌شات‌های صفحهٔ اصلی: هر کارت با کلیک (یا Enter) همان تصویر را
 * بزرگ در یک لایهٔ روی صفحه نشان می‌دهد؛ Esc و کلیک بیرون آن را می‌بندد و
 * کلیدهای چپ/راست بین تصویرها جابه‌جا می‌کنند.
 */
export function ScreenshotGallery({ shots, files }: { shots: Shot[]; files: string[] }) {
  const m = useMessages();
  const [active, setActive] = useState<number | null>(null);
  const current = active === null ? null : shots[active];
  const currentFile = active === null ? null : files[active];

  useEffect(() => {
    if (active === null) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setActive(null);
      if (event.key === "ArrowRight") setActive((index) => (index === null ? index : (index + 1) % shots.length));
      if (event.key === "ArrowLeft") {
        setActive((index) => (index === null ? index : (index - 1 + shots.length) % shots.length));
      }
    }
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [active, shots.length]);

  return (
    <>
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
                <button
                  type="button"
                  onClick={() => setActive(index)}
                  aria-label={`${shot.title} — ${shot.cap}`}
                  aria-haspopup="dialog"
                  className="absolute inset-0 block w-full cursor-zoom-in text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/screenshots/${files[index]}`}
                    alt={`${shot.title} — ${shot.cap}`}
                    width={1440}
                    height={900}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover object-top pt-7 transition-transform duration-700 ease-premium group-hover:scale-[1.025]"
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/55 via-black/10 to-transparent p-3 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100">
                    <span className="rounded-full bg-white/90 px-3 py-1 text-[11px] font-bold text-slate-900 shadow-sm">
                      {m.landing.zoomHint}
                    </span>
                  </span>
                </button>
              </div>
              <figcaption className="p-4 sm:p-5">
                <p className="text-sm font-extrabold text-text">{shot.title}</p>
                <p className="mt-1 text-xs leading-6 text-text-muted">{shot.cap}</p>
              </figcaption>
            </figure>
          </Reveal>
        ))}
      </div>

      <AnimatePresence>
        {current && currentFile ? (
          <motion.div
            key="screenshot-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={current.title}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setActive(null)}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-bg/90 p-3 backdrop-blur-md sm:p-8"
          >
            <motion.figure
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              onClick={(event) => event.stopPropagation()}
              className="relative flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-[20px] border border-border bg-surface shadow-lg"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-text">{current.title}</p>
                  <p className="truncate text-xs text-text-muted">{current.cap}</p>
                </div>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setActive(null)}
                  aria-label={m.common.close}
                  title={m.common.close}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto bg-bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/screenshots/${currentFile}`}
                  alt={`${current.title} — ${current.cap}`}
                  width={1440}
                  height={900}
                  className="mx-auto h-auto max-h-[78vh] w-full object-contain"
                />
              </div>
            </motion.figure>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
