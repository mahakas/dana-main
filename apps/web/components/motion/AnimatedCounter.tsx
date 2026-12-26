"use client";

import { animate, useInView } from "motion/react";
import { useSafeReducedMotion } from "@/hooks/use-reduced-motion-safe";
import { useEffect, useRef, useState } from "react";

/**
 * شمارندهٔ متحرک برای مقادیر واقعی (XP، دقیقهٔ مطالعه، درصد تسلط).
 * مقدار نهایی همیشه همان مقدار واقعی است؛ انیمیشن فقط نمایشی است و با
 * prefers-reduced-motion یا خروج از دید متوقف می‌شود.
 */
export function AnimatedCounter({
  value,
  format,
  duration = 1.1,
  className,
}: {
  value: number;
  format?: (value: number) => string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduced = useSafeReducedMotion();
  const [display, setDisplay] = useState(0);
  const formatRef = useRef(format);
  formatRef.current = format;

  useEffect(() => {
    if (!inView) return;
    if (reduced) {
      setDisplay(value);
      return;
    }
    const controls = animate(0, value, {
      duration,
      ease: [0.2, 0, 0, 1],
      onUpdate: (latest) => setDisplay(latest),
      onComplete: () => setDisplay(value),
    });
    return () => controls.stop();
  }, [inView, reduced, value, duration]);

  const formatter = formatRef.current ?? ((n: number) => String(Math.round(n)));
  const shown = inView && !reduced ? display : reduced && inView ? value : 0;

  return (
    <span ref={ref} className={className}>
      {formatter(shown)}
    </span>
  );
}
