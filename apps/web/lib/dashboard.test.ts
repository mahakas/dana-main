import { describe, expect, it } from "vitest";
import {
  buildRecentActivity,
  daysUntil,
  greetingKeyForHour,
  pickNextStep,
  tehranToday,
} from "./dashboard";
import type { ExamPrep } from "./types";

function plan(overrides: Partial<ExamPrep> = {}): ExamPrep {
  return {
    id: "p1",
    title: "ریاضی",
    subjectId: null,
    examDate: "2026-12-20",
    materialIds: [],
    topics: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    progress: { totalTopics: 0, masteredCount: 0, averageMasteryScore: 0 },
    ...overrides,
  };
}

describe("dashboard helpers", () => {
  it("greeting بر اساس ساعت روز", () => {
    expect(greetingKeyForHour(8)).toBe("greetingMorning");
    expect(greetingKeyForHour(13)).toBe("greetingAfternoon");
    expect(greetingKeyForHour(18)).toBe("greetingEvening");
    expect(greetingKeyForHour(23)).toBe("greetingNight");
    expect(greetingKeyForHour(2)).toBe("greetingNight");
  });

  it("daysUntil فاصله روزها را دقیق حساب می‌کند", () => {
    expect(daysUntil("2026-12-20", "2026-12-17")).toBe(3);
    expect(daysUntil("2026-12-17", "2026-12-17")).toBe(0);
    expect(daysUntil("2026-12-10", "2026-12-17")).toBe(-7);
  });

  it("tehranToday روز تهران را برمی‌گرداند", () => {
    expect(tehranToday(new Date("2026-12-17T21:00:00.000Z"))).toBe("2026-12-18");
    expect(tehranToday(new Date("2026-12-17T10:00:00.000Z"))).toBe("2026-12-17");
  });

  it("پیشنهاد بعدی اولویت فلش‌کارت، بعد برنامه امتحان، بعد ماده و بعد چت دارد", () => {
    const plans = [plan({ id: "later", examDate: "2026-12-25" }), plan({ id: "soon", examDate: "2026-12-19" })];
    expect(pickNextStep({ dueCount: 4, plans, materialCount: 0, today: "2026-12-17" })).toEqual({
      kind: "flashcards",
      count: 4,
    });
    const examStep = pickNextStep({ dueCount: 0, plans, materialCount: 0, today: "2026-12-17" });
    expect(examStep.kind).toBe("exam");
    if (examStep.kind === "exam") {
      expect(examStep.plan.id).toBe("soon");
      expect(examStep.daysLeft).toBe(2);
    }
    expect(pickNextStep({ dueCount: 0, plans: [], materialCount: 0, today: "2026-12-17" })).toEqual({
      kind: "material",
    });
    expect(pickNextStep({ dueCount: 0, plans: [], materialCount: 2, today: "2026-12-17" })).toEqual({
      kind: "chat",
    });
  });

  it("فعالیت‌های اخیر از داده واقعی مرتب و محدود می‌شوند", () => {
    const items = buildRecentActivity({
      threads: [
        {
          id: "t1",
          title: "مشتق",
          createdAt: "2026-12-15T10:00:00.000Z",
          lastMessageAt: "2026-12-16T10:00:00.000Z",
          pinned: false,
          pinnedAt: null,
        },
      ],
      materials: [
        {
          id: "m1",
          title: "جزوه فصل ۱",
          mime: "application/pdf",
          sizeBytes: 100,
          status: "ready",
          error: null,
          createdAt: "2026-12-17T08:00:00.000Z",
        },
      ],
      mocks: [
        {
          id: "k1",
          examPrepId: null,
          title: "آزمون جامع",
          durationMin: 30,
          status: "submitted",
          questionCount: 10,
          createdAt: "2026-12-14T08:00:00.000Z",
          submittedAt: "2026-12-14T09:00:00.000Z",
        },
      ],
      podcasts: [],
      limit: 2,
    });
    expect(items).toHaveLength(2);
    expect(items[0]?.kind).toBe("material");
    expect(items[1]?.kind).toBe("chat");
  });
});
