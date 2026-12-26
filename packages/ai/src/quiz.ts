import { z } from "zod";

/**
 * پارس و اعتبارسنجی خروجی JSON کوییز چندنوعی (فاز ۴، سند ۰۸ §۳.۴ و سند ۰۴ §۷).
 * انواع: single (تک‌گزینه) | multi (چندگزینه) | short (جواب کوتاه) | essay (تشریحی با rubric).
 * خروجی قدیمی بدون فیلد type همچنان تک‌گزینه‌ای خوانده می‌شود تا رفتار قبلی نشکند.
 * مدل ممکن است JSON را داخل بلوک ```json یا همراه متن اضافه بفرستد؛ هر دو پشتیبانی می‌شود.
 */

export type ParsedQuestionType = "single" | "multi" | "short" | "essay";

export interface ParsedRubricCriterion {
  criterion: string;
  max: number;
}

export interface ParsedQuizQuestion {
  prompt: string;
  type: ParsedQuestionType;
  /** گزینه‌ها؛ برای short/essay خالی است. */
  choices: string[];
  correctIndex?: number;
  correctIndices?: number[];
  /** پاسخ‌های پذیرفتنی سؤال جواب کوتاه. */
  answers?: string[];
  /** متن rubric؛ برای essay همیشه هست. */
  rubric?: string;
  rubricCriteria?: ParsedRubricCriterion[];
  explanation?: string;
  difficulty: number;
  /** عنوان موضوعی که سؤال به آن تعلق دارد؛ فقط امتحان آزمایشی فاز ۴ پرش می‌کند. */
  topicTitle?: string;
}

const rubricCriterionSchema = z.object({
  criterion: z.string().trim().min(1, "معیار تصحیح خالی است."),
  max: z.number().positive("سقف نمره معیار باید مثبت باشد."),
});

const rawQuestionSchema = z.object({
  prompt: z.string({ required_error: "صورت سؤال لازم است." }).trim().min(1, "صورت سؤال نباید خالی باشد."),
  type: z.enum(["single", "multi", "short", "essay"]).optional(),
  choices: z.array(z.string().trim().min(1, "گزینه نباید خالی باشد.")).optional(),
  correctIndex: z
    .number()
    .int("ایندکس پاسخ درست باید عدد صحیح باشد.")
    .min(0, "ایندکس پاسخ درست نمی‌تواند منفی باشد.")
    .optional(),
  correctIndices: z.array(z.number().int().min(0)).optional(),
  answer: z
    .union([z.string(), z.number(), z.array(z.number()), z.array(z.string())])
    .optional(),
  answers: z.array(z.string()).optional(),
  rubric: z.string().trim().optional(),
  rubricCriteria: z.array(rubricCriterionSchema).optional(),
  criteria: z.array(rubricCriterionSchema).optional(),
  explanation: z.string().trim().min(1).optional(),
  difficulty: z.number().int().min(1).max(5).optional(),
  topicTitle: z.string().trim().max(200).optional(),
});

const rawQuizSchema = z.object({
  questions: z
    .array(rawQuestionSchema, {
      required_error: "فیلد questions لازم است.",
      invalid_type_error: "questions باید فهرستی از سؤال‌ها باشد.",
    })
    .min(1, "کوییز باید حداقل یک سؤال داشته باشد."),
});

type RawQuestion = z.infer<typeof rawQuestionSchema>;

function inferType(question: RawQuestion): ParsedQuestionType {
  if (question.type) return question.type;
  if (question.correctIndices || question.rubric || question.rubricCriteria || question.criteria) return question.rubric || question.rubricCriteria || question.criteria ? "essay" : "multi";
  if (typeof question.answer === "string") return question.rubric ? "essay" : "short";
  return "single";
}

function normalizeQuestion(question: RawQuestion): ParsedQuizQuestion {
  const type = inferType(question);
  const base = {
    prompt: question.prompt,
    explanation: question.explanation || undefined,
    difficulty: question.difficulty ?? 3,
    ...(question.topicTitle && question.topicTitle.length > 0 ? { topicTitle: question.topicTitle } : {}),
  };

  if (type === "short") {
    const accepted = [
      ...(question.answers ?? []),
      ...(typeof question.answer === "string" ? [question.answer] : []),
      ...(Array.isArray(question.answer)
        ? question.answer.filter((item): item is string => typeof item === "string")
        : []),
    ]
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (accepted.length === 0) {
      throw new Error("پاسخ درست سؤال جواب کوتاه لازم است.");
    }
    return { ...base, type, choices: [], answers: [...new Set(accepted)] };
  }

  if (type === "essay") {
    const criteria = question.rubricCriteria ?? question.criteria ?? [];
    const rubricText =
      question.rubric && question.rubric.length > 0
        ? question.rubric
        : criteria.map((item) => `${item.criterion} (${item.max} نمره)`).join("؛ ");
    if (rubricText.length === 0) {
      throw new Error("معیار تصحیح (rubric) سؤال تشریحی لازم است.");
    }
    return {
      ...base,
      type,
      choices: [],
      rubric: rubricText,
      rubricCriteria: criteria.length > 0 ? criteria : undefined,
    };
  }

  const choices = question.choices ?? [];
  if (choices.length < 2) {
    throw new Error("گزینه‌های سؤال لازم است؛ هر سؤال گزینه‌ای باید حداقل دو گزینه داشته باشد.");
  }

  if (type === "multi") {
    const fromAnswer =
      Array.isArray(question.answer) && question.answer.every((item) => typeof item === "number")
        ? (question.answer as number[])
        : undefined;
    const rawIndices =
      question.correctIndices ??
      fromAnswer ??
      (question.correctIndex !== undefined ? [question.correctIndex] : undefined);
    if (!rawIndices || rawIndices.length === 0) {
      throw new Error("فهرست گزینه‌های درست لازم است.");
    }
    const correctIndices = [...new Set(rawIndices)].sort((a, b) => a - b);
    if (correctIndices.some((index) => index >= choices.length)) {
      throw new Error("یکی از گزینه‌های درست از تعداد گزینه‌ها بیشتر است.");
    }
    return { ...base, type, choices, correctIndices };
  }

  const correctIndex =
    question.correctIndex ??
    (typeof question.answer === "number" ? question.answer : undefined);
  if (correctIndex === undefined) {
    throw new Error("ایندکس پاسخ درست لازم است.");
  }
  if (correctIndex >= choices.length) {
    throw new Error("ایندکس پاسخ درست از تعداد گزینه‌ها بیشتر است.");
  }
  return { ...base, type, choices, correctIndex };
}

export function extractJsonCandidate(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("خروجی کوییز خالی است؛ JSON معتبر انتظار می‌رفت.");
  }

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const fencedContent = fenced?.[1]?.trim();
  if (fencedContent !== undefined && fencedContent.length > 0) {
    return fencedContent;
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function parseJsonCandidate(raw: string, emptyMessage: string): unknown {
  let candidate: string;
  try {
    candidate = extractJsonCandidate(raw);
  } catch {
    throw new Error(emptyMessage);
  }
  try {
    return JSON.parse(candidate) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    throw new Error(`خروجی JSON معتبر نیست.${detail.length > 0 ? ` (${detail})` : ""}`);
  }
}

/**
 * خروجی خام مدل را به کوییز ساخت‌یافته تبدیل می‌کند.
 * در صورت خرابی، خطای فارسی قابل‌نمایش با مسیر فیلد مشکل‌دار می‌دهد.
 */
export function parseQuizJson(raw: string): { questions: ParsedQuizQuestion[] } {
  const parsed = parseJsonCandidate(raw, "خروجی کوییز خالی است؛ JSON معتبر انتظار می‌رفت.");
  const result = rawQuizSchema.safeParse(parsed);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "ریشه";
        return `${path}: ${issue.message}`;
      })
      .join("؛ ");
    throw new Error(`ساختار کوییز معتبر نیست: ${problems}`);
  }
  return { questions: result.data.questions.map(normalizeQuestion) };
}

export { parseJsonCandidate };
