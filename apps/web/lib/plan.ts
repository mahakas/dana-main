import type { IconName } from "@/components/ui/Icon";

/** آیکون پلن کاربر برای کارت اشتراک در سایدبار و هدر. */
export function iconForPlan(plan: string | null | undefined): IconName {
  if (plan === "pro") return "award";
  if (plan === "plus") return "spark";
  return "shield";
}
