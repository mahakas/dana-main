import { runWeasyPrint } from "./payments/invoicePdf.js";
import type { ChildProgress, GamificationStatus } from "./gamification.js";

/**
 * خروجی گزارش فاز ۷ (داشبورد والد و گزارش کلاس معلم) به PDF و DOCX.
 * همان مسیر WeasyPrint سرور (فاز ۵) PDF فارسی RTL می‌سازد؛ DOCX با OOXML
 * حداقلیِ بدون وابستگی تازه در lib/docx.ts ساخته می‌شود تا هر دو فرمت از
 * یک متن خطی مشترک بیایند و محتوایشان هیچ‌وقت پیام چت نباشد.
 */
export interface ReportTableLine {
  kind: "table";
  headers: string[];
  rows: string[][];
}

export type ReportLine =
  | { text: string; kind: "title" | "heading" | "line" }
  | ReportTableLine;

export type ReportPdfGenerator = (lines: readonly ReportLine[]) => Promise<Buffer>;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildReportHtml(lines: readonly ReportLine[]): string {
  const body = lines
    .map((line) => {
      if (line.kind === "table") {
        const head = line.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("");
        const rows = line.rows
          .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
          .join("");
        return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
      }
      const text = escapeHtml(line.text);
      if (line.kind === "title") return `<h1>${text}</h1>`;
      if (line.kind === "heading") return `<h2>${text}</h2>`;
      return `<p>${text}</p>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: "Noto Sans Arabic", "DejaVu Sans", sans-serif; color: #1a1a1a; line-height: 1.9; }
  h1 { font-size: 20px; margin-bottom: 16px; }
  h2 { font-size: 15px; margin: 20px 0 8px; }
  p { font-size: 13px; margin: 4px 0; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0 16px; font-size: 12px; }
  th, td { border: 1px solid #999; padding: 6px 8px; text-align: right; }
  th { background: #eee; font-weight: bold; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

const MASTERY_LABEL_FA: Record<string, string> = {
  new: "شروع نشده",
  learning: "در حال یادگیری",
  mastered: "مسلط",
};

/**
 * خط‌های مشترک گزارش پیشرفت (والد برای یک فرزند، معلم برای یک دانش‌آموز):
 * فقط آمار و نمره‌ها؛ محتوای پیام چت هرگز وارد گزارش نمی‌شود (سند ۰۱ §۳٫۱۰).
 */
export function buildProgressReportLines(input: {
  title: string;
  subjectName: string;
  gamification: GamificationStatus;
  progress: ChildProgress;
}): ReportLine[] {
  const lines: ReportLine[] = [
    { kind: "title", text: input.title },
    { kind: "line", text: `نام: ${input.subjectName}` },
    {
      kind: "line",
      text: `زنجیره روزانه: ${input.gamification.streakDays} روز (بلندترین: ${input.gamification.longestStreak} روز)`,
    },
    { kind: "line", text: `امتیاز XP: ${input.gamification.xp}` },
    {
      kind: "line",
      text: `نشان‌ها: ${input.gamification.earnedBadges.map((badge) => badge.titleFa).join("، ") || "هنوز نشانی نیست"}`,
    },
    {
      kind: "line",
      text: `برنامه‌ها: ${input.progress.totalPreps}، موضوع‌ها: ${input.progress.totalTopics}، مسلط: ${input.progress.masteredCount}، در حال یادگیری: ${input.progress.learningCount}، میانگین تسلط: ${input.progress.averageMasteryScore}٪`,
    },
    {
      kind: "line",
      text: input.progress.plan
        ? `پلن فعال: ${input.progress.plan}`
        : "پلن فعال: ندارد (رایگان)",
    },
    { kind: "heading", text: "موضوع‌ها" },
  ];
  if (input.progress.topics.length === 0) {
    lines.push({ kind: "line", text: "هنوز برنامه‌ای ساخته نشده است." });
  } else {
    lines.push({
      kind: "table",
      headers: ["موضوع", "برنامه", "نمره تسلط", "وضعیت"],
      rows: input.progress.topics.map((topic) => [
        topic.title,
        topic.prepTitle,
        `${topic.masteryScore}٪`,
        MASTERY_LABEL_FA[topic.mastery] ?? topic.mastery,
      ]),
    });
  }
  lines.push({ kind: "heading", text: "آخرین کوییزها" });
  if (input.progress.recentQuizzes.length === 0) {
    lines.push({ kind: "line", text: "هنوز کوییز تمامی پیدا نکرده است." });
  } else {
    lines.push({
      kind: "table",
      headers: ["کوییز", "نمره"],
      rows: input.progress.recentQuizzes.map((quiz) => [
        quiz.title,
        quiz.score === null ? "بدون نمره" : `${quiz.score}٪`,
      ]),
    });
  }
  lines.push({ kind: "heading", text: "فعالیت و زمان مطالعه ۷ روز اخیر" });
  lines.push({
    kind: "line",
    text: `زمان مطالعه ۷ روز اخیر: ${input.progress.totalStudyMinutesLast7Days ?? 0} دقیقه`,
  });
  {
    const minutesByDay = new Map(
      (input.progress.studyTimeLast7Days ?? []).map((entry) => [entry.day, entry.minutes]),
    );
    lines.push({
      kind: "table",
      headers: ["روز", "رویداد", "دقیقه مطالعه"],
      rows: input.progress.activityLast7Days.map((day) => [
        day.day,
        `${day.events}`,
        `${minutesByDay.get(day.day) ?? 0}`,
      ]),
    });
  }
  lines.push({ kind: "heading", text: "مصرف هوش مصنوعی ۳۰ روز اخیر" });
  lines.push({
    kind: "line",
    text: `${input.progress.usageLast30Days.events} رویداد، ${input.progress.usageLast30Days.tokensIn} توکن ورودی و ${input.progress.usageLast30Days.tokensOut} توکن خروجی`,
  });
  return lines;
}

/** PDF گزارش با WeasyPrint روی سرور؛ خروجی نامعتبر یعنی خطای خوانا، هرگز متن ساده جای PDF نمی‌نشیند. */
export async function generateReportPdf(lines: readonly ReportLine[]): Promise<Buffer> {
  const pdf = await runWeasyPrint(buildReportHtml(lines));
  if (!pdf.subarray(0, 5).toString("latin1").startsWith("%PDF-")) {
    throw new Error("خروجی PDF گزارش معتبر نبود.");
  }
  return pdf;
}
