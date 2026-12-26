"use client";

import { useReducedMotion } from "motion/react";
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * نسخهٔ سازگار با hydration از `useReducedMotion`.
 * در سرور و اولین رندر کلاینت همیشه false است تا مارک‌آپ SSR و کلاینت یکی باشد،
 * سپس پس از hydration مقدار واقعی `prefers-reduced-motion` را برمی‌گرداند.
 */
export function useSafeReducedMotion(): boolean {
  const systemReduced = useReducedMotion();
  const hydrated = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  return hydrated && systemReduced === true;
}
