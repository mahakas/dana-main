import { describe, expect, it } from "vitest";
import { AcademicProfileSchema, needsBranchAndField, periodForGrade } from "../lib/schoolValidation.js";
import { buildSchoolPlan, SCHOOL_PLANNER_VERSION, type PlannerInput } from "../lib/schoolPlanner.js";
import { masteryStatusFor } from "../lib/schoolLearning.js";
import { buildSchoolTutorMessages, suggestTeachingStyle } from "../lib/schoolTutor.js";

const baseProfile = {
  province: "تهران",
  city: "تهران",
  schoolName: "",
  educationPeriod: "upper_secondary" as const,
  gradeLevel: "10" as const,
  studyBranch: "theoretical" as const,
  studyField: "ریاضی و فیزیک",
  teachingStyle: "simple" as const,
};

describe("School academic profile validation", () => {
  it("maps grades to the three Iranian education periods", () => {
    expect(periodForGrade("1")).toBe("primary");
    expect(periodForGrade("6")).toBe("primary");
    expect(periodForGrade("7")).toBe("lower_secondary");
    expect(periodForGrade("9")).toBe("lower_secondary");
    expect(periodForGrade("10")).toBe("upper_secondary");
    expect(periodForGrade("12")).toBe("upper_secondary");
    expect(periodForGrade("13")).toBeNull();
    expect(needsBranchAndField("9")).toBe(false);
    expect(needsBranchAndField("10")).toBe(true);
  });

  it("requires branch and field only for grades 10–12 and rejects period mismatch", () => {
    const missingBranch = AcademicProfileSchema.safeParse({
      ...baseProfile,
      studyBranch: null,
      studyField: null,
    });
    expect(missingBranch.success).toBe(false);

    const wrongPeriod = AcademicProfileSchema.safeParse({
      ...baseProfile,
      educationPeriod: "primary",
    });
    expect(wrongPeriod.success).toBe(false);

    const underTenNoBranch = AcademicProfileSchema.safeParse({
      ...baseProfile,
      educationPeriod: "lower_secondary",
      gradeLevel: "8",
      studyBranch: "technical_vocational",
      studyField: "should be cleared",
    });
    expect(underTenNoBranch.success).toBe(true);
    if (underTenNoBranch.success) {
      expect(underTenNoBranch.data.studyBranch).toBeNull();
      expect(underTenNoBranch.data.studyField).toBeNull();
      expect(underTenNoBranch.data.schoolName).toBeNull();
    }
  });

  it("rejects unknown provinces and unknown extra fields", () => {
    expect(AcademicProfileSchema.safeParse({ ...baseProfile, province: "استان ساختگی" }).success).toBe(false);
    expect(AcademicProfileSchema.safeParse({ ...baseProfile, extra: true }).success).toBe(false);
  });
});

describe("School mastery projection policy", () => {
  it("never claims mastery without evidence", () => {
    expect(masteryStatusFor(0, 0)).toEqual({ status: "no_evidence", confidence: 0 });
    expect(masteryStatusFor(1, 1).status).toBe("insufficient");
    expect(masteryStatusFor(2, 0.2).status).toBe("weak");
    expect(masteryStatusFor(2, 0.95).status).toBe("developing");
    expect(masteryStatusFor(3, 0.85).status).toBe("secure");
    expect(masteryStatusFor(3, 0.85).confidence).toBeGreaterThan(0.5);
  });
});

function basePlanner(overrides: Partial<PlannerInput> = {}): PlannerInput {
  return {
    horizonStart: "2026-12-27",
    days: 3,
    dailyCapacityMinutes: 30,
    now: new Date("2026-12-27T06:00:00.000Z"),
    candidates: [],
    calendarItems: [],
    rescheduled: [],
    ...overrides,
  };
}

describe("Adaptive School planner v1", () => {
  it("keeps daily capacity respected and reschedules missed work instead of accumulating", () => {
    const output = buildSchoolPlan(
      basePlanner({
        rescheduled: [
          {
            bookId: "book-1",
            chapterId: "chapter-1",
            lessonId: "lesson-1",
            taskType: "review",
            title: "مرور عقب‌مانده",
            estimatedMinutes: 30,
            reasons: ["missed_past"],
          },
        ],
      }),
    );
    expect(SCHOOL_PLANNER_VERSION).toBe("school-planner-v1");
    expect(output.capacityMinutes).toBe(90);
    expect(output.plannedMinutes).toBeLessThanOrEqual(output.capacityMinutes);
    const day1 = output.tasks.filter((task) => task.planDate === "2026-12-27");
    expect(day1.reduce((sum, task) => sum + task.estimatedMinutes, 0)).toBeLessThanOrEqual(30);
    expect(output.tasks[0]?.reasons).toContain("rescheduled_missed");
    expect(output.tasks[0]?.estimatedMinutes).toBe(20);
    expect(output.tasks.filter((task) => task.title === "مرور عقب‌مانده")).toHaveLength(1);
  });

  it("plans homework, exam prep, due reviews, weak practice and new lessons within capacity", () => {
    const output = buildSchoolPlan(
      basePlanner({
        days: 5,
        dailyCapacityMinutes: 60,
        calendarItems: [
          {
            id: "exam-1",
            kind: "exam",
            title: "امتحان ریاضی",
            dueAt: "2026-12-29T08:00:00.000Z",
            bookId: "book-1",
            chapterId: "chapter-1",
            estimatedMinutes: 30,
          },
          {
            id: "hw-1",
            kind: "homework",
            title: "تمرین فصل اول",
            dueAt: "2026-12-28T12:00:00.000Z",
            bookId: "book-1",
            chapterId: "chapter-1",
            estimatedMinutes: 25,
          },
        ],
        candidates: [
          {
            bookId: "book-1",
            chapterId: "chapter-1",
            lessonId: "lesson-due",
            title: "درس مرور",
            mastery: 0.5,
            evidenceCount: 2,
            nextReviewAt: "2026-12-27T06:00:00.000Z",
          },
          {
            bookId: "book-1",
            chapterId: "chapter-1",
            lessonId: "lesson-weak",
            title: "درس ضعیف",
            mastery: 0.3,
            evidenceCount: 2,
          },
          {
            bookId: "book-1",
            chapterId: "chapter-1",
            lessonId: "lesson-new",
            title: "درس تازه",
            mastery: 0,
            evidenceCount: 0,
          },
        ],
      }),
    );
    expect(output.tasks.some((task) => task.taskType === "homework" && task.reasons.includes("due_today"))).toBe(true);
    expect(output.tasks.some((task) => task.taskType === "exam_prep" && task.reasons.includes("exam_today"))).toBe(true);
    expect(output.tasks.some((task) => task.taskType === "review" && task.reasons.includes("review_due"))).toBe(true);
    expect(output.tasks.some((task) => task.taskType === "practice" && task.reasons.includes("weak_low_mastery"))).toBe(true);
    expect(output.tasks.some((task) => task.taskType === "learn" && task.reasons.includes("next_unseen"))).toBe(true);
    for (const day of output.decisions) {
      const used = output.tasks
        .filter((task) => task.planDate === day.planDate)
        .reduce((sum, task) => sum + task.estimatedMinutes, 0);
      expect(used).toBeLessThanOrEqual(output.capacityMinutes / 5);
      expect(day.remainingMinutes).toBeGreaterThanOrEqual(0);
    }
  });

  it("reports unscheduled work honestly when capacity cannot fit everything", () => {
    const output = buildSchoolPlan(
      basePlanner({
        days: 1,
        dailyCapacityMinutes: 15,
        candidates: [
          {
            bookId: "book-1",
            chapterId: "chapter-1",
            lessonId: "lesson-1",
            title: "درس یک",
            mastery: 0,
            evidenceCount: 0,
          },
          {
            bookId: "book-1",
            chapterId: "chapter-1",
            lessonId: "lesson-2",
            title: "درس دو",
            mastery: 0,
            evidenceCount: 0,
          },
        ],
      }),
    );
    expect(output.plannedMinutes).toBeLessThanOrEqual(15);
    expect(output.infeasible).toBe(true);
    expect(output.unscheduledCount).toBeGreaterThan(0);
  });

  it("does not plan self-reported weakness without evidence", () => {
    const output = buildSchoolPlan(
      basePlanner({
        candidates: [
          {
            bookId: "book-1",
            chapterId: "chapter-1",
            lessonId: "lesson-1",
            title: "درس بدون شاهد",
            mastery: 0.1,
            evidenceCount: 0,
          },
        ],
      }),
    );
    expect(output.tasks.some((task) => task.taskType === "practice")).toBe(false);
  });
});

describe("School tutor prompt boundaries", () => {
  it("keeps book scope and explicit outside-book permission in the prompt", () => {
    const scoped = buildSchoolTutorMessages({
      question: "فتوسنتز چیست؟",
      style: "socratic",
      context: ["گیاهان با فتوسنتز غذا می‌سازند."],
      outsideBook: false,
      scopeLabel: "کتاب علوم تجربی، درس فتوسنتز",
    });
    expect(scoped[0]?.role).toBe("system");
    const system = scoped[0]?.content ?? "";
    expect(system).toContain("<book_sources>");
    expect(system).toContain("[1] گیاهان با فتوسنتز غذا می‌سازند.");
    expect(system).toContain("خارج_از_کتاب=false");
    expect(system).toContain("پرسش هدایت‌کننده");
    expect(system).toContain("محدودهٔ فعال: کتاب علوم تجربی، درس فتوسنتز");

    const permitted = buildSchoolTutorMessages({
      question: "خارج از کتاب توضیح بده",
      style: "simple",
      context: [],
      outsideBook: true,
      scopeLabel: "کتاب علوم",
    });
    expect(permitted[0]?.content).toContain("خارج_از_کتاب=true");
    expect(permitted.at(-1)?.content).toContain("اجازهٔ توضیح خارج از کتاب");
  });

  it("suggests a style only as a proposal without applying it", () => {
    const suggestion = suggestTeachingStyle("گیج شدم، نمی‌فهمم", "complete");
    expect(suggestion?.style).toBe("simple");
    expect(suggestTeachingStyle("سلام", "complete")).toBeNull();
    expect(suggestTeachingStyle("مثال بزن", "simple")?.style).toBe("example");
  });
});
