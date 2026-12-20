"use client";

import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

/**
 * پیکربندی سراسری Motion: احترام به prefers-reduced-motion کاربر در سطح سیستمی.
 * همهٔ کامپوننت‌های حرکتی از transitionهای کوتاه و فقط transform/opacity استفاده می‌کنند.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.32, ease: [0.2, 0, 0, 1] }}>
      {children}
    </MotionConfig>
  );
}
