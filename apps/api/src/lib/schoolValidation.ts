import { z } from "zod";

/** Province names used only for the learner's location field; not a school directory. */
export const IRAN_PROVINCES = [
  "آذربایجان شرقی",
  "آذربایجان غربی",
  "اردبیل",
  "اصفهان",
  "البرز",
  "ایلام",
  "بوشهر",
  "تهران",
  "چهارمحال و بختیاری",
  "خراسان جنوبی",
  "خراسان رضوی",
  "خراسان شمالی",
  "خوزستان",
  "زنجان",
  "سمنان",
  "سیستان و بلوچستان",
  "فارس",
  "قزوین",
  "قم",
  "کردستان",
  "کرمان",
  "کرمانشاه",
  "کهگیلویه و بویراحمد",
  "گلستان",
  "گیلان",
  "لرستان",
  "مازندران",
  "مرکزی",
  "هرمزگان",
  "همدان",
  "یزد",
] as const;

export const SCHOOL_GRADES = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] as const;
export type SchoolGrade = (typeof SCHOOL_GRADES)[number];

export const EDUCATION_PERIODS = ["primary", "lower_secondary", "upper_secondary"] as const;
export type EducationPeriod = (typeof EDUCATION_PERIODS)[number];

export const STUDY_BRANCHES = ["theoretical", "technical_vocational", "kar_danesh"] as const;
export type StudyBranch = (typeof STUDY_BRANCHES)[number];

export const TEACHING_STYLES = ["simple", "complete", "concise", "example", "socratic"] as const;
export type TeachingStyle = (typeof TEACHING_STYLES)[number];

export const BRANCH_LABELS_FA: Record<StudyBranch, string> = {
  theoretical: "نظری",
  technical_vocational: "فنی و حرفه‌ای",
  kar_danesh: "کاردانش",
};

export const PERIOD_LABELS_FA: Record<EducationPeriod, string> = {
  primary: "ابتدایی",
  lower_secondary: "متوسطه اول",
  upper_secondary: "متوسطه دوم",
};

export const STYLE_LABELS_FA: Record<TeachingStyle, string> = {
  simple: "ساده و روان",
  complete: "کامل و تشریحی",
  concise: "سریع و خلاصه",
  example: "مثال‌محور",
  socratic: "پرسش‌وپاسخ سقراطی",
};

export function periodForGrade(grade: string): EducationPeriod | null {
  const value = Number(grade);
  if (!Number.isInteger(value) || value < 1 || value > 12) return null;
  if (value <= 6) return "primary";
  if (value <= 9) return "lower_secondary";
  return "upper_secondary";
}

export function needsBranchAndField(grade: string): boolean {
  return Number(grade) >= 10 && Number(grade) <= 12;
}

const emptyToNull = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), schema.nullable().optional());

export const AcademicProfileSchema = z
  .object({
    province: z.enum(IRAN_PROVINCES, { message: "استان را از فهرست انتخاب کنید." }),
    city: z.string().trim().min(2, "نام شهر را وارد کنید.").max(80),
    schoolName: emptyToNull(z.string().trim().max(120, "نام مدرسه حداکثر ۱۲۰ نویسه است.")),
    educationPeriod: z.enum(EDUCATION_PERIODS, { message: "دوره تحصیلی معتبر نیست." }),
    gradeLevel: z.enum(SCHOOL_GRADES, { message: "پایه تحصیلی باید بین ۱ تا ۱۲ باشد." }),
    studyBranch: emptyToNull(z.enum(STUDY_BRANCHES, { message: "شاخه تحصیلی معتبر نیست." })),
    studyField: emptyToNull(z.string().trim().max(80, "نام رشته حداکثر ۸۰ نویسه است.")),
    teachingStyle: z.enum(TEACHING_STYLES).optional(),
    completeOnboarding: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const expected = periodForGrade(value.gradeLevel);
    if (expected && value.educationPeriod !== expected) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["educationPeriod"],
        message: "دوره تحصیلی با پایه انتخابی هم‌خوان نیست.",
      });
    }
    if (needsBranchAndField(value.gradeLevel)) {
      if (!value.studyBranch) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["studyBranch"],
          message: "برای پایه‌های ۱۰ تا ۱۲ انتخاب شاخه لازم است.",
        });
      }
      if (!value.studyField) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["studyField"],
          message: "برای پایه‌های ۱۰ تا ۱۲ نام رشته را وارد کنید.",
        });
      }
    }
  })
  .transform((value) => {
    // Grades 1–9 deliberately carry no branch/field; changing from grade 12 to 8
    // clears the current projection while history keeps the prior values.
    const keepsBranch = needsBranchAndField(value.gradeLevel);
    return {
      ...value,
      studyBranch: keepsBranch ? value.studyBranch : null,
      studyField: keepsBranch ? value.studyField : null,
    };
  });

export type AcademicProfileInput = z.input<typeof AcademicProfileSchema>;
export type NormalizedAcademicProfile = z.output<typeof AcademicProfileSchema>;

export const AcademicProfilePatchSchema = AcademicProfileSchema;
