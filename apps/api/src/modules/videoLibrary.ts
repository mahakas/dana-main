import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser, normalizeAdminReason } from "../lib/auth.js";
import { badRequest, conflict, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * DANA-VIDEO-LIB-21 — کتابخانهٔ ویدئوی آموزشی با دروازهٔ حق نشر.
 *
 * - فقط ویدئوی منتشرشده با حقوق تأییدشدهٔ معتبر (منقضی‌نشده) به دانش‌آموز نشان داده می‌شود.
 * - فرادادهٔ کامل (ارائه‌دهنده، منبع، مجوز/دارندهٔ حق، انقضا، پایه/سن، زبان، مدت،
 *   زیرنویس با زمان، کیفیت و نسخه) برگردانده می‌شود.
 * - جست‌وجوی متن زیرنویس همراه timestamp و پرش به همان لحظه است.
 * - پیشرفت تماشا فقط «ادامهٔ تماشا» است و هیچ رکورد mastery/شاهد یادگیری نمی‌سازد.
 * - حذف/منقضی‌شدن حقوق یا برداشت، ویدئو را فوراً از فهرست عمومی خارج می‌کند.
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");
const IdParams = z.object({ id: Uuid });

const GradeLevel = z.enum(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "uni"]);
const Provider = z.enum(["embed", "mp4", "hls", "youtube", "aparat", "local"]);
const Language = z.enum(["fa", "en", "other"]);
const Level = z.enum(["intro", "practice", "review", "advanced"]);
const RightsStatus = z.enum(["pending", "verified", "expired", "revoked"]);
const RightsType = z.enum(["licensed", "creative_commons", "public_domain", "embed_allowed", "ai_generated"]);
const QualityStatus = z.enum(["unreviewed", "approved", "needs_fix", "rejected"]);

const PUBLIC_VISIBLE = `v.status = 'published'
  AND v.rights_status = 'verified'
  AND v.quality_status = 'approved'
  AND (v.rights_expires_at IS NULL OR v.rights_expires_at > now())`;

const ListQuery = z.object({
  q: z.string().trim().max(120).optional(),
  subject: z.string().trim().max(80).optional(),
  gradeLevel: GradeLevel.optional(),
  bookId: Uuid.optional(),
  chapterId: Uuid.optional(),
  lessonId: Uuid.optional(),
  topic: z.string().trim().max(120).optional(),
  level: Level.optional(),
  language: Language.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});

const TranscriptSearchQuery = z.object({
  q: z.string().trim().min(2, "عبارت جست‌وجو دست‌کم ۲ نویسه است").max(120),
  videoId: Uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const ProgressInput = z.object({
  positionSeconds: z.number().int().min(0).max(86_400),
  watchedSeconds: z.number().int().min(0).max(86_400).optional(),
  completed: z.boolean().optional(),
});

const ItemFields = {
  slug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,80}$/, "شناسه ویدئو باید لاتین کوچک و خط تیره باشد"),
  titleFa: z.string().trim().min(1).max(240),
  titleEn: z.string().trim().min(1).max(240),
  description: z.string().trim().max(4000).default(""),
  provider: Provider.default("embed"),
  sourceUrl: z.string().trim().min(1).max(2000),
  embedUrl: z.string().trim().url().max(2000).nullish(),
  thumbnailUrl: z.string().trim().url().max(2000).nullish(),
  durationSeconds: z.number().int().min(0).max(86_400).default(0),
  language: Language.default("fa"),
  subjectSlug: z.string().trim().max(80).nullish(),
  gradeLevel: GradeLevel.nullish(),
  schoolBookId: Uuid.nullish(),
  schoolChapterId: Uuid.nullish(),
  schoolLessonId: Uuid.nullish(),
  curriculumNode: z.string().trim().max(200).default(""),
  topic: z.string().trim().max(120).default(""),
  level: Level.default("intro"),
  ageMin: z.number().int().min(1).max(99).nullish(),
  ageMax: z.number().int().min(1).max(99).nullish(),
  rightsType: RightsType.default("licensed"),
  rightsLicense: z.string().trim().max(300).default(""),
  rightsHolder: z.string().trim().max(200).default(""),
  rightsEvidenceUrl: z.string().trim().url().max(1000).nullish(),
  rightsExpiresAt: z.string().datetime().nullish(),
  attributionText: z.string().trim().max(1000).default(""),
};

const ItemCreate = z
  .object(ItemFields)
  .refine((value) => value.ageMin == null || value.ageMax == null || value.ageMax >= value.ageMin, {
    message: "حداکثر سن باید بزرگ‌تر یا مساوی حداقل سن باشد.",
    path: ["ageMax"],
  });

const ItemUpdate = z
  .object({
    titleFa: z.string().trim().min(1).max(240).optional(),
    titleEn: z.string().trim().min(1).max(240).optional(),
    description: z.string().trim().max(4000).optional(),
    provider: Provider.optional(),
    sourceUrl: z.string().trim().min(1).max(2000).optional(),
    embedUrl: z.string().trim().url().max(2000).nullish(),
    thumbnailUrl: z.string().trim().url().max(2000).nullish(),
    durationSeconds: z.number().int().min(0).max(86_400).optional(),
    language: Language.optional(),
    subjectSlug: z.string().trim().max(80).nullish(),
    gradeLevel: GradeLevel.nullish(),
    schoolBookId: Uuid.nullish(),
    schoolChapterId: Uuid.nullish(),
    schoolLessonId: Uuid.nullish(),
    curriculumNode: z.string().trim().max(200).optional(),
    topic: z.string().trim().max(120).optional(),
    level: Level.optional(),
    ageMin: z.number().int().min(1).max(99).nullish(),
    ageMax: z.number().int().min(1).max(99).nullish(),
    rightsType: RightsType.optional(),
    attributionText: z.string().trim().max(1000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "هیچ تغییری ارسال نشده است." });

const TranscriptSegment = z
  .object({
    startSeconds: z.number().int().min(0).max(86_400),
    endSeconds: z.number().int().min(0).max(86_400),
    text: z.string().trim().min(1).max(5000),
  })
  .refine((value) => value.endSeconds >= value.startSeconds, {
    message: "پایان هر قطعه باید بعد از شروع آن باشد.",
    path: ["endSeconds"],
  });

const TranscriptInput = z.object({
  segments: z.array(TranscriptSegment).max(500),
});

const VerifyRightsInput = z.object({
  rightsStatus: z.enum(["verified", "expired", "revoked"]),
  rightsLicense: z.string().trim().min(1).max(300).optional(),
  rightsHolder: z.string().trim().min(1).max(200).optional(),
  rightsEvidenceUrl: z.string().trim().url().max(1000).optional(),
  rightsExpiresAt: z.string().datetime().nullish(),
  attributionText: z.string().trim().max(1000).optional(),
});

const ModerateInput = z.object({
  qualityStatus: z.enum(["approved", "needs_fix", "rejected"]),
  ageMin: z.number().int().min(1).max(99).nullish(),
  ageMax: z.number().int().min(1).max(99).nullish(),
});

const WithdrawInput = z.object({
  rightsStatus: z.enum(["expired", "revoked"]).optional(),
  takeDown: z.boolean().optional(),
});

const AdminQuery = z.object({
  status: z.enum(["draft", "in_review", "published", "unpublished", "withdrawn"]).optional(),
  rightsStatus: RightsStatus.optional(),
});

interface VideoRow {
  id: string;
  slug: string;
  title_fa: string;
  title_en: string;
  description: string;
  provider: string;
  source_url: string;
  embed_url: string | null;
  thumbnail_url: string | null;
  duration_seconds: number;
  language: string;
  subject_slug: string | null;
  grade_level: string | null;
  school_book_id: string | null;
  school_chapter_id: string | null;
  school_lesson_id: string | null;
  curriculum_node: string;
  topic: string;
  level: string;
  age_min: number | null;
  age_max: number | null;
  rights_status: string;
  rights_type: string;
  rights_license: string;
  rights_holder: string;
  rights_evidence_url: string | null;
  rights_expires_at: Date | null;
  attribution_text: string;
  status: string;
  version: number;
  quality_status: string;
  is_ai_generated: boolean;
  ai_job_id: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  published_at: Date | null;
  withdrawn_at: Date | null;
  created_at: Date;
  updated_at: Date;
  book_title?: string | null;
  chapter_title?: string | null;
  lesson_title?: string | null;
  transcript_count?: number | string;
  transcript_match_count?: number | string;
  progress_position?: number | null;
  progress_watched?: number | null;
  progress_completed?: boolean | null;
  progress_last_watched_at?: Date | null;
}

interface SegmentRow {
  id: string;
  video_id: string;
  start_seconds: number;
  end_seconds: number;
  text: string;
  order_idx: number;
  video_title_fa?: string;
  video_title_en?: string;
  video_slug?: string;
  video_duration?: number;
}

interface ProgressRow {
  user_id: string;
  video_id: string;
  position_seconds: number;
  watched_seconds: number;
  completed: boolean;
  last_watched_at: Date;
  updated_at: Date;
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function isGuard(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function translateGuard(error: unknown): never {
  if (isGuard(error, "DV001")) {
    throw problem({
      status: 409,
      title: "دروازهٔ حق نشر و کیفیت",
      code: "VIDEO_LIBRARY_RIGHTS_GATE",
      detail: "انتشار ویدئو بدون حقوق تأییدشده و معتبر، کیفیت تأییدشده و بازبین انسانی ممکن نیست.",
    });
  }
  if (isGuard(error, "DV002")) {
    throw problem({
      status: 409,
      title: "چرخهٔ عمر ویدئو",
      code: "VIDEO_LIBRARY_IMMUTABLE",
      detail: "ویدئوی منتشرشده یا برداشت‌شده تغییرناپذیر است؛ برای تغییر، نسخهٔ تازه بسازید.",
    });
  }
  throw error;
}

function toVideo(row: VideoRow, options: { includeRights?: boolean; includeAdmin?: boolean } = {}) {
  const base = {
    id: row.id,
    slug: row.slug,
    titleFa: row.title_fa,
    titleEn: row.title_en,
    description: row.description,
    provider: row.provider,
    sourceUrl: row.source_url,
    embedUrl: row.embed_url,
    thumbnailUrl: row.thumbnail_url,
    durationSeconds: row.duration_seconds,
    language: row.language,
    subjectSlug: row.subject_slug,
    gradeLevel: row.grade_level,
    curriculum: {
      bookId: row.school_book_id,
      chapterId: row.school_chapter_id,
      lessonId: row.school_lesson_id,
      curriculumNode: row.curriculum_node,
      bookTitle: row.book_title ?? null,
      chapterTitle: row.chapter_title ?? null,
      lessonTitle: row.lesson_title ?? null,
    },
    topic: row.topic,
    level: row.level,
    ageMin: row.age_min,
    ageMax: row.age_max,
    rightsStatus: row.rights_status,
    rightsType: row.rights_type,
    rightsLicense: row.rights_license,
    rightsHolder: row.rights_holder,
    rightsExpiresAt: iso(row.rights_expires_at),
    attributionText: row.attribution_text,
    status: row.status,
    version: row.version,
    qualityStatus: row.quality_status,
    isAiGenerated: row.is_ai_generated,
    aiLabel: row.is_ai_generated ? "AI_GENERATED" : null,
    publishedAt: iso(row.published_at),
    withdrawnAt: iso(row.withdrawn_at),
  };
  return {
    ...base,
    transcriptCount: Number(row.transcript_count ?? 0),
    matchedTranscriptCount: row.transcript_match_count === undefined ? undefined : Number(row.transcript_match_count),
    ...(options.includeRights
      ? {
          rightsEvidenceUrl: row.rights_evidence_url,
          reviewedBy: row.reviewed_by,
          reviewedAt: iso(row.reviewed_at),
        }
      : {}),
    ...(options.includeAdmin
      ? {
          aiJobId: row.ai_job_id,
          createdBy: undefined,
          createdAt: iso(row.created_at),
          updatedAt: iso(row.updated_at),
        }
      : {}),
  };
}

function toSegment(row: SegmentRow) {
  return {
    id: row.id,
    videoId: row.video_id,
    startSeconds: row.start_seconds,
    endSeconds: row.end_seconds,
    text: row.text,
    orderIdx: row.order_idx,
    ...(row.video_title_fa !== undefined
      ? {
          video: {
            id: row.video_id,
            slug: row.video_slug,
            titleFa: row.video_title_fa,
            titleEn: row.video_title_en,
            durationSeconds: row.video_duration ?? 0,
          },
        }
      : {}),
  };
}

function toProgress(row: ProgressRow | undefined) {
  if (!row) {
    return {
      positionSeconds: 0,
      watchedSeconds: 0,
      completed: false,
      lastWatchedAt: null as string | null,
      updatedAt: null as string | null,
      countsTowardMastery: false,
    };
  }
  return {
    positionSeconds: row.position_seconds,
    watchedSeconds: row.watched_seconds,
    completed: row.completed,
    lastWatchedAt: iso(row.last_watched_at),
    updatedAt: iso(row.updated_at),
    countsTowardMastery: false,
  };
}

export async function registerVideoLibraryRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  const assertEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "video_library_enabled"))) {
      throw problem({
        status: 503,
        title: "کتابخانهٔ ویدئو",
        detail: "کتابخانهٔ ویدئو در حال حاضر توسط مدیریت غیرفعال است؛ داده‌ها و مسیرهای ادمین حفظ می‌شوند.",
      });
    }
  };

  const requireReason = (request: { headers: Record<string, unknown> }): string => {
    const reason = normalizeAdminReason(request.headers["x-admin-reason"] as string | string[] | undefined);
    if (!reason) throw badRequest("دلیل تغییر الزامی است.");
    return reason;
  };

  const loadVisibleVideo = async (id: string): Promise<VideoRow> => {
    const result = await db.query<VideoRow>(
      `SELECT v.*, b.title AS book_title, c.title AS chapter_title, l.title AS lesson_title,
              (SELECT count(*)::int FROM video_transcript_segments t WHERE t.video_id = v.id) AS transcript_count
         FROM video_items v
         LEFT JOIN school_books b ON b.id = v.school_book_id
         LEFT JOIN school_book_chapters c ON c.id = v.school_chapter_id
         LEFT JOIN school_book_lessons l ON l.id = v.school_lesson_id
        WHERE v.id = $1 AND ${PUBLIC_VISIBLE}`,
      [id],
    );
    const row = result.rows[0]!;
    if (!row) throw notFound("ویدئو پیدا نشد یا در دسترس عمومی نیست.");
    return row;
  };

  const assertCurriculumRefs = async (
    input: {
      schoolBookId?: string | null;
      schoolChapterId?: string | null;
      schoolLessonId?: string | null;
    },
  ): Promise<void> => {
    const bookId = input.schoolBookId ?? null;
    const chapterId = input.schoolChapterId ?? null;
    const lessonId = input.schoolLessonId ?? null;
    if (bookId) {
      const book = await db.query(`SELECT id FROM school_books WHERE id = $1`, [bookId]);
      if (!book.rows[0]) throw badRequest("کتاب انتخاب‌شده پیدا نشد.");
    }
    if (chapterId) {
      const chapter = await db.query<{ book_id: string }>(
        `SELECT book_id FROM school_book_chapters WHERE id = $1 AND archived_at IS NULL`,
        [chapterId],
      );
      if (!chapter.rows[0]) throw badRequest("فصل انتخاب‌شده پیدا نشد.");
      if (bookId && chapter.rows[0].book_id !== bookId) throw badRequest("فصل به کتاب انتخاب‌شده تعلق ندارد.");
    }
    if (lessonId) {
      const lesson = await db.query<{ book_id: string; chapter_id: string }>(
        `SELECT book_id, chapter_id FROM school_book_lessons WHERE id = $1 AND archived_at IS NULL`,
        [lessonId],
      );
      if (!lesson.rows[0]) throw badRequest("درس انتخاب‌شده پیدا نشد.");
      if (bookId && lesson.rows[0].book_id !== bookId) throw badRequest("درس به کتاب انتخاب‌شده تعلق ندارد.");
      if (chapterId && lesson.rows[0].chapter_id !== chapterId) {
        throw badRequest("درس به فصل انتخاب‌شده تعلق ندارد.");
      }
    }
  };

  const loadAdminItem = async (id: string): Promise<VideoRow> => {
    const result = await db.query<VideoRow>(
      `SELECT v.*, b.title AS book_title, c.title AS chapter_title, l.title AS lesson_title,
              (SELECT count(*)::int FROM video_transcript_segments t WHERE t.video_id = v.id) AS transcript_count
         FROM video_items v
         LEFT JOIN school_books b ON b.id = v.school_book_id
         LEFT JOIN school_book_chapters c ON c.id = v.school_chapter_id
         LEFT JOIN school_book_lessons l ON l.id = v.school_lesson_id
        WHERE v.id = $1`,
      [id],
    );
    const row = result.rows[0]!;
    if (!row) throw notFound("ویدئو پیدا نشد.");
    return row;
  };

  // ===== مسیرهای دانش‌آموز/کاربر =====

  app.get("/v1/videos", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const query = parseInput(ListQuery, request.query);
    const params: unknown[] = [user.id];
    const where: string[] = [PUBLIC_VISIBLE];
    const add = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    if (query.subject) where.push(`v.subject_slug = ${add(query.subject)}`);
    if (query.gradeLevel) where.push(`v.grade_level = ${add(query.gradeLevel)}`);
    if (query.bookId) where.push(`v.school_book_id = ${add(query.bookId)}`);
    if (query.chapterId) where.push(`v.school_chapter_id = ${add(query.chapterId)}`);
    if (query.lessonId) where.push(`v.school_lesson_id = ${add(query.lessonId)}`);
    if (query.topic) where.push(`v.topic ILIKE ${add(`%${query.topic}%`)}`);
    if (query.level) where.push(`v.level = ${add(query.level)}`);
    if (query.language) where.push(`v.language = ${add(query.language)}`);
    if (query.q) {
      const p = add(`%${query.q}%`);
      where.push(
        `(v.title_fa ILIKE ${p} OR v.title_en ILIKE ${p} OR v.description ILIKE ${p}
          OR v.topic ILIKE ${p} OR v.curriculum_node ILIKE ${p}
          OR EXISTS (SELECT 1 FROM video_transcript_segments ts WHERE ts.video_id = v.id AND ts.text ILIKE ${p}))`,
      );
    }
    const limit = add(query.limit);
    const offset = add(query.offset);
    const qParam = query.q ? `%${query.q}%` : null;
    const result = await db.query<VideoRow>(
      `SELECT v.*, b.title AS book_title, c.title AS chapter_title, l.title AS lesson_title,
              (SELECT count(*)::int FROM video_transcript_segments t WHERE t.video_id = v.id) AS transcript_count,
              CASE WHEN $${params.length + 1}::text IS NULL THEN 0 ELSE
                (SELECT count(*)::int FROM video_transcript_segments tm
                  WHERE tm.video_id = v.id AND tm.text ILIKE $${params.length + 1}) END AS transcript_match_count,
              p.position_seconds AS progress_position, p.watched_seconds AS progress_watched,
              p.completed AS progress_completed, p.last_watched_at AS progress_last_watched_at
         FROM video_items v
         LEFT JOIN school_books b ON b.id = v.school_book_id
         LEFT JOIN school_book_chapters c ON c.id = v.school_chapter_id
         LEFT JOIN school_book_lessons l ON l.id = v.school_lesson_id
         LEFT JOIN video_progress p ON p.video_id = v.id AND p.user_id = $1
        WHERE ${where.join(" AND ")}
        ORDER BY (p.last_watched_at IS NOT NULL) DESC, p.last_watched_at DESC NULLS LAST, v.published_at DESC NULLS LAST
        LIMIT ${limit} OFFSET ${offset}`,
      [...params, qParam],
    );
    return reply.send({
      items: result.rows.map((row) => ({
        ...toVideo(row),
        progress: {
          positionSeconds: row.progress_position ?? 0,
          watchedSeconds: row.progress_watched ?? 0,
          completed: row.progress_completed ?? false,
          lastWatchedAt: iso(row.progress_last_watched_at),
          countsTowardMastery: false,
        },
      })),
    });
  });

  app.get("/v1/videos/search/transcript", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const query = parseInput(TranscriptSearchQuery, request.query);
    const configuredLimit = await readSettingValue(db, "video_library_search_limit");
    const limit = Math.min(query.limit ?? configuredLimit, configuredLimit);
    const params: unknown[] = [`%${query.q}%`];
    const where: string[] = [PUBLIC_VISIBLE, "t.text ILIKE $1"];
    if (query.videoId) {
      params.push(query.videoId);
      where.push(`t.video_id = $${params.length}`);
    }
    params.push(limit);
    const result = await db.query<SegmentRow>(
      `SELECT t.id, t.video_id, t.start_seconds, t.end_seconds, t.text, t.order_idx,
              v.title_fa AS video_title_fa, v.title_en AS video_title_en,
              v.slug AS video_slug, v.duration_seconds AS video_duration
         FROM video_transcript_segments t
         JOIN video_items v ON v.id = t.video_id
        WHERE ${where.join(" AND ")}
        ORDER BY v.title_fa ASC, t.start_seconds ASC
        LIMIT $${params.length}`,
      params,
    );
    return reply.send({
      query: query.q,
      items: result.rows.map(toSegment),
    });
  });

  app.get("/v1/videos/progress", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const result = await db.query<VideoRow>(
      `SELECT v.*, b.title AS book_title, c.title AS chapter_title, l.title AS lesson_title,
              (SELECT count(*)::int FROM video_transcript_segments t WHERE t.video_id = v.id) AS transcript_count,
              p.position_seconds AS progress_position, p.watched_seconds AS progress_watched,
              p.completed AS progress_completed, p.last_watched_at AS progress_last_watched_at
         FROM video_progress p
         JOIN video_items v ON v.id = p.video_id
         LEFT JOIN school_books b ON b.id = v.school_book_id
         LEFT JOIN school_book_chapters c ON c.id = v.school_chapter_id
         LEFT JOIN school_book_lessons l ON l.id = v.school_lesson_id
        WHERE p.user_id = $1 AND ${PUBLIC_VISIBLE}
        ORDER BY p.last_watched_at DESC LIMIT 20`,
      [user.id],
    );
    return reply.send({
      items: result.rows.map((row) => ({
        ...toVideo(row),
        progress: {
          positionSeconds: row.progress_position ?? 0,
          watchedSeconds: row.progress_watched ?? 0,
          completed: row.progress_completed ?? false,
          lastWatchedAt: iso(row.progress_last_watched_at),
          countsTowardMastery: false,
        },
      })),
    });
  });

  app.get("/v1/videos/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const row = await loadVisibleVideo(id);
    const segments = await db.query<SegmentRow>(
      `SELECT id, video_id, start_seconds, end_seconds, text, order_idx
         FROM video_transcript_segments WHERE video_id = $1 ORDER BY start_seconds ASC, order_idx ASC`,
      [id],
    );
    const progress = await db.query<ProgressRow>(
      `SELECT * FROM video_progress WHERE user_id = $1 AND video_id = $2`,
      [user.id, id],
    );
    return reply.send({
      video: toVideo(row),
      transcript: segments.rows.map(toSegment),
      progress: toProgress(progress.rows[0]),
    });
  });

  app.post("/v1/videos/:id/progress", { preHandler: [app.authenticate] }, async (request, reply) => {
    await assertEnabled();
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const input = parseInput(ProgressInput, request.body);
    const video = await loadVisibleVideo(id);
    const maxPosition = video.duration_seconds > 0 ? video.duration_seconds : 86_400;
    if (input.positionSeconds > maxPosition) {
      throw badRequest("موقعیت پخش از مدت ویدئو بیشتر است.");
    }
    const result = await db.query<ProgressRow>(
      `INSERT INTO video_progress
         (user_id, video_id, position_seconds, watched_seconds, completed, last_watched_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, now(), now())
       ON CONFLICT (user_id, video_id) DO UPDATE SET
         position_seconds = EXCLUDED.position_seconds,
         watched_seconds = GREATEST(video_progress.watched_seconds, EXCLUDED.watched_seconds),
         completed = video_progress.completed OR EXCLUDED.completed,
         last_watched_at = now(),
         updated_at = now()
       RETURNING *`,
      [
        user.id,
        id,
        input.positionSeconds,
        Math.min(input.watchedSeconds ?? input.positionSeconds, 86_400),
        input.completed ?? false,
      ],
    );
    return reply.send({ progress: toProgress(result.rows[0]) });
  });

  // ===== مسیرهای ادمین محتوا =====

  app.get(
    "/v1/admin/videos/items",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(AdminQuery, request.query);
      const params: unknown[] = [];
      const where: string[] = [];
      if (query.status) {
        params.push(query.status);
        where.push(`v.status = $${params.length}`);
      }
      if (query.rightsStatus) {
        params.push(query.rightsStatus);
        where.push(`v.rights_status = $${params.length}`);
      }
      const result = await db.query<VideoRow>(
        `SELECT v.*, b.title AS book_title, c.title AS chapter_title, l.title AS lesson_title,
                (SELECT count(*)::int FROM video_transcript_segments t WHERE t.video_id = v.id) AS transcript_count
           FROM video_items v
           LEFT JOIN school_books b ON b.id = v.school_book_id
           LEFT JOIN school_book_chapters c ON c.id = v.school_chapter_id
           LEFT JOIN school_book_lessons l ON l.id = v.school_lesson_id
          ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY v.created_at DESC LIMIT 300`,
        params,
      );
      return reply.send({ items: result.rows.map((row) => toVideo(row, { includeRights: true, includeAdmin: true })) });
    },
  );

  app.post(
    "/v1/admin/videos/items",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const input = parseInput(ItemCreate, request.body);
      await assertCurriculumRefs(input);
      const created = await db.transaction!(async (tx) => {
        const result = await tx.query<VideoRow>(
          `INSERT INTO video_items
             (slug, title_fa, title_en, description, provider, source_url, embed_url, thumbnail_url,
              duration_seconds, language, subject_slug, grade_level, school_book_id, school_chapter_id,
              school_lesson_id, curriculum_node, topic, level, age_min, age_max, rights_status, rights_type,
              rights_license, rights_holder, rights_evidence_url, rights_expires_at, attribution_text,
              status, version, quality_status, is_ai_generated, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
                   $19, $20, 'pending', $21, $22, $23, $24, $25::timestamptz, $26, 'draft', 1, 'unreviewed', false, $27)
           RETURNING *`,
          [
            input.slug,
            input.titleFa,
            input.titleEn,
            input.description,
            input.provider,
            input.sourceUrl,
            input.embedUrl ?? null,
            input.thumbnailUrl ?? null,
            input.durationSeconds,
            input.language,
            input.subjectSlug ?? null,
            input.gradeLevel ?? null,
            input.schoolBookId ?? null,
            input.schoolChapterId ?? null,
            input.schoolLessonId ?? null,
            input.curriculumNode,
            input.topic,
            input.level,
            input.ageMin ?? null,
            input.ageMax ?? null,
            input.rightsType,
            input.rightsLicense,
            input.rightsHolder,
            input.rightsEvidenceUrl ?? null,
            input.rightsExpiresAt ?? null,
            input.attributionText,
            actor.id,
          ],
        );
        const row = result.rows[0]!;
        await writeAudit(tx, {
          actorId: actor.id,
          action: "video.item.create",
          entity: "video_items",
          entityId: row.id,
          diff: { reason, slug: row.slug, provider: row.provider, isAiGenerated: row.is_ai_generated },
          ip: request.ip,
        });
        return row;
      });
      return reply.code(201).send({ video: toVideo(created, { includeRights: true, includeAdmin: true }) });
    },
  );

  app.get(
    "/v1/admin/videos/items/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParams, request.params);
      const row = await loadAdminItem(id);
      const segments = await db.query<SegmentRow>(
        `SELECT id, video_id, start_seconds, end_seconds, text, order_idx
           FROM video_transcript_segments WHERE video_id = $1 ORDER BY start_seconds ASC, order_idx ASC`,
        [id],
      );
      return reply.send({
        video: toVideo(row, { includeRights: true, includeAdmin: true }),
        transcript: segments.rows.map(toSegment),
      });
    },
  );

  app.patch(
    "/v1/admin/videos/items/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(ItemUpdate, request.body);
      await assertCurriculumRefs(input);
      const mapping: Array<[keyof typeof input, string]> = [
        ["titleFa", "title_fa"],
        ["titleEn", "title_en"],
        ["description", "description"],
        ["provider", "provider"],
        ["sourceUrl", "source_url"],
        ["embedUrl", "embed_url"],
        ["thumbnailUrl", "thumbnail_url"],
        ["durationSeconds", "duration_seconds"],
        ["language", "language"],
        ["subjectSlug", "subject_slug"],
        ["gradeLevel", "grade_level"],
        ["schoolBookId", "school_book_id"],
        ["schoolChapterId", "school_chapter_id"],
        ["schoolLessonId", "school_lesson_id"],
        ["curriculumNode", "curriculum_node"],
        ["topic", "topic"],
        ["level", "level"],
        ["ageMin", "age_min"],
        ["ageMax", "age_max"],
        ["rightsType", "rights_type"],
        ["attributionText", "attribution_text"],
      ];
      const sets: string[] = [];
      const params: unknown[] = [];
      for (const [key, column] of mapping) {
        if (key in input && input[key] !== undefined) {
          params.push(input[key]);
          sets.push(`${column} = $${params.length}`);
        }
      }
      const updated = await db.transaction!(async (tx) => {
        const existing = await tx.query<VideoRow>(`SELECT * FROM video_items WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("ویدئو پیدا نشد.");
        if (row.status === "published" || row.status === "withdrawn") {
          throw conflict("ویدئوی منتشرشده یا برداشت‌شده تغییرناپذیر است؛ ابتدا لغو انتشار یا نسخهٔ تازه بساز.");
        }
        const idParam = params.length + 1;
        try {
          const result = await tx.query<VideoRow>(
            `UPDATE video_items SET ${sets.join(", ")}, updated_at = now()
              WHERE id = $${idParam} RETURNING *`,
            [...params, id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video.item.update",
            entity: "video_items",
            entityId: id,
            diff: { reason, fields: Object.keys(input) },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ video: toVideo(updated, { includeRights: true, includeAdmin: true }) });
    },
  );

  app.post(
    "/v1/admin/videos/items/:id/transcript",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(TranscriptInput, request.body);
      const saved = await db.transaction!(async (tx) => {
        const existing = await tx.query<VideoRow>(`SELECT * FROM video_items WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("ویدئو پیدا نشد.");
        if (row.status === "published" || row.status === "withdrawn") {
          throw conflict("زیرنویس ویدئوی منتشرشده یا برداشت‌شده تغییرناپذیر است.");
        }
        await tx.query(`DELETE FROM video_transcript_segments WHERE video_id = $1`, [id]);
        for (const [index, segment] of input.segments.entries()) {
          await tx.query(
            `INSERT INTO video_transcript_segments (video_id, start_seconds, end_seconds, text, order_idx)
             VALUES ($1, $2, $3, $4, $5)`,
            [id, segment.startSeconds, segment.endSeconds, segment.text, index],
          );
        }
        await tx.query(`UPDATE video_items SET updated_at = now() WHERE id = $1`, [id]);
        await writeAudit(tx, {
          actorId: actor.id,
          action: "video.item.transcript",
          entity: "video_items",
          entityId: id,
          diff: { reason, segments: input.segments.length },
          ip: request.ip,
        });
        return input.segments.length;
      });
      return reply.send({ savedSegments: saved });
    },
  );

  app.post(
    "/v1/admin/videos/items/:id/verify-rights",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(VerifyRightsInput, request.body);
      if (input.rightsStatus === "verified") {
        if (input.rightsExpiresAt && new Date(input.rightsExpiresAt).getTime() <= Date.now()) {
          throw badRequest("تاریخ انقضای حقوق باید در آینده باشد.");
        }
      }
      const updated = await db.transaction!(async (tx) => {
        const existing = await tx.query<VideoRow>(`SELECT * FROM video_items WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("ویدئو پیدا نشد.");
        if (row.status === "published" || row.status === "withdrawn") {
          throw conflict("حقوق ویدئوی منتشرشده از مسیر لغو انتشار/برداشت تغییر می‌کند، نه این مسیر.");
        }
        const license = input.rightsLicense ?? row.rights_license;
        const holder = input.rightsHolder ?? row.rights_holder;
        const evidence = input.rightsEvidenceUrl ?? row.rights_evidence_url;
        const expiresAt = input.rightsExpiresAt === undefined ? row.rights_expires_at : input.rightsExpiresAt;
        if (input.rightsStatus === "verified") {
          if (!license.trim() || !holder.trim()) {
            throw badRequest("برای تأیید حقوق، نوع مجوز و دارندهٔ حق الزامی است.");
          }
          if (!evidence || !/^https?:\/\//.test(evidence)) {
            throw badRequest("برای تأیید حقوق، نشانی شاهد حقوق الزامی است.");
          }
          if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
            throw conflict("حقوق این ویدئو منقضی شده است و تأیید معتبر ممکن نیست.");
          }
        }
        try {
          const result = await tx.query<VideoRow>(
            `UPDATE video_items
                SET rights_status = $2, rights_license = $3, rights_holder = $4,
                    rights_evidence_url = $5, rights_expires_at = $6::timestamptz,
                    attribution_text = COALESCE($7, attribution_text), updated_at = now()
              WHERE id = $1 RETURNING *`,
            [
              id,
              input.rightsStatus,
              license,
              holder,
              evidence ?? null,
              expiresAt ? new Date(expiresAt).toISOString() : null,
              input.attributionText ?? null,
            ],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video.item.verify_rights",
            entity: "video_items",
            entityId: id,
            diff: {
              reason,
              rightsStatus: input.rightsStatus,
              license,
              holder,
              expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
            },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ video: toVideo(updated, { includeRights: true, includeAdmin: true }) });
    },
  );

  app.post(
    "/v1/admin/videos/items/:id/moderate",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(ModerateInput, request.body);
      const updated = await db.transaction!(async (tx) => {
        const existing = await tx.query<VideoRow>(`SELECT * FROM video_items WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("ویدئو پیدا نشد.");
        if (row.status === "published" || row.status === "withdrawn") {
          throw conflict("بازبینی ویدئوی منتشرشده از مسیر لغو انتشار/برداشت انجام می‌شود.");
        }
        if ((input.ageMin ?? row.age_min) && (input.ageMax ?? row.age_max) && Number(input.ageMax ?? row.age_max) < Number(input.ageMin ?? row.age_min)) {
          throw badRequest("حداکثر سن باید بزرگ‌تر یا مساوی حداقل سن باشد.");
        }
        try {
          const result = await tx.query<VideoRow>(
            `UPDATE video_items
                SET quality_status = $2,
                    age_min = COALESCE($3, age_min), age_max = COALESCE($4, age_max),
                    reviewed_by = $5, reviewed_at = now(), updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id, input.qualityStatus, input.ageMin ?? null, input.ageMax ?? null, actor.id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video.item.moderate",
            entity: "video_items",
            entityId: id,
            diff: { reason, qualityStatus: input.qualityStatus, ageMin: input.ageMin ?? null, ageMax: input.ageMax ?? null },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ video: toVideo(updated, { includeRights: true, includeAdmin: true }) });
    },
  );

  app.post(
    "/v1/admin/videos/items/:id/publish",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const published = await db.transaction!(async (tx) => {
        const existing = await tx.query<VideoRow>(`SELECT * FROM video_items WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("ویدئو پیدا نشد.");
        if (!["draft", "in_review", "unpublished"].includes(row.status)) {
          throw conflict("فقط ویدئوی پیش‌نویس، در بازبینی یا لغوشده از انتشار قابل انتشار است.");
        }
        if (row.rights_status !== "verified") throw conflict("انتشار ویدئو بدون حقوق تأییدشده ممکن نیست.");
        if (row.quality_status !== "approved") throw conflict("انتشار ویدئو بدون کیفیت تأییدشده ممکن نیست.");
        if (!row.rights_license.trim() || !row.rights_holder.trim()) {
          throw conflict("مجوز و دارندهٔ حق برای انتشار الزامی است.");
        }
        if (row.rights_expires_at && new Date(row.rights_expires_at).getTime() <= Date.now()) {
          throw conflict("حقوق این ویدئو منقضی شده است و قابل انتشار نیست.");
        }
        if (!row.reviewed_by) throw conflict("بازبینی انسانی پیش از انتشار الزامی است.");
        try {
          const result = await tx.query<VideoRow>(
            `UPDATE video_items
                SET status = 'published', published_at = now(), updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video.item.publish",
            entity: "video_items",
            entityId: id,
            diff: {
              reason,
              slug: row.slug,
              version: row.version,
              rightsLicense: row.rights_license,
              rightsHolder: row.rights_holder,
              rightsExpiresAt: iso(row.rights_expires_at),
              isAiGenerated: row.is_ai_generated,
            },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ video: toVideo(published, { includeRights: true, includeAdmin: true }) });
    },
  );

  app.post(
    "/v1/admin/videos/items/:id/unpublish",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const updated = await db.transaction!(async (tx) => {
        const existing = await tx.query<VideoRow>(`SELECT * FROM video_items WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("ویدئو پیدا نشد.");
        if (row.status !== "published") throw conflict("فقط ویدئوی منتشرشده لغو انتشار می‌شود.");
        try {
          const result = await tx.query<VideoRow>(
            `UPDATE video_items SET status = 'unpublished', updated_at = now() WHERE id = $1 RETURNING *`,
            [id],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video.item.unpublish",
            entity: "video_items",
            entityId: id,
            diff: { reason, slug: row.slug },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ video: toVideo(updated, { includeRights: true, includeAdmin: true }) });
    },
  );

  app.post(
    "/v1/admin/videos/items/:id/withdraw",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(WithdrawInput, request.body ?? {});
      const updated = await db.transaction!(async (tx) => {
        const existing = await tx.query<VideoRow>(`SELECT * FROM video_items WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("ویدئو پیدا نشد.");
        if (row.status === "withdrawn") throw conflict("این ویدئو قبلاً برداشت شده است.");
        if (!["published", "unpublished", "draft", "in_review"].includes(row.status)) {
          throw conflict("وضعیت این ویدئو اجازهٔ برداشت نمی‌دهد.");
        }
        try {
          const result = await tx.query<VideoRow>(
            `UPDATE video_items
                SET status = 'withdrawn', withdrawn_at = now(),
                    rights_status = COALESCE($2, rights_status), updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id, input.rightsStatus ?? null],
          );
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video.item.withdraw",
            entity: "video_items",
            entityId: id,
            diff: {
              reason,
              slug: row.slug,
              previousStatus: row.status,
              rightsStatus: input.rightsStatus ?? row.rights_status,
              takeDown: input.takeDown ?? true,
            },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ video: toVideo(updated, { includeRights: true, includeAdmin: true }) });
    },
  );

  app.get(
    "/v1/admin/videos/stats",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      const result = await db.query<Record<string, string>>(
        `SELECT
           (SELECT count(*)::text FROM video_items) AS total,
           (SELECT count(*)::text FROM video_items WHERE status = 'published') AS published,
           (SELECT count(*)::text FROM video_items WHERE status = 'published'
              AND rights_status = 'verified' AND (rights_expires_at IS NULL OR rights_expires_at > now())) AS published_with_valid_rights,
           (SELECT count(*)::text FROM video_items WHERE rights_status = 'pending') AS pending_rights,
           (SELECT count(*)::text FROM video_items WHERE rights_status IN ('expired', 'revoked')) AS revoked_or_expired,
           (SELECT count(*)::text FROM video_items WHERE status = 'withdrawn') AS withdrawn,
           (SELECT count(*)::text FROM video_items WHERE is_ai_generated = true) AS ai_generated,
           (SELECT count(*)::text FROM video_transcript_segments) AS transcript_segments,
           (SELECT count(*)::text FROM video_progress) AS progress_rows`,
      );
      const row = result.rows[0] ?? {};
      const num = (key: string): number => Number(row[key] ?? 0);
      return reply.send({
        total: num("total"),
        published: num("published"),
        publishedWithValidRights: num("published_with_valid_rights"),
        pendingRights: num("pending_rights"),
        revokedOrExpired: num("revoked_or_expired"),
        withdrawn: num("withdrawn"),
        aiGenerated: num("ai_generated"),
        transcriptSegments: num("transcript_segments"),
        progressRows: num("progress_rows"),
      });
    },
  );
}
