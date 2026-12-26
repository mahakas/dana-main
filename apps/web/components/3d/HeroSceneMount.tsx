"use client";

import dynamic from "next/dynamic";
import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { Icon, type IconName } from "@/components/ui/Icon";

const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

type OrbitChip = { angle: number; icon?: IconName; label?: string };
type OrbitRing = {
  size: string;
  duration: string;
  reverse?: boolean;
  dashed?: boolean;
  tone: string;
  chips: OrbitChip[];
};

/** مدارهای جایگزین: موضوع‌ها از خود محصول دانا (یادگیری، ریاضی، فارسی، پرسش). */
const ORBIT_RINGS: OrbitRing[] = [
  {
    size: "92%",
    duration: "64s",
    dashed: true,
    tone: "border-aqua/25",
    chips: [
      { angle: 15, icon: "book" },
      { angle: 135, label: "∑" },
      { angle: 240, icon: "bulb" },
    ],
  },
  {
    size: "70%",
    duration: "48s",
    reverse: true,
    tone: "border-iris/30",
    chips: [
      { angle: 60, icon: "chat" },
      { angle: 180, label: "π" },
      { angle: 300, icon: "spark" },
    ],
  },
  {
    size: "48%",
    duration: "36s",
    dashed: true,
    tone: "border-primary/35",
    chips: [
      { angle: 100, label: "ف" },
      { angle: 280, icon: "quiz" },
    ],
  },
];

/** موقعیت چیپ روی مدار با گردکردن ثابت؛ بدون این گردکردن، اختلاف اعشار سرور و مرورگر hydration را می‌شکند. */
function orbitPoint(angle: number): { left: string; top: string } {
  const rad = (angle * Math.PI) / 180;
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return {
    left: `${round(50 + 50 * Math.cos(rad))}%`,
    top: `${round(50 + 50 * Math.sin(rad))}%`,
  };
}

/** جایگزین سبک CSS/SVG برای موبایل، دستگاه ضعیف، بدون WebGL یا کاهش حرکت. */
export function HeroSceneFallback() {
  return (
    <div aria-hidden className="relative grid h-full w-full place-items-center">
      {/* هاله‌های نرم پس‌زمینه */}
      <div className="absolute h-[70%] w-[70%] animate-[dana-orb_14s_ease-in-out_infinite] rounded-full bg-primary/20 blur-3xl motion-reduce:animate-none" />
      <div className="absolute h-[52%] w-[52%] animate-[dana-orb_18s_ease-in-out_infinite_reverse] rounded-full bg-iris/20 blur-3xl motion-reduce:animate-none" />
      <div className="absolute h-[40%] w-[40%] animate-[dana-orb_11s_ease-in-out_infinite] rounded-full bg-aqua/15 blur-2xl motion-reduce:animate-none" />

      {/* مدارها با چیپ‌های موضوعی؛ چیپ‌ها برخلاف مدار می‌چرخند تا صاف بمانند */}
      {ORBIT_RINGS.map((ring, ringIndex) => (
        <div key={ringIndex} className="absolute inset-0 grid place-items-center">
          <div
            className={`orbit-spin relative aspect-square rounded-full border ${ring.tone} ${
              ring.dashed ? "border-dashed" : ""
            }`}
            style={{
              width: ring.size,
              animationDuration: ring.duration,
              animationDirection: ring.reverse ? "reverse" : "normal",
            }}
          >
            {ring.chips.map((chip, chipIndex) => {
              const point = orbitPoint(chip.angle);
              return (
                <div
                  key={chipIndex}
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                  style={point}
                >
                  <div
                    className="orbit-spin"
                    style={{
                      animationDuration: ring.duration,
                      animationDirection: ring.reverse ? "normal" : "reverse",
                    }}
                  >
                    <span className="grid h-9 w-9 place-items-center rounded-[11px] border border-border bg-surface/85 text-[13px] font-extrabold text-link shadow-sm backdrop-blur sm:h-11 sm:w-11 sm:rounded-[14px] sm:text-base">
                      {chip.icon ? <Icon name={chip.icon} size={18} /> : chip.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* هستهٔ برند */}
      <div className="relative grid h-[30%] w-[30%] place-items-center">
        <div className="absolute inset-0 animate-pulse rounded-full bg-primary/25 blur-xl motion-reduce:animate-none" />
        <div className="relative grid h-full w-full place-items-center rounded-full border border-white/20 bg-gradient-to-br from-[#1a2b6b] via-[#2f5bff] to-iris text-white shadow-glow">
          <span className="text-base font-extrabold tracking-tight sm:text-xl">دانا</span>
        </div>
      </div>
    </div>
  );
}

/**
 * بارگذاری تنبل صحنهٔ سه‌بعدی با تشخیص توان دستگاه:
 * - WebGL باید موجود باشد و دستگاه ضعیف نباشد (حافظه/هسته کم، Save-Data)
 * - روی موبایل (<768px) صحنهٔ سه‌بعدی واقعی بارگذاری نمی‌شود و جایگزین سبک نمایش داده می‌شود
 * - تنها پس از ورود به دید بارگذاری می‌شود و با خروج از دید رندر متوقف می‌شود
 */
export function HeroSceneMount({ className }: { className?: string }) {
  const reduced = useReducedMotion();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const containerRef = useRef<HTMLDivElement>(null);
  const [capable, setCapable] = useState(false);
  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);

  useEffect(() => {
    try {
      const nav = navigator as Navigator & {
        deviceMemory?: number;
        connection?: { saveData?: boolean };
      };
      if (nav.connection?.saveData) return;
      if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2) return;
      if (typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 2) return;
      const probe = document.createElement("canvas");
      const gl =
        probe.getContext("webgl2", { failIfMajorPerformanceCaveat: true }) ??
        probe.getContext("webgl", { failIfMajorPerformanceCaveat: true });
      if (!gl) return;
      setCapable(true);
    } catch {
      setCapable(false);
    }
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    function onVisibility() {
      setPageVisible(document.visibilityState === "visible");
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const show3d = capable && isDesktop && !reduced;
  const active = inView && pageVisible;

  return (
    <div ref={containerRef} className={className}>
      {show3d ? (
        inView ? (
          <HeroScene active={active} />
        ) : null
      ) : (
        <HeroSceneFallback />
      )}
    </div>
  );
}
