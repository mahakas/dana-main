import { z } from "zod";

/**
 * اعتبارسنجی و تبدیل ایمپورت محتوای آرشیو امتحانات رسمی (سند ۲۰ §۹ و §۱۶٫۵).
 * قالب JSON خروجی نهایی و قالب Markdown سادهٔ مستندشده در docs/ops/content-import.md
 * هر دو به یک ساختار نرمال‌شده تبدیل و سپس با zod اعتبارسنجی می‌شوند.
 */

export const ImportQuestionSchema = z
  .object({
    prompt: z.string().trim().min(5, "متن سؤال حداقل ۵ نویسه است").max(5000),
    options: z.array(z.string().trim().min(1).max(1000)).min(2, "حداقل دو گزینه لازم است").max(6),
    answer: z.number().int().min(0).max(5),
    explanation: z.string().trim().max(5000).optional().nullable(),
    difficulty: z.number().int().min(1).max(5).default(2),
    year: z.number().int().min(1300).max(2200).optional().nullable(),
    orderIdx: z.number().int().min(0).max(100000).optional(),
    subjectId: z.string().uuid().optional().nullable(),
  })
  .superRefine((question, ctx) => {
    if (question.answer >= question.options.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["answer"],
        message: "شماره پاسخ صحیح از تعداد گزینه‌ها بزرگ‌تر است",
      });
    }
  });

export const ImportExamSchema = z.object({
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{2,79}$/, "اسلاگ باید ۳ تا ۸۰ نویسه لاتین کوچک/عدد/خط تیره باشد"),
  nameFa: z.string().trim().min(2, "نام فارسی حداقل ۲ نویسه است").max(200),
  nameEn: z.string().trim().max(200).optional().nullable(),
  country: z.string().trim().max(80).optional().nullable(),
  grade: z.string().trim().max(80).optional().nullable(),
  examType: z.string().trim().max(80).optional().nullable(),
  description: z.string().max(5000).optional().nullable(),
  instructions: z.string().max(5000).optional().nullable(),
  durationMinutes: z.number().int().min(5).max(600).default(60),
  topics: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  isActive: z.boolean().default(true),
  questions: z.array(ImportQuestionSchema).min(1, "حداقل یک سؤال لازم است").max(2000),
});

export type ImportExam = z.infer<typeof ImportExamSchema>;
export type ImportQuestion = z.infer<typeof ImportQuestionSchema>;

export const ImportPayloadSchema = z.preprocess((value) => {
  if (Array.isArray(value)) return { exams: value };
  if (value && typeof value === "object" && !("exams" in value) && "slug" in value) {
    return { exams: [value] };
  }
  return value;
}, z.object({ exams: z.array(z.unknown()).min(1, "حداقل یک امتحان لازم است").max(200) }));

export interface ImportValidationResult {
  exams: ImportExam[];
  errors: Array<{ path: string; message: string }>;
}

/** اعتبارسنجی تک‌تک امتحان‌ها تا خطای یک ردیف بقیه را از بین نبرد. */
export function validateImportPayload(raw: unknown): ImportValidationResult {
  const outer = ImportPayloadSchema.safeParse(raw);
  if (!outer.success) {
    return {
      exams: [],
      errors: outer.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    };
  }
  const exams: ImportExam[] = [];
  const errors: Array<{ path: string; message: string }> = [];
  const seenSlugs = new Map<string, number>();
  outer.data.exams.forEach((item, index) => {
    const result = ImportExamSchema.safeParse(item);
    if (!result.success) {
      for (const issue of result.error.issues) {
        errors.push({
          path: `exams[${index}].${issue.path.join(".")}`,
          message: issue.message,
        });
      }
      return;
    }
    const previous = seenSlugs.get(result.data.slug);
    if (previous !== undefined) {
      errors.push({
        path: `exams[${index}].slug`,
        message: `اسلاگ «${result.data.slug}» در همین فایل تکرار شده است (ردیف ${previous + 1})`,
      });
      return;
    }
    seenSlugs.set(result.data.slug, index);
    exams.push(result.data);
  });
  return { exams, errors };
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const lower = value.trim().toLowerCase();
  if (["true", "1", "yes", "بله"].includes(lower)) return true;
  if (["false", "0", "no", "خیر"].includes(lower)) return false;
  return fallback;
}

function parseAnswerToken(token: string): number | undefined {
  const value = token.trim().toUpperCase();
  if (/^[A-F]$/.test(value)) return value.charCodeAt(0) - 65;
  if (/^\d+$/.test(value)) {
    const index = Number(value);
    return Number.isInteger(index) && index >= 0 ? index : undefined;
  }
  return undefined;
}

/**
 * قالب Markdown:
 *
 * ```md
 * # نام امتحان
 * slug: exam-slug
 * country: ایران
 * grade: دوازدهم
 * exam-type: نهایی
 * duration: 60
 * topics: مشتق، انتگرال
 * description: ...
 *
 * ## سؤال
 * متن سؤال ...
 * - گزینه ۱
 * - گزینه ۲
 * - گزینه ۳
 * - گزینه ۴
 * answer: B
 * explanation: ...
 * difficulty: 2
 * year: 1404
 * ```
 * `answer` حرف گزینه (A-F) یا شمارهٔ صفرپایه است.
 */
export function parseExamMarkdown(content: string): unknown {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const header: Record<string, string> = {};
  const rawQuestions: string[][] = [];
  let title = "";
  let current: string[] | null = null;
  let mode: "header" | "question" = "header";

  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (current) rawQuestions.push(current);
      current = [];
      mode = "question";
      continue;
    }
    if (mode === "header") {
      if (line.startsWith("# ")) {
        title = line.slice(2).trim();
        continue;
      }
      const match = /^([a-zA-Z-]+)\s*:\s*(.*)$/.exec(line.trim());
      if (match?.[1]) header[match[1].toLowerCase()] = (match[2] ?? "").trim();
    } else if (current) {
      current.push(line);
    }
  }
  if (current) rawQuestions.push(current);

  const questions = rawQuestions.map((block) => {
    const promptLines: string[] = [];
    const optionLines: string[] = [];
    const meta: Record<string, string> = {};
    let phase: "prompt" | "options" | "meta" = "prompt";
    let lastKey: string | null = null;
    for (const rawLine of block) {
      const line = rawLine.trimEnd();
      const trimmed = line.trim();
      const metaMatch = /^([a-zA-Z-]+)\s*:\s*(.*)$/.exec(trimmed);
      if (metaMatch?.[1] && ["answer", "explanation", "difficulty", "year", "order"].includes(metaMatch[1].toLowerCase())) {
        lastKey = metaMatch[1].toLowerCase();
        meta[lastKey] = (metaMatch[2] ?? "").trim();
        phase = "meta";
        continue;
      }
      if (/^[-*]\s+/.test(trimmed) && phase !== "meta") {
        phase = "options";
        optionLines.push(trimmed.replace(/^[-*]\s+/, "").trim());
        continue;
      }
      if (phase === "prompt") {
        promptLines.push(line);
      } else if (phase === "meta" && lastKey && trimmed) {
        // ادامهٔ چندخطی توضیح یا متن؛ برای answer/difficulty/year نادیده گرفته می‌شود.
        if (lastKey === "explanation") meta[lastKey] = `${meta[lastKey] ?? ""}\n${trimmed}`.trim();
      }
    }
    const answer = parseAnswerToken(meta.answer ?? "");
    return {
      prompt: promptLines.join("\n").trim(),
      options: optionLines,
      answer: answer ?? -1,
      explanation: meta.explanation?.trim() || null,
      difficulty: meta.difficulty ? Number(meta.difficulty) : 2,
      year: meta.year ? Number(meta.year) : null,
      ...(meta.order ? { orderIdx: Number(meta.order) } : {}),
    };
  });

  const duration = header.duration ? Number(header.duration) : 60;
  return {
    exams: [
      {
        slug: header.slug ?? "",
        nameFa: title || header.name || "",
        nameEn: header["name-en"] || null,
        country: header.country || null,
        grade: header.grade || null,
        examType: header["exam-type"] || null,
        description: header.description || null,
        instructions: header.instructions || null,
        durationMinutes: Number.isFinite(duration) ? duration : 60,
        topics: header.topics
          ? header.topics
              .split(/[,،]/)
              .map((topic) => topic.trim())
              .filter(Boolean)
          : [],
        isActive: parseBoolean(header["is-active"], true),
        questions,
      },
    ],
  };
}

export function parseImportContent(content: string, format: "json" | "markdown"): unknown {
  if (format === "markdown") return parseExamMarkdown(content);
  return JSON.parse(content) as unknown;
}

export interface ExistingExamSummary {
  id: string;
  slug: string;
  name_fa: string;
  duration_minutes: number;
  is_active: boolean;
  version: number;
  question_count: number;
  deleted_at?: string | Date | null;
}

export interface ImportPreview {
  createdAt?: string;
  format: "json" | "markdown";
  summary: { create: number; update: number; errors: number; totalQuestions: number };
  create: Array<{ slug: string; nameFa: string; questionCount: number; durationMinutes: number }>;
  update: Array<{
    slug: string;
    nameFa: string;
    questionCount: number;
    existingVersion: number;
    changes: string[];
  }>;
  errors: Array<{ path: string; message: string }>;
}

/** diff خالص برای تست و مسیر preview: ایجاد/به‌روزرسانی/خطا. */
export function computeImportPreview(
  raw: unknown,
  existing: ExistingExamSummary[],
  format: "json" | "markdown",
): { preview: ImportPreview; exams: ImportExam[] } {
  const validation = validateImportPayload(raw);
  const bySlug = new Map(existing.map((exam) => [exam.slug, exam]));
  const preview: ImportPreview = {
    format,
    summary: { create: 0, update: 0, errors: validation.errors.length, totalQuestions: 0 },
    create: [],
    update: [],
    errors: [...validation.errors],
  };
  for (const exam of validation.exams) {
    preview.summary.totalQuestions += exam.questions.length;
    const current = bySlug.get(exam.slug);
    if (current?.deleted_at) {
      preview.errors.push({
        path: `exams[${exam.slug}]`,
        message: "این اسلاگ آرشیو شده است؛ برای ویرایش، ابتدا آن را از آرشیو بازگردانی کنید یا اسلاگ تازه‌ای بدهید.",
      });
      preview.summary.errors = preview.errors.length;
      continue;
    }
    if (!current) {
      preview.create.push({
        slug: exam.slug,
        nameFa: exam.nameFa,
        questionCount: exam.questions.length,
        durationMinutes: exam.durationMinutes,
      });
      continue;
    }
    const changes: string[] = [];
    if (current.name_fa !== exam.nameFa) changes.push("نام فارسی");
    if (current.duration_minutes !== exam.durationMinutes) changes.push("مدت آزمون");
    if (current.is_active !== exam.isActive) changes.push("وضعیت انتشار");
    if (current.question_count !== exam.questions.length) {
      changes.push(`تعداد سؤال (${current.question_count} → ${exam.questions.length})`);
    }
    preview.update.push({
      slug: exam.slug,
      nameFa: exam.nameFa,
      questionCount: exam.questions.length,
      existingVersion: current.version,
      changes: changes.length > 0 ? changes : ["بازنویسی سؤال‌ها/توضیحات"],
    });
  }
  preview.summary.create = preview.create.length;
  preview.summary.update = preview.update.length;
  return { preview, exams: validation.exams };
}

/** استخراج پاسخ صحیح از ستون answer (پشتیبانی از {correct}، {index} و عدد خام). */
export function correctIndexFromAnswer(answer: unknown): number | null {
  if (typeof answer === "number" && Number.isInteger(answer) && answer >= 0) return answer;
  if (answer && typeof answer === "object") {
    const record = answer as Record<string, unknown>;
    const candidate = record.correct ?? record.index ?? record.answer;
    if (typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 0) return candidate;
    if (typeof candidate === "string" && /^\d+$/.test(candidate)) return Number(candidate);
  }
  return null;
}
