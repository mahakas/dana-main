export const SCHOOL_PLANNER_VERSION = "school-planner-v1";

export type PlanTaskType = "review" | "practice" | "learn" | "exam_prep" | "homework";

export interface PlannerLessonCandidate {
  bookId: string;
  chapterId: string;
  lessonId: string;
  title: string;
  bookTitle?: string;
  /** 0..1 derived from evidence projection; 0 when unknown. */
  mastery: number;
  evidenceCount: number;
  nextReviewAt?: string | Date | null;
  lastStudiedAt?: string | Date | null;
  nextReviewRank?: number;
}

export interface PlannerCalendarItem {
  id: string;
  kind: "exam" | "deadline" | "homework";
  title: string;
  dueAt: string | Date;
  bookId?: string | null;
  chapterId?: string | null;
  lessonId?: string | null;
  estimatedMinutes: number;
}

export interface PlannerRescheduledItem {
  bookId?: string | null;
  chapterId?: string | null;
  lessonId?: string | null;
  taskType: PlanTaskType;
  title: string;
  estimatedMinutes: number;
  reasons: string[];
}

export interface PlannerSlot extends PlannerRescheduledItem {
  planDate: string;
  reasons: string[];
  sourceCalendarItemId?: string | null;
}

export interface PlannerOutput {
  tasks: PlannerSlot[];
  capacityMinutes: number;
  plannedMinutes: number;
  unscheduledCount: number;
  infeasible: boolean;
  decisions: Array<{ planDate: string; remainingMinutes: number; note: string }>;
}

export interface PlannerInput {
  horizonStart: string;
  days: number;
  dailyCapacityMinutes: number;
  candidates: PlannerLessonCandidate[];
  calendarItems: PlannerCalendarItem[];
  rescheduled?: PlannerRescheduledItem[];
  /** Optional deterministic clock for tests. Defaults to actual current time. */
  now?: Date;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function dateKeyUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function addDays(key: string, amount: number): string {
  const value = parseDateKey(key);
  value.setUTCDate(value.getUTCDate() + amount);
  return dateKeyUtc(value);
}

function dayDiff(fromKey: string, toKey: string): number {
  return Math.round((parseDateKey(toKey).getTime() - parseDateKey(fromKey).getTime()) / 86400000);
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function localDateKeyInTehran(date: Date): string {
  // Asia/Tehran is UTC+03:30 (no DST since 2022). Using the fixed offset keeps this
  // helper deterministic in Node without relying on ICU data in minimal containers.
  const shifted = new Date(date.getTime() + 3.5 * 3600 * 1000);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

const MIN_TASK_MINUTES = 10;

/**
 * Deterministic, capacity-capped planner v1.
 *
 * Priorities on each day:
 * 1. rescheduled missed work (from past days, never accumulated blindly)
 * 2. deadline/homework due items and upcoming exams
 * 3. due spaced reviews
 * 4. weak lessons (evidence exists, mastery below 75%)
 * 5. unseen lessons (learn)
 *
 * Every accepted slot fits remaining capacity; if work does not fit it is counted
 * as unscheduled (transparent trade-off) rather than overloading the day.
 * Defaults are provisional and versioned (`SCHOOL_PLANNER_VERSION`).
 */
export function buildSchoolPlan(input: PlannerInput): PlannerOutput {
  const capacity = Math.max(15, Math.floor(input.dailyCapacityMinutes));
  const days = Math.max(1, Math.min(14, Math.floor(input.days)));
  const dates = Array.from({ length: days }, (_, index) => addDays(input.horizonStart, index));
  const remainingByDate = new Map(dates.map((date) => [date, capacity]));
  const tasks: PlannerSlot[] = [];
  const decisions: PlannerOutput["decisions"] = [];
  let acceptedMinutes = 0;

  function pushTask(date: string, task: Omit<PlannerSlot, "planDate">): boolean {
    const remaining = remainingByDate.get(date) ?? 0;
    if (task.estimatedMinutes <= 0 || task.estimatedMinutes > remaining) return false;
    remainingByDate.set(date, remaining - task.estimatedMinutes);
    acceptedMinutes += task.estimatedMinutes;
    tasks.push({ planDate: date, ...task });
    return true;
  }

  function firstAvailable(minDate: string): string | null {
    const start = minDate > input.horizonStart ? minDate : input.horizonStart;
    const offset = dayDiff(input.horizonStart, start);
    for (let i = Math.max(0, offset); i < dates.length; i += 1) {
      const date = dates[i];
      if (date && (remainingByDate.get(date) ?? 0) >= MIN_TASK_MINUTES) return date;
    }
    return null;
  }

  const unscheduled: string[] = [];

  // 1) Rescheduled missed items from prior plan runs.
  for (const item of input.rescheduled ?? []) {
    const date = firstAvailable(input.horizonStart);
    const minutes = Math.max(MIN_TASK_MINUTES, Math.min(20, Math.floor(item.estimatedMinutes || 15)));
    if (!date) {
      unscheduled.push(item.title);
      continue;
    }
    const remaining = remainingByDate.get(date) ?? 0;
    if (remaining < minutes) {
      const next = dates[dates.indexOf(date) + 1];
      if (!next || (remainingByDate.get(next) ?? 0) < minutes) {
        unscheduled.push(item.title);
        continue;
      }
      pushTask(next, {
        bookId: item.bookId ?? null,
        chapterId: item.chapterId ?? null,
        lessonId: item.lessonId ?? null,
        taskType: item.taskType === "learn" ? "review" : item.taskType,
        title: item.title,
        estimatedMinutes: minutes,
        reasons: [...new Set([...item.reasons, "rescheduled_missed"])],
      });
      continue;
    }
    pushTask(date, {
      bookId: item.bookId ?? null,
      chapterId: item.chapterId ?? null,
      lessonId: item.lessonId ?? null,
      taskType: item.taskType === "learn" ? "review" : item.taskType,
      title: item.title,
      estimatedMinutes: minutes,
      reasons: [...new Set([...item.reasons, "rescheduled_missed"])],
    });
  }

  // 2) Calendar work: homework/deadlines on/near due date, exam prep blocks before exam.
  for (const item of input.calendarItems) {
    const due = toDate(item.dueAt);
    if (!due) continue;
    const dueDate = localDateKeyInTehran(due);
    if (item.kind === "exam") {
      for (const date of dates) {
        if (date > dueDate) break;
        const diff = dayDiff(date, dueDate);
        if (diff < 0 || (diff === 0 && remainingByDate.get(date)! < 15)) continue;
        const need = Math.max(10, Math.min(20, Math.floor(item.estimatedMinutes || 30)));
        const remaining = remainingByDate.get(date) ?? 0;
        if (remaining < need) continue;
        const title = `آماده‌سازی امتحان: ${item.title}`;
        pushTask(date, {
          bookId: item.bookId ?? null,
          chapterId: item.chapterId ?? null,
          lessonId: item.lessonId ?? null,
          taskType: "exam_prep",
          title,
          estimatedMinutes: need,
          reasons: ["exam_upcoming", diff === 0 ? "exam_today" : `days_until_exam_${diff}`],
          sourceCalendarItemId: item.id,
        });
      }
      continue;
    }
    const desired = Math.max(10, Math.min(120, Math.floor(item.estimatedMinutes || 30)));
    const startDate = dueDate < input.horizonStart ? input.horizonStart : dueDate;
    let placed = false;
    for (let date = startDate; date <= dueDate || date === startDate; date = addDays(date, 1)) {
      if (date > dates[dates.length - 1]!) break;
      const remaining = remainingByDate.get(date) ?? 0;
      if (remaining < MIN_TASK_MINUTES) continue;
      const minutes = Math.min(desired, remaining);
      placed = pushTask(date, {
        bookId: item.bookId ?? null,
        chapterId: item.chapterId ?? null,
        lessonId: item.lessonId ?? null,
        taskType: item.kind === "homework" ? "homework" : "homework",
        title: `تحویل: ${item.title}`,
        estimatedMinutes: minutes,
        reasons: [
          item.kind === "deadline" ? "deadline" : "homework",
          date === dueDate ? "due_today" : "due_soon",
        ],
        sourceCalendarItemId: item.id,
      });
      if (placed) break;
      if (minutes < desired) {
        // Remaining part is not stacked on top of other days silently; report trade-off.
        unscheduled.push(`${item.title} (بخش باقی‌مانده)`);
      }
    }
    if (!placed) unscheduled.push(item.title);
  }

  const reviewUsed = new Set<string>();
  const practiceUsed = new Set<string>();
  const learnUsed = new Set<string>();

  for (const date of dates) {
    // 3) Due spaced reviews.
    for (const candidate of input.candidates) {
      if (reviewUsed.has(candidate.lessonId)) continue;
      const next = toDate(candidate.nextReviewAt);
      if (!next) continue;
      const nextDate = localDateKeyInTehran(next);
      if (nextDate > date) continue;
      const remaining = remainingByDate.get(date) ?? 0;
      const minutes = 10;
      if (remaining < minutes) break;
      if (
        pushTask(date, {
          bookId: candidate.bookId,
          chapterId: candidate.chapterId,
          lessonId: candidate.lessonId,
          taskType: "review",
          title: `مرور: ${candidate.title}`,
          estimatedMinutes: minutes,
          reasons: ["review_due", `fsrs_due_${nextDate}`],
        })
      ) {
        reviewUsed.add(candidate.lessonId);
      }
    }

    // 4) Weak lessons (only evidence-backed weakness; no self-report).
    const weak = [...input.candidates]
      .filter((item) => item.evidenceCount > 0 && item.mastery < 0.75 && !practiceUsed.has(item.lessonId))
      .sort((a, b) => a.mastery - b.mastery || a.evidenceCount - b.evidenceCount);
    for (const candidate of weak) {
      const remaining = remainingByDate.get(date) ?? 0;
      if (remaining < 15) break;
      if (
        pushTask(date, {
          bookId: candidate.bookId,
          chapterId: candidate.chapterId,
          lessonId: candidate.lessonId,
          taskType: "practice",
          title: `تمرین هدفمند: ${candidate.title}`,
          estimatedMinutes: 15,
          reasons: ["weak_low_mastery", `mastery_${Math.round(candidate.mastery * 100)}`],
        })
      ) {
        practiceUsed.add(candidate.lessonId);
      }
    }

    // 5) Next unseen / not-yet-secure lesson.
    const learnCandidates = [...input.candidates]
      .filter((item) => !learnUsed.has(item.lessonId))
      .sort((a, b) => {
        const aStarted = a.lastStudiedAt ? 1 : 0;
        const bStarted = b.lastStudiedAt ? 1 : 0;
        return aStarted - bStarted || a.evidenceCount - b.evidenceCount;
      });
    for (const candidate of learnCandidates) {
      if (reviewUsed.has(candidate.lessonId) || practiceUsed.has(candidate.lessonId)) continue;
      if (candidate.evidenceCount > 0 && candidate.mastery >= 0.75) continue;
      const remaining = remainingByDate.get(date) ?? 0;
      if (remaining < 20) break;
      if (
        pushTask(date, {
          bookId: candidate.bookId,
          chapterId: candidate.chapterId,
          lessonId: candidate.lessonId,
          taskType: "learn",
          title: `یادگیری: ${candidate.title}`,
          estimatedMinutes: 20,
          reasons: [candidate.evidenceCount === 0 ? "next_unseen" : "not_secure"],
        })
      ) {
        learnUsed.add(candidate.lessonId);
      }
    }
    decisions.push({
      planDate: date,
      remainingMinutes: remainingByDate.get(date) ?? 0,
      note: "hard daily capacity respected",
    });
  }

  // Transparent trade-off: any eligible lesson that never fit the horizon capacity.
  for (const candidate of input.candidates) {
    if (reviewUsed.has(candidate.lessonId) || practiceUsed.has(candidate.lessonId) || learnUsed.has(candidate.lessonId)) {
      continue;
    }
    if (candidate.evidenceCount > 0 && candidate.mastery >= 0.75) continue;
    unscheduled.push(`یادگیری: ${candidate.title}`);
  }

  const capacityMinutes = capacity * days;
  return {
    tasks,
    capacityMinutes,
    plannedMinutes: acceptedMinutes,
    unscheduledCount: unscheduled.length,
    infeasible: unscheduled.length > 0,
    decisions,
  };
}
