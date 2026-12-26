"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { Locale, Messages } from "@/lib/i18n";

type DemoSample = Messages["landing"]["demoSamples"][number];

/** پالت هر کارت بر اساس موضوع؛ کلاس‌ها ثابت‌اند تا Tailwind آن‌ها را بسازد. */
const DEMO_TONES = [
  {
    badge: "from-primary to-iris",
    chip: "bg-primary-soft text-link",
    line: "border-primary/25",
    wash: "from-primary/28 via-primary/[0.06] to-iris/22",
    edge: "border-primary/35",
  },
  {
    badge: "from-aqua to-primary",
    chip: "bg-aqua-soft text-aqua",
    line: "border-aqua/30",
    wash: "from-aqua/28 via-aqua/[0.06] to-primary/22",
    edge: "border-aqua/40",
  },
  {
    badge: "from-success to-aqua",
    chip: "bg-success/10 text-success",
    line: "border-success/30",
    wash: "from-success/28 via-success/[0.06] to-aqua/22",
    edge: "border-success/40",
  },
  {
    badge: "from-accent to-primary",
    chip: "bg-gold-soft text-accent",
    line: "border-accent/30",
    wash: "from-accent/28 via-accent/[0.06] to-primary/22",
    edge: "border-accent/40",
  },
] as const;

type DemoTone = (typeof DEMO_TONES)[number];

function DemoCard({ sample, locale, tone }: { sample: DemoSample; locale: Locale; tone: DemoTone }) {
  return (
    <article
      className={`glass-panel relative h-full overflow-hidden rounded-xl bg-gradient-to-br p-4 shadow-lg sm:p-5 ${tone.wash} ${tone.edge}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[11px] font-bold text-text-muted">
          <span
            className={`grid h-7 w-7 place-items-center rounded-[9px] bg-gradient-to-br ${tone.badge} text-white`}
          >
            <Icon name="chat" size={14} />
          </span>
          {sample.title}
        </span>
        <span className="flex gap-1.5" aria-hidden>
          <i className="h-1.5 w-1.5 rounded-full bg-aqua" />
          <i className="h-1.5 w-1.5 rounded-full bg-accent" />
          <i className="h-1.5 w-1.5 rounded-full bg-border-strong" />
        </span>
      </div>
      <p className="mt-3.5 text-[13px] font-bold text-text">{sample.question}</p>
      <div
        dir="auto"
        className={`tabular mt-2.5 overflow-x-auto rounded-[12px] border ${tone.line} bg-bg-muted/80 px-3.5 py-2.5 text-start font-mono text-[13px] text-text`}
      >
        {sample.formula}
      </div>
      <ol className="mt-3.5 space-y-2">
        {sample.steps.map((step, index) => (
          <li key={step} className="flex items-start gap-2 text-[11.5px] leading-6 text-text-muted">
            <span
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-extrabold ${tone.chip}`}
            >
              {(index + 1).toLocaleString(locale === "en" ? "en-US" : "fa-IR")}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <div className="mt-3.5 flex items-center gap-2 rounded-[11px] border border-success/25 bg-success/10 px-3 py-2 text-[11.5px] font-semibold text-text">
        <Icon name="check" size={14} className="text-success" />
        {sample.final}
      </div>
    </article>
  );
}

/**
 * نوار نمونه‌های گفتگو: با نگه‌داشتن موس می‌ایستد و با درگ‌کردن می‌توان نوار را
 * گرفت و جابه‌جا کرد؛ رها که شد، به نرمی به مسیر اصلی برمی‌گردد و ادامه می‌دهد.
 */
export function DemoMarquee({
  title,
  samples,
  locale,
}: {
  title: string;
  samples: DemoSample[];
  locale: Locale;
}) {
  const shiftRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; active: boolean }>({ startX: 0, active: false });
  const [dragging, setDragging] = useState(false);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { startX: event.clientX, active: true };
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // pointer capture اختیاری است؛ بدون آن هم درگ کار می‌کند.
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current.active) return;
    const offset = event.clientX - dragRef.current.startX;
    if (shiftRef.current) shiftRef.current.style.transform = `translate3d(${offset}px, 0, 0)`;
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
    const element = shiftRef.current;
    if (!element) return;
    element.style.transition = "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)";
    element.style.transform = "translate3d(0, 0, 0)";
    window.setTimeout(() => {
      if (element) element.style.transition = "";
    }, 450);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <div
      className={`marquee ${dragging ? "cursor-grabbing select-none" : "cursor-grab"}`}
      aria-label={title}
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={(event) => {
        if (dragRef.current.active) endDrag(event);
      }}
    >
      <div ref={shiftRef}>
        <div className="marquee-track flex w-max">
          {[...samples, ...samples].map((sample, index) => (
            <div
              key={`${index}-${sample.title}`}
              aria-hidden={index >= samples.length}
              className="me-4 w-[300px] shrink-0 sm:w-[340px]"
            >
              <DemoCard
                sample={sample}
                locale={locale}
                tone={DEMO_TONES[index % DEMO_TONES.length] ?? DEMO_TONES[0]}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
