"use client";

import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import type { ReactNode } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";

/**
 * پارالاکس اسکرول چندلایه. روی موبایل (کمتر از 768px) و با کاهش حرکت غیرفعال
 * می‌شود تا هزینهٔ رندر و ناراحتی حرکتی کم شود.
 */
export function Parallax({
  children,
  speed = 40,
  className,
  axis = "y",
}: {
  children: ReactNode;
  /** جابه‌جایی کل بر حسب پیکسل (مثبت/منفی) */
  speed?: number;
  className?: string;
  axis?: "y" | "x";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const transform = useTransform(scrollYProgress, [0, 1], [speed, -speed]);
  const active = isDesktop && !reduced;

  return (
    <motion.div
      ref={ref}
      className={className}
      style={active ? (axis === "y" ? { y: transform } : { x: transform }) : undefined}
    >
      {children}
    </motion.div>
  );
}
