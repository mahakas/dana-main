/**
 * زمان‌بندی مرور فلش‌کارت با FSRS (Free Spaced Repetition Scheduler).
 *
 * FSRS بر خلاف SM-2 یک ضریب آسانی ساده ندارد؛ برای هر کارت «پایداری حافظه»
 * (چند روز تا فراموشی) و «دشواری» یاد می‌گیرد و فاصله بعدی را از احتمال
 * یادآوری هدف حساب می‌کند. وزن‌های زیر پیش‌فرض FSRS-5 هستند و بعداً می‌توان
 * با دادهٔ واقعی همین کاربر دوباره آموزششان داد.
 *
 * مراجع:
 * - https://github.com/open-spaced-repetition/free-spaced-repetition-scheduler
 * - https://cadencedeck.com/learn/fsrs-vs-sm-2 (مقایسه با SM-2)
 *
 * API کیفیت مرور سازگار با SM-2 (۰ تا ۵) نگه داشته می‌شود و به چهار درجه
 * FSRS نگاشت می‌شود: ۱ دوباره، ۲ سخت، ۳ خوب، ۴ آسان.
 */

export type FsrsRating = 1 | 2 | 3 | 4;

export interface FsrsCardState {
  /** پایداری حافظه: تعداد روزی که احتمال یادآوری به ۹۰٪ می‌رسد. */
  stability: number;
  /** دشواری ۱ تا ۱۰ (۱۰ = سخت‌ترین). */
  difficulty: number;
  reps: number;
  lapses: number;
  lastReviewedAt?: Date | string | null;
  /** فاصلهٔ فعلی کارت (از SM-2)؛ برای مهاجرت نرم به‌عنوان پایداری اولیه استفاده می‌شود. */
  intervalDays?: number;
}

export interface FsrsSettings {
  /** احتمال یادآوری هدف، بین ۰٫۷ تا ۰٫۹۷ (پیش‌فرض ۰٫۹). */
  desiredRetention: number;
}

export interface FsrsResult extends FsrsCardState {
  rating: FsrsRating;
  /** فاصله روزهای بعدی (همان interval_days قدیمی). */
  intervalDays: number;
  dueAt: Date;
  /** احتمال یادآوری پیش از این مرور؛ برای سنجش دقت پیش‌بینی. */
  predictedRetention: number;
  /** وضعیت کارت: new | review | relearning. */
  state: "new" | "review" | "relearning";
  /** روزهای گذشته از مرور قبلی. */
  elapsedDays: number;
}

/** وزن‌های پیش‌فرض FSRS-5 (منبع: مخزن open-spaced-repetition). */
export const FSRS_DEFAULT_WEIGHTS = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
  1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
] as const;

const W = FSRS_DEFAULT_WEIGHTS;
/** منحنی فراموشی: R(t) = (1 + FACTOR * t / S) ^ DECAY */
const DECAY = -0.5;
const FACTOR = 19 / 81;
const MIN_STABILITY = 0.01;
const MAX_INTERVAL_DAYS = 36500;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** کیفیت ۰ تا ۵ (API قدیمی) به درجهٔ FSRS. */
export function ratingFromQuality(quality: number): FsrsRating {
  const q = clamp(Math.trunc(quality), 0, 5);
  if (q <= 2) return 1;
  if (q === 3) return 2;
  if (q === 4) return 3;
  return 4;
}

/** احتمال یادآوری پس از `elapsedDays` روز با پایداری `stability`. */
export function retrievability(elapsedDays: number, stability: number): number {
  if (!Number.isFinite(stability) || stability <= 0) return 0;
  const t = Math.max(0, elapsedDays);
  return Math.pow(1 + (FACTOR * t) / stability, DECAY);
}

/** فاصله بعدی برای رسیدن به احتمال یادآوری هدف. */
export function nextIntervalDays(stability: number, desiredRetention: number): number {
  const retention = clamp(desiredRetention, 0.7, 0.97);
  const stabilitySafe = Math.max(MIN_STABILITY, stability);
  const interval = (stabilitySafe / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
  return clamp(Math.round(interval), 1, MAX_INTERVAL_DAYS);
}

function initialDifficulty(rating: FsrsRating): number {
  return clamp(W[4] - Math.exp(W[5] * (rating - 1)) + 1, 1, 10);
}

function nextDifficulty(difficulty: number, rating: FsrsRating): number {
  const delta = -W[6] * (rating - 3);
  const damped = difficulty + (delta * (10 - difficulty)) / 9;
  return clamp(W[7] * initialDifficulty(4) + (1 - W[7]) * damped, 1, 10);
}

function recallStability(
  difficulty: number,
  stability: number,
  retention: number,
  rating: FsrsRating,
): number {
  const hardPenalty = rating === 2 ? W[15] : 1;
  const easyBonus = rating === 4 ? W[16] : 1;
  const growth =
    1 +
    Math.exp(W[8]) *
      (11 - difficulty) *
      Math.pow(stability, -W[9]) *
      (Math.exp(W[10] * (1 - retention)) - 1) *
      hardPenalty *
      easyBonus;
  return Math.max(MIN_STABILITY, stability * growth);
}

function forgetStability(
  difficulty: number,
  stability: number,
  retention: number,
): number {
  const next =
    W[11] *
    Math.pow(difficulty, -W[12]) *
    (Math.pow(stability + 1, W[13]) - 1) *
    Math.exp(W[14] * (1 - retention));
  // پایداری پس از فراموشی هرگز از پایداری قبلی بیشتر نمی‌شود.
  return Math.max(MIN_STABILITY, Math.min(next, stability));
}

/**
 * مرور بعدی کارت را حساب می‌کند. کارت تازه (stability صفر) مقدار اولیه
 * می‌گیرد؛ کارت مرورشده با توجه به احتمال یادآوری فعلی‌اش به‌روز می‌شود.
 */
export function computeFsrsReview(
  state: FsrsCardState,
  quality: number,
  settings: FsrsSettings,
  now: Date = new Date(),
): FsrsResult {
  const rating = ratingFromQuality(quality);
  const isNew = !Number.isFinite(state.stability) || state.stability <= 0 || state.reps <= 0;
  const lastReviewedAt = state.lastReviewedAt ? new Date(state.lastReviewedAt) : null;
  const elapsedDays =
    lastReviewedAt && !Number.isNaN(lastReviewedAt.getTime())
      ? Math.max(0, (now.getTime() - lastReviewedAt.getTime()) / 86_400_000)
      : 0;

  let stability: number;
  let difficulty: number;
  let lapses = state.lapses;
  let stateName: FsrsResult["state"];
  const predictedRetention = isNew ? 0 : retrievability(elapsedDays, state.stability);

  if (isNew) {
    // کارت قدیمیِ SM-2 (reps > 0 ولی هنوز stability ندارد) فاصلهٔ فعلی‌اش را
    // به‌عنوان پایهٔ پایداری می‌گیرد تا مهاجرت فاصله‌اش را کوتاه نکند.
    const seed = state.reps > 0 ? Math.max(0, state.intervalDays ?? 0) : 0;
    stability = Math.max(seed, W[rating - 1] ?? 1);
    difficulty = initialDifficulty(rating);
    stateName = seed > 0 ? "review" : "new";
  } else {
    const retention = clamp(predictedRetention, 0.01, 0.99);
    difficulty = nextDifficulty(state.difficulty > 0 ? state.difficulty : initialDifficulty(3), rating);
    if (rating === 1) {
      stability = forgetStability(difficulty, state.stability, retention);
      lapses += 1;
      stateName = "relearning";
    } else {
      stability = recallStability(difficulty, state.stability, retention, rating);
      stateName = "review";
    }
  }

  const intervalDays = nextIntervalDays(stability, settings.desiredRetention);
  return {
    stability,
    difficulty,
    reps: state.reps + 1,
    lapses,
    lastReviewedAt: now,
    rating,
    intervalDays,
    dueAt: new Date(now.getTime() + intervalDays * 86_400_000),
    predictedRetention,
    state: stateName,
    elapsedDays,
  };
}
