/**
 * دسته‌بندی تیترهای پاسخ معلم برای نمایش ساختاریافته (مثال، نکته، جواب نهایی، مراحل حل).
 * فقط تیترهای واقعی تولیدشده توسط مدل را می‌خواند و هیچ محتوایی نمی‌سازد.
 */
export type SectionKind = "answer" | "tip" | "example" | "steps" | "problem" | "generic";

const RULES: Array<{ kind: Exclude<SectionKind, "generic">; pattern: RegExp }> = [
  {
    kind: "answer",
    pattern: /(جواب|پاسخ|نتیجه)[\s\u200c]*(نهایی|آخر)|پاسخ[\s\u200c]*نهایی|final[\s\u200c]+(answer|result)/i,
  },
  {
    kind: "tip",
    pattern: /نکته|تذکر|یادآوری|هشدار|توجه|\b(tip|note|remember|warning)\b/i,
  },
  {
    kind: "example",
    pattern: /مثال|نمونه|تمرین|\b(example|sample)\b/i,
  },
  {
    kind: "steps",
    pattern:
      /گام[\s\u200c]*به[\s\u200c]*گام|مراحل[\s\u200c]*(حل|کار|انجام)|راه[\s\u200c]*حل|\b(step[-\s]?by[-\s]?step|solution[\s\u200c]+steps?)\b/i,
  },
  {
    kind: "problem",
    pattern: /^(مسئله|سؤال|سوال|صورت[\s\u200c]*سؤال)|^(question|problem)\b/i,
  },
];

/** تیتر markdown (بدون علائم تأکید) را به نوع بلوک نمایشی نگاشت می‌کند. */
export function classifySection(title: string): SectionKind {
  const normalized = title
    .replace(/[*_`#]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return "generic";
  for (const rule of RULES) {
    if (rule.pattern.test(normalized)) return rule.kind;
  }
  return "generic";
}
