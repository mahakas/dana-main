import type { Db } from "../db.js";

/**
 * گیمیفیکیشن و پیشرفت خواندنی (فاز ۷، سند ۰۱ §۳٫۹ و §۳٫۱۰/§۳٫۱۱).
 *
 * روز مطالعه با منطقه زمانی `Asia/Tehran` شمرده می‌شود (دروازه فاز ۷): نیمه‌شب
 * تهران یعنی ۲۰:۳۰ UTC روز قبل؛ پس مرز روز هرگز UTC خام نیست. رویدادهای فعالیت
 * از دفترهای موجود می‌آیند (مصرف چت در ai_usage، تلاش تمام‌شده کوییز و امتحان
 * آزمایشی، مرور فلش‌کارت با reps>0) و streak/XP/نشان هنگام خواندن از همان‌ها
 * ساخته و در streaks/user_badges کش می‌شوند؛ مسیرهای یادگیری دست‌نخورده می‌مانند
 * و هیچ رویداد تازه‌ای به چت/کوییز تحمیل نمی‌شود.
 */

const TEHRAN_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tehran",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** کلید روز تقویمی تهران برای یک لحظه؛ قالب YYYY-MM-DD (میلادی، برای محاسبه فاصله روزها). */
export function tehranDayKey(instant: Date | string | number = new Date()): string {
  const date = instant instanceof Date ? instant : new Date(instant);
  const parts = Object.fromEntries(
    TEHRAN_FORMATTER.formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dayMs(dayKey: string): number {
  return Date.parse(`${dayKey}T00:00:00Z`);
}

/** کلید روز را n روز جابه‌جا می‌کند (برای نمودار ۷ روز اخیر و بررسی «دیروز»). */
export function shiftDayKey(dayKey: string, deltaDays: number): string {
  const shifted = new Date(dayMs(dayKey) + deltaDays * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

/** سال جاری تهران برای تخمین سن با سال تولد (داده فقط سال تولد است، نه تاریخ کامل). */
export function tehranYearNow(instant: Date | string | number = new Date()): number {
  return Number.parseInt(tehranDayKey(instant).slice(0, 4), 10);
}

/**
 * زیر ۱۳ سال بودن با سال تولد تقریب زده می‌شود: اختلاف سال جاری تهران و سال
 * تولد کمتر از ۱۳ یعنی زیر ۱۳ (سند ۰۱: رضایت والد برای زیر ۱۳ سال).
 */
export function isUnder13(birthYear: number | null | undefined, instant?: Date | string | number): boolean {
  if (birthYear === null || birthYear === undefined) return false;
  return tehranYearNow(instant) - birthYear < 13;
}

/** تاریخ تولد دیتابیس (date) را به کلید روز YYYY-MM-DD برمی‌گرداند؛ Date از pg با همان روز تقویمی تهران خوانده می‌شود. */
export function toBirthDateKey(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : tehranDayKey(value);
  const key = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null;
}

/**
 * سن دقیق بر اساس تاریخ تولد کامل و روز جاری تهران؛ مقایسه ماه/روز یعنی تولد
 * ۲۹ فوریه در سال غیرکبیسه روی اول مارس ۱۳ساله می‌شود (بیان ضمنی مقایسه تاپل).
 */
export function isUnder13Exact(
  birthDate: string | Date | null | undefined,
  instant?: Date | string | number,
): boolean {
  const birth = toBirthDateKey(birthDate);
  if (!birth) return false;
  const today = tehranDayKey(instant ?? new Date());
  const [birthYear, birthMonth, birthDay] = birth.split("-").map((part) => Number.parseInt(part, 10));
  const [todayYear, todayMonth, todayDay] = today.split("-").map((part) => Number.parseInt(part, 10));
  let age = (todayYear ?? 0) - (birthYear ?? 0);
  if ((todayMonth ?? 0) < (birthMonth ?? 0) || ((todayMonth ?? 0) === (birthMonth ?? 0) && (todayDay ?? 0) < (birthDay ?? 0))) {
    age -= 1;
  }
  return age < 13;
}

export interface BirthInfo {
  birthDate?: string | Date | null;
  birth_date?: string | Date | null;
  birthYear?: number | null;
  birth_year?: number | null;
}

/** زیر ۱۳ سال: اگر تاریخ تولد کامل هست دقیق، وگرنه همان تقریب سال تولد قبلی (حساب‌های قدیمی). */
export function isUnder13For(birth: BirthInfo | null | undefined, instant?: Date | string | number): boolean {
  if (!birth) return false;
  const exact = birth.birthDate ?? birth.birth_date ?? null;
  if (toBirthDateKey(exact)) return isUnder13Exact(exact, instant);
  return isUnder13(birth.birthYear ?? birth.birth_year ?? null, instant);
}

export interface StreakResult {
  current: number;
  longest: number;
  lastDay: string | null;
}

/**
 * streak از فهرست روزها (کلیدهای تهران، هر ترتیبی): longest بلندترین زنجیره
 * پیاپی است؛ current زنجیره‌ای است که امروز یا دیروز تمام شده باشد (تا وقتی
 * یک روز کامل رد نشده، زنجیره زنده می‌ماند).
 */
export function computeStreak(days: readonly string[], todayKey: string): StreakResult {
  const unique = [...new Set(days)].sort();
  if (unique.length === 0) return { current: 0, longest: 0, lastDay: null };

  let longest = 1;
  let run = 1;
  for (let index = 1; index < unique.length; index += 1) {
    const previous = unique[index - 1] as string;
    const current = unique[index] as string;
    run = Math.round((dayMs(current) - dayMs(previous)) / 86_400_000) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }

  const lastDay = unique[unique.length - 1] as string;
  const gapFromToday = Math.round((dayMs(todayKey) - dayMs(lastDay)) / 86_400_000);
  let current = 0;
  if (gapFromToday === 0 || gapFromToday === 1) {
    current = 1;
    for (let index = unique.length - 1; index > 0; index -= 1) {
      const day = unique[index] as string;
      const before = unique[index - 1] as string;
      if (Math.round((dayMs(day) - dayMs(before)) / 86_400_000) !== 1) break;
      current += 1;
    }
  }
  return { current, longest, lastDay };
}

/** وزن XP هر فعالیت؛ مقادیر ثابت مستند تا «امتیاز» بین کاربران یک معنا داشته باشد. */
export const XP_WEIGHTS = {
  chat: 10,
  quizAttempt: 20,
  mockAttempt: 15,
  flashcardReview: 5,
} as const;

export interface EarnedBadgeCodeInput {
  longestStreak: number;
  finishedQuizzes: number;
  flashcardReps: number;
  submittedMocks: number;
  completedDailyChallenges?: number;
}

/** کد نشان‌های به‌دست‌آمده از آمار کاربر (مطابق seed مایگریشن ۰۰۱۲ و ۰۰۱۳). */
export function earnedBadgeCodes(input: EarnedBadgeCodeInput): string[] {
  const codes: string[] = [];
  if (input.longestStreak >= 7) codes.push("streak_7");
  if (input.longestStreak >= 30) codes.push("streak_30");
  if (input.finishedQuizzes > 0) codes.push("first_quiz_complete");
  if (input.flashcardReps > 0) codes.push("first_flashcard_review");
  if (input.submittedMocks > 0) codes.push("first_mock_exam");
  if ((input.completedDailyChallenges ?? 0) > 0) codes.push("first_daily_challenge");
  return codes;
}

export interface EarnedBadge {
  code: string;
  titleFa: string;
  icon: string | null;
  earnedAt: string | null;
}

export interface GamificationStatus {
  streakDays: number;
  longestStreak: number;
  lastStudyDay: string | null;
  xp: number;
  badges: string[];
  earnedBadges: EarnedBadge[];
}

interface ActivityDayRow {
  day: string | Date;
}

interface CountRow {
  chat_count: number | string | null;
  quiz_count: number | string | null;
  mock_count: number | string | null;
  flashcard_reps: number | string | null;
}

interface EarnedBadgeRow {
  code: string;
  title_fa: string;
  icon: string | null;
  earned_at: string | Date | null;
}

function toCount(value: number | string | null | undefined): number {
  const parsed = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

function toDayKey(value: string | Date): string {
  // ستون‌های date در pg به‌صورت Date (نیمه‌شب محلیِ فرایند) می‌آیند؛
  // toISOString آن‌ها را به روز قبل UTC می‌برد. کلید روز باید با همان
  // منطقه تهران از لحظه ساخته شود تا روز تقویمی دیتابیس حفظ شود.
  if (value instanceof Date) return tehranDayKey(value);
  return value.slice(0, 10);
}

function toIsoOrNull(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * وضعیت گیمیفیکیشن کاربر: خواندن روزهای فعالیت و شمارنده‌ها، محاسبه، و ثبت کش
 * در streaks/user_badges (نوشتن هم‌ارز و بدون تکرار برای نشان‌ها).
 */
export async function loadGamification(
  db: Db,
  userId: string,
  options: { todayKey?: string } = {},
): Promise<GamificationStatus> {
  const todayKey = options.todayKey ?? tehranDayKey();

  const daysResult = await db.query<ActivityDayRow>(
    `WITH study_days AS (
       SELECT (created_at AT TIME ZONE 'Asia/Tehran')::date AS day
         FROM ai_usage WHERE user_id = $1
       UNION
       SELECT (started_at AT TIME ZONE 'Asia/Tehran')::date AS day
         FROM quiz_attempts WHERE user_id = $1 AND finished_at IS NOT NULL
       UNION
       SELECT (finished_at AT TIME ZONE 'Asia/Tehran')::date AS day
         FROM mock_attempts WHERE user_id = $1 AND finished_at IS NOT NULL
       UNION
       SELECT (updated_at AT TIME ZONE 'Asia/Tehran')::date AS day
         FROM flashcards WHERE user_id = $1 AND reps > 0
       UNION
       SELECT (completed_at AT TIME ZONE 'Asia/Tehran')::date AS day
         FROM daily_challenges WHERE user_id = $1 AND completed_at IS NOT NULL
       UNION
       SELECT day FROM study_time_daily WHERE user_id = $1 AND seconds > 0
     )
     SELECT day FROM study_days ORDER BY day ASC`,
    [userId],
  );
  const days = daysResult.rows.map((row) => toDayKey(row.day));
  const streak = computeStreak(days, todayKey);

  const countsResult = await db.query<CountRow>(
    `SELECT
       (SELECT count(*)::int FROM ai_usage WHERE user_id = $1 AND feature = 'chat') AS chat_count,
       (SELECT count(*)::int FROM quiz_attempts WHERE user_id = $1 AND finished_at IS NOT NULL) AS quiz_count,
       (SELECT count(*)::int FROM mock_attempts WHERE user_id = $1 AND finished_at IS NOT NULL) AS mock_count,
       (SELECT coalesce(sum(reps), 0)::int FROM flashcards WHERE user_id = $1) AS flashcard_reps`,
    [userId],
  );
  const counts = countsResult.rows[0];
  const chatCount = toCount(counts?.chat_count);
  const quizCount = toCount(counts?.quiz_count);
  const mockCount = toCount(counts?.mock_count);
  const flashcardReps = toCount(counts?.flashcard_reps);
  // XP چالش روزانه: مقدار هنگام تکمیل روی ردیف ثبت شده (تنظیم بعدی گذشته را عوض نمی‌کند).
  const dailyResult = await db.query<{ xp_sum: number | string | null; done_count: number | string | null }>(
    `SELECT coalesce(sum(xp_awarded), 0)::int AS xp_sum, count(*)::int AS done_count
       FROM daily_challenges WHERE user_id = $1 AND status = 'completed'`,
    [userId],
  );
  const dailyXp = toCount(dailyResult.rows[0]?.xp_sum);
  const completedDailyChallenges = toCount(dailyResult.rows[0]?.done_count);
  const xp =
    chatCount * XP_WEIGHTS.chat +
    quizCount * XP_WEIGHTS.quizAttempt +
    mockCount * XP_WEIGHTS.mockAttempt +
    flashcardReps * XP_WEIGHTS.flashcardReview +
    dailyXp;
  const codes = earnedBadgeCodes({
    longestStreak: streak.longest,
    finishedQuizzes: quizCount,
    flashcardReps,
    submittedMocks: mockCount,
    completedDailyChallenges,
  });

  await db.query(
    `INSERT INTO streaks (user_id, current_streak, longest_streak, last_day, xp, updated_at)
     VALUES ($1, $2, $3, $4::date, $5, now())
     ON CONFLICT (user_id) DO UPDATE SET
       current_streak = EXCLUDED.current_streak,
       longest_streak = EXCLUDED.longest_streak,
       last_day = EXCLUDED.last_day,
       xp = EXCLUDED.xp,
       updated_at = now()`,
    [userId, streak.current, streak.longest, streak.lastDay, xp],
  );
  for (const code of codes) {
    await db.query(
      `INSERT INTO user_badges (user_id, badge_id) SELECT $1, id FROM badges WHERE code = $2
       ON CONFLICT (user_id, badge_id) DO NOTHING`,
      [userId, code],
    );
  }

  const earnedResult = await db.query<EarnedBadgeRow>(
    `SELECT b.code, b.title_fa, b.icon, ub.earned_at
       FROM user_badges ub JOIN badges b ON b.id = ub.badge_id
      WHERE ub.user_id = $1 ORDER BY ub.earned_at ASC, b.code ASC`,
    [userId],
  );
  const earnedBadges = earnedResult.rows.map((row) => ({
    code: row.code,
    titleFa: row.title_fa,
    icon: row.icon ?? null,
    earnedAt: toIsoOrNull(row.earned_at),
  }));

  return {
    streakDays: streak.current,
    longestStreak: streak.longest,
    lastStudyDay: streak.lastDay,
    xp,
    badges: earnedBadges.map((badge) => badge.code),
    earnedBadges,
  };
}

export interface ChildTopicProgress {
  title: string;
  prepTitle: string;
  mastery: string;
  masteryScore: number;
}

export interface ChildProgress {
  totalPreps: number;
  totalTopics: number;
  masteredCount: number;
  learningCount: number;
  averageMasteryScore: number;
  topics: ChildTopicProgress[];
  recentQuizzes: Array<{ title: string; score: number | null; finishedAt: string | null }>;
  activityLast7Days: Array<{ day: string; events: number }>;
  studyTimeLast7Days: Array<{ day: string; minutes: number }>;
  totalStudyMinutesLast7Days: number;
  usageLast30Days: { events: number; tokensIn: number; tokensOut: number };
  plan: string | null;
  planEndsAt: string | null;
}

interface TopicRow {
  title: string;
  prep_title: string;
  mastery: string;
  mastery_score: number | string;
}

interface TotalsRow {
  prep_count: number | string | null;
  topic_count: number | string | null;
  mastered_count: number | string | null;
  learning_count: number | string | null;
  average_score: number | string | null;
}

interface RecentQuizRow {
  title: string;
  score: number | null;
  finished_at: string | Date | null;
}

interface ActivityCountRow {
  day: string | Date;
  events: number | string;
}

interface UsageRow {
  events: number | string | null;
  tokens_in: number | string | null;
  tokens_out: number | string | null;
}

interface PlanRow {
  code: string;
  ends_at: string | Date;
}

/**
 * پیشرفت یک دانش‌آموز برای داشبورد والد و گزارش معلم؛ عمداً بدون محتوای پیام‌های
 * چت (سند ۰۱ §۳٫۱۰): فقط موضوع‌ها، نمره‌های اخیر، شمار رویدادهای فعالیت و مصرف.
 */
export async function loadChildProgress(
  db: Db,
  userId: string,
  options: { todayKey?: string } = {},
): Promise<ChildProgress> {
  const todayKey = options.todayKey ?? tehranDayKey();

  const topicsResult = await db.query<TopicRow>(
    `SELECT t.title, ep.title AS prep_title, t.mastery, t.mastery_score
       FROM exam_topics t JOIN exam_preps ep ON ep.id = t.exam_prep_id
      WHERE ep.user_id = $1 AND ep.deleted_at IS NULL
      ORDER BY ep.created_at DESC, t.order_idx ASC
      LIMIT 100`,
    [userId],
  );

  const totalsResult = await db.query<TotalsRow>(
    `SELECT
       (SELECT count(*)::int FROM exam_preps WHERE user_id = $1 AND deleted_at IS NULL) AS prep_count,
       (SELECT count(*)::int FROM exam_topics t JOIN exam_preps ep ON ep.id = t.exam_prep_id
         WHERE ep.user_id = $1 AND ep.deleted_at IS NULL) AS topic_count,
       (SELECT count(*)::int FROM exam_topics t JOIN exam_preps ep ON ep.id = t.exam_prep_id
         WHERE ep.user_id = $1 AND ep.deleted_at IS NULL AND t.mastery = 'mastered') AS mastered_count,
       (SELECT count(*)::int FROM exam_topics t JOIN exam_preps ep ON ep.id = t.exam_prep_id
         WHERE ep.user_id = $1 AND ep.deleted_at IS NULL AND t.mastery = 'learning') AS learning_count,
       (SELECT coalesce(round(avg(t.mastery_score)), 0)::int FROM exam_topics t
         JOIN exam_preps ep ON ep.id = t.exam_prep_id
        WHERE ep.user_id = $1 AND ep.deleted_at IS NULL) AS average_score`,
    [userId],
  );
  const totals = totalsResult.rows[0];

  const quizzesResult = await db.query<RecentQuizRow>(
    `SELECT q.title, qa.score, qa.finished_at
       FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = $1 AND qa.finished_at IS NOT NULL
      ORDER BY qa.finished_at DESC LIMIT 10`,
    [userId],
  );

  const activityResult = await db.query<ActivityCountRow>(
    `SELECT (event_ts AT TIME ZONE 'Asia/Tehran')::date AS day, count(*)::int AS events
       FROM (
         SELECT created_at AS event_ts FROM ai_usage
          WHERE user_id = $1 AND created_at >= (date_trunc('day', now(), 'Asia/Tehran') - interval '6 days')
         UNION ALL
         SELECT started_at AS event_ts FROM quiz_attempts
          WHERE user_id = $1 AND finished_at IS NOT NULL
            AND started_at >= (date_trunc('day', now(), 'Asia/Tehran') - interval '6 days')
         UNION ALL
         SELECT finished_at AS event_ts FROM mock_attempts
          WHERE user_id = $1 AND finished_at IS NOT NULL
            AND finished_at >= (date_trunc('day', now(), 'Asia/Tehran') - interval '6 days')
         UNION ALL
         SELECT updated_at AS event_ts FROM flashcards
          WHERE user_id = $1 AND reps > 0
            AND updated_at >= (date_trunc('day', now(), 'Asia/Tehran') - interval '6 days')
       ) events_by_ts
      GROUP BY 1`,
    [userId],
  );
  const byDay = new Map(activityResult.rows.map((row) => [toDayKey(row.day), toCount(row.events)]));
  const activityLast7Days = Array.from({ length: 7 }, (_, index) => {
    const day = shiftDayKey(todayKey, index - 6);
    return { day, events: byDay.get(day) ?? 0 };
  });

  // زمان مطالعه واقعی از heartbeat صفحه قابل مشاهده (فاز ۷ تکمیل، سند ۰۱ §۳٫۱۰):
  // ثانیه‌های ذخیره‌شده به دقیقه گرد می‌شوند؛ بازه ۳۰روزه خوانده و در JS دقیقاً
  // روی پنجره تهران ۷روزه بریده می‌شود تا مرز منطقه زمانی دیتابیس خطا نیاورد.
  const studyResult = await db.query<{ day: string | Date; seconds: number | string | null }>(
    `SELECT day, seconds FROM study_time_daily
      WHERE user_id = $1 AND day >= CURRENT_DATE - interval '30 days'`,
    [userId],
  );
  const studyByDay = new Map<string, number>();
  for (const row of studyResult.rows) {
    const day = toDayKey(row.day);
    studyByDay.set(day, (studyByDay.get(day) ?? 0) + toCount(row.seconds));
  }
  const studyTimeLast7Days = Array.from({ length: 7 }, (_, index) => {
    const day = shiftDayKey(todayKey, index - 6);
    return { day, minutes: Math.round((studyByDay.get(day) ?? 0) / 60) };
  });
  const totalStudyMinutesLast7Days = studyTimeLast7Days.reduce((sum, entry) => sum + entry.minutes, 0);

  const usageResult = await db.query<UsageRow>(
    `SELECT count(*)::int AS events,
            coalesce(sum(tokens_in), 0)::int AS tokens_in,
            coalesce(sum(tokens_out), 0)::int AS tokens_out
       FROM ai_usage
      WHERE user_id = $1 AND created_at >= now() - interval '30 days'`,
    [userId],
  );
  const usage = usageResult.rows[0];

  const planResult = await db.query<PlanRow>(
    `SELECT p.code, s.ends_at
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id
      WHERE s.user_id = $1 AND s.status = 'active' AND s.ends_at > now()
      ORDER BY s.ends_at DESC LIMIT 1`,
    [userId],
  );
  const plan = planResult.rows[0];

  return {
    totalPreps: toCount(totals?.prep_count),
    totalTopics: toCount(totals?.topic_count),
    masteredCount: toCount(totals?.mastered_count),
    learningCount: toCount(totals?.learning_count),
    averageMasteryScore: toCount(totals?.average_score),
    topics: topicsResult.rows.map((row) => ({
      title: row.title,
      prepTitle: row.prep_title,
      mastery: row.mastery,
      masteryScore: toCount(row.mastery_score),
    })),
    recentQuizzes: quizzesResult.rows.map((row) => ({
      title: row.title,
      score: row.score === null ? null : Math.trunc(row.score),
      finishedAt: toIsoOrNull(row.finished_at),
    })),
    activityLast7Days,
    studyTimeLast7Days,
    totalStudyMinutesLast7Days,
    usageLast30Days: {
      events: toCount(usage?.events),
      tokensIn: toCount(usage?.tokens_in),
      tokensOut: toCount(usage?.tokens_out),
    },
    plan: plan?.code ?? null,
    planEndsAt: plan ? toIsoOrNull(plan.ends_at) : null,
  };
}
