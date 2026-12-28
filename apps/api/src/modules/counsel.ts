import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import type { Db } from "../db.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser, normalizeAdminReason } from "../lib/auth.js";
import { badRequest, conflict, forbidden, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * DANA-COUNSEL-20 — مشاوره و انتخاب رشته به‌عنوان تصمیم‌یار (نه تصمیم‌گیر).
 *
 * - ورودی دانش‌آموز فقط با رضایت صریح ذخیره می‌شود و تاریخچهٔ پروفایل افزایشی است.
 * - فقط برنامهٔ منتشرشده متصل به منبع تأییدشده و در بازهٔ اعتبار در خروجی می‌آید.
 * - خروجی همیشه شامل دلیل، قوت، ضعف، ریسک/معاوضه، عدم‌قطعیت و منبع/تاریخ اعتبار است.
 * - دادهٔ DEMO هرگز «تأییدشده» گزارش نمی‌شود؛ خروجی مبتنی بر آن provisional است.
 * - هیچ مسیر عمومی ادعای تضمین قبولی ندارد و دادهٔ رسمی در این فایل ساخته نمی‌شود.
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");
const IdParams = z.object({ id: Uuid });

const TextList = z.array(z.string().trim().min(1).max(80)).max(20);

const ProfileInput = z.object({
  interests: TextList.default([]),
  preferredFields: TextList.default([]),
  preferredCities: TextList.default([]),
  selfReported: z
    .object({
      gpa: z.number().min(0).max(20).optional(),
      examPercent: z.number().min(0).max(100).optional(),
      rankEstimate: z.number().int().min(1).max(1_000_000).optional(),
    })
    .default({}),
  priorities: z
    .object({
      field: z.number().int().min(1).max(5).optional(),
      city: z.number().int().min(1).max(5).optional(),
      university: z.number().int().min(1).max(5).optional(),
      cost: z.number().int().min(1).max(5).optional(),
      prestige: z.number().int().min(1).max(5).optional(),
    })
    .default({}),
  constraints: z
    .object({
      province: z.string().trim().max(80).optional(),
      allowedDegreeLevels: z
        .array(z.enum(["associate", "bachelor", "master", "phd", "integrated"]))
        .max(5)
        .optional(),
      maxTuitionRial: z.number().int().min(0).max(1_000_000_000_000).optional(),
      onlyWithDorm: z.boolean().optional(),
    })
    .default({}),
  consent: z.boolean(),
  consentVersion: z.string().trim().min(1).max(60).default("counsel-consent-v1"),
});

const ListQuery = z.object({
  q: z.string().trim().max(120).optional(),
  field: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  degreeLevel: z.enum(["associate", "bachelor", "master", "phd", "integrated"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});

const DisputeInput = z.object({
  programId: Uuid.nullish(),
  sourceId: Uuid.nullish(),
  kind: z.enum(["data_error", "source_issue", "other"]).default("data_error"),
  message: z.string().trim().min(10, "توضیح خطا دست‌کم ۱۰ نویسه است").max(2000),
});

const SourceInput = z.object({
  code: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,60}$/, "کد منبع باید لاتین کوچک و خط تیره باشد"),
  title: z.string().trim().min(1).max(240),
  publisher: z.string().trim().min(1).max(200),
  sourceUrl: z.string().url().max(1000),
  sourceKind: z.enum(["official", "demo", "secondary"]).default("official"),
  version: z.string().trim().min(1).max(40).default("1"),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ باید YYYY-MM-DD باشد"),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ باید YYYY-MM-DD باشد").nullish(),
  verificationNote: z.string().trim().max(1000).optional(),
});

const ApproveInput = z.object({
  verificationNote: z.string().trim().min(5).max(1000).optional(),
  verifiedAt: z.string().datetime().optional(),
});

const ProgramFields = {
  sourceId: Uuid,
  slug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,60}$/, "شناسه برنامه باید لاتین کوچک و خط تیره باشد"),
  titleFa: z.string().trim().min(1).max(240),
  titleEn: z.string().trim().min(1).max(240),
  degreeLevel: z.enum(["associate", "bachelor", "master", "phd", "integrated"]).default("bachelor"),
  examGroup: z.string().trim().max(80).default(""),
  studyField: z.string().trim().max(120).default(""),
  university: z.string().trim().min(1).max(200),
  city: z.string().trim().max(80).default(""),
  province: z.string().trim().max(80).default(""),
  capacity: z.number().int().min(0).max(1_000_000).nullish(),
  cutoffRankMin: z.number().int().min(1).max(1_000_000).nullish(),
  cutoffRankMax: z.number().int().min(1).max(1_000_000).nullish(),
  prerequisites: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  notes: z.string().trim().max(4000).default(""),
  version: z.number().int().min(1).max(10_000).default(1),
};

const ProgramCreate = z.object(ProgramFields);

const ProgramUpdate = z
  .object({
    titleFa: z.string().trim().min(1).max(240).optional(),
    titleEn: z.string().trim().min(1).max(240).optional(),
    degreeLevel: z.enum(["associate", "bachelor", "master", "phd", "integrated"]).optional(),
    examGroup: z.string().trim().max(80).optional(),
    studyField: z.string().trim().max(120).optional(),
    university: z.string().trim().min(1).max(200).optional(),
    city: z.string().trim().max(80).optional(),
    province: z.string().trim().max(80).optional(),
    capacity: z.number().int().min(0).max(1_000_000).nullish(),
    cutoffRankMin: z.number().int().min(1).max(1_000_000).nullish(),
    cutoffRankMax: z.number().int().min(1).max(1_000_000).nullish(),
    prerequisites: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
    notes: z.string().trim().max(4000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "هیچ تغییری ارسال نشده است." });

const AdminSourceQuery = z.object({
  status: z.enum(["draft", "approved", "retired"]).optional(),
  kind: z.enum(["official", "demo", "secondary"]).optional(),
});

const AdminProgramQuery = z.object({
  status: z.enum(["draft", "published", "retired"]).optional(),
  sourceId: Uuid.optional(),
});

const DisputeResolve = z.object({
  status: z.enum(["resolved", "rejected"]),
  resolution: z.string().trim().min(5).max(2000),
});

interface SourceRow {
  id: string;
  code: string;
  title: string;
  publisher: string;
  source_url: string;
  source_kind: "official" | "demo" | "secondary";
  version: string;
  effective_from: string | Date;
  effective_to: string | Date | null;
  verified_at: Date | null;
  verification_note: string;
  status: "draft" | "approved" | "retired";
  reviewed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface ProgramRow {
  id: string;
  source_id: string;
  slug: string;
  title_fa: string;
  title_en: string;
  degree_level: string;
  exam_group: string;
  study_field: string;
  university: string;
  city: string;
  province: string;
  capacity: number | null;
  cutoff_rank_min: number | null;
  cutoff_rank_max: number | null;
  prerequisites: unknown;
  notes: string;
  status: "draft" | "published" | "retired";
  version: number;
  published_at: Date | null;
  retired_at: Date | null;
  created_at: Date;
  updated_at: Date;
  source_code?: string;
  source_title?: string;
  source_publisher?: string;
  source_url?: string;
  source_kind?: "official" | "demo" | "secondary";
  source_version?: string;
  source_effective_from?: string | Date;
  source_effective_to?: string | Date | null;
  source_verified_at?: Date | null;
  source_status?: string;
}

export interface ProfileRow {
  user_id: string;
  interests: string[];
  preferred_fields: string[];
  preferred_cities: string[];
  self_reported: Record<string, unknown>;
  priorities: Record<string, number>;
  constraints: Record<string, unknown>;
  consent: boolean;
  consent_at: Date | null;
  consent_version: string;
  updated_at: Date;
}

interface RecommendationRow {
  id: string;
  profile_snapshot: unknown;
  algorithm_version: string;
  options: unknown;
  uncertainty: unknown;
  data_quality: "verified" | "demo" | "insufficient";
  provisional: boolean;
  disclaimer_fa: string;
  disclaimer_en: string;
  created_at: Date;
}

const DISCLAIMER_FA =
  "این خروجی یک تصمیم‌یار است و تضمین قبولی یا پذیرش نیست؛ پیش از انتخاب نهایی، دفترچه و اطلاعیهٔ رسمی را بررسی کنید و در صورت نیاز با مشاور انسانی گفتگو کنید.";
const DISCLAIMER_EN =
  "This is decision support, not a guarantee of admission; check the official guide and announcements before deciding and consult a human counsellor when needed.";
const ALGORITHM_VERSION = "counsel-v1";

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function dateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function isGuardViolation(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function translateGuard(error: unknown): never {
  if (isGuardViolation(error, "DC001")) {
    throw problem({
      status: 409,
      title: "قانون منبع مشاوره",
      code: "COUNSEL_SOURCE_GUARD",
      detail: "منبع تأییدشده یا بازنشسته تغییرناپذیر است؛ برای اصلاح، منبع با نسخهٔ تازه بسازید.",
    });
  }
  if (isGuardViolation(error, "DC002")) {
    throw problem({
      status: 409,
      title: "قانون برنامهٔ مشاوره",
      code: "COUNSEL_PROGRAM_GUARD",
      detail: "انتشار برنامه فقط با منبع تأییدشده و معتبر ممکن است و نسخهٔ منتشرشده تغییرناپذیر است.",
    });
  }
  throw error;
}

function toSource(row: SourceRow) {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    publisher: row.publisher,
    sourceUrl: row.source_url,
    sourceKind: row.source_kind,
    version: row.version,
    effectiveFrom: dateOnly(row.effective_from),
    effectiveTo: dateOnly(row.effective_to),
    verifiedAt: iso(row.verified_at),
    verificationNote: row.verification_note,
    status: row.status,
    reviewedAt: iso(row.reviewed_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    label: row.source_kind === "demo" ? "DEMO" : row.source_kind === "official" ? "OFFICIAL" : "SECONDARY",
  };
}

function toProgram(row: ProgramRow) {
  const source =
    row.source_code !== undefined
      ? {
          id: row.source_id,
          code: row.source_code,
          title: row.source_title,
          publisher: row.source_publisher,
          sourceUrl: row.source_url,
          sourceKind: row.source_kind,
          version: row.source_version,
          effectiveFrom: dateOnly(row.source_effective_from),
          effectiveTo: dateOnly(row.source_effective_to),
          verifiedAt: iso(row.source_verified_at),
          status: row.source_status,
          label: row.source_kind === "demo" ? "DEMO" : row.source_kind === "official" ? "OFFICIAL" : "SECONDARY",
        }
      : null;
  return {
    id: row.id,
    sourceId: row.source_id,
    slug: row.slug,
    titleFa: row.title_fa,
    titleEn: row.title_en,
    degreeLevel: row.degree_level,
    examGroup: row.exam_group,
    studyField: row.study_field,
    university: row.university,
    city: row.city,
    province: row.province,
    capacity: row.capacity,
    cutoffRankMin: row.cutoff_rank_min,
    cutoffRankMax: row.cutoff_rank_max,
    prerequisites: Array.isArray(row.prerequisites) ? row.prerequisites : [],
    notes: row.notes,
    status: row.status,
    version: row.version,
    publishedAt: iso(row.published_at),
    retiredAt: iso(row.retired_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    source,
    provisional: row.source_kind !== "official" || row.status !== "published",
  };
}

function toProfile(row: ProfileRow | undefined) {
  if (!row) {
    return {
      interests: [] as string[],
      preferredFields: [] as string[],
      preferredCities: [] as string[],
      selfReported: {} as Record<string, unknown>,
      priorities: {} as Record<string, number>,
      constraints: {} as Record<string, unknown>,
      consent: false,
      consentAt: null as string | null,
      consentVersion: "counsel-consent-v1",
      updatedAt: null as string | null,
    };
  }
  return {
    interests: row.interests ?? [],
    preferredFields: row.preferred_fields ?? [],
    preferredCities: row.preferred_cities ?? [],
    selfReported: row.self_reported ?? {},
    priorities: row.priorities ?? {},
    constraints: row.constraints ?? {},
    consent: row.consent,
    consentAt: iso(row.consent_at),
    consentVersion: row.consent_version,
    updatedAt: iso(row.updated_at),
  };
}

function toRecommendation(row: RecommendationRow) {
  return {
    id: row.id,
    profileSnapshot: row.profile_snapshot,
    algorithmVersion: row.algorithm_version,
    options: Array.isArray(row.options) ? row.options : [],
    uncertainty: row.uncertainty ?? {},
    dataQuality: row.data_quality,
    provisional: row.provisional,
    label: row.data_quality === "verified" ? "VERIFIED_SOURCE" : row.data_quality === "demo" ? "DEMO_PROVISIONAL" : "INSUFFICIENT_DATA",
    disclaimerFa: row.disclaimer_fa,
    disclaimerEn: row.disclaimer_en,
    createdAt: iso(row.created_at),
  };
}

function lower(value: unknown): string {
  return typeof value === "string" ? value.toLocaleLowerCase("fa").trim() : "";
}

function anyOverlap(values: string[], haystack: string): string[] {
  return values.filter((item) => {
    const needle = lower(item);
    return needle.length > 0 && haystack.includes(needle);
  });
}

interface BuiltOption {
  programId: string;
  slug: string;
  titleFa: string;
  titleEn: string;
  university: string;
  city: string;
  province: string;
  degreeLevel: string;
  studyField: string;
  capacity: number | null;
  cutoffRankMin: number | null;
  cutoffRankMax: number | null;
  score: number;
  reasons: string[];
  strengths: string[];
  weaknesses: string[];
  tradeoffs: string[];
  uncertainty: string;
  source: Record<string, unknown>;
  effectiveFrom: string | null;
  validUntil: string | null;
  provisional: boolean;
}

export function buildOptions(
  rows: ProgramRow[],
  profile: ProfileRow,
  priorityWeights: Record<string, number>,
  limit: number,
): BuiltOption[] {
  const interests = profile.interests ?? [];
  const preferredFields = profile.preferred_fields ?? [];
  const preferredCities = profile.preferred_cities ?? [];
  const constraints = (profile.constraints ?? {}) as {
    province?: string;
    allowedDegreeLevels?: string[];
  };
  const rankEstimate =
    typeof (profile.self_reported as { rankEstimate?: unknown } | null)?.rankEstimate === "number"
      ? Number((profile.self_reported as { rankEstimate: number }).rankEstimate)
      : null;
  const weight = (key: string): number => {
    const raw = Number(priorityWeights[key] ?? 0);
    return Number.isFinite(raw) ? Math.max(0, Math.min(5, raw)) / 5 : 0;
  };

  const built = rows.map((row): BuiltOption => {
    const haystack = lower(
      [row.study_field, row.exam_group, row.title_fa, row.title_en, row.university, row.city, row.province].join(" "),
    );
    const reasons: string[] = [];
    const strengths: string[] = [];
    const weaknesses: string[] = [];
    const tradeoffs: string[] = [];
    let score = 0.2;

    const fieldMatches = anyOverlap([...preferredFields, ...interests], haystack);
    if (fieldMatches.length > 0) {
      score += 0.25 + weight("field") * 0.15;
      reasons.push(`هم‌خوانی با علاقه/ترجیح رشته‌ای: ${fieldMatches.slice(0, 3).join("، ")}`);
      strengths.push("رشته با علاقه‌های ثبت‌شدهٔ تو هم‌پوشانی دارد.");
    } else {
      weaknesses.push("هم‌پوشانی مستقیمی با علاقه‌ها یا رشته‌های ترجیحی ثبت‌شده دیده نشد.");
    }

    const cityMatch = anyOverlap(preferredCities, lower(row.city));
    if (cityMatch.length > 0) {
      score += 0.18 + weight("city") * 0.12;
      reasons.push(`در شهر ترجیحی تو (${row.city}) قرار دارد.`);
      strengths.push("موقعیت مکانی با ترجیح شهر هم‌خوان است.");
    } else if (preferredCities.length > 0 && row.city) {
      tradeoffs.push(`این گزینه در ${row.city} است، نه در شهرهای ترجیحی تو.`);
      score -= 0.05;
    }

    if (weight("university") > 0) {
      score += weight("university") * 0.12;
      reasons.push("دانشگاه و عنوان برنامه برای مقایسه با اولویت دانشگاهی تو آمده است.");
    }
    if (weight("prestige") > 0) {
      reasons.push("اعتبار دانشگاه یک اولویت ثبت‌شدهٔ توست؛ به‌تنهایی معیار قبولی نیست.");
    }
    if (weight("cost") > 0) {
      tradeoffs.push("هزینهٔ تحصیل در منبع این برنامه ثبت نشده؛ پیش از انتخاب، هزینهٔ رسمی را بررسی کن.");
    }

    if (constraints.province && row.province && constraints.province !== row.province) {
      score -= 0.15;
      weaknesses.push(`خارج از محدودیت استان انتخابی تو (${constraints.province}) است.`);
    }
    if (
      Array.isArray(constraints.allowedDegreeLevels) &&
      constraints.allowedDegreeLevels.length > 0 &&
      !constraints.allowedDegreeLevels.includes(row.degree_level)
    ) {
      score -= 0.25;
      weaknesses.push("مقطع این برنامه خارج از مقاطع مجاز انتخابی توست.");
    }

    let uncertainty = "اطلاعات ظرفیت و رتبهٔ پذیرش در منبع موجود ناقص است؛ نتیجه قطعی نیست.";
    if (row.cutoff_rank_min !== null || row.cutoff_rank_max !== null) {
      const range = `${row.cutoff_rank_min ?? "?"} تا ${row.cutoff_rank_max ?? "?"}`;
      uncertainty = `بازهٔ رتبهٔ ثبت‌شده در منبع: ${range}. این بازه تخمین تاریخی/راهنماست و قبولی را تضمین نمی‌کند.`;
      if (rankEstimate !== null && row.cutoff_rank_max !== null) {
        if (rankEstimate <= row.cutoff_rank_max) {
          strengths.push("رتبهٔ خودگزارش‌شدهٔ تو در بازهٔ راهنمای منبع قرار می‌گیرد (بدون تضمین).");
        } else {
          weaknesses.push("رتبهٔ خودگزارش‌شدهٔ تو بیرون از بازهٔ راهنمای این گزینه است؛ شانس را واقع‌بینانه بسنج.");
        }
      }
    } else if (rankEstimate !== null) {
      reasons.push("رتبهٔ خودگزارش‌شده ثبت شده ولی منبع این برنامه بازهٔ رتبه ندارد.");
    }

    if (row.source_kind !== "official") {
      weaknesses.push("این گزینه به منبع نمونه/غیررسمی متصل است و خروجی provisional محسوب می‌شود.");
    }
    if (row.capacity !== null) {
      reasons.push(`ظرفیت ثبت‌شده در منبع: ${row.capacity} نفر.`);
    }

    const validUntil = dateOnly(row.source_effective_to);
    return {
      programId: row.id,
      slug: row.slug,
      titleFa: row.title_fa,
      titleEn: row.title_en,
      university: row.university,
      city: row.city,
      province: row.province,
      degreeLevel: row.degree_level,
      studyField: row.study_field,
      capacity: row.capacity,
      cutoffRankMin: row.cutoff_rank_min,
      cutoffRankMax: row.cutoff_rank_max,
      score: Math.max(0, Math.min(1, Number(score.toFixed(3)))),
      reasons,
      strengths,
      weaknesses,
      tradeoffs,
      uncertainty,
      source: {
        id: row.source_id,
        code: row.source_code,
        title: row.source_title,
        publisher: row.source_publisher,
        sourceUrl: row.source_url,
        sourceKind: row.source_kind,
        version: row.source_version,
        verifiedAt: iso(row.source_verified_at),
        effectiveFrom: dateOnly(row.source_effective_from),
        effectiveTo: validUntil,
        label: row.source_kind === "demo" ? "DEMO" : row.source_kind === "official" ? "OFFICIAL" : "SECONDARY",
      },
      effectiveFrom: dateOnly(row.source_effective_from),
      validUntil,
      provisional: row.source_kind !== "official",
    };
  });

  built.sort((a, b) => b.score - a.score || a.titleFa.localeCompare(b.titleFa, "fa"));
  return built.slice(0, limit);
}

export async function registerCounselRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  const assertEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "counsel_enabled"))) {
      throw problem({
        status: 503,
        title: "مشاوره و انتخاب رشته",
        detail: "این سرویس در حال حاضر توسط مدیریت غیرفعال است؛ داده‌ها و مسیرهای ادمین حفظ می‌شوند.",
      });
    }
  };

  const requireReason = (request: { headers: Record<string, unknown> }): string => {
    const reason = normalizeAdminReason(request.headers["x-admin-reason"] as string | string[] | undefined);
    if (!reason) throw badRequest("دلیل تغییر الزامی است.");
    return reason;
  };

  const loadOwnedRecommendation = async (id: string, userId: string): Promise<RecommendationRow> => {
    const result = await db.query<RecommendationRow>(
      `SELECT * FROM counsel_recommendations WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = result.rows[0]!;
    if (!row) throw notFound("توصیهٔ مشاوره پیدا نشد.");
    return row;
  };

  // ===== مسیرهای دانش‌آموز =====

  app.get("/v1/counsel/profile", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const result = await db.query<ProfileRow>(`SELECT * FROM counsel_profiles WHERE user_id = $1`, [user.id]);
    return reply.send({ profile: toProfile(result.rows[0]) });
  });

  app.put("/v1/counsel/profile", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const input = parseInput(ProfileInput, request.body);
    if (!input.consent) {
      throw badRequest("برای ذخیرهٔ پروفایل مشاوره، رضایت صریح لازم است.");
    }
    const result = await db.query<ProfileRow>(
      `INSERT INTO counsel_profiles
         (user_id, interests, preferred_fields, preferred_cities, self_reported, priorities, constraints,
          consent, consent_at, consent_version, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, true, now(), $8, now())
       ON CONFLICT (user_id) DO UPDATE SET
         interests = EXCLUDED.interests,
         preferred_fields = EXCLUDED.preferred_fields,
         preferred_cities = EXCLUDED.preferred_cities,
         self_reported = EXCLUDED.self_reported,
         priorities = EXCLUDED.priorities,
         constraints = EXCLUDED.constraints,
         consent = true,
         consent_at = now(),
         consent_version = EXCLUDED.consent_version,
         updated_at = now()
       RETURNING *`,
      [
        user.id,
        JSON.stringify(input.interests),
        JSON.stringify(input.preferredFields),
        JSON.stringify(input.preferredCities),
        JSON.stringify(input.selfReported),
        JSON.stringify(input.priorities),
        JSON.stringify(input.constraints),
        input.consentVersion,
      ],
    );
    return reply.send({ profile: toProfile(result.rows[0]) });
  });

  app.delete("/v1/counsel/profile", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const result = await db.query<ProfileRow>(
      `UPDATE counsel_profiles
          SET interests = '[]'::jsonb, preferred_fields = '[]'::jsonb, preferred_cities = '[]'::jsonb,
              self_reported = '{}'::jsonb, priorities = '{}'::jsonb, constraints = '{}'::jsonb,
              consent = false, consent_at = NULL, updated_at = now()
        WHERE user_id = $1 RETURNING *`,
      [user.id],
    );
    return reply.send({ profile: toProfile(result.rows[0]), withdrawn: true });
  });

  app.get("/v1/counsel/programs", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const query = parseInput(ListQuery, request.query);
    const params: unknown[] = [];
    const where: string[] = [
      "p.status = 'published'",
      "s.status = 'approved'",
      "s.effective_from <= current_date",
      "(s.effective_to IS NULL OR s.effective_to >= current_date)",
    ];
    const add = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    if (query.q) {
      const p = add(`%${query.q}%`);
      where.push(`(p.title_fa ILIKE ${p} OR p.title_en ILIKE ${p} OR p.university ILIKE ${p} OR p.study_field ILIKE ${p})`);
    }
    if (query.field) where.push(`p.study_field ILIKE ${add(`%${query.field}%`)}`);
    if (query.city) where.push(`p.city ILIKE ${add(`%${query.city}%`)}`);
    if (query.degreeLevel) where.push(`p.degree_level = ${add(query.degreeLevel)}`);
    const limit = add(query.limit);
    const offset = add(query.offset);
    const result = await db.query<ProgramRow>(
      `SELECT p.*, s.code AS source_code, s.title AS source_title, s.publisher AS source_publisher,
              s.source_url, s.source_kind, s.version AS source_version,
              s.effective_from AS source_effective_from, s.effective_to AS source_effective_to,
              s.verified_at AS source_verified_at, s.status AS source_status
         FROM counsel_programs p
         JOIN counsel_sources s ON s.id = p.source_id
        WHERE ${where.join(" AND ")}
        ORDER BY p.title_fa ASC
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    return reply.send({
      items: result.rows.map(toProgram),
      disclaimerFa: DISCLAIMER_FA,
      disclaimerEn: DISCLAIMER_EN,
    });
  });

  app.post("/v1/counsel/recommendations", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const profileResult = await db.query<ProfileRow>(`SELECT * FROM counsel_profiles WHERE user_id = $1`, [user.id]);
    const profile = profileResult.rows[0];
    if (!profile || !profile.consent) {
      throw conflict("پروفایل مشاوره با رضایت ثبت نشده است؛ ابتدا پروفایل و رضایت را ذخیره کن.");
    }

    const programs = await db.query<ProgramRow>(
      `SELECT p.*, s.code AS source_code, s.title AS source_title, s.publisher AS source_publisher,
              s.source_url, s.source_kind, s.version AS source_version,
              s.effective_from AS source_effective_from, s.effective_to AS source_effective_to,
              s.verified_at AS source_verified_at, s.status AS source_status
         FROM counsel_programs p
         JOIN counsel_sources s ON s.id = p.source_id
        WHERE p.status = 'published'
          AND s.status = 'approved'
          AND s.effective_from <= current_date
          AND (s.effective_to IS NULL OR s.effective_to >= current_date)
        ORDER BY p.title_fa ASC`,
    );
    const limit = await readSettingValue(db, "counsel_max_recommendations");
    const options = buildOptions(programs.rows, profile, profile.priorities ?? {}, limit);
    const dataQuality: "verified" | "demo" | "insufficient" =
      options.length === 0
        ? "insufficient"
        : options.every((option) => option.source.sourceKind === "official")
          ? "verified"
          : "demo";
    const provisional = dataQuality !== "verified";
    const uncertainty = {
      level: dataQuality === "verified" ? "medium" : dataQuality === "demo" ? "high" : "unknown",
      text:
        dataQuality === "verified"
          ? "گزینه‌ها از منابع رسمی تأییدشده و در بازهٔ اعتبار ساخته شده‌اند؛ با این حال رتبهٔ پذیرش و ظرفیت سال جاری قطعی نیست و باید با اطلاعیهٔ رسمی سنجیده شود."
          : dataQuality === "demo"
            ? "برخی یا همهٔ گزینه‌ها به منبع نمونه/غیررسمی متصل‌اند؛ خروجی صرفاً نمایشی و provisional است و مبنای تصمیم واقعی نیست."
            : "برای ساخت توصیه، برنامهٔ منتشرشده‌ای با منبع تأییدشده و معتبر در دسترس نیست؛ داده کافی نیست.",
      dataQuality,
    };
    const snapshot = {
      interests: profile.interests,
      preferredFields: profile.preferred_fields,
      preferredCities: profile.preferred_cities,
      selfReported: profile.self_reported,
      priorities: profile.priorities,
      constraints: profile.constraints,
      consentVersion: profile.consent_version,
    };
    const inserted = await db.query<RecommendationRow>(
      `INSERT INTO counsel_recommendations
         (user_id, profile_snapshot, algorithm_version, options, uncertainty, data_quality, provisional, disclaimer_fa, disclaimer_en)
       VALUES ($1, $2::jsonb, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9)
       RETURNING *`,
      [
        user.id,
        JSON.stringify(snapshot),
        ALGORITHM_VERSION,
        JSON.stringify(options),
        JSON.stringify(uncertainty),
        dataQuality,
        provisional,
        DISCLAIMER_FA,
        DISCLAIMER_EN,
      ],
    );
    return reply.code(201).send({
      recommendation: toRecommendation(inserted.rows[0]!),
      programCount: programs.rows.length,
    });
  });

  app.get("/v1/counsel/recommendations", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const result = await db.query<RecommendationRow>(
      `SELECT * FROM counsel_recommendations WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [user.id],
    );
    return reply.send({ items: result.rows.map(toRecommendation) });
  });

  app.get("/v1/counsel/recommendations/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const row = await loadOwnedRecommendation(id, user.id);
    return reply.send({ recommendation: toRecommendation(row) });
  });

  app.post("/v1/counsel/disputes", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const input = parseInput(DisputeInput, request.body);
    if (!input.programId && !input.sourceId) {
      throw badRequest("برای ثبت اعتراض، شناسهٔ برنامه یا منبع لازم است.");
    }
    if (input.sourceId) {
      const source = await db.query(`SELECT id FROM counsel_sources WHERE id = $1`, [input.sourceId]);
      if (!source.rows[0]) throw notFound("منبع پیدا نشد.");
    }
    if (input.programId) {
      const program = await db.query(`SELECT id FROM counsel_programs WHERE id = $1`, [input.programId]);
      if (!program.rows[0]) throw notFound("برنامه پیدا نشد.");
    }
    const result = await db.query<{ id: string; status: string; created_at: Date }>(
      `INSERT INTO counsel_disputes (user_id, program_id, source_id, kind, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, status, created_at`,
      [user.id, input.programId ?? null, input.sourceId ?? null, input.kind, input.message],
    );
    const row = result.rows[0]!;
    return reply.code(201).send({
      dispute: { id: row.id, status: row.status, createdAt: iso(row.created_at) },
    });
  });

  app.get("/v1/counsel/disputes", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const result = await db.query<{
      id: string;
      program_id: string | null;
      source_id: string | null;
      kind: string;
      message: string;
      status: string;
      resolution: string;
      created_at: Date;
      resolved_at: Date | null;
    }>(
      `SELECT id, program_id, source_id, kind, message, status, resolution, created_at, resolved_at
         FROM counsel_disputes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    return reply.send({
      items: result.rows.map((row) => ({
        id: row.id,
        programId: row.program_id,
        sourceId: row.source_id,
        kind: row.kind,
        message: row.message,
        status: row.status,
        resolution: row.resolution,
        createdAt: iso(row.created_at),
        resolvedAt: iso(row.resolved_at),
      })),
    });
  });

  // ===== مسیرهای ادمین محتوا =====

  app.get(
    "/v1/admin/counsel/sources",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(AdminSourceQuery, request.query);
      const params: unknown[] = [];
      const where: string[] = [];
      if (query.status) {
        params.push(query.status);
        where.push(`status = $${params.length}`);
      }
      if (query.kind) {
        params.push(query.kind);
        where.push(`source_kind = $${params.length}`);
      }
      const result = await db.query<SourceRow>(
        `SELECT * FROM counsel_sources ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY created_at DESC LIMIT 200`,
        params,
      );
      return reply.send({
        items: result.rows.map(toSource),
        demoDataEnabled: await readSettingValue(db, "counsel_demo_data_enabled"),
      });
    },
  );

  app.post(
    "/v1/admin/counsel/sources",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const input = parseInput(SourceInput, request.body);
      if (input.sourceKind === "demo" && !(await readSettingValue(db, "counsel_demo_data_enabled"))) {
        throw forbidden("ساخت منبع نمونه (DEMO) توسط مدیریت غیرفعال است.");
      }
      try {
        const created = await db.transaction!(async (tx) => {
          const result = await tx.query<SourceRow>(
            `INSERT INTO counsel_sources
               (code, title, publisher, source_url, source_kind, version, effective_from, effective_to,
                verification_note, status, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9, 'draft', $10)
             RETURNING *`,
            [
              input.code,
              input.title,
              input.publisher,
              input.sourceUrl,
              input.sourceKind,
              input.version,
              input.effectiveFrom,
              input.effectiveTo ?? null,
              input.verificationNote ?? "",
              actor.id,
            ],
          );
          const row = result.rows[0]!;
          await writeAudit(tx, {
            actorId: actor.id,
            action: "counsel.source.create",
            entity: "counsel_sources",
            entityId: row.id,
            diff: { reason, code: row.code, kind: row.source_kind, version: row.version },
            ip: request.ip,
          });
          return row;
        });
        return reply.code(201).send({ source: toSource(created) });
      } catch (error) {
        if (typeof error === "object" && error !== null && (error as { code?: string }).code === "23505") {
          throw conflict("این کد منبع قبلاً ثبت شده است؛ برای نسخهٔ تازه کد یا نسخه را متفاوت کنید.");
        }
        translateGuard(error);
      }
    },
  );

  app.post(
    "/v1/admin/counsel/sources/:id/approve",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(ApproveInput, request.body ?? {});
      const approved = await db.transaction!(async (tx) => {
        const existing = await tx.query<SourceRow>(`SELECT * FROM counsel_sources WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("منبع پیدا نشد.");
        if (row.status !== "draft") throw conflict("فقط منبع پیش‌نویس تأیید می‌شود.");
        if (row.source_kind === "demo" && !(await readSettingValue(tx, "counsel_demo_data_enabled"))) {
          throw forbidden("تأیید منبع نمونه (DEMO) توسط مدیریت غیرفعال است.");
        }
        const note = input.verificationNote ?? (row.verification_note.trim() || reason);
        const result = await tx.query<SourceRow>(
          `UPDATE counsel_sources
              SET status = 'approved', verification_note = $2,
                  verified_at = CASE WHEN source_kind = 'official' THEN COALESCE($3::timestamptz, now()) ELSE verified_at END,
                  reviewed_by = $4, reviewed_at = now(), updated_at = now()
            WHERE id = $1 RETURNING *`,
          [id, note, input.verifiedAt ?? null, actor.id],
        );
        const updated = result.rows[0]!;
        await writeAudit(tx, {
          actorId: actor.id,
          action: "counsel.source.approve",
          entity: "counsel_sources",
          entityId: id,
          diff: { reason, sourceKind: row.source_kind, version: row.version, note },
          ip: request.ip,
        });
        return updated;
      });
      return reply.send({ source: toSource(approved) });
    },
  );

  app.post(
    "/v1/admin/counsel/sources/:id/retire",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const retired = await db.transaction!(async (tx) => {
        const existing = await tx.query<SourceRow>(`SELECT * FROM counsel_sources WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("منبع پیدا نشد.");
        if (row.status !== "approved") throw conflict("فقط منبع تأییدشده بازنشسته می‌شود.");
        try {
          const result = await tx.query<SourceRow>(
            `UPDATE counsel_sources SET status = 'retired', updated_at = now() WHERE id = $1 RETURNING *`,
            [id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "counsel.source.retire",
            entity: "counsel_sources",
            entityId: id,
            diff: { reason, version: row.version },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ source: toSource(retired) });
    },
  );

  app.get(
    "/v1/admin/counsel/programs",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(AdminProgramQuery, request.query);
      const params: unknown[] = [];
      const where: string[] = [];
      if (query.status) {
        params.push(query.status);
        where.push(`p.status = $${params.length}`);
      }
      if (query.sourceId) {
        params.push(query.sourceId);
        where.push(`p.source_id = $${params.length}`);
      }
      const result = await db.query<ProgramRow>(
        `SELECT p.*, s.code AS source_code, s.title AS source_title, s.publisher AS source_publisher,
                s.source_url, s.source_kind, s.version AS source_version,
                s.effective_from AS source_effective_from, s.effective_to AS source_effective_to,
                s.verified_at AS source_verified_at, s.status AS source_status
           FROM counsel_programs p
           JOIN counsel_sources s ON s.id = p.source_id
          ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY p.created_at DESC LIMIT 300`,
        params,
      );
      return reply.send({ items: result.rows.map(toProgram) });
    },
  );

  app.post(
    "/v1/admin/counsel/programs",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const input = parseInput(ProgramCreate, request.body);
      const created = await db.transaction!(async (tx) => {
        const source = await tx.query<SourceRow>(`SELECT * FROM counsel_sources WHERE id = $1`, [input.sourceId]);
        if (!source.rows[0]) throw notFound("منبع پیدا نشد.");
        try {
          const result = await tx.query<ProgramRow>(
            `INSERT INTO counsel_programs
               (source_id, slug, title_fa, title_en, degree_level, exam_group, study_field, university,
                city, province, capacity, cutoff_rank_min, cutoff_rank_max, prerequisites, notes,
                status, version, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15,
                     'draft', $16, $17)
             RETURNING *`,
            [
              input.sourceId,
              input.slug,
              input.titleFa,
              input.titleEn,
              input.degreeLevel,
              input.examGroup,
              input.studyField,
              input.university,
              input.city,
              input.province,
              input.capacity ?? null,
              input.cutoffRankMin ?? null,
              input.cutoffRankMax ?? null,
              JSON.stringify(input.prerequisites),
              input.notes,
              input.version,
              actor.id,
            ],
          );
          const row = result.rows[0]!;
          await writeAudit(tx, {
            actorId: actor.id,
            action: "counsel.program.create",
            entity: "counsel_programs",
            entityId: row.id,
            diff: { reason, slug: row.slug, version: row.version, sourceId: row.source_id },
            ip: request.ip,
          });
          return row;
        } catch (error) {
          if (typeof error === "object" && error !== null && (error as { code?: string }).code === "23505") {
            throw conflict("این برنامه با همین شناسه و نسخه قبلاً ثبت شده است.");
          }
          translateGuard(error);
        }
      });
      return reply.code(201).send({ program: toProgram(created) });
    },
  );

  app.patch(
    "/v1/admin/counsel/programs/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(ProgramUpdate, request.body);
      const mapping: Array<[keyof typeof input, string]> = [
        ["titleFa", "title_fa"],
        ["titleEn", "title_en"],
        ["degreeLevel", "degree_level"],
        ["examGroup", "exam_group"],
        ["studyField", "study_field"],
        ["university", "university"],
        ["city", "city"],
        ["province", "province"],
        ["capacity", "capacity"],
        ["cutoffRankMin", "cutoff_rank_min"],
        ["cutoffRankMax", "cutoff_rank_max"],
        ["prerequisites", "prerequisites"],
        ["notes", "notes"],
      ];
      const sets: string[] = [];
      const params: unknown[] = [];
      for (const [key, column] of mapping) {
        if (key in input && input[key] !== undefined) {
          const value = input[key];
          if (key === "prerequisites") {
            params.push(JSON.stringify(value));
            sets.push(`${column} = $${params.length}::jsonb`);
          } else {
            params.push(value);
            sets.push(`${column} = $${params.length}`);
          }
        }
      }
      const updated = await db.transaction!(async (tx) => {
        const existing = await tx.query<ProgramRow>(`SELECT * FROM counsel_programs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("برنامه پیدا نشد.");
        if (row.status !== "draft") {
          throw conflict("فقط برنامهٔ پیش‌نویس ویرایش می‌شود؛ نسخهٔ منتشرشده تغییرناپذیر است و نسخهٔ تازه بساز.");
        }
        const idParam = params.length + 1;
        try {
          const result = await tx.query<ProgramRow>(
            `UPDATE counsel_programs SET ${sets.join(", ")}, updated_at = now()
              WHERE id = $${idParam} RETURNING *`,
            [...params, id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "counsel.program.update",
            entity: "counsel_programs",
            entityId: id,
            diff: { reason, fields: Object.keys(input) },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ program: toProgram(updated) });
    },
  );

  app.post(
    "/v1/admin/counsel/programs/:id/publish",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const published = await db.transaction!(async (tx) => {
        const existing = await tx.query<ProgramRow>(`SELECT * FROM counsel_programs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("برنامه پیدا نشد.");
        if (row.status !== "draft") throw conflict("فقط برنامهٔ پیش‌نویس منتشر می‌شود.");
        const source = await tx.query<SourceRow & { is_effective: boolean }>(
          `SELECT *, (effective_from <= current_date AND (effective_to IS NULL OR effective_to >= current_date)) AS is_effective
             FROM counsel_sources WHERE id = $1`,
          [row.source_id],
        );
        const src = source.rows[0];
        if (!src || src.status !== "approved") throw conflict("انتشار برنامه فقط با منبع تأییدشده مجاز است.");
        if (!src.is_effective) throw conflict("منبع در بازهٔ اعتبار فعلی نیست.");
        if (src.source_kind === "demo" && !(await readSettingValue(tx, "counsel_demo_data_enabled"))) {
          throw forbidden("انتشار برنامهٔ متصل به منبع نمونه (DEMO) توسط مدیریت غیرفعال است.");
        }
        try {
          const result = await tx.query<ProgramRow>(
            `UPDATE counsel_programs
                SET status = 'published', published_at = now(), updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "counsel.program.publish",
            entity: "counsel_programs",
            entityId: id,
            diff: { reason, slug: row.slug, version: row.version, sourceId: row.source_id, sourceKind: src.source_kind },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ program: toProgram(published) });
    },
  );

  app.post(
    "/v1/admin/counsel/programs/:id/retire",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const retired = await db.transaction!(async (tx) => {
        const existing = await tx.query<ProgramRow>(`SELECT * FROM counsel_programs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("برنامه پیدا نشد.");
        if (row.status !== "published") throw conflict("فقط برنامهٔ منتشرشده بازنشسته می‌شود.");
        try {
          const result = await tx.query<ProgramRow>(
            `UPDATE counsel_programs SET status = 'retired', retired_at = now(), updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "counsel.program.retire",
            entity: "counsel_programs",
            entityId: id,
            diff: { reason, slug: row.slug, version: row.version },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ program: toProgram(retired) });
    },
  );

  app.get(
    "/v1/admin/counsel/disputes",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(z.object({ status: z.enum(["open", "resolved", "rejected"]).optional() }), request.query);
      const params: unknown[] = [];
      if (query.status) {
        params.push(query.status);
      }
      const result = await db.query<{
        id: string;
        user_id: string | null;
        program_id: string | null;
        source_id: string | null;
        kind: string;
        message: string;
        status: string;
        resolution: string;
        resolved_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, user_id, program_id, source_id, kind, message, status, resolution, resolved_at, created_at
           FROM counsel_disputes
          ${query.status ? "WHERE status = $1" : ""}
          ORDER BY created_at DESC LIMIT 200`,
        params,
      );
      return reply.send({
        items: result.rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          programId: row.program_id,
          sourceId: row.source_id,
          kind: row.kind,
          message: row.message,
          status: row.status,
          resolution: row.resolution,
          createdAt: iso(row.created_at),
          resolvedAt: iso(row.resolved_at),
        })),
      });
    },
  );

  app.post(
    "/v1/admin/counsel/disputes/:id/resolve",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(DisputeResolve, request.body);
      const resolved = await db.transaction!(async (tx) => {
        const existing = await tx.query<{ id: string; status: string }>(
          `SELECT id, status FROM counsel_disputes WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!existing.rows[0]) throw notFound("اعتراض پیدا نشد.");
        if (existing.rows[0].status !== "open") throw conflict("این اعتراض قبلاً بررسی شده است.");
        const result = await tx.query<{ id: string; status: string; resolution: string; resolved_at: Date }>(
          `UPDATE counsel_disputes
              SET status = $2, resolution = $3, resolved_by = $4, resolved_at = now()
            WHERE id = $1 RETURNING id, status, resolution, resolved_at`,
          [id, input.status, input.resolution, actor.id],
        );
        await writeAudit(tx, {
          actorId: actor.id,
          action: "counsel.dispute.resolve",
          entity: "counsel_disputes",
          entityId: id,
          diff: { reason, status: input.status },
          ip: request.ip,
        });
        const row = result.rows[0]!;
        return { id: row.id, status: row.status, resolution: row.resolution, resolvedAt: iso(row.resolved_at) };
      });
      return reply.send({ dispute: resolved });
    },
  );

  app.get(
    "/v1/admin/counsel/stats",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      const result = await db.query<Record<string, string>>(
        `SELECT
           (SELECT count(*)::text FROM counsel_sources) AS sources,
           (SELECT count(*)::text FROM counsel_sources WHERE status = 'approved') AS approved_sources,
           (SELECT count(*)::text FROM counsel_sources WHERE source_kind = 'demo') AS demo_sources,
           (SELECT count(*)::text FROM counsel_programs) AS programs,
           (SELECT count(*)::text FROM counsel_programs WHERE status = 'published') AS published_programs,
           (SELECT count(*)::text FROM counsel_profiles WHERE consent = true) AS consented_profiles,
           (SELECT count(*)::text FROM counsel_recommendations) AS recommendations,
           (SELECT count(*)::text FROM counsel_recommendations WHERE provisional = true) AS provisional_recommendations,
           (SELECT count(*)::text FROM counsel_disputes WHERE status = 'open') AS open_disputes`,
      );
      const row = result.rows[0] ?? {};
      const num = (key: string): number => Number(row[key] ?? 0);
      return reply.send({
        sources: num("sources"),
        approvedSources: num("approved_sources"),
        demoSources: num("demo_sources"),
        programs: num("programs"),
        publishedPrograms: num("published_programs"),
        consentedProfiles: num("consented_profiles"),
        recommendations: num("recommendations"),
        provisionalRecommendations: num("provisional_recommendations"),
        openDisputes: num("open_disputes"),
      });
    },
  );
}

// برای استفاده در تست‌های واحد بدون اتصال به Fastify.
export const COUNSEL_DISCLAIMER_FA = DISCLAIMER_FA;
export type { Db };
