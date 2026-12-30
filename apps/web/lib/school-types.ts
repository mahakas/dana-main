export type SchoolTeachingStyle = "simple" | "complete" | "concise" | "example" | "socratic";
export type SchoolMasteryStatus = "no_evidence" | "insufficient" | "weak" | "developing" | "secure";

export interface SchoolProfile {
  province: string | null;
  city: string | null;
  schoolName: string | null;
  educationPeriod: "primary" | "lower_secondary" | "upper_secondary" | null;
  gradeLevel: string | null;
  studyBranch: "theoretical" | "technical_vocational" | "kar_danesh" | null;
  studyField: string | null;
  teachingStyle: SchoolTeachingStyle;
  completed: boolean;
  completedAt: string | null;
}

export interface SchoolMastery {
  masteryEstimate: number;
  confidence: number;
  evidenceCount: number;
  status: SchoolMasteryStatus;
  updatedAt?: string | null;
}

export interface SchoolBook {
  id: string;
  slug: string;
  title: string;
  author: string | null;
  publisher: string | null;
  subject: string;
  kind: "official" | "supplementary" | "handout" | "other";
  educationPeriod: string;
  gradeLevel: string;
  studyBranch: string | null;
  studyField: string | null;
  edition: string;
  version: number;
  sourceLabel: string;
  sourceUrl: string | null;
  licenseNote: string;
  description: string;
  status: "draft" | "published" | "archived";
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  chapterCount: number;
  lessonCount: number;
  chunkCount: number;
  selected: boolean;
}

export interface SchoolThreadSummary {
  id: string;
  title: string;
  bookId: string | null;
  bookTitle: string | null;
  edition: string | null;
  chapterId: string | null;
  chapterTitle: string | null;
  lessonId: string | null;
  lessonTitle: string | null;
  teachingStyle: SchoolTeachingStyle;
  pinned?: boolean;
  pinnedAt?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  lastMessageAt: string | null;
}

export interface SchoolDashboard {
  profile: SchoolProfile;
  isDemoContent: boolean;
  stats: {
    selectedBooks: number;
    evidenceCount: number;
    evidenceLast7: number;
    secureLessons: number;
    developingLessons: number;
    weakLessons: number;
    todayTasks: number;
    todayDone: number;
  };
  books: SchoolBook[];
  recentThreads: SchoolThreadSummary[];
  nextLesson: {
    id: string;
    title: string;
    bookId: string;
    bookTitle: string;
    chapterId: string;
    chapterTitle: string;
    masteryStatus: SchoolMasteryStatus;
    evidenceCount: number;
    masteryEstimate: number;
    lastStudiedAt: string | null;
  } | null;
  limits: { note: string; masteryPolicy: string };
}

export interface SchoolImageRef {
  assetId: string;
  originalPath: string;
  alt: string;
  caption: string;
  page: number | null;
  contentUrl: string;
}

export interface SchoolLesson {
  id: string;
  chapterId: string;
  title: string;
  orderIndex: number;
  contentLength: number;
  images?: SchoolImageRef[];
  mastery: SchoolMastery;
  progress: {
    lastStudiedAt: string | null;
    nextReviewAt: string | null;
    reps: number;
    lastScore: number | null;
  } | null;
}

export interface SchoolChapter {
  id: string;
  title: string;
  orderIndex: number;
  mastery: SchoolMastery;
  lessons: SchoolLesson[];
}

export interface SchoolBookDetail {
  book: SchoolBook;
  selected: boolean;
  chapters: SchoolChapter[];
  mastery: { book: SchoolMastery; policy: string };
  quizzes: Array<{ id: string; title: string; chapterId: string | null; lessonId: string | null; createdAt: string | null }>;
  officialNotice: string;
}

export interface SchoolChatSource {
  type?: "image";
  index?: number;
  chunkId?: string;
  bookId: string;
  bookTitle?: string;
  edition?: string;
  chapterId?: string;
  chapterTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  page?: number;
  assetId?: string;
  alt?: string;
  caption?: string;
  contentUrl?: string;
}

export interface SchoolChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
  meta: {
    notFound?: boolean;
    outsideOffered?: boolean;
    outsideBook?: boolean;
    suggestedStyle?: string | null;
    suggestedReason?: string | null;
    style?: string;
  };
  sources: SchoolChatSource[];
  materials?: { id: string; title: string }[];
  partial?: boolean;
  feedback?: { rating: number; comment: string | null };
}

export interface SchoolChatResponse {
  thread: SchoolThreadSummary;
  messages: SchoolChatMessage[];
}

export interface SchoolSendResponse {
  userMessage: SchoolChatMessage;
  message: SchoolChatMessage;
  notFound: boolean;
  outsideOffered: boolean;
  outsideBook: boolean;
  sources: SchoolChatSource[];
  style: SchoolTeachingStyle;
  suggestedStyle: { style: SchoolTeachingStyle; reason: string } | null;
}

export interface SchoolPlanItem {
  id: string;
  plan_date: string;
  book_id: string | null;
  chapter_id: string | null;
  lesson_id: string | null;
  task_type: "review" | "practice" | "learn" | "exam_prep" | "homework";
  title: string;
  estimated_minutes: number;
  reason_codes: string[];
  status: "planned" | "done" | "missed" | "skipped" | "superseded";
  completed_at: string | null;
}

export interface SchoolPlanResponse {
  run: {
    id: string;
    algorithmVersion: string;
    horizonStart: string;
    horizonEnd: string;
    dailyCapacityMinutes: number;
    createdAt: string;
    infeasible: boolean;
    unscheduledCount: number;
    plannedMinutes: number;
    capacityMinutes: number;
  };
  days: Array<{ planDate: string; remainingMinutes: number; note: string; items: SchoolPlanItem[] }>;
  calendarItems: Array<{
    id: string;
    kind: "exam" | "deadline" | "homework";
    title: string;
    dueAt: string;
    bookId: string | null;
    chapterId: string | null;
    lessonId: string | null;
    estimatedMinutes: number;
  }>;
  note: string;
}

export interface SchoolCalendarItem {
  id: string;
  kind: "exam" | "deadline" | "homework";
  title: string;
  dueAt: string;
  bookId: string | null;
  chapterId: string | null;
  lessonId: string | null;
  estimatedMinutes: number;
  status: string;
  createdAt: string | null;
}

export const SCHOOL_PROVINCES = [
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

export function periodForGradeSchool(grade: string): "primary" | "lower_secondary" | "upper_secondary" {
  const value = Number(grade);
  if (value <= 6) return "primary";
  if (value <= 9) return "lower_secondary";
  return "upper_secondary";
}

export function needsBranchSchool(grade: string): boolean {
  const value = Number(grade);
  return value >= 10 && value <= 12;
}
