"use client";

import { motion } from "motion/react";
import { useSafeReducedMotion } from "@/hooks/use-reduced-motion-safe";
import type { ReactNode } from "react";

/** انتقال صفحه‌ها در مسیرهای /a؛ سبک و فقط opacity/transform. */
export default function AppTemplate({ children }: { children: ReactNode }) {
  const reduced = useSafeReducedMotion();
  return (
    <motion.div
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.2, 0, 0, 1] }}
      className="min-w-0"
    >
      {children}
    </motion.div>
  );
}
