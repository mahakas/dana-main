/**
 * تزریق خطای مخصوص تست (WP-KONKUR-FAILURE-INJECTION-01).
 *
 * هدف: اثبات واقعی Rollback در مسیر انتشار روی PostgreSQL، بدون آنکه مسیر
 * تولید به حالت تست وابسته شود.
 *
 * قواعد ایمنی:
 * - فقط وقتی `NODE_ENV === "test"` کار می‌کند؛ در هر محیط دیگری Fail Closed است
 *   (مسلح‌کردن خطا می‌اندازد و خواندن خطا هیچ کاری نمی‌کند).
 * - هیچ مسیر HTTP، هدر یا ورودی کاربری برای مسلح‌کردن آن وجود ندارد؛ فقط کدی که
 *   داخل همان فرایند تست اجرا می‌شود می‌تواند آن را مسلح کند.
 * - هر نقطه یک‌بارمصرف است؛ پس از مصرف خودش پاک می‌شود تا وضعیت تزریق باقی نماند.
 * - وقتی هیچ خطایی مسلح نیست، `triggerFault` بی‌درنگ برمی‌گردد و مسیر اجرایی
 *   انتشار دقیقاً همان مسیر عادی است.
 */

const POINTS = ["publish.snapshot", "publish.update", "publish.audit"] as const;

export type FaultPoint = (typeof POINTS)[number];

const armed = new Map<FaultPoint, number>();

/** فعال‌بودن مکانیزم فقط در محیط تست؛ بقیهٔ محیط‌ها Fail Closed. */
function enabled(): boolean {
  return process.env.NODE_ENV === "test";
}

/** مسلح‌کردن یک نقطهٔ شکست برای `times` بار (پیش‌فرض یک بار). */
export function armFault(point: FaultPoint, times = 1): void {
  if (!enabled()) {
    throw new Error("تزریق خطا فقط در محیط تست مجاز است.");
  }
  if (!POINTS.includes(point)) {
    throw new Error("نقطهٔ تزریق خطای ناشناخته.");
  }
  armed.set(point, times);
}

/** پاک‌کردن همهٔ خطاهای مسلح؛ تست‌ها باید در پایان این را صدا بزنند. */
export function disarmFaults(): void {
  armed.clear();
}

/** وضعیت فعلی نقاط مسلح، فقط برای گزارش تست. */
export function armedFaults(): Partial<Record<FaultPoint, number>> {
  return Object.fromEntries(armed) as Partial<Record<FaultPoint, number>>;
}

/**
 * اگر نقطه مسلح باشد یک‌بارمصرف می‌شود و خطای عمدی می‌دهد تا تراکنش واقعی
 * برگردد. بیرون از محیط تست هیچ کاری نمی‌کند.
 */
export function triggerFault(point: FaultPoint): void {
  if (!enabled()) return;
  const remaining = armed.get(point) ?? 0;
  if (remaining <= 0) return;
  if (remaining === 1) {
    armed.delete(point);
  } else {
    armed.set(point, remaining - 1);
  }
  throw new Error(`تزریق خطای تست در نقطهٔ ${point}`);
}
