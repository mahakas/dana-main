/** انواع داده مطابق `specs/openapi.yaml` (بخش‌هایی که وب از آن استفاده می‌کند). */

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: Array<{ path: string; message: string }>;
}

export type Role = "student" | "parent" | "teacher" | "admin";
export type UserStatus = "active" | "suspended" | "deleted";

export interface User {
  id: string;
  name: string | null;
  phone: string;
  role: Role;
  status: UserStatus;
  grade: string | null;
  plan: string | null;
  email?: string | null;
  birthYear?: number | null;
  birthDate?: string | null;
  parentEmail?: string | null;
  avatar?: "female" | "male" | null;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  expiresIn: number;
  user: User;
}

export interface Subject {
  id: string;
  title: string;
  grades: string[];
}

export interface Plan {
  id: string;
  code: string;
  title: string;
  priceRial: number;
  interval: "monthly" | "yearly";
  features: string[];
}

export type MaterialStatus = "uploaded" | "processing" | "ready" | "failed";

export interface Material {
  id: string;
  title: string;
  mime: string;
  sizeBytes: number;
  status: MaterialStatus;
  error: string | null;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  title: string | null;
  createdAt: string;
  lastMessageAt: string | null;
  /** گفتگو بالای تاریخچه پین شده است */
  pinned: boolean;
  pinnedAt: string | null;
}

export type ChatRole = "user" | "assistant" | "system";

/** ارجاع یک منبع پاسخ چت؛ شماره با [N] داخل متن پاسخ هم‌ردیف است. */
export interface ChatSource {
  index: number;
  materialId: string;
  title: string;
  page?: number;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  /** پاسخ تولیدشده کامل تمام نشد (توقف، خطا یا سقف طول) و ناتمام ذخیره شده است. */
  partial?: boolean;
  /** منابع استفاده‌شده زیر پاسخ؛ از ذخیره سرور یا رویداد done می‌آید. */
  sources?: ChatSource[];
  /** فایل‌های پیوست‌شده به پیام کاربر (عکس/PDF مستقیم در چت). */
  materials?: { id: string; title: string }[];
  /** بازخورد خود کاربر به این پاسخ معلم (مفید/نامفید و توضیح اختیاری). */
  feedback?: { rating: number; comment: string | null };
}

export type ChatMode = "step" | "socratic";

export interface Quiz {
  id: string;
  topicId?: string | null;
  createdAt: string;
  questionCount: number;
}

export type QuizQuestionType = "single" | "multi" | "short" | "essay";

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  choices: string[];
  rubric?: string;
}

export interface QuizStartResponse {
  attemptId: string;
  questions: QuizQuestion[];
}

export interface QuizResult {
  score: number;
  correct: number;
  total: number;
  masteryDelta: number;
  topicMastery?: { topicId: string; score: number; level: string };
  explanations: Array<{
    questionId: string;
    correct: boolean | null;
    pending?: boolean;
    earned?: number;
    why: string;
    feedback?: string;
    perCriterion?: Array<{ criterion: string; max: number; given: number; why?: string }>;
  }>;
}

export type MasteryLevel = "new" | "learning" | "mastered";

export interface ExamTopic {
  id: string;
  title: string;
  summary: string | null;
  weight: number;
  estMinutes: number;
  order: number;
  mastery: MasteryLevel;
  masteryScore: number;
  studyDate: string | null;
}

export interface ExamPrep {
  id: string;
  title: string;
  subjectId: string | null;
  examDate: string;
  materialIds: string[];
  topics: ExamTopic[];
  /** لینک اشتراک فعال دارد (خود توکن هرگز برنمی‌گردد، فقط هش در سرور است). */
  isShared?: boolean;
  createdAt: string;
  progress: {
    totalTopics: number;
    masteredCount: number;
    averageMasteryScore: number;
  };
}

/** نمای فقط‌خواندنی برنامه اشتراکی؛ materialIds و شناسه کاربر عمداً نیستند. */
export interface SharedExamPrep {
  id: string;
  title: string;
  subjectId: string | null;
  examDate: string;
  topics: ExamTopic[];
  isShared: boolean;
  shared: boolean;
  createdAt: string;
  progress: {
    totalTopics: number;
    masteredCount: number;
    averageMasteryScore: number;
  };
}

export interface ShareLinkCreated {
  shareToken: string;
  sharePath: string;
  shared: boolean;
}

export interface MockExamQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  choices: string[];
  topicLabel: string;
}

export interface MockExamSummary {
  id: string;
  examPrepId: string | null;
  title: string;
  durationMin: number;
  status: string;
  questionCount: number;
  createdAt: string;
  submittedAt: string | null;
}

export interface MockExamCreated extends MockExamSummary {
  questions: MockExamQuestion[];
}

export interface MockStartResponse {
  attemptId: string;
  startedAt: string;
  endsAt: string;
  durationMin: number;
  questions: MockExamQuestion[];
}

export interface MockResultSection {
  topicId: string | null;
  topicLabel: string;
  correct: number;
  total: number;
  percent: number;
}

export interface MockResult {
  examId: string;
  attemptId: string;
  title: string;
  score: number;
  percent: number;
  correct: number;
  total: number;
  durationMin: number;
  elapsedSec: number;
  timedOut: boolean;
  sections: MockResultSection[];
  weaknesses: string[];
  explanations: Array<{ questionId: string; correct: boolean; earned: number; why: string }>;
}

export interface OralQuestion {
  id: string;
  topicId: string | null;
  question: string;
  rubric: string | null;
  status: string;
  expectedPoints?: string[];
  createdAt: string;
}

export interface OralFeedback {
  score: number;
  strengths: string[];
  gaps: string[];
  suggestedAnswer: string;
  feedback: string;
}

export interface OralExamRecord {
  id: string;
  topicId: string | null;
  question: string;
  rubric: string | null;
  status: string;
  transcript: string | null;
  score: number | null;
  feedback: OralFeedback | null;
  /** پاسخ صوتی روی سرور هست (فایل یا رونویسی آن)؛ کلید ذخیره هرگز نمی‌آید. */
  hasAudio?: boolean;
  /** پیام فارسی ناموفق‌بودن پردازش صوتی؛ فقط وقتی status=failed پر است. */
  error?: string | null;
  createdAt: string;
}

export interface PodcastSegment {
  speaker: "A" | "B";
  text: string;
}

export interface PodcastRecord {
  id: string;
  topicId: string | null;
  materialIds: string[];
  title: string;
  voice: string;
  status: string;
  durationSec: number | null;
  script: PodcastSegment[] | null;
  error: string | null;
  hasAudio: boolean;
  createdAt: string;
}

export interface WhiteboardStroke {
  tool: "pen" | "eraser";
  color?: string;
  width: number;
  points: [number, number][];
  startMs: number;
}

export interface WhiteboardText {
  text: string;
  x: number;
  y: number;
  color?: string;
  size?: number;
}

export interface WhiteboardScene {
  version: 1;
  width: number;
  height: number;
  strokes: WhiteboardStroke[];
  texts: WhiteboardText[];
}

export interface WhiteboardRecord {
  id: string;
  title: string;
  scene: WhiteboardScene;
  hasPng: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Flashcard {
  id: string;
  topicId: string | null;
  front: string;
  back: string;
  ease: number;
  intervalDays: number;
  dueAt: string;
  reps: number;
  lapses: number;
  stability?: number;
  difficulty?: number;
  schedulerState?: "new" | "review" | "relearning";
  lastReviewedAt?: string | null;
}

export interface WalletTransaction {
  id: string;
  amountRial: number;
  reason: string;
  createdAt: string;
}

export interface Wallet {
  balanceRial: number;
  transactions: WalletTransaction[];
}

export interface Invoice {
  id: string;
  number: string;
  amountRial: number;
  issuedAt: string;
  downloadUrl: string;
}

export type OrderStatus =
  | "created"
  | "pending"
  | "paid"
  | "fulfilled"
  | "failed"
  | "refunded"
  | "expired";

export interface Order {
  id: string;
  planId: string;
  amountRial: number;
  discountRial: number;
  status: OrderStatus;
  createdAt: string;
}

export type PaymentStatus =
  | "created"
  | "redirected"
  | "callback_received"
  | "verified"
  | "failed"
  | "expired"
  | "refunded";

export type Gateway = "zarinpal" | "zibal" | "idpay" | "nextpay" | "wallet" | "bazaar" | "myket" | "card";

/** کارت کارت‌به‌کارت که ادمین ثبت می‌کند. */
export interface PaymentCard {
  id: string;
  cardNumber: string;
  holderName: string;
  bankName: string | null;
  iban: string | null;
  active: boolean;
  sortOrder: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface Payment {
  id: string;
  orderId: string;
  gateway: Gateway;
  amountRial: number;
  status: PaymentStatus;
  authority: string | null;
  refId: string | null;
  createdAt: string;
  verifiedAt?: string | null;
  cardPan?: string | null;
  userId?: string;
  phone?: string | null;
  email?: string | null;
  cardId?: string | null;
  receiptRef?: string | null;
  payerCardLast4?: string | null;
  receiptNote?: string | null;
  receiptSubmittedAt?: string | null;
}

export interface PaymentInitResponse {
  paymentId: string;
  redirectUrl: string | null;
  amountRial?: number;
  card?: PaymentCard;
  cards?: PaymentCard[];
}

export type AdminRole =
  | "owner"
  | "admin"
  | "support"
  | "finance"
  | "content"
  | "moderator"
  | "analyst";

export interface AdminMember {
  userId: string;
  role: AdminRole;
  totpEnabled: boolean;
  permissions: string[];
}

export interface FeatureFlag {
  key: string;
  description?: string;
  enabled: boolean;
  rollout?: Record<string, unknown>;
  updatedBy: string | null;
  updatedByName?: string | null;
  updatedAt: string;
}

export interface AdminSetting {
  key: string;
  group: string;
  labelFa: string;
  descriptionFa: string;
  labelEn: string;
  descriptionEn: string;
  type: "boolean" | "number" | "text";
  value: boolean | number | string;
  min?: number;
  max?: number;
  maxLength?: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

/** پلن در پنل ادمین؛ limits همان json دیتابیس است (سقف‌ها و عنوان فارسی). */
export interface AdminPlan {
  id: string;
  code: string;
  title: string;
  titleFa: string | null;
  interval: "monthly" | "yearly";
  priceRial: number;
  active: boolean;
  features: string[];
  limits: Record<string, unknown>;
  activeSubscribers: number;
  totalSubscribers: number;
  mrrRial: number;
}

export type RefundStatus = "requested" | "approved" | "sent" | "done" | "failed" | "rejected";

export interface Refund {
  id: string;
  paymentId: string;
  amountRial: number;
  reason: string;
  status: RefundStatus;
  gatewayRef: string | null;
  requestedBy: string;
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface AdminRefund extends Refund {
  payment: {
    id: string;
    amountRial: number;
    status: PaymentStatus;
    gateway: Gateway;
    refId: string | null;
    authority: string | null;
    cardPan: string | null;
    orderId: string;
  };
  userPhone: string | null;
  userEmail: string | null;
  requestedByName: string | null;
  approvedByName: string | null;
}

export interface AdminTeamMember {
  userId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  role: AdminRole;
  totpEnabled: boolean;
  active: boolean;
  createdAt: string | null;
  revokedAt: string | null;
}

export interface AdminOrder extends Order {
  kind: string;
  totalRial: number;
  phone: string | null;
  paidAt?: string | null;
  email?: string | null;
  planCode?: string | null;
  planInterval?: string | null;
  payment?: {
    id: string;
    status: PaymentStatus;
    gateway: Gateway;
    refId: string | null;
  } | null;
}

export type CouponStatus = "active" | "inactive" | "expired" | "exhausted";

export interface Coupon {
  id: string;
  code: string;
  percent: number | null;
  maxUses: number | null;
  used: number;
  expiresAt: string | null;
  active: boolean;
  status: CouponStatus;
  remainingUses: number | null;
  discountRial: number;
  paidOrders: number;
}

export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}

// ---------- فاز ۷: خانواده، معلم و گیمیفیکیشن ----------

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

export interface LeaderboardEntry {
  rank: number;
  name: string;
  avatar: "female" | "male" | null;
  xp: number;
  streakDays: number;
  isMe: boolean;
}

export interface LeaderboardMe {
  rank: number;
  xp: number;
  streakDays: number;
  inTop: boolean;
}

export interface LeaderboardResponse {
  enabled: boolean;
  items: LeaderboardEntry[];
  me: LeaderboardMe | null;
}

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unread: number;
}

export interface ConsentItem {
  document: string;
  version: string;
  method: string;
  acceptedAt: string;
}

export interface AdminOverview {
  totals: {
    users: number;
    newUsers7d: number;
    teachers: number;
    parents: number;
    materials: number;
    messages: number;
    aiEvents24h: number;
  };
  revenue: { last30d: number; last24h: number; allTime: number; paidOrders: number };
  tasks: {
    openSupport: number;
    pendingRoleRequests: number;
    pendingRefunds: number;
    pendingOrders: number;
    failedMaterials: number;
  };
  ai: { events24h: number; tokensIn24h: number; tokensOut24h: number };
  series: Array<{ day: string; signups: number; revenue: number; messages: number }>;
  recentAudit: Array<{
    id: number;
    action: string;
    entity: string | null;
    entityId: string | null;
    actorName: string | null;
    actorPhone: string | null;
    createdAt: string | null;
  }>;
}

export interface BroadcastResult {
  ok: boolean;
  recipients: number;
  campaignId: string | null;
}

export interface AuditLogItem {
  id: number;
  actorId: string | null;
  actorName: string | null;
  actorAvatar: "female" | "male" | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  diff: unknown;
  ip: string | null;
  createdAt: string | null;
}

export interface AuditLogPage {
  items: AuditLogItem[];
  nextCursor: string | null;
}

export interface AuditFilterOptions {
  actions: Array<{ action: string; count: number }>;
  entities: Array<{ entity: string; count: number }>;
}

export interface ParentTeacherMeta {
  parentEnabled: boolean;
  teacherEnabled: boolean;
  gamificationEnabled: boolean;
  subscriptionTransferEnabled: boolean;
  dailyChallengeEnabled: boolean;
  studyTimeEnabled: boolean;
  teacherLessonsEnabled: boolean;
  weeklyDigestEnabled: boolean;
}

export interface DailyChallenge {
  id: string;
  day: string;
  title: string;
  prompt: string;
  choices: string[];
  xpReward: number;
  status: "pending" | "completed";
  chosenIndex?: number | null;
  correctIndex?: number;
  correct?: boolean;
  explanation?: string;
  xpAwarded?: number;
  alreadyCompleted?: boolean;
}

export interface TeacherLessonPlan {
  objectives: string[];
  outline: string[];
  activities?: string[];
  assessment?: string;
}

export interface TeacherLessonQuizItem {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

export interface TeacherLesson {
  id: string;
  classId: string | null;
  title: string;
  grade: string | null;
  topic?: string | null;
  plan: TeacherLessonPlan;
  worksheet: Array<{ prompt: string; answer: string }>;
  quiz: TeacherLessonQuizItem[];
  createdAt: string | null;
  updatedAt?: string | null;
}

export interface ChildConsent {
  under13: boolean;
  needsConsent: boolean;
  parentEmailSet: boolean;
  consentAt: string | null;
}

export interface ParentChildProgress {
  totalPreps: number;
  totalTopics: number;
  masteredCount: number;
  learningCount: number;
  averageMasteryScore: number;
  plan: string | null;
  planEndsAt: string | null;
}

export interface ParentChild {
  linkId: string;
  linkedAt: string | null;
  weeklyDigestEnabled: boolean;
  lastDigestAt: string | null;
  child: { id: string; name: string | null; grade: string | null; role: string };
  streakDays: number;
  xp: number;
  studyMinutesLast7Days: number;
  badges: string[];
  progress: ParentChildProgress;
  consent: ChildConsent;
}

export interface ParentChildDetail extends ParentChild {
  topics: Array<{ title: string; prepTitle: string; mastery: string; masteryScore: number }>;
  recentQuizzes: Array<{ title: string; score: number | null; finishedAt: string | null }>;
  activityLast7Days: Array<{ day: string; events: number }>;
  studyTimeLast7Days: Array<{ day: string; minutes: number }>;
  totalStudyMinutesLast7Days: number;
  usageLast30Days: { events: number; tokensIn: number; tokensOut: number };
  lastDigest: { title: string; body: string | null; createdAt: string | null } | null;
}

export interface ParentalControls {
  childId: string;
  blockedTopics: string[];
  crisisAlertsEnabled: boolean;
  updatedAt?: string | null;
}

export interface LinkedParent {
  linkId: string;
  linkedAt: string | null;
  parent: { id: string; name: string | null };
}

export interface RoleRequest {
  id: string;
  role: string;
  note: string | null;
  status: string;
  reviewNote?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
}

export interface AdminFamilyLink {
  id: string;
  status: "active" | "revoked";
  createdAt: string | null;
  revokedAt: string | null;
  weeklyDigestEnabled: boolean;
  lastDigestAt: string | null;
  parent: { id: string; name: string | null; phone: string | null; email: string | null };
  child: { id: string; name: string | null; phone: string | null; email: string | null };
}

export interface WeeklyDigestRunSummary {
  enabled: boolean;
  checked: number;
  sent: number;
  notifications: number;
  emailsSent: number;
  skipped: number;
  failed: number;
}

export interface AdminRoleRequest {
  id: string;
  userId: string;
  userName: string | null;
  userPhone: string | null;
  userEmail: string | null;
  userRole: Role;
  role: string;
  note: string | null;
  status: string;
  reviewNote: string | null;
  reviewerName: string | null;
  createdAt: string | null;
  reviewedAt: string | null;
}

export interface TeacherClassSummary {
  id: string;
  name: string;
  memberCount: number;
  createdAt: string | null;
}

export interface TeacherClassMember {
  student: { id: string; name: string | null; grade: string | null };
  joinedAt: string | null;
  streakDays: number;
  xp: number;
  badges: string[];
  masteredCount: number;
  totalTopics: number;
  averageMasteryScore: number;
  lastQuizScore: number | null;
}

export interface TeacherWeakPoint {
  prompt: string;
  studentsCount: number;
  wrongTotal: number;
}

export interface TeacherClassWeakPoints {
  available: boolean;
  minStudents: number;
  items: TeacherWeakPoint[];
}

export interface TeacherClassDetail {
  id: string;
  name: string;
  createdAt: string | null;
  weakPoints?: TeacherClassWeakPoints;
  members: TeacherClassMember[];
}

export interface MyClassMembership {
  id: string;
  name: string;
  teacherId: string;
  teacherName: string | null;
  joinedAt: string | null;
}

export interface ArchiveExamSummary {
  id: string;
  slug: string;
  nameFa: string;
  nameEn: string | null;
  country: string | null;
  grade: string | null;
  examType: string | null;
  description: string | null;
  topics: string[];
  durationMinutes: number;
  questionCount: number;
  version: number;
  publishedAt: string | null;
}

export interface ArchiveCatalogResponse {
  enabled: boolean;
  items: ArchiveExamSummary[];
  filters: { grades: string[]; countries: string[] };
}

export interface ArchiveSampleQuestion {
  id: string;
  prompt: string;
  options: string[];
  difficulty: number;
  year: number | null;
  correctIndex: number | null;
  explanation: string | null;
}

export interface ArchiveExamDetail {
  exam: ArchiveExamSummary & { instructions: string | null };
  topics: string[];
  sampleQuestions: ArchiveSampleQuestion[];
}

export interface ArchiveAttemptQuestion {
  id: string;
  prompt: string;
  options: string[];
  difficulty: number;
  year: number | null;
}

export interface ArchiveAttemptStart {
  attemptId: string;
  exam: { slug: string; nameFa: string; durationMinutes: number; questionCount: number };
  questions: ArchiveAttemptQuestion[];
  startedAt: string;
  endsAt: string;
  serverTime: string;
}

export interface ArchiveAttemptState {
  attemptId: string;
  examId?: string;
  status?: "in_progress" | "submitted" | "expired";
  exam?: { slug: string; nameFa: string; durationMinutes: number };
  questions?: ArchiveAttemptQuestion[];
  answers?: Record<string, number>;
  startedAt: string;
  endsAt: string;
  serverTime?: string;
  finalized: boolean;
  score?: number;
  correctCount?: number;
  totalCount?: number;
  answeredCount?: number;
  submittedAt?: string | null;
  durationSeconds?: number | null;
}

export interface ArchiveAttemptResult {
  attemptId: string;
  examId?: string;
  status: "in_progress" | "submitted" | "expired";
  score: number;
  correctCount: number;
  totalCount: number;
  answeredCount: number;
  startedAt: string;
  endsAt: string;
  submittedAt: string | null;
  durationSeconds: number | null;
  alreadySubmitted?: boolean;
}

export interface ArchiveReviewQuestion {
  id: string;
  prompt: string;
  options: string[];
  orderIdx: number;
  difficulty: number;
  year: number | null;
  explanation: string | null;
  selectedIndex: number | null;
  correctIndex: number;
  isCorrect: boolean;
}

export interface ArchiveReview extends ArchiveAttemptResult {
  exam: { slug: string; nameFa: string; durationMinutes: number };
  questions: ArchiveReviewQuestion[];
}

export interface ArchiveAttemptListItem extends ArchiveAttemptResult {
  examSlug: string;
  examNameFa: string;
  examDurationMinutes: number;
}

export interface ContentExam {
  id: string;
  slug: string;
  nameFa: string;
  nameEn: string | null;
  country: string | null;
  grade: string | null;
  examType: string | null;
  description: string | null;
  instructions: string | null;
  durationMinutes: number;
  topics: string[];
  isActive: boolean;
  version: number;
  publishedAt: string | null;
  deletedAt: string | null;
  archiveReason: string | null;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ContentExamQuestion {
  id?: string;
  prompt: string;
  options: string[];
  answer: number | { correct: number };
  explanation: string | null;
  difficulty: number;
  year: number | null;
  order_idx?: number;
  orderIdx?: number;
}

export interface ContentExamDetail {
  exam: ContentExam;
  questions: ContentExamQuestion[];
  versions: Array<{
    version: number;
    reason: string | null;
    created_by: string | null;
    created_by_name?: string | null;
    created_at: string;
    snapshot?: unknown;
  }>;
}

export interface ContentImportPreview {
  format: "json" | "markdown";
  summary: { create: number; update: number; errors: number; totalQuestions: number };
  create: Array<{ slug: string; nameFa: string; questionCount: number; durationMinutes: number }>;
  update: Array<{ slug: string; nameFa: string; questionCount: number; existingVersion: number; changes: string[] }>;
  errors: Array<{ path: string; message: string }>;
}

export interface ContentImportJob {
  id: string;
  kind: string;
  format: "json" | "markdown";
  filename: string | null;
  status: "preview" | "queued" | "processing" | "completed" | "failed" | "cancelled";
  error: string | null;
  previewSummary: { create?: number; update?: number; errors?: number; totalQuestions?: number } | null;
  report: {
    summary?: { created: number; updated: number; skipped: number; failed: number; questions: number; errors: number };
    rows?: Array<{ slug: string; status: string; message?: string; version?: number; questionCount?: number }>;
    errors?: Array<{ path: string; message: string }>;
    completedAt?: string;
  } | null;
  preview?: ContentImportPreview | null;
  createdAt: string | null;
  completedAt: string | null;
}

export interface ContentArchiveRequest {
  id: string;
  exam_id: string;
  reason: string;
  requested_by: string;
  status: "pending" | "approved" | "rejected" | "executed";
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  slug: string;
  name_fa: string;
  requested_by_name?: string | null;
  requested_by_phone?: string | null;
  decided_by_name?: string | null;
}

export interface ContentExamListResponse {
  items: ContentExam[];
  total: number;
  counts: { all: number; active: number; inactive: number; archived: number; questions: number };
}

export interface ContentArchiveRequestListResponse {
  items: ContentArchiveRequest[];
  total: number;
  counts: { all: number; pending: number; executed: number; rejected: number };
}

export interface OpsHealth {
  status: string;
  time: string;
  db: { ok: boolean; latencyMs: number };
  process: { uptimeSeconds: number; nodeVersion: string; rssBytes: number; heapUsedBytes: number };
  payments: { pending: number; activeSubscriptions: number };
  archive: { activeExams: number; archivedExams: number; pendingArchiveRequests: number; inProgressAttempts: number };
  imports: { pending: number; failed: number };
  notifications: { outboxPending: number };
  queues: { transport: string; names: string[] };
}

// ---------- خلاصهٔ زمان مطالعه (فاز بازطراحی) ----------

export interface StudySummaryDay {
  day: string;
  seconds: number;
  minutes: number;
}

export interface StudySummary {
  enabled: boolean;
  days: StudySummaryDay[];
  totalSeconds: number;
  totalMinutes: number;
  todaySeconds: number;
  todayMinutes: number;
}

export interface DailyChallengeToday {
  enabled: boolean;
  challenge: DailyChallenge | null;
}

export type SupportCategory = "account" | "billing" | "learning" | "technical" | "privacy" | "other";
export type SupportStatus = "open" | "answered" | "closed";

export interface SupportRequest {
  id: string;
  category: SupportCategory;
  subject: string;
  message: string;
  contactEmail: string | null;
  status: SupportStatus;
  adminNote: string | null;
  userReply: string | null;
  userRepliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminFeedbackItem {
  id: string;
  messageId: string;
  rating: number;
  comment: string | null;
  status: "new" | "reviewed" | "dismissed";
  messageContent: string;
  threadTitle: string | null;
  userName: string | null;
  userPhone: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSupportRequest extends SupportRequest {
  userId: string;
  userName: string | null;
  userPhone: string | null;
  userEmail: string | null;
  handledByName: string | null;
}

export interface AdminAiModel {
  name: string;
  upstream: string;
  mode: string;
  id?: string | null;
  provider?: string;
  apiBase?: string | null;
  dbModel?: boolean;
  inputCostPerToken?: number | null;
  outputCostPerToken?: number | null;
}

export interface AdminAiStatus {
  healthy: boolean;
  dbConnected: boolean;
  models: AdminAiModel[];
  keysCount: number;
  error: string | null;
}

export interface AdminAiKey {
  id: string;
  alias: string;
  maskedKey: string;
  models: string[];
  spendUsd: number;
  maxBudgetUsd: number | null;
  rpmLimit: number | null;
  tpmLimit: number | null;
  blocked: boolean;
  budgetDuration: string | null;
  createdAt: string | null;
}

export interface AdminAiUsageRow {
  day: string;
  panel: string;
  model: string;
  user: string;
  requests: number;
  tokensIn: number;
  tokensOut: number;
  tokens: number;
  toman: number;
}

export interface AdminAiUsageGroup {
  key: string;
  requests: number;
  tokens: number;
  toman: number;
}

export interface AdminAiUsageUser {
  userId: string;
  name: string;
  requests: number;
  tokens: number;
  toman: number;
}

export interface AdminAiUsage {
  days: number;
  rate: number;
  rows: AdminAiUsageRow[];
  totals: { requests: number; tokens: number; toman: number };
  byDay: AdminAiUsageGroup[];
  byModel: AdminAiUsageGroup[];
  byPanel: AdminAiUsageGroup[];
  byUser: AdminAiUsageUser[];
}

export interface NotebookFolder {
  id: string;
  name: string;
  parentId: string | null;
  color: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotebookNote {
  id: string;
  folderId: string | null;
  title: string;
  body: string;
  bodyFormat: "markdown" | "plain";
  tags: string[];
  isPinned: boolean;
  source: "manual" | "chat" | "quiz" | "book" | "material";
  sourceRef: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotebookAttachment {
  id: string;
  kind: "text" | "url" | "material";
  label: string;
  content: string | null;
  materialId: string | null;
  createdAt: string;
}

export interface NotebookNoteDetail extends NotebookNote {
  attachments: NotebookAttachment[];
  links: Array<{ id: string; target: string; targetId: string }>;
  revisions: Array<{ version: number; title: string; body: string; tags: string[]; createdAt: string }>;
}

export interface NotebookNotePage {
  items: NotebookNote[];
  limit: number;
  offset: number;
}

export interface NotebookTag {
  tag: string;
  count: number;
}

export interface KonkurSection {
  key: string;
  titleFa: string;
  questionCount: number;
  minutes: number;
}

export interface KonkurBlueprint {
  id: string;
  slug: string;
  titleFa: string;
  titleEn: string;
  examGroup: string;
  version: number;
  status: "draft" | "published" | "retired";
  durationMin: number;
  totalQuestions: number;
  rules: { calculator?: boolean; negativeMarkPerWrong?: number; allowBacktrack?: boolean };
  sections: KonkurSection[];
  scoringPolicy: string;
  /** فقط در پاسخ ادمین: آیا Snapshot نخست این نسخه ساخته شده است. */
  hasSnapshot?: boolean;
  publishedAt: string | null;
  retiredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KonkurAttempt {
  id: string;
  blueprintId: string;
  blueprintVersion: number;
  status: "in_progress" | "submitted" | "graded" | "abandoned";
  startedAt: string;
  endsAt: string;
  lastSavedAt: string;
  autosaveSeq: number;
  submittedAt: string | null;
  gradedAt: string | null;
  score: number | null;
  rawScore: number | null;
  maxRawScore: number | null;
  remainingSeconds: number;
}

export interface KonkurQuestion {
  id: string;
  prompt: string;
  options: string[];
  sectionKey: string;
  subjectId: string;
  topicId: string | null;
  difficulty: "easy" | "medium" | "hard";
  scoreMax: number;
}

export interface KonkurDraftAnswer {
  questionId: string;
  selected: number | null;
  timeSpentSec?: number;
  savedAt: string;
}

export interface KonkurAttemptView {
  attempt: KonkurAttempt;
  questions: KonkurQuestion[];
  answers: KonkurDraftAnswer[];
  resumed?: boolean;
}

export interface KonkurAnswerSheetItem {
  questionId: string;
  sectionKey: string;
  subjectId: string;
  topicId: string | null;
  difficulty: string;
  selected: string | null;
  correct: string;
  isCorrect: boolean | null;
  scoreAwarded: number;
  scoreMax: number;
  timeSpentSec: number | null;
}

export interface KonkurResult {
  score: number;
  rawScore: number;
  maxRawScore: number;
  counts: { correct: number; wrong: number; blank: number };
  bySubject: Record<string, { correct: number; wrong: number; blank: number }>;
  byDifficulty: Record<string, { correct: number; total: number }>;
  weakTopics: Array<{ topicId: string; correct: number; total: number }>;
  items: KonkurAnswerSheetItem[];
  gradedAt: string;
  scoringPolicy: string;
  disclaimerFa: string;
  disclaimerEn: string;
}

export interface KonkurSubmitResponse {
  attempt: KonkurAttempt;
  result: KonkurResult;
  alreadySubmitted?: boolean;
}

export interface KonkurResultView {
  attempt: KonkurAttempt;
  result: KonkurResult;
  rankEstimate: {
    low: number | null;
    high: number | null;
    confidence: string;
    modelVersion: string;
    noteFa: string;
    noteEn: string;
    disclaimerFa: string;
    disclaimerEn: string;
  } | null;
}

export interface KonkurAdminStats {
  blueprints: number;
  published: number;
  attempts: number;
  inProgress: number;
  graded: number;
  students: number;
  avgScore: number;
  graded7d: number;
  openAnomalies: number;
  answerItems: number;
}

/* ===== DANA-COUNSEL-20 ===== */

export interface CounselSource {
  id: string;
  code: string;
  title: string;
  publisher: string;
  sourceUrl: string;
  sourceKind: "official" | "demo" | "secondary";
  label: "OFFICIAL" | "DEMO" | "SECONDARY";
  version: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: "draft" | "approved" | "retired";
  verificationNote: string;
  verifiedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CounselProgram {
  id: string;
  sourceId: string;
  source: {
    id: string;
    code: string;
    title: string;
    publisher: string;
    sourceUrl: string;
    sourceKind: "official" | "demo" | "secondary";
    version: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    verifiedAt: string | null;
    status: "draft" | "approved" | "retired";
    label: "OFFICIAL" | "DEMO" | "SECONDARY";
  } | null;
  slug: string;
  titleFa: string;
  titleEn: string;
  degreeLevel: string;
  examGroup: string;
  studyField: string;
  university: string;
  city: string;
  province: string;
  capacity: number | null;
  cutoffRankMin: number | null;
  cutoffRankMax: number | null;
  prerequisites: string[];
  notes: string;
  status: "draft" | "published" | "retired";
  version: number;
  provisional: boolean;
  publishedAt: string | null;
  retiredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CounselProfile {
  consent: boolean;
  consentVersion?: string;
  interests: string[];
  preferredFields: string[];
  preferredCities: string[];
  selfReported: { rankEstimate?: number | null; examPercent?: number | null; gpa?: number | null };
  priorities: { field?: number; city?: number; university?: number; cost?: number; prestige?: number };
  constraints: {
    province?: string | null;
    allowedDegreeLevels?: string[];
    maxTuitionRial?: number | null;
    onlyWithDorm?: boolean;
  };
  updatedAt: string | null;
}

export interface CounselRecommendationOption {
  programId: string;
  slug: string;
  titleFa: string;
  titleEn: string;
  university: string;
  city: string;
  province: string;
  degreeLevel: string;
  studyField: string;
  capacity?: number | null;
  cutoffRankMin?: number | null;
  cutoffRankMax?: number | null;
  score: number;
  reasons: string[];
  strengths: string[];
  weaknesses: string[];
  tradeoffs: string[];
  uncertainty: string;
  source: {
    id: string;
    code: string;
    title: string;
    publisher?: string;
    sourceUrl?: string;
    sourceKind?: string;
    version?: string;
    verifiedAt?: string | null;
    effectiveFrom?: string;
    effectiveTo?: string | null;
    label: "OFFICIAL" | "DEMO" | "SECONDARY";
  };
  effectiveFrom?: string;
  validUntil: string | null;
  provisional: boolean;
}

export interface CounselRecommendation {
  id: string;
  userId?: string;
  dataQuality: "verified" | "demo" | "insufficient";
  provisional: boolean;
  label: "VERIFIED_SOURCE" | "DEMO_PROVISIONAL" | "INSUFFICIENT_DATA";
  algorithmVersion: string;
  profileSnapshot?: Record<string, unknown>;
  options: CounselRecommendationOption[];
  uncertainty?: Record<string, unknown>;
  disclaimerFa: string;
  disclaimerEn: string;
  createdAt: string;
}

export interface CounselDispute {
  id: string;
  userId?: string;
  programId: string | null;
  sourceId: string | null;
  kind: string;
  message: string;
  status: "open" | "resolved" | "rejected";
  resolution: string;
  resolvedBy?: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface CounselAdminStats {
  sources: number;
  approvedSources: number;
  demoSources: number;
  programs: number;
  publishedPrograms: number;
  consentedProfiles: number;
  recommendations: number;
  provisionalRecommendations: number;
  openDisputes: number;
}

/* ===== DANA-VIDEO-LIB-21 ===== */

export interface VideoTranscriptSegment {
  id: string;
  videoId: string;
  startSeconds: number;
  endSeconds: number;
  text: string;
  orderIdx: number;
  video?: {
    id: string;
    slug: string | null;
    titleFa: string;
    titleEn: string;
    durationSeconds: number;
  };
}

export interface VideoProgress {
  positionSeconds: number;
  watchedSeconds: number;
  completed: boolean;
  lastWatchedAt: string | null;
  updatedAt?: string | null;
  countsTowardMastery: boolean;
}

export interface LibraryVideo {
  id: string;
  slug: string;
  titleFa: string;
  titleEn: string;
  description: string;
  provider: "embed" | "mp4" | "hls" | "youtube" | "aparat" | "local";
  sourceUrl: string;
  embedUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number;
  language: "fa" | "en" | "other";
  subjectSlug: string | null;
  gradeLevel: string | null;
  curriculum: {
    bookId: string | null;
    chapterId: string | null;
    lessonId: string | null;
    curriculumNode: string;
    bookTitle: string | null;
    chapterTitle: string | null;
    lessonTitle: string | null;
  };
  topic: string;
  level: "intro" | "practice" | "review" | "advanced";
  ageMin: number | null;
  ageMax: number | null;
  rightsStatus: "pending" | "verified" | "expired" | "revoked";
  rightsType: "licensed" | "creative_commons" | "public_domain" | "embed_allowed" | "ai_generated";
  rightsLicense: string;
  rightsHolder: string;
  rightsExpiresAt: string | null;
  attributionText: string;
  status: "draft" | "in_review" | "published" | "unpublished" | "withdrawn";
  version: number;
  qualityStatus: "unreviewed" | "approved" | "needs_fix" | "rejected";
  isAiGenerated: boolean;
  aiLabel: "AI_GENERATED" | null;
  publishedAt: string | null;
  withdrawnAt: string | null;
  transcriptCount: number;
  matchedTranscriptCount?: number;
  progress?: VideoProgress;
  rightsEvidenceUrl?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  aiJobId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface LibraryVideoDetail {
  video: LibraryVideo;
  transcript: VideoTranscriptSegment[];
  progress: VideoProgress;
}

export interface VideoLibraryStats {
  total: number;
  published: number;
  publishedWithValidRights: number;
  pendingRights: number;
  revokedOrExpired: number;
  withdrawn: number;
  aiGenerated: number;
  transcriptSegments: number;
  progressRows: number;
}

/* ===== DANA-VIDEO-AI-22 ===== */

export interface VideoAiConfig {
  enabled: boolean;
  maxCostPerJobRial: number;
  dailyBudgetRial: number;
  maxDailyJobsPerUser: number;
  maxConcurrentJobs: number;
  providers: string[];
  models: string[];
  humanReviewRequired: boolean;
}

export interface VideoAiSourceOption {
  id: string;
  kind: "book_lesson" | "official_exam_question" | "video_item";
  title: string;
  subtitle: string;
  curriculumNode: string;
}

export interface VideoAiSources {
  bookLessons: VideoAiSourceOption[];
  officialQuestions: VideoAiSourceOption[];
  videos: VideoAiSourceOption[];
}

export type VideoAiJobStatus =
  | "queued"
  | "script_ready"
  | "storyboard_ready"
  | "preview_ready"
  | "checks_passed"
  | "in_review"
  | "approved"
  | "rejected"
  | "published"
  | "cancelled"
  | "failed";

export interface VideoAiStoryboardScene {
  index: number;
  startSec: number;
  endSec: number;
  scene: string;
  narration: string;
  visualPrompt: string;
  assetRefs: string[];
}

export interface VideoAiAsset {
  id: string;
  kind: string;
  label: string;
  provenance: string;
}

export interface VideoAiChecks {
  passed?: boolean;
  sourceAttached?: boolean;
  scriptNonEmpty?: boolean;
  storyboardHasScenes?: boolean;
  durationAligned?: boolean;
  attributionIncluded?: boolean;
  aiDisclosureIncluded?: boolean;
  costWithinBudget?: boolean;
  notes?: string[];
}

export interface VideoAiJob {
  id: string;
  title: string;
  brief: string;
  language: "fa" | "en";
  targetDurationSec: number;
  sourceKind: "book_lesson" | "official_exam_question" | "video_item";
  sourceId: string;
  sourceTitle: string;
  sourceProvenance: Record<string, unknown>;
  curriculumNode: string;
  status: VideoAiJobStatus;
  script: string;
  storyboard: VideoAiStoryboardScene[];
  assets: VideoAiAsset[];
  previewMarkup: string;
  checks: VideoAiChecks;
  checksPassed: boolean;
  provider: string;
  model: string;
  promptVersion: string;
  estimatedCostRial: number;
  actualCostRial: number;
  budgetCapRial: number;
  idempotencyKey: string | null;
  createdBy: string;
  reviewedBy: string | null;
  reviewNotes: string;
  reviewedAt: string | null;
  publishedVideoId: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  errorMessage: string | null;
  attemptCount: number;
  isAiGenerated: true;
  aiLabel: "AI_GENERATED";
  createdAt: string;
  updatedAt: string;
}

export interface VideoAiJobEvent {
  id: string;
  jobId: string;
  fromStatus: string | null;
  toStatus: string;
  actorId: string | null;
  note: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface MistakeEntry {
  id: string;
  quizId: string;
  questionId: string;
  topicId: string | null;
  questionType: string;
  prompt: string;
  options: unknown;
  explanation: string | null;
  wrongCount: number;
  correctStreak: number;
  resolvedAt: string | null;
  lastWrongAt: string;
  errorType: ErrorType | null;
}

export type ErrorType = "careless" | "concept" | "misread";

export interface MistakesStats {
  open: number;
  resolved: number;
  totalWrong: number;
  byErrorType: Record<ErrorType, number>;
}

export interface MistakePracticeResponse {
  quizId: string;
  questionCount: number;
}

export interface DiagnosticCreateResponse {
  id: string;
  quizId: string;
  questionCount: number;
  examDate: string | null;
}

export interface DiagnosticWeakTopic {
  title: string;
  summary?: string;
  weight?: number;
}

export interface DiagnosticAssessment {
  id: string;
  quizId: string;
  materialIds: string[];
  examDate: string | null;
  status: "in_progress" | "completed";
  score: number | null;
  weakTopics: DiagnosticWeakTopic[];
  suggestedPlanId: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface DiagnosticPlanResponse {
  planId: string;
  examDate: string | null;
}

export interface StagedHintResponse {
  questionId: string;
  hint: string;
  nextSteps: string[];
}

export interface WritingCriterion {
  criterion: string;
  max: number;
  given: number;
  why?: string;
}

export interface WritingSubmission {
  id: string;
  materialId: string | null;
  topic: string;
  text: string;
  wordCount: number;
  score: number;
  feedback: string;
  perCriterion: WritingCriterion[];
  createdAt: string;
  sharedWithTeacher: boolean;
  teacherFeedback: string | null;
  teacherScore: number | null;
  teacherReviewedAt: string | null;
}

export interface TeacherClassWritingItem {
  id: string;
  studentId: string;
  studentName: string | null;
  topic: string;
  text: string;
  wordCount: number;
  score: number;
  feedback: string;
  teacherFeedback: string | null;
  teacherScore: number | null;
  teacherReviewedAt: string | null;
  createdAt: string | null;
}

export interface DailyReviewItem {
  kind: "flashcards" | "mistakes" | "weak_topic" | "writing";
  count: number;
  href: string;
  title?: string;
  sample: string[];
}

export interface DailyReviewResponse {
  date: string;
  items: DailyReviewItem[];
}

export interface ReminderSettings {
  enabled: boolean;
  maxPerWeek: number;
  quietStart: number;
  quietEnd: number;
  lastSentAt: string | null;
  available: boolean;
}

export interface ConceptMapLink {
  topic: string;
  prerequisite: string;
  isWeak: boolean;
}

export interface ConceptMapResponse {
  examPrepId: string;
  weakTopics: string[];
  links: ConceptMapLink[];
}

export interface OfflinePack {
  generatedAt: string;
  sizeBytes: number;
  weakTopics: Array<{ title: string }>;
  flashcards: Array<{ front: string; back: string }>;
  mistakes: Array<{ prompt: string; explanation: string | null }>;
  lessons: Array<{ title: string; content: string }>;
}

export interface VideoAiStats {
  jobs: number;
  queued: number;
  inReview: number;
  approved: number;
  published: number;
  cancelled: number;
  failed: number;
  estimatedCostRial: number;
  actualCostRial: number;
  actualCostTodayRial: number;
}
