import type { Db } from "../db.js";
import { PUBLIC_MODEL_ALIAS } from "./providers.js";

/**
 * سهمیه روزانه چت و کوییز و دفتر مصرف AI.
 *
 * سقف از پلن فعال کاربر (`plans.limits.chatPerDay` / `quizzesPerDay`، قابل ویرایش
 * از پنل ادمین) می‌آید؛ نبود اشتراک، سقف پلن رایگان است. مرز روز بر اساس
 * Asia/Tehran است (مثل streak) تا «امروز» برای کاربر ایرانی نیمه‌شب محلی باشد، نه UTC.
 * مصرف چت امروز از دفتر ai_usage و مصرف کوییز امروز از تعداد کوییزهای ساخته‌شده
 * همان روز شمرده می‌شود؛ تولید ناموفق کوییز ردیفی در quizzes نمی‌نویسد و سهمیه نمی‌سوزاند.
 */
export const FALLBACK_CHAT_PER_DAY = 20;
export const FALLBACK_QUIZZES_PER_DAY = 3;
export const FALLBACK_MOCK_EXAMS_PER_MONTH = 1;

export interface ChatQuota {
  /** سقف پیام چت در روز؛ مقدار نامعتبر/گمشده یعنی سقف پلن رایگان. */
  limit: number;
  /** تعداد تکمیل چت امروز (Asia/Tehran) تا این لحظه. */
  usedToday: number;
}

function parseNonNegativeInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number.parseInt(value, 10);
  return null;
}

interface QuotaRow {
  subscription_limit: string | number | null;
  free_limit: string | number | null;
  used_today: number | string | null;
}

export async function getChatQuota(db: Db, userId: string): Promise<ChatQuota> {
  const result = await db.query<QuotaRow>(
    `SELECT
       (SELECT p.limits->>'chatPerDay' FROM subscriptions s
          JOIN plans p ON p.id = s.plan_id
          WHERE s.user_id = $1 AND s.status = 'active' AND s.ends_at > now()
          ORDER BY s.ends_at DESC LIMIT 1) AS subscription_limit,
       (SELECT limits->>'chatPerDay' FROM plans
          WHERE code = 'free' AND active = true
          ORDER BY interval LIMIT 1) AS free_limit,
       ((SELECT count(*)::int FROM ai_usage
          WHERE user_id = $1 AND feature = 'chat'
            AND created_at >= date_trunc('day', now(), 'Asia/Tehran'))
        +
        (SELECT count(*)::int FROM ai_quota_reservations
          WHERE user_id = $1 AND feature = 'chat'
            AND expires_at > now()
            AND created_at >= date_trunc('day', now(), 'Asia/Tehran'))) AS used_today`,
    [userId],
  );
  const row = result.rows[0];
  const limit =
    parseNonNegativeInt(row?.subscription_limit) ??
    parseNonNegativeInt(row?.free_limit) ??
    FALLBACK_CHAT_PER_DAY;
  return { limit, usedToday: parseNonNegativeInt(row?.used_today) ?? 0 };
}

export interface QuizQuota {
  /** سقف کوییز در روز؛ مقدار نامعتبر/گمشده یعنی سقف پلن رایگان. */
  limit: number;
  /** تعداد کوییز ساخته‌شده امروز (Asia/Tehran) تا این لحظه. */
  usedToday: number;
}

/** سهمیه روزانه ساخت کوییز؛ همان قرارداد سقف چت، با کلید `quizzesPerDay` پلن. */
export async function getQuizQuota(db: Db, userId: string): Promise<QuizQuota> {
  const result = await db.query<QuotaRow>(
    `SELECT
       (SELECT p.limits->>'quizzesPerDay' FROM subscriptions s
          JOIN plans p ON p.id = s.plan_id
          WHERE s.user_id = $1 AND s.status = 'active' AND s.ends_at > now()
          ORDER BY s.ends_at DESC LIMIT 1) AS subscription_limit,
       (SELECT limits->>'quizzesPerDay' FROM plans
          WHERE code = 'free' AND active = true
          ORDER BY interval LIMIT 1) AS free_limit,
       ((SELECT count(*)::int FROM quizzes
          WHERE user_id = $1 AND source = 'ai'
            AND created_at >= date_trunc('day', now(), 'Asia/Tehran'))
        +
        (SELECT count(*)::int FROM ai_quota_reservations
          WHERE user_id = $1 AND feature = 'quiz'
            AND expires_at > now()
            AND created_at >= date_trunc('day', now(), 'Asia/Tehran'))) AS used_today`,
    [userId],
  );
  const row = result.rows[0];
  const limit =
    parseNonNegativeInt(row?.subscription_limit) ??
    parseNonNegativeInt(row?.free_limit) ??
    FALLBACK_QUIZZES_PER_DAY;
  return { limit, usedToday: parseNonNegativeInt(row?.used_today) ?? 0 };
}

export interface MockExamQuota {
  /** سقف امتحان آزمایشی در ماه؛ مقدار نامعتبر/گمشده یعنی سقف پلن رایگان. */
  limit: number;
  /** تعداد امتحان آزمایشی ساخته‌شده این ماه (Asia/Tehran) تا این لحظه. */
  usedThisMonth: number;
}

/** سهمیه ماهانه ساخت امتحان آزمایشی؛ همان قرارداد سقف کوییز، با کلید `mockExamsPerMonth` پلن. */
export async function getMockExamQuota(db: Db, userId: string): Promise<MockExamQuota> {
  const result = await db.query<QuotaRow>(
    `SELECT
       (SELECT p.limits->>'mockExamsPerMonth' FROM subscriptions s
          JOIN plans p ON p.id = s.plan_id
          WHERE s.user_id = $1 AND s.status = 'active' AND s.ends_at > now()
          ORDER BY s.ends_at DESC LIMIT 1) AS subscription_limit,
       (SELECT limits->>'mockExamsPerMonth' FROM plans
          WHERE code = 'free' AND active = true
          ORDER BY interval LIMIT 1) AS free_limit,
       ((SELECT count(*)::int FROM mock_exams
          WHERE user_id = $1
            AND created_at >= date_trunc('month', now(), 'Asia/Tehran'))
        +
        (SELECT count(*)::int FROM ai_quota_reservations
          WHERE user_id = $1 AND feature = 'mock_exam'
            AND expires_at > now()
            AND created_at >= date_trunc('month', now(), 'Asia/Tehran'))) AS used_today`,
    [userId],
  );
  const row = result.rows[0];
  const limit =
    parseNonNegativeInt(row?.subscription_limit) ??
    parseNonNegativeInt(row?.free_limit) ??
    FALLBACK_MOCK_EXAMS_PER_MONTH;
  return { limit, usedThisMonth: parseNonNegativeInt(row?.used_today) ?? 0 };
}

/** ثانیه مانده تا نیمه‌شب تهران؛ برای هدر Retry-After وقتی سقف روزانه پر شده است. */
export async function secondsUntilTehranMidnight(db: Db): Promise<number> {
  const result = await db.query<{ retry_after_seconds: number | string | null }>(
    `SELECT floor(extract(epoch FROM (date_trunc('day', now(), 'Asia/Tehran') + interval '1 day' - now())))::int AS retry_after_seconds`,
  );
  return Math.max(60, parseNonNegativeInt(result.rows[0]?.retry_after_seconds) ?? 3600);
}

export type QuotaFeature = "chat" | "quiz" | "mock_exam";

export interface QuotaReservation {
  id: string;
  feature: QuotaFeature;
  /** سقف پلن در زمان رزرو. */
  limit: number;
  /** مصرف پیش از این رزرو (شامل رزروهای فعال دیگر). */
  used: number;
}

export type ReserveQuotaResult =
  | { ok: true; reservation: QuotaReservation }
  | { ok: false; limit: number; used: number };

async function readQuotaForFeature(
  tx: Db,
  userId: string,
  feature: QuotaFeature,
): Promise<{ limit: number; used: number }> {
  if (feature === "chat") {
    const quota = await getChatQuota(tx, userId);
    return { limit: quota.limit, used: quota.usedToday };
  }
  if (feature === "quiz") {
    const quota = await getQuizQuota(tx, userId);
    return { limit: quota.limit, used: quota.usedToday };
  }
  const quota = await getMockExamQuota(tx, userId);
  return { limit: quota.limit, used: quota.usedThisMonth };
}

/**
 * رزرو اتمیک یک واحد سهمیه پیش از فراخوانی مدل.
 *
 * قفل مشورتی تراکنشی (PostgreSQL §13.3.5) فقط دور «شمارش + درج رزرو» گرفته
 * می‌شود و پیش از تولید آزاد است؛ دو درخواست هم‌زمان پشت سر هم می‌آیند و دومی
 * رزرو اولی را در شمارش می‌بیند، پس سقف پلن هرگز با مسابقه رد نمی‌شود.
 * برای شبیه‌سازی بدون تراکنش (fakeDb) همان مسیر مستقیم اجرا می‌شود.
 */
export async function reserveQuota(
  db: Db,
  userId: string,
  feature: QuotaFeature,
): Promise<ReserveQuotaResult> {
  const run = async (tx: Db): Promise<ReserveQuotaResult> => {
    // رزروهای منقضی (مثلاً پس از کرش پروسه) پیش از شمارش پاک می‌شوند؛ حتی اگر
    // پاک نشوند، شرط expires_at > now() آن‌ها را از شمارش خارج می‌کند.
    await tx.query(`DELETE FROM ai_quota_reservations WHERE expires_at <= now()`);
    await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `dana:quota:${feature}:${userId}`,
    ]);
    const quota = await readQuotaForFeature(tx, userId, feature);
    if (quota.used >= quota.limit) {
      return { ok: false, limit: quota.limit, used: quota.used };
    }
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO ai_quota_reservations (user_id, feature) VALUES ($1, $2) RETURNING id`,
      [userId, feature],
    );
    const id = inserted.rows[0]?.id;
    if (!id) throw new Error("ثبت رزرو سهمیه ناموفق بود.");
    return {
      ok: true,
      reservation: { id, feature, limit: quota.limit, used: quota.used },
    };
  };
  return db.transaction ? db.transaction(run) : run(db);
}

/**
 * آزادسازی رزرو پس از ثبت نتیجه واقعی یا شکست تولید. خطای این پاک‌سازی نباید
 * پاسخ اصلی را بشکند؛ ردیف جامانده پس از ۱۵ دقیقه خودبه‌خود بی‌اثر می‌شود.
 */
export async function releaseQuotaReservation(db: Db, reservationId: string): Promise<void> {
  try {
    await db.query(`DELETE FROM ai_quota_reservations WHERE id = $1`, [reservationId]);
  } catch {
    // نادیده‌گرفتن عمدی؛ رزرو با expires_at منقضی می‌شود.
  }
}

/** ثبت یک تکمیل در دفتر مصرف؛ نام مدل واقعی هرگز ذخیره نمی‌شود (فقط نام مستعار عمومی). */
export async function recordAiUsage(
  db: Db,
  input: {
    userId: string;
    tokensIn: number;
    tokensOut: number;
    feature?:
      | "chat"
      | "quiz"
      | "embedding"
      | "query_rewrite"
      | "exam_plan"
      | "flashcards"
      | "essay_grading"
      | "mock_exam"
      | "oral_question"
      | "oral_grading"
      | "podcast_script"
      | "daily_challenge"
      | "teacher_lesson"
      | "diagnostic"
      | "staged_feedback"
      | "writing"
      | "concept_map";
  },
): Promise<void> {
  await db.query(
    `INSERT INTO ai_usage (user_id, feature, model, tokens_in, tokens_out) VALUES ($1, $2, $3, $4, $5)`,
    [
      input.userId,
      input.feature ?? "chat",
      PUBLIC_MODEL_ALIAS,
      Math.max(0, Math.trunc(input.tokensIn)),
      Math.max(0, Math.trunc(input.tokensOut)),
    ],
  );
}
