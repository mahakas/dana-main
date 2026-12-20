/**
 * الگوریتم SM-2 ساده‌شده (سند ۰۱ §۳.۶ و سند ۰۴ §۷) بر اساس شرح رسمی SuperMemo:
 * ضریب آسانی اولیه ۲٫۵ و کف ۱٫۳؛ فاصله‌ها ۱، ۶، و بعد در ضریب آسانی ضرب؛
 * کیفیت زیر ۳ یعنی شروع دوباره از فاصله اول. فاصله اول/دوم از تنظیم ادمین می‌آید.
 * منبع: https://www.supermemo.com/en/blog/application-of-a-computer-to-improve-the-results-obtained-in-working-with-the-superMemo-method
 */

export interface FlashcardScheduleState {
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
}

export interface Sm2Settings {
  firstIntervalDays: number;
  secondIntervalDays: number;
}

export interface Sm2Result extends FlashcardScheduleState {
  /** موعد مرور بعدی. */
  dueAt: Date;
}

const MIN_EASE = 1.3;

export function computeSm2Review(
  state: FlashcardScheduleState,
  quality: number,
  settings: Sm2Settings,
  now: Date = new Date(),
): Sm2Result {
  const q = Math.min(5, Math.max(0, Math.trunc(quality)));
  const ease = Math.max(MIN_EASE, state.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  const first = Math.max(1, Math.trunc(settings.firstIntervalDays) || 1);
  const second = Math.max(first, Math.trunc(settings.secondIntervalDays) || 6);

  let reps: number;
  let lapses = state.lapses;
  let intervalDays: number;
  if (q < 3) {
    reps = 0;
    lapses += 1;
    intervalDays = first;
  } else if (state.reps === 0) {
    reps = 1;
    intervalDays = first;
  } else if (state.reps === 1) {
    reps = 2;
    intervalDays = second;
  } else {
    reps = state.reps + 1;
    // فاصله بعدی با ضریب آسانی پیش از این مرور حساب می‌شود (ترتیب کد مرجع SM-2)؛
    // به‌روزرسانی EF در همین مرور روی فاصله‌های بعدی اثر دارد.
    intervalDays = Math.max(second, Math.round(state.intervalDays * Math.max(MIN_EASE, state.ease)));
  }

  const dueAt = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000);
  return { ease: Math.round(ease * 10000) / 10000, intervalDays, reps, lapses, dueAt };
}
