"use client";

import { useEffect, useState } from "react";

/** بررسی زندهٔ media query با cleanup کامل شنونده؛ در SSR مقدار false برمی‌گرداند. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(query);
    setMatches(media.matches);
    function onChange(event: MediaQueryListEvent) {
      setMatches(event.matches);
    }
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}
