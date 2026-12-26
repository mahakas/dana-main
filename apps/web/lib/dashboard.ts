import type { ChatThread, ExamPrep, Material, MockExamSummary, PodcastRecord } from "./types";

/** توابع خالص داشبورد: بدون وابستگی به React تا تست‌پذیر باشند. */

export type GreetingKey = "greetingMorning" | "greetingAfternoon" | "greetingEvening" | "greetingNight";

export function greetingKeyForHour(hour: number): GreetingKey {
  if (hour >= 5 && hour < 12) return "greetingMorning";
  if (hour >= 12 && hour < 17) return "greetingAfternoon";
  if (hour >= 17 && hour < 21) return "greetingEvening";
  return "greetingNight";
}

const DAY_MS = 86_400_000;

function dateToUtcMs(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year ?? 2000, (month ?? 1) - 1, day ?? 1);
}

/** فاصلهٔ روزها تا تاریخ امتحان (YYYY-MM-DD) نسبت به روز داده‌شده؛ منفی یعنی گذشته. */
export function daysUntil(examDate: string, today: string): number {
  return Math.round((dateToUtcMs(examDate) - dateToUtcMs(today)) / DAY_MS);
}

/** تاریخ امروز تهران به شکل YYYY-MM-DD. */
export function tehranToday(now: Date = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(now)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export type NextStep =
  | { kind: "flashcards"; count: number }
  | { kind: "exam"; plan: ExamPrep; daysLeft: number }
  | { kind: "material" }
  | { kind: "chat" };

/**
 * پیشنهاد فعالیت بعدی فقط از روی دادهٔ واقعی:
 * ۱) فلش‌کارت سررسیدشده ۲) نزدیک‌ترین برنامهٔ امتحان ۳) نبود مادهٔ درسی ۴) چت.
 */
export function pickNextStep(input: {
  dueCount: number;
  plans: ExamPrep[];
  materialCount: number;
  today: string;
}): NextStep {
  if (input.dueCount > 0) return { kind: "flashcards", count: input.dueCount };
  if (input.plans.length > 0) {
    const sorted = [...input.plans].sort((a, b) => a.examDate.localeCompare(b.examDate));
    const upcoming = sorted.find((plan) => daysUntil(plan.examDate, input.today) >= 0) ?? sorted[0];
    if (upcoming) {
      return { kind: "exam", plan: upcoming, daysLeft: daysUntil(upcoming.examDate, input.today) };
    }
  }
  if (input.materialCount === 0) return { kind: "material" };
  return { kind: "chat" };
}

export interface RecentActivityItem {
  id: string;
  kind: "chat" | "material" | "mock" | "podcast";
  title: string;
  at: string;
  href: string;
}

/** ترکیب فعالیت‌های واقعی کاربر از چند API و مرتب‌سازی نزولی بر اساس زمان. */
export function buildRecentActivity(input: {
  threads: ChatThread[];
  materials: Material[];
  mocks: MockExamSummary[];
  podcasts: PodcastRecord[];
  limit?: number;
}): RecentActivityItem[] {
  const items: RecentActivityItem[] = [
    ...input.threads.map((thread) => ({
      id: `chat-${thread.id}`,
      kind: "chat" as const,
      title: thread.title ?? "",
      at: thread.lastMessageAt ?? thread.createdAt,
      href: `/a/chat?thread=${encodeURIComponent(thread.id)}`,
    })),
    ...input.materials.map((material) => ({
      id: `material-${material.id}`,
      kind: "material" as const,
      title: material.title,
      at: material.createdAt,
      href: `/a/materials?highlight=${encodeURIComponent(material.id)}`,
    })),
    ...input.mocks.map((mock) => ({
      id: `mock-${mock.id}`,
      kind: "mock" as const,
      title: mock.title,
      at: mock.submittedAt ?? mock.createdAt,
      href: "/a/mock-exam",
    })),
    ...input.podcasts.map((podcast) => ({
      id: `podcast-${podcast.id}`,
      kind: "podcast" as const,
      title: podcast.title,
      at: podcast.createdAt,
      href: "/a/podcasts",
    })),
  ];
  return items
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, input.limit ?? 6);
}
