import { z } from "zod";

/** شماره موبایل ایران: ۱۱ رقم و شروع با ۰۹ */
export const PhoneSchema = z
  .string()
  .regex(/^09\d{9}$/, "شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد");

/** کد یک‌بارمصرف ۶ رقمی */
export const OtpSchema = z.string().regex(/^\d{6}$/, "کد باید ۶ رقم باشد");

export const RoleSchema = z.enum(["student", "parent", "teacher", "admin"]);
export type Role = z.infer<typeof RoleSchema>;

export const PaginationSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type Pagination = z.infer<typeof PaginationSchema>;

/** خطای RFC 7807 */
export const ProblemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  errors: z
    .array(z.object({ path: z.string(), message: z.string() }))
    .optional(),
});
export type Problem = z.infer<typeof ProblemSchema>;

export const ChatModeSchema = z.enum(["step", "socratic"]);
export const ChatMessageInputSchema = z.object({
  content: z.string().min(1, "پیام خالی است").max(4000, "پیام بیش از ۴۰۰۰ نویسه است"),
  mode: ChatModeSchema.default("step"),
});
export type ChatMessageInput = z.infer<typeof ChatMessageInputSchema>;

export const QuizQuestionTypeSchema = z.enum(["single", "multi", "short", "essay"]);
export type QuizQuestionType = z.infer<typeof QuizQuestionTypeSchema>;

export const MasteryLevelSchema = z.enum(["new", "learning", "mastered"]);
export type MasteryLevel = z.infer<typeof MasteryLevelSchema>;

/**
 * پاسخ یک سؤال کوییز (فاز ۴): تک‌گزینه با choice، چندگزینه با choices، و
 * جواب کوتاه/تشریحی با text. دقیقاً یکی از این سه مسیر باید پر باشد؛
 * نوع سؤال سمت سرور مشخص می‌کند کدام مسیر معتبر است.
 */
export const QuizAnswerSchema = z
  .object({
    questionId: z.string().uuid(),
    choice: z.number().int().min(0).optional(),
    choices: z.array(z.number().int().min(0)).max(20).optional(),
    text: z.string().max(4000, "پاسخ بیش از حد طولانی است").optional(),
    timeMs: z.number().int().nonnegative().optional(),
  })
  .refine((value) => value.choice !== undefined || value.choices !== undefined || value.text !== undefined, {
    message: "برای هر سؤال یک پاسخ لازم است.",
  });

export const PaymentStatusSchema = z.enum([
  "created",
  "redirected",
  "callback_received",
  "verified",
  "failed",
  "expired",
  "refunded",
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const OrderStatusSchema = z.enum([
  "created",
  "pending",
  "paid",
  "fulfilled",
  "failed",
  "refunded",
  "expired",
]);

export const AdminRoleSchema = z.enum([
  "owner",
  "admin",
  "support",
  "finance",
  "content",
  "moderator",
  "analyst",
]);
export type AdminRole = z.infer<typeof AdminRoleSchema>;

/**
 * نمایش مبلغ. ذخیره همیشه ریال است؛ این تابع آن را به تومان خوانا تبدیل می‌کند.
 * از bigint استفاده می‌کند تا مبالغ بزرگ دقیق بمانند.
 */
export function formatToman(rial: bigint | number): string {
  const rials = typeof rial === "bigint" ? rial : BigInt(Math.trunc(rial));
  const toman = rials / 10n;
  const grouped = toman.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  return `${grouped} تومان`;
}
