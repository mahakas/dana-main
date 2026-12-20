"use client";

import { motion } from "motion/react";
import { useSafeReducedMotion } from "@/hooks/use-reduced-motion-safe";
import type { ReactNode } from "react";

/** گروه با نمایش پلکانی فرزندان؛ هر فرزند باید StaggerItem باشد. */
export function Stagger({
  children,
  className,
  delay = 0,
  step = 0.08,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  step?: number;
}) {
  const reduced = useSafeReducedMotion();
  return (
    <motion.div
      className={className}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-60px" }}
      variants={{
        hidden: {},
        show: {
          transition: { staggerChildren: reduced ? 0 : step, delayChildren: reduced ? 0 : delay },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 16 },
        show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.2, 0, 0, 1] } },
      }}
    >
      {children}
    </motion.div>
  );
}
