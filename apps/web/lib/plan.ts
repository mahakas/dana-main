import type { IconName } from "@/components/ui/Icon";

/** نام نمایشی پلن با برچسب محلی‌شده؛ برای پلن ناشناخته همان مقدار خام برمی‌گردد. */
export function planDisplayName(
  plan: string | null | undefined,
  labels: { planFree: string; planPlus: string; planPro: string },
): string {
  if (!plan || plan === "free") return labels.planFree;
  if (plan === "plus") return labels.planPlus;
  if (plan === "pro") return labels.planPro;
  return plan;
}

/** آیکون پلن کاربر برای کارت اشتراک در سایدبار و هدر. */
export function iconForPlan(plan: string | null | undefined): IconName {
  if (plan === "pro") return "award";
  if (plan === "plus") return "spark";
  return "shield";
}
