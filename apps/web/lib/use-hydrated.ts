import { useEffect, useState } from "react";

/**
 * تا اجرای اولین effect در کلاینت false است.
 * دکمه‌های submit فرم‌های سمت کلاینت تا hydrated شدن قفل می‌مانند؛
 * وگرنه سابمیت قبل از آماده‌شدن جاوااسکریپت (مثلاً روی لینک خارجی کند)
 * به‌صورت native انجام می‌شود و صفحه رفرش شده سر فرم برمی‌گردد.
 */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return hydrated;
}
