/**
 * مقصد امن پس از ورود: فقط مسیر داخلی همین سایت و نه خود صفحهٔ ورود.
 * جلوگیری از هدایت باز (OWASP Unvalidated Redirects): `//evil.example` و
 * نشانی کامل پذیرفته نمی‌شوند.
 */
export function safeNextPath(search: string): string {
  const next = new URLSearchParams(search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/login")) {
    return "/a";
  }
  return next;
}
