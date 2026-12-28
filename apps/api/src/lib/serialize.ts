import { RoleSchema, type Role } from "@dana/shared";

/** نگاشت ردیف‌های دیتابیس به شکل پاسخ API. */

export type UserStatus = "active" | "suspended" | "deleted";

export interface UserRow {
  id: string;
  name: string | null;
  phone: string | null;
  email?: string | null;
  role: string;
  is_suspended?: boolean | null;
  deleted_at?: string | Date | null;
  grade_level?: string | null;
  birth_year?: number | null;
  /** ستون date از pg ممکن است Date باشد؛ مسیرهای پروفایل birth_date_text (cast متنی SQL) را هم می‌دهند. */
  birth_date?: string | Date | null;
  birth_date_text?: string | null;
  parent_email?: string | null;
  parent_consent_at?: string | Date | null;
  /** آواتار انتخابی: 'female' | 'male'؛ خالی یعنی حرف اول نام. */
  avatar?: string | null;
  province?: string | null;
  city?: string | null;
  school_name?: string | null;
  education_period?: string | null;
  study_branch?: string | null;
  study_field?: string | null;
  teaching_style?: string | null;
  academic_profile_completed_at?: string | Date | null;
  created_at: string | Date;
  plan?: string | null;
}

export function toIso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** کلید روز YYYY-MM-DD برای ستون date؛ متن SQL دقیق‌تر از Date فرایند است و اول گرفته می‌شود. */
export function formatDateKey(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const key = value.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null;
  }
  if (Number.isNaN(value.getTime())) return null;
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
}

/**
 * مبالغ در DB و محاسبات bigint هستند؛ در JSON به عدد صحیح ریال تبدیل می‌شوند.
 * برای مبالغ واقعی ایران (کمتر از ۲^۵۳) این تبدیل دقیق است.
 */
export function rialToJson(value: unknown): number {
  return Number(toBigInt(value));
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  if (phone.length < 8) return "***";
  return `${phone.slice(0, 4)}***${phone.slice(-4)}`;
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function userStatus(row: Pick<UserRow, "is_suspended" | "deleted_at">): UserStatus {
  if (row.deleted_at) return "deleted";
  if (row.is_suspended) return "suspended";
  return "active";
}

export function parseRole(value: string): Role {
  const parsed = RoleSchema.safeParse(value);
  return parsed.success ? parsed.data : "student";
}

export type UserAvatar = "female" | "male";

export function parseAvatar(value: string | null | undefined): UserAvatar | null {
  return value === "female" || value === "male" ? value : null;
}

export interface UserDto {
  id: string;
  name: string | null;
  phone: string | null;
  role: Role;
  status: UserStatus;
  grade: string | null;
  plan: string | null;
  avatar: UserAvatar | null;
  createdAt: string;
}

export function toUser(
  row: UserRow,
  options: { maskPhone?: boolean; maskEmail?: boolean; includePrivate?: boolean } = {},
): UserDto & {
  email?: string | null;
  birthYear?: number | null;
  birthDate?: string | null;
  parentEmail?: string | null;
  province?: string | null;
  city?: string | null;
  schoolName?: string | null;
  educationPeriod?: string | null;
  studyBranch?: string | null;
  studyField?: string | null;
  teachingStyle?: string | null;
  academicProfileCompletedAt?: string | null;
} {
  const dto: UserDto & {
    email?: string | null;
    birthYear?: number | null;
    birthDate?: string | null;
    parentEmail?: string | null;
    province?: string | null;
    city?: string | null;
    schoolName?: string | null;
    educationPeriod?: string | null;
    studyBranch?: string | null;
    studyField?: string | null;
    teachingStyle?: string | null;
    academicProfileCompletedAt?: string | null;
  } = {
    id: row.id,
    name: row.name && row.name.length > 0 ? row.name : null,
    phone: options.maskPhone ? maskPhone(row.phone) : row.phone,
    role: parseRole(row.role),
    status: userStatus(row),
    grade: row.grade_level ?? null,
    plan: row.plan ?? null,
    avatar: parseAvatar(row.avatar),
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
  };
  if (row.email !== undefined) {
    dto.email = options.maskEmail ? maskEmail(row.email) : (row.email ?? null);
  }
  // سال تولد و ایمیل والد فقط در پروفایل خود کاربر می‌آید (فاز ۷)، نه فهرست ادمین.
  if (options.includePrivate) {
    dto.birthYear = row.birth_year ?? null;
    dto.birthDate = formatDateKey(row.birth_date_text ?? row.birth_date);
    dto.parentEmail = row.parent_email ?? null;
    dto.province = row.province ?? null;
    dto.city = row.city ?? null;
    dto.schoolName = row.school_name ?? null;
    dto.educationPeriod = row.education_period ?? null;
    dto.studyBranch = row.study_branch ?? null;
    dto.studyField = row.study_field ?? null;
    dto.teachingStyle = row.teaching_style ?? "simple";
    dto.academicProfileCompletedAt = toIso(row.academic_profile_completed_at);
  }
  return dto;
}

export interface MaterialRow {
  id: string;
  user_id: string;
  title: string;
  kind: string;
  s3_key: string;
  mime: string;
  bytes: string | number;
  status: string;
  error?: string | null;
  /** نسخه روش تکه‌بندی: ۱ نویسه‌ای قدیمی، ۲ توکنی فعلی؛ در ردیف‌های قدیمی/تست‌ها ممکن است نباشد. */
  chunk_version?: number | string | null;
  created_at: string | Date;
}

export function toMaterial(row: MaterialRow): {
  id: string;
  title: string;
  mime: string;
  sizeBytes: number;
  /** قرارداد API در OpenAPI: وضعیت استخراج در دیتابیس با processing نمایش داده می‌شود. */
  status: string;
  error: string | null;
  createdAt: string;
} {
  return {
    id: row.id,
    title: row.title,
    mime: row.mime,
    sizeBytes: rialToJson(row.bytes),
    status: row.status === "extracting" ? "processing" : row.status,
    error: row.error ?? null,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
  };
}

export interface ThreadRow {
  id: string;
  user_id: string;
  title: string;
  mode?: string;
  pinned_at?: string | Date | null;
  created_at: string | Date;
  updated_at?: string | Date;
  last_message_at?: string | Date | null;
}

export function toThread(row: ThreadRow): {
  id: string;
  title: string;
  createdAt: string;
  lastMessageAt: string | null;
  pinned: boolean;
  pinnedAt: string | null;
} {
  const pinnedAt = toIso(row.pinned_at);
  return {
    id: row.id,
    title: row.title,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    lastMessageAt: toIso(row.last_message_at ?? row.updated_at),
    pinned: pinnedAt !== null,
    pinnedAt,
  };
}

export interface MessageRow {
  id: string;
  thread_id: string;
  role: string;
  content: string;
  attachments?: unknown;
  tokens_in?: number | null;
  tokens_out?: number | null;
  model?: string | null;
  created_at: string | Date;
  /** فقط در فهرست پیام‌ها: بازخورد خود کاربر به این پیام. */
  feedback_rating?: number | null;
  feedback_comment?: string | null;
}

/** پاسخ ناتمام (قطع/خطای تولید) در attachments با { partial: true } علامت می‌خورد. */
export function isPartialMessage(attachments: unknown): boolean {
  return (
    typeof attachments === "object" &&
    attachments !== null &&
    (attachments as { partial?: unknown }).partial === true
  );
}

/** ارجاع یک منبع پاسخ چت؛ عنوان و صفحه در زمان پاسخ ذخیره شده‌اند تا حذف بعدی ماده تاریخچه را خراب نکند. */
export interface ChatSource {
  index: number;
  materialId: string;
  title: string;
  page?: number;
}

/** منابع ذخیره‌شده در attachments پیام؛ شکل نامعتبر نیمی‌حذف می‌شود تا DTO همیشه سالم باشد. */
export function parseChatSources(attachments: unknown): ChatSource[] {
  if (typeof attachments !== "object" || attachments === null) return [];
  const raw = (attachments as { sources?: unknown }).sources;
  if (!Array.isArray(raw)) return [];
  const sources: ChatSource[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as { index?: unknown; materialId?: unknown; title?: unknown; page?: unknown };
    if (
      typeof record.index !== "number" ||
      !Number.isInteger(record.index) ||
      record.index < 1 ||
      typeof record.materialId !== "string" ||
      typeof record.title !== "string" ||
      record.title.length === 0
    ) {
      continue;
    }
    sources.push({
      index: record.index,
      materialId: record.materialId,
      title: record.title,
      ...(typeof record.page === "number" && Number.isInteger(record.page) && record.page >= 1
        ? { page: record.page }
        : {}),
    });
    if (sources.length >= 10) break;
  }
  return sources;
}

export interface ChatAttachmentMaterial {
  id: string;
  title: string;
}

/** فایل‌های پیوست پیام کاربر (فاز ۶)؛ شکل نامعتبر نیمی‌حذف می‌شود تا DTO همیشه سالم باشد. */
export function parseChatAttachmentMaterials(attachments: unknown): ChatAttachmentMaterial[] {
  if (typeof attachments !== "object" || attachments === null) return [];
  const raw = (attachments as { materials?: unknown }).materials;
  if (!Array.isArray(raw)) return [];
  const materials: ChatAttachmentMaterial[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as { id?: unknown; title?: unknown };
    if (typeof record.id === "string" && record.id.length > 0 && typeof record.title === "string" && record.title.length > 0) {
      materials.push({ id: record.id, title: record.title });
    }
  }
  return materials;
}

export function toChatMessage(row: MessageRow): {
  id: string;
  role: string;
  content: string;
  createdAt: string;
  partial: boolean;
  sources: ChatSource[];
  materials: ChatAttachmentMaterial[];
  feedback?: { rating: number; comment: string | null };
} {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    partial: isPartialMessage(row.attachments),
    sources: parseChatSources(row.attachments),
    materials: parseChatAttachmentMaterials(row.attachments),
    ...(row.feedback_rating != null
      ? { feedback: { rating: row.feedback_rating, comment: row.feedback_comment ?? null } }
      : {}),
  };
}

export interface PaymentRow {
  id: string;
  order_id: string;
  provider: string;
  status: string;
  amount_rial: string | number;
  authority?: string | null;
  ref_id?: string | null;
  card_pan?: string | null;
  created_at: string | Date;
  verified_at?: string | Date | null;
  card_id?: string | null;
  receipt_ref?: string | null;
  payer_card_last4?: string | null;
  receipt_note?: string | null;
  receipt_submitted_at?: string | Date | null;
  user_id?: string;
  phone?: string | null;
}

export function toPayment(row: PaymentRow): {
  id: string;
  orderId: string;
  gateway: string;
  amountRial: number;
  status: string;
  authority: string | null;
  refId: string | null;
  createdAt: string;
  verifiedAt: string | null;
  cardId: string | null;
  receiptRef: string | null;
  payerCardLast4: string | null;
  receiptNote: string | null;
  receiptSubmittedAt: string | null;
} {
  return {
    id: row.id,
    orderId: row.order_id,
    gateway: row.provider,
    amountRial: rialToJson(row.amount_rial),
    status: row.status,
    authority: row.authority ?? null,
    refId: row.ref_id ?? null,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    verifiedAt: toIso(row.verified_at),
    cardId: row.card_id ?? null,
    receiptRef: row.receipt_ref ?? null,
    payerCardLast4: row.payer_card_last4 ?? null,
    receiptNote: row.receipt_note ?? null,
    receiptSubmittedAt: toIso(row.receipt_submitted_at),
  };
}

export interface OrderRow {
  id: string;
  user_id: string;
  plan_id: string | null;
  kind: string;
  amount_rial: string | number;
  discount_rial: string | number;
  total_rial: string | number;
  status: string;
  meta?: unknown;
  created_at: string | Date;
  paid_at?: string | Date | null;
  plan_interval?: string | null;
  plan_code?: string | null;
}

export function toOrder(row: OrderRow): {
  id: string;
  planId: string | null;
  kind: string;
  amountRial: number;
  discountRial: number;
  totalRial: number;
  status: string;
  createdAt: string;
  paidAt: string | null;
} {
  return {
    id: row.id,
    planId: row.plan_id,
    kind: row.kind,
    amountRial: rialToJson(row.amount_rial),
    discountRial: rialToJson(row.discount_rial),
    totalRial: rialToJson(row.total_rial),
    status: row.status,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    paidAt: toIso(row.paid_at),
  };
}

export interface PlanRow {
  id: string;
  code: string;
  interval?: string | null;
  price_rial: string | number;
  title?: string | null;
  features?: unknown;
  active?: boolean | null;
  limits?: unknown;
}

const PLAN_TITLES: Record<string, string> = {
  free: "رایگان",
  plus: "پلاس",
  pro: "حرفه‌ای",
};

function intervalLabel(interval: string | null | undefined): string {
  if (interval === "year" || interval === "yearly") return "سالانه";
  return "ماهانه";
}

function intervalCode(interval: string | null | undefined): "monthly" | "yearly" {
  return interval === "year" || interval === "yearly" ? "yearly" : "monthly";
}

export function toPlan(row: PlanRow): {
  id: string;
  code: string;
  title: string;
  priceRial: number;
  interval: "monthly" | "yearly";
  features: string[];
} {
  const baseTitle = row.title && row.title.length > 0 ? row.title : (PLAN_TITLES[row.code] ?? row.code);
  // امکانات در DB داخل limits.features نگه داشته می‌شود؛ ستون features جدا وجود ندارد.
  const rawFeatures = Array.isArray(row.features)
    ? row.features
    : Array.isArray((row.limits as { features?: unknown } | null)?.features)
      ? ((row.limits as { features: unknown[] }).features)
      : [];
  const features = rawFeatures.filter((item): item is string => typeof item === "string");
  return {
    id: row.id,
    code: row.code,
    title: `${baseTitle} ${intervalLabel(row.interval)}`.trim(),
    priceRial: rialToJson(row.price_rial),
    interval: intervalCode(row.interval),
    features,
  };
}
