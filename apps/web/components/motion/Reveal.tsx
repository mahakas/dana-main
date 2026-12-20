"use client";

import { motion } from "motion/react";
import { useSafeReducedMotion } from "@/hooks/use-reduced-motion-safe";
import type { ReactNode } from "react";

/**
 * نمایش تدریجی هنگام ورود به دید (یک‌بار). فقط opacity/transform.
 * در حالت کاهش حرکت، محتوا مستقیم و بدون جابه‌جایی نمایش داده می‌شود.
 */
export function Reveal({
  children,
  delay = 0,
  y = 18,
  once = true,
  className,
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  once?: boolean;
  className?: string;
}) {
  const reduced = useSafeReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduced ? { opacity: 1 } : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once, margin: "-60px" }}
      transition={{ duration: 0.5, delay: reduced ? 0 : delay, ease: [0.2, 0, 0, 1] }}
    >
      {children}
    </motion.div>
  );
}
