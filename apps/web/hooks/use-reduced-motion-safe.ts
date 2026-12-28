"use client";

import { useReducedMotion } from "motion/react";
import { useSyncExternalStore } from "react";
import { A11Y_CHANGE_EVENT, A11Y_STORAGE_KEY, storedReduceMotion } from "@/lib/a11y";

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === A11Y_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(A11Y_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(A11Y_CHANGE_EVENT, onChange);
  };
}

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
  return hydrated && (systemReduced === true || storedReduceMotion());
}
