"use client";

import { motion, useScroll, useSpring } from "motion/react";

/** نوار پیشرفت مطالعه در بالای صفحه؛ فقط با transform: scaleX کار می‌کند. */
export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 26, restDelta: 0.001 });
  return (
    <motion.div
      aria-hidden
      className="fixed inset-x-0 top-0 z-[80] h-[3px] origin-left bg-gradient-to-r from-primary via-iris to-aqua rtl:origin-right"
      style={{ scaleX }}
    />
  );
}
