import type { ZodError, ZodIssue, ZodType, ZodTypeDef } from "zod";
import { ProblemError, type ValidationIssueContext } from "./problem.js";

/** استخراج زمینه ساختاری خطا برای بازسازی پیام در هر دو زبان هنگام ارسال پاسخ. */
function validationContext(issue: ZodIssue): ValidationIssueContext {
  switch (issue.code) {
    case "invalid_type":
      return { code: issue.code, expected: issue.expected, received: issue.received };
    case "too_small":
      return {
        code: issue.code,
        minimum: Number(issue.minimum),
        type: issue.type,
        inclusive: issue.inclusive,
        exact: issue.exact,
      };
    case "too_big":
      return {
        code: issue.code,
        maximum: Number(issue.maximum),
        type: issue.type,
        inclusive: issue.inclusive,
        exact: issue.exact,
      };
    case "invalid_string":
      return { code: issue.code, validation: typeof issue.validation === "string" ? issue.validation : "includes" };
    case "invalid_enum_value":
      return {
        code: issue.code,
        received: String(issue.received),
        options: issue.options.map((option) => String(option)),
      };
    case "invalid_literal":
      return { code: issue.code, expected: String(issue.expected) };
    case "unrecognized_keys":
      return { code: issue.code, keys: [...issue.keys] };
    case "not_multiple_of":
      return { code: issue.code, multipleOf: Number(issue.multipleOf) };
    default:
      return { code: issue.code };
  }
}

export function zodProblem(error: ZodError): ProblemError {
  return new ProblemError({
    status: 422,
    title: "درخواست نامعتبر",
    detail: "ورودی درخواست با قالب مورد انتظار هم‌خوانی ندارد.",
    errors: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      validation: validationContext(issue),
    })),
  });
}

/**
 * اعتبارسنجی ورودی با zod و تبدیل خطا به ProblemError.
 * متن اصلی پیام همان پیام اسکیما می‌ماند (سفارشی فارسی یا پیش‌فرض کتابخانه)؛
 * زبان نهایی در sendProblem و بر اساس هدر درخواست انتخاب می‌شود.
 */
export function parseInput<T>(schema: ZodType<T, ZodTypeDef, unknown>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw zodProblem(result.error);
  }
  return result.data;
}
