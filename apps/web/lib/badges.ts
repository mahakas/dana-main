/** برچسب محلی نشان: کلید `badge_<code>` در دیکشنری زبان فعال، وگرنه عنوان فارسی سرور. */
export function badgeLabel(
  gamification: Record<string, unknown>,
  code: string,
  fallback: string,
): string {
  const value = gamification[`badge_${code}`];
  return typeof value === "string" && value.length > 0 ? value : fallback;
}
