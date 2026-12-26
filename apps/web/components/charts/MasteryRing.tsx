"use client";

import { motion } from "motion/react";
import { useSafeReducedMotion } from "@/hooks/use-reduced-motion-safe";

/** حلقهٔ تسلط با دادهٔ واقعی (۰ تا ۱۰۰)؛ فقط stroke-dashoffset را انیمیت می‌کند. */
export function MasteryRing({
  value,
  label,
  size = 84,
  stroke = 8,
  className,
}: {
  value: number;
  label: string;
  size?: number;
  stroke?: number;
  className?: string;
}) {
  const reduced = useSafeReducedMotion();
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);

  return (
    <div
      className={className}
      role="img"
      aria-label={label}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgb(var(--border))"
          strokeWidth={stroke}
          opacity={0.65}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#dana-ring-gradient)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={reduced ? false : { strokeDashoffset: circumference }}
          whileInView={{ strokeDashoffset: offset }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, ease: [0.2, 0, 0, 1] }}
          style={reduced ? { strokeDashoffset: offset } : undefined}
        />
        <defs>
          <linearGradient id="dana-ring-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgb(var(--primary))" />
            <stop offset="60%" stopColor="rgb(var(--iris))" />
            <stop offset="100%" stopColor="rgb(var(--aqua))" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}
