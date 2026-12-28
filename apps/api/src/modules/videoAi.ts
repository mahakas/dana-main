import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import type { Db } from "../db.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser, normalizeAdminReason } from "../lib/auth.js";
import { badRequest, conflict, notFound, problem, tooManyRequests } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";
import {
  estimateVideoAiCost,
  generateLocalVideoPlan,
  type PipelineSource,
  type StoryboardScene,
} from "../lib/videoAiPipeline.js";

/**
 * DANA-VIDEO-AI-22 — خط تولید ویدئوی آموزشی با هوش مصنوعی.
 *
 * چرخه: queued → پردازش (اسکریپت/استوری‌بورد/دارایی/پیش‌نمایش/بررسی خودکار) →
 * in_review → تأیید/رد انسانی → approved → انتشار به‌عنوان ویدئوی برچسب‌خوردهٔ AI.
 *
 * گیت‌ها:
 * - ورودی فقط از منبع آموزشی تأییدشده (درس کتاب منتشرشده، سؤال آزمون رسمی فعال،
 *   یا ویدئوی منتشرشده با حقوق معتبر) پذیرفته می‌شود.
 * - ارائه‌دهنده و مدل باید در فهرست مجاز تنظیمات باشند.
 * - سقف هزینهٔ کار/روز/کاربر/هم‌زمانی و کلید قطع سروراعمال می‌شود.
 * - idempotency key از ساخت کار تکراری جلوگیری می‌کند و هزینه قابل ردیابی است.
 * - هیچ کار AI بدون بازبینی انسانی و checks_passed منتشر نمی‌شود (هم API و هم Trigger).
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");
const IdParams = z.object({ id: Uuid });

const SourceKind = z.enum(["book_lesson", "official_exam_question", "video_item"]);
const JobStatus = z.enum([
  "queued",
  "script_ready",
  "storyboard_ready",
  "preview_ready",
  "checks_passed",
  "in_review",
  "approved",
  "rejected",
  "published",
  "cancelled",
  "failed",
]);

const CreateJobInput = z.object({
  title: z.string().trim().min(3).max(240),
  brief: z.string().trim().max(4000).default(""),
  language: z.enum(["fa", "en"]).default("fa"),
  targetDurationSec: z.number().int().min(15).max(1800).default(90),
  sourceKind: SourceKind,
  sourceId: Uuid,
  curriculumNode: z.string().trim().max(200).default(""),
  provider: z.string().trim().min(1).max(60).default("local"),
  model: z.string().trim().min(1).max(80).default("template-v1"),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

const ListQuery = z.object({
  status: JobStatus.optional(),
  sourceKind: SourceKind.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});

const ReviewInput = z.object({
  decision: z.enum(["approve", "reject"]),
  notes: z.string().trim().min(3, "یادداشت بازبینی الزامی است").max(2000),
});

const ACTIVE_STATUSES = [
  "queued",
  "script_ready",
  "storyboard_ready",
  "preview_ready",
  "checks_passed",
  "in_review",
  "approved",
] as const;

interface JobRow {
  id: string;
  title: string;
  brief: string;
  language: "fa" | "en";
  target_duration_sec: number;
  source_kind: "book_lesson" | "official_exam_question" | "video_item";
  source_id: string;
  source_title: string;
  source_provenance: Record<string, unknown>;
  curriculum_node: string;
  status: string;
  script: string;
  storyboard: unknown;
  assets: unknown;
  preview_markup: string;
  checks: Record<string, unknown>;
  checks_passed: boolean;
  provider: string;
  model: string;
  prompt_version: string;
  estimated_cost_rial: string | number;
  actual_cost_rial: string | number;
  budget_cap_rial: string | number;
  idempotency_key: string | null;
  created_by: string;
  reviewed_by: string | null;
  review_notes: string;
  reviewed_at: Date | null;
  published_video_id: string | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  error_message: string | null;
  attempt_count: number;
  created_at: Date;
  updated_at: Date;
}

interface EventRow {
  id: string;
  job_id: string;
  from_status: string | null;
  to_status: string;
  actor_id: string | null;
  note: string;
  metadata: Record<string, unknown>;
  created_at: Date;
}

interface EligibleSource extends PipelineSource {
  provenance: Record<string, unknown>;
  curriculumNode: string;
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toJob(row: JobRow) {
  return {
    id: row.id,
    title: row.title,
    brief: row.brief,
    language: row.language,
    targetDurationSec: row.target_duration_sec,
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    sourceTitle: row.source_title,
    sourceProvenance: row.source_provenance ?? {},
    curriculumNode: row.curriculum_node,
    status: row.status,
    script: row.script,
    storyboard: Array.isArray(row.storyboard) ? row.storyboard : [],
    assets: Array.isArray(row.assets) ? row.assets : [],
    previewMarkup: row.preview_markup,
    checks: row.checks ?? {},
    checksPassed: row.checks_passed,
    provider: row.provider,
    model: row.model,
    promptVersion: row.prompt_version,
    estimatedCostRial: Number(row.estimated_cost_rial),
    actualCostRial: Number(row.actual_cost_rial),
    budgetCapRial: Number(row.budget_cap_rial),
    idempotencyKey: row.idempotency_key,
    createdBy: row.created_by,
    reviewedBy: row.reviewed_by,
    reviewNotes: row.review_notes,
    reviewedAt: iso(row.reviewed_at),
    publishedVideoId: row.published_video_id,
    cancelledAt: iso(row.cancelled_at),
    cancelReason: row.cancel_reason,
    errorMessage: row.error_message,
    attemptCount: row.attempt_count,
    isAiGenerated: true,
    aiLabel: "AI_GENERATED",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function toEvent(row: EventRow) {
  return {
    id: row.id,
    jobId: row.job_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    actorId: row.actor_id,
    note: row.note,
    metadata: row.metadata ?? {},
    createdAt: iso(row.created_at),
  };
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
  if (isGuard(error, "AV001")) {
    throw problem({
      status: 409,
      title: "قانون چرخهٔ تولید ویدئوی AI",
      code: "VIDEO_AI_HUMAN_REVIEW_GATE",
      detail: "انتشار خروجی AI فقط پس از تأیید انسانی، checks_passed و ساخت ویدئو مجاز است.",
    });
  }
  if (isGuard(error, "AV002")) {
    throw problem({
      status: 409,
      title: "سقف بودجهٔ ویدئوی AI",
      code: "VIDEO_AI_BUDGET_CAP",
      detail: "هزینهٔ واقعی از سقف بودجهٔ این کار بیشتر می‌شود؛ اجرا متوقف شد.",
    });
  }
  throw error;
}

function allowlist(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

async function loadEligibleSource(db: Db, kind: string, id: string): Promise<EligibleSource> {
  if (kind === "book_lesson") {
    const result = await db.query<{
      id: string;
      title: string;
      content: string;
      order_index: number;
      chapter_id: string;
      chapter_title: string;
      book_id: string;
      book_title: string;
      grade_level: string;
      subject: string;
      edition: string;
      source_url: string | null;
      license_note: string;
      book_status: string;
    }>(
      `SELECT l.id, l.title, l.content, l.order_index, l.chapter_id, c.title AS chapter_title,
              b.id AS book_id, b.title AS book_title, b.grade_level, b.subject, b.edition,
              b.source_url, b.license_note, b.status AS book_status
         FROM school_book_lessons l
         JOIN school_book_chapters c ON c.id = l.chapter_id
         JOIN school_books b ON b.id = l.book_id
        WHERE l.id = $1 AND l.archived_at IS NULL AND c.archived_at IS NULL AND b.status = 'published'`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw badRequest("درس کتاب انتخاب‌شده پیدا نشد یا کتاب آن منتشر نشده است.");
    const content = row.content.trim() || `${row.title} — ${row.book_title}`;
    return {
      kind: "book_lesson",
      title: row.title,
      content,
      attribution: `کتاب «${row.book_title}» (${row.subject || "عمومی"}، پایهٔ ${row.grade_level})، فصل «${row.chapter_title}»`,
      provenance: {
        sourceKind: "book_lesson",
        lessonId: row.id,
        lessonTitle: row.title,
        chapterId: row.chapter_id,
        chapterTitle: row.chapter_title,
        bookId: row.book_id,
        bookTitle: row.book_title,
        gradeLevel: row.grade_level,
        subject: row.subject,
        edition: row.edition,
        sourceUrl: row.source_url,
        licenseNote: row.license_note,
      },
      curriculumNode: `book:${row.book_id}:chapter:${row.chapter_id}:lesson:${row.id}`,
    };
  }

  if (kind === "official_exam_question") {
    const result = await db.query<{
      id: string;
      prompt: string;
      options: unknown;
      answer: unknown;
      explanation: string | null;
      difficulty: number;
      year: number | null;
      exam_id: string;
      exam_slug: string;
      exam_name: string;
      exam_grade: string | null;
      exam_type: string | null;
      exam_version: number;
    }>(
      `SELECT q.id, q.prompt, q.options, q.answer, q.explanation, q.difficulty, q.year,
              e.id AS exam_id, e.slug AS exam_slug, e.name_fa AS exam_name,
              e.grade AS exam_grade, e.exam_type, e.version AS exam_version
         FROM official_exam_questions q
         JOIN official_exams e ON e.id = q.exam_id
        WHERE q.id = $1 AND e.is_active = true AND e.deleted_at IS NULL`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw badRequest("سؤال آزمون رسمی انتخاب‌شده پیدا نشد یا آزمون آن فعال نیست.");
    const answer = typeof row.answer === "string" ? row.answer : JSON.stringify(row.answer ?? "");
    const options = Array.isArray(row.options) ? row.options.map(String).join(" | ") : "";
    const content = [
      row.prompt,
      options ? `گزینه‌ها: ${options}` : "",
      `پاسخ: ${answer}`,
      row.explanation ? `توضیح: ${row.explanation}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return {
      kind: "official_exam_question",
      title: `حل سؤال ${row.exam_name}`,
      content,
      attribution: `آزمون رسمی «${row.exam_name}» (${row.exam_slug})، نسخهٔ ${row.exam_version}${row.year ? `، سال ${row.year}` : ""}`,
      provenance: {
        sourceKind: "official_exam_question",
        questionId: row.id,
        examId: row.exam_id,
        examSlug: row.exam_slug,
        examName: row.exam_name,
        examGrade: row.exam_grade,
        examType: row.exam_type,
        examVersion: row.exam_version,
        year: row.year,
        difficulty: row.difficulty,
        prompt: row.prompt,
      },
      curriculumNode: `official_exam:${row.exam_id}:question:${row.id}`,
    };
  }

  if (kind === "video_item") {
    const result = await db.query<{
      id: string;
      slug: string;
      title_fa: string;
      title_en: string;
      description: string;
      topic: string;
      provider: string;
      source_url: string;
      rights_type: string;
      rights_license: string;
      rights_holder: string;
      attribution_text: string;
      curriculum_node: string;
      subject_slug: string | null;
      grade_level: string | null;
      duration_seconds: number;
      version: number;
    }>(
      `SELECT id, slug, title_fa, title_en, description, topic, provider, source_url,
              rights_type, rights_license, rights_holder, attribution_text, curriculum_node,
              subject_slug, grade_level, duration_seconds, version
         FROM video_items
        WHERE id = $1 AND status = 'published' AND rights_status = 'verified'
          AND quality_status = 'approved'
          AND (rights_expires_at IS NULL OR rights_expires_at > now())`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw badRequest("ویدئوی انتخاب‌شده پیدا نشد یا حقوق/انتشار معتبر ندارد.");
    return {
      kind: "video_item",
      title: row.title_fa,
      content: row.description.trim() || row.title_fa,
      attribution: `ویدئوی «${row.title_fa}» (${row.slug})، مجوز ${row.rights_license}، دارندهٔ حق ${row.rights_holder}`,
      provenance: {
        sourceKind: "video_item",
        videoId: row.id,
        slug: row.slug,
        titleFa: row.title_fa,
        titleEn: row.title_en,
        provider: row.provider,
        sourceUrl: row.source_url,
        rightsType: row.rights_type,
        rightsLicense: row.rights_license,
        rightsHolder: row.rights_holder,
        version: row.version,
      },
      curriculumNode: row.curriculum_node || `video:${row.id}`,
    };
  }

  throw badRequest("نوع منبع پشتیبانی نمی‌شود.");
}

export async function registerVideoAiRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  const assertEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "video_ai_enabled"))) {
      throw problem({
        status: 503,
        title: "تولید ویدئوی هوش مصنوعی",
        detail: "کلید قطع تولید ویدئوی AI فعال است؛ ساخت و پردازش کار جدید متوقف شده ولی داده‌ها و کارهای موجود حفظ می‌شوند.",
      });
    }
  };

  const requireReason = (request: { headers: Record<string, unknown> }): string => {
    const reason = normalizeAdminReason(request.headers["x-admin-reason"] as string | string[] | undefined);
    if (!reason) throw badRequest("دلیل تغییر الزامی است.");
    return reason;
  };

  const addEvent = async (
    tx: Db,
    jobId: string,
    fromStatus: string | null,
    toStatus: string,
    actorId: string | null,
    note: string,
    metadata: Record<string, unknown> = {},
  ): Promise<void> => {
    await tx.query(
      `INSERT INTO ai_video_job_events (job_id, from_status, to_status, actor_id, note, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [jobId, fromStatus, toStatus, actorId, note, JSON.stringify(metadata)],
    );
  };

  const loadJob = async (id: string, runner: Db = db): Promise<JobRow> => {
    const result = await runner.query<JobRow>(`SELECT * FROM ai_video_jobs WHERE id = $1`, [id]);
    const row = result.rows[0];
    if (!row) throw notFound("کار تولید ویدئوی AI پیدا نشد.");
    return row;
  };

  app.get(
    "/v1/admin/video-ai/config",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      const [
        enabled,
        maxCostPerJobRial,
        dailyBudgetRial,
        maxDailyJobsPerUser,
        maxConcurrentJobs,
        providerAllowlist,
        modelAllowlist,
      ] = await Promise.all([
        readSettingValue(db, "video_ai_enabled"),
        readSettingValue(db, "video_ai_max_cost_per_job_rial"),
        readSettingValue(db, "video_ai_daily_budget_rial"),
        readSettingValue(db, "video_ai_max_daily_jobs_per_user"),
        readSettingValue(db, "video_ai_max_concurrent_jobs"),
        readSettingValue(db, "video_ai_provider_allowlist"),
        readSettingValue(db, "video_ai_model_allowlist"),
      ]);
      return reply.send({
        enabled,
        maxCostPerJobRial,
        dailyBudgetRial,
        maxDailyJobsPerUser,
        maxConcurrentJobs,
        providers: allowlist(providerAllowlist),
        models: allowlist(modelAllowlist),
        humanReviewRequired: true,
      });
    },
  );

  app.get(
    "/v1/admin/video-ai/sources",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      const [lessons, questions, videos] = await Promise.all([
        db.query<{
          id: string;
          title: string;
          book_title: string;
          chapter_title: string;
          grade_level: string;
          subject: string;
        }>(
          `SELECT l.id, l.title, b.title AS book_title, c.title AS chapter_title,
                  b.grade_level, b.subject
             FROM school_book_lessons l
             JOIN school_book_chapters c ON c.id = l.chapter_id
             JOIN school_books b ON b.id = l.book_id
            WHERE l.archived_at IS NULL AND c.archived_at IS NULL AND b.status = 'published'
            ORDER BY b.title ASC, l.order_index ASC LIMIT 50`,
        ),
        db.query<{
          id: string;
          prompt: string;
          exam_id: string;
          exam_name: string;
          year: number | null;
        }>(
          `SELECT q.id, q.prompt, e.id AS exam_id, e.name_fa AS exam_name, q.year
             FROM official_exam_questions q
             JOIN official_exams e ON e.id = q.exam_id
            WHERE e.is_active = true AND e.deleted_at IS NULL
            ORDER BY e.name_fa ASC, q.order_idx ASC LIMIT 50`,
        ),
        db.query<{
          id: string;
          slug: string;
          title_fa: string;
          subject_slug: string | null;
          grade_level: string | null;
        }>(
          `SELECT id, slug, title_fa, subject_slug, grade_level
             FROM video_items
            WHERE status = 'published' AND rights_status = 'verified' AND quality_status = 'approved'
              AND (rights_expires_at IS NULL OR rights_expires_at > now())
            ORDER BY published_at DESC NULLS LAST LIMIT 50`,
        ),
      ]);
      return reply.send({
        bookLessons: lessons.rows.map((row) => ({
          id: row.id,
          kind: "book_lesson" as const,
          title: row.title,
          subtitle: `${row.book_title} — ${row.chapter_title}`,
          curriculumNode: `book:${row.book_title}:${row.grade_level}:${row.subject}`,
        })),
        officialQuestions: questions.rows.map((row) => ({
          id: row.id,
          kind: "official_exam_question" as const,
          title: `${row.year ? `${row.year} — ` : ""}${row.prompt.slice(0, 100)}`,
          subtitle: row.exam_name,
          curriculumNode: `official_exam:${row.exam_id}:question:${row.id}`,
        })),
        videos: videos.rows.map((row) => ({
          id: row.id,
          kind: "video_item" as const,
          title: row.title_fa,
          subtitle: [row.subject_slug, row.grade_level && `پایهٔ ${row.grade_level}`].filter(Boolean).join(" — ") || row.slug,
          curriculumNode: `video:${row.id}`,
        })),
      });
    },
  );

  app.get(
    "/v1/admin/video-ai/jobs",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(ListQuery, request.query);
      const params: unknown[] = [];
      const where: string[] = [];
      if (query.status) {
        params.push(query.status);
        where.push(`status = $${params.length}`);
      }
      if (query.sourceKind) {
        params.push(query.sourceKind);
        where.push(`source_kind = $${params.length}`);
      }
      params.push(query.limit);
      const limitParam = `$${params.length}`;
      params.push(query.offset);
      const offsetParam = `$${params.length}`;
      const result = await db.query<JobRow>(
        `SELECT * FROM ai_video_jobs
          ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY created_at DESC LIMIT ${limitParam} OFFSET ${offsetParam}`,
        params,
      );
      return reply.send({ items: result.rows.map(toJob) });
    },
  );

  app.get(
    "/v1/admin/video-ai/jobs/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const { id } = parseInput(IdParams, request.params);
      const job = await loadJob(id);
      const events = await db.query<EventRow>(
        `SELECT * FROM ai_video_job_events WHERE job_id = $1 ORDER BY created_at ASC`,
        [id],
      );
      return reply.send({ job: toJob(job), events: events.rows.map(toEvent) });
    },
  );

  app.post(
    "/v1/admin/video-ai/jobs",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const input = parseInput(CreateJobInput, request.body);
      await assertEnabled();

      const outcome = await db.transaction!(async (tx) => {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext('video-ai-budget'))`);
        if (input.idempotencyKey) {
          const existing = await tx.query<JobRow>(
            `SELECT * FROM ai_video_jobs WHERE idempotency_key = $1`,
            [input.idempotencyKey],
          );
          if (existing.rows[0]) {
            if (existing.rows[0].created_by !== actor.id) {
              throw conflict("کلید idempotency متعلق به کاربر دیگری است.");
            }
            return { job: existing.rows[0], idempotent: true };
          }
        }

        const source = await loadEligibleSource(tx, input.sourceKind, input.sourceId);
        const providerAllowlist = allowlist(await readSettingValue(tx, "video_ai_provider_allowlist"));
        const modelAllowlist = allowlist(await readSettingValue(tx, "video_ai_model_allowlist"));
        if (!providerAllowlist.includes(input.provider)) {
          throw badRequest("ارائه‌دهندهٔ انتخاب‌شده در فهرست مجاز مدیریت نیست.");
        }
        if (!modelAllowlist.includes(input.model)) {
          throw badRequest("مدل انتخاب‌شده در فهرست مجاز مدیریت نیست.");
        }

        const estimatedCost = estimateVideoAiCost(input.provider, input.targetDurationSec);
        const maxCostPerJob = await readSettingValue(tx, "video_ai_max_cost_per_job_rial");
        if (estimatedCost > maxCostPerJob) {
          throw conflict(
            `برآورد هزینهٔ این کار (${estimatedCost} ریال) از سقف هر کار (${maxCostPerJob} ریال) بیشتر است.`,
          );
        }

        const dailyJobs = await tx.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM ai_video_jobs
            WHERE created_by = $1 AND created_at >= date_trunc('day', now())`,
          [actor.id],
        );
        const maxDailyJobs = await readSettingValue(tx, "video_ai_max_daily_jobs_per_user");
        if (Number(dailyJobs.rows[0]?.count ?? 0) >= maxDailyJobs) {
          throw tooManyRequests(`سقف کار روزانهٔ هر کاربر (${maxDailyJobs} کار) پر شده است.`);
        }

        const active = await tx.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM ai_video_jobs WHERE status = ANY($1::text[])`,
          [ACTIVE_STATUSES],
        );
        const maxConcurrent = await readSettingValue(tx, "video_ai_max_concurrent_jobs");
        if (Number(active.rows[0]?.count ?? 0) >= maxConcurrent) {
          throw tooManyRequests(`سقف کارهای هم‌زمان خط تولید (${maxConcurrent}) پر شده است؛ ابتدا کارهای باز را تعیین تکلیف کن.`);
        }

        const dailyBudget = await readSettingValue(tx, "video_ai_daily_budget_rial");
        const spent = await tx.query<{ used: string }>(
          `SELECT COALESCE(SUM(CASE WHEN status IN ('published', 'approved') THEN actual_cost_rial ELSE estimated_cost_rial END), 0)::text AS used
             FROM ai_video_jobs
            WHERE created_at >= date_trunc('day', now())
              AND status NOT IN ('cancelled', 'failed', 'rejected')`,
        );
        const used = Number(spent.rows[0]?.used ?? 0);
        if (used + estimatedCost > dailyBudget) {
          throw conflict(
            `سقف بودجهٔ روزانهٔ ویدئوی AI (${dailyBudget} ریال) کافی نیست؛ مصرف امروز ${used} ریال است.`,
          );
        }

        const inserted = await tx.query<JobRow>(
          `INSERT INTO ai_video_jobs
             (title, brief, language, target_duration_sec, source_kind, source_id, source_title,
              source_provenance, curriculum_node, status, provider, model, prompt_version,
              estimated_cost_rial, actual_cost_rial, budget_cap_rial, idempotency_key, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, 'queued', $10, $11,
                   'video-ai-script-v1', $12, 0, $12, $13, $14)
           RETURNING *`,
          [
            input.title,
            input.brief,
            input.language,
            input.targetDurationSec,
            input.sourceKind,
            input.sourceId,
            source.title,
            JSON.stringify({
              ...source.provenance,
              attribution: source.attribution,
              pipeline: ["brief", "source_selection", "script", "storyboard", "assets", "preview", "automated_checks", "human_review", "publish"],
            }),
            input.curriculumNode || source.curriculumNode,
            input.provider,
            input.model,
            estimatedCost,
            input.idempotencyKey ?? null,
            actor.id,
          ],
        );
        const row = inserted.rows[0]!;
        await addEvent(tx, row.id, null, "queued", actor.id, reason, {
          sourceKind: input.sourceKind,
          sourceId: input.sourceId,
          estimatedCostRial: estimatedCost,
          budgetCapRial: estimatedCost,
        });
        await writeAudit(tx, {
          actorId: actor.id,
          action: "video_ai.job.create",
          entity: "ai_video_jobs",
          entityId: row.id,
          diff: {
            reason,
            sourceKind: input.sourceKind,
            sourceId: input.sourceId,
            provider: input.provider,
            model: input.model,
            estimatedCostRial: estimatedCost,
            idempotencyKey: input.idempotencyKey ?? null,
          },
          ip: request.ip,
        });
        return { job: row, idempotent: false };
      });

      return reply.code(outcome.idempotent ? 200 : 201).send({
        job: toJob(outcome.job),
        idempotent: outcome.idempotent,
      });
    },
  );

  app.post(
    "/v1/admin/video-ai/jobs/:id/process",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      await assertEnabled();

      const outcome = await db.transaction!(async (tx) => {
        const existing = await tx.query<JobRow>(`SELECT * FROM ai_video_jobs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("کار تولید ویدئوی AI پیدا نشد.");
        if (row.status === "in_review" || row.status === "approved" || row.status === "published") {
          return { job: row, alreadyProcessed: true };
        }
        if (row.status !== "queued") {
          throw conflict("فقط کار در وضعیت صف قابل پردازش است؛ برای کار ناموفق از retry استفاده کن.");
        }
        const providerAllowlist = allowlist(await readSettingValue(tx, "video_ai_provider_allowlist"));
        const modelAllowlist = allowlist(await readSettingValue(tx, "video_ai_model_allowlist"));
        if (!providerAllowlist.includes(row.provider) || !modelAllowlist.includes(row.model)) {
          throw conflict("ارائه‌دهنده یا مدل این کار دیگر در فهرست مجاز نیست.");
        }
        const source = await loadEligibleSource(tx, row.source_kind, row.source_id);
        const output = generateLocalVideoPlan({
          jobId: row.id,
          title: row.title,
          brief: row.brief,
          language: row.language,
          targetDurationSec: row.target_duration_sec,
          provider: row.provider,
          model: row.model,
          estimatedCostRial: Number(row.estimated_cost_rial),
          budgetCapRial: Number(row.budget_cap_rial),
          source,
        });
        if (output.actualCostRial > Number(row.budget_cap_rial)) {
          throw problem({
            status: 409,
            title: "سقف بودجهٔ ویدئوی AI",
            code: "VIDEO_AI_BUDGET_CAP",
            detail: "هزینهٔ واقعی از سقف بودجهٔ کار بیشتر شد؛ پردازش متوقف شد.",
          });
        }
        const nextStatus = output.checksPassed ? "in_review" : "failed";
        let updated: JobRow;
        try {
          const result = await tx.query<JobRow>(
            `UPDATE ai_video_jobs
                SET status = $2, script = $3, storyboard = $4::jsonb, assets = $5::jsonb,
                    preview_markup = $6, checks = $7::jsonb, checks_passed = $8,
                    provider = $9, model = $10, prompt_version = $11,
                    actual_cost_rial = $12, attempt_count = attempt_count + 1,
                    error_message = $13, updated_at = now()
              WHERE id = $1 RETURNING *`,
            [
              id,
              nextStatus,
              output.script,
              JSON.stringify(output.storyboard),
              JSON.stringify(output.assets),
              output.previewMarkup,
              JSON.stringify(output.checks),
              output.checksPassed,
              row.provider,
              output.model,
              output.promptVersion,
              output.actualCostRial,
              output.checksPassed ? null : "بررسی‌های خودکار ناموفق بود.",
            ],
          );
          updated = result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
        await addEvent(tx, id, "queued", nextStatus, actor.id, reason, {
          attempt: Number(updated.attempt_count),
          checksPassed: output.checksPassed,
          actualCostRial: output.actualCostRial,
        });
        await writeAudit(tx, {
          actorId: actor.id,
          action: "video_ai.job.process",
          entity: "ai_video_jobs",
          entityId: id,
          diff: {
            reason,
            toStatus: nextStatus,
            checksPassed: output.checksPassed,
            actualCostRial: output.actualCostRial,
            budgetCapRial: Number(updated.budget_cap_rial),
          },
          ip: request.ip,
        });
        return { job: updated, alreadyProcessed: false };
      });

      return reply.send({ job: toJob(outcome.job), alreadyProcessed: outcome.alreadyProcessed });
    },
  );

  app.post(
    "/v1/admin/video-ai/jobs/:id/retry",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      await assertEnabled();
      const updated = await db.transaction!(async (tx) => {
        const existing = await tx.query<JobRow>(`SELECT * FROM ai_video_jobs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("کار تولید ویدئوی AI پیدا نشد.");
        if (row.status !== "failed") throw conflict("فقط کار ناموفق قابل تلاش دوباره است.");
        try {
          const result = await tx.query<JobRow>(
            `UPDATE ai_video_jobs
                SET status = 'queued', error_message = NULL, updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id],
          );
          await addEvent(tx, id, "failed", "queued", actor.id, reason, { retry: true });
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video_ai.job.retry",
            entity: "ai_video_jobs",
            entityId: id,
            diff: { reason },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ job: toJob(updated) });
    },
  );

  app.post(
    "/v1/admin/video-ai/jobs/:id/cancel",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const cancelled = await db.transaction!(async (tx) => {
        const existing = await tx.query<JobRow>(`SELECT * FROM ai_video_jobs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("کار تولید ویدئوی AI پیدا نشد.");
        if (
          !["queued", "script_ready", "storyboard_ready", "preview_ready", "checks_passed", "in_review", "failed"].includes(
            row.status,
          )
        ) {
          throw conflict("این کار در وضعیتی نیست که قابل لغو باشد؛ کار تأییدشده فقط منتشر می‌شود و کار نهایی ترمینال است.");
        }
        try {
          const result = await tx.query<JobRow>(
            `UPDATE ai_video_jobs
                SET status = 'cancelled', cancelled_at = now(), cancel_reason = $2, updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id, reason],
          );
          await addEvent(tx, id, row.status, "cancelled", actor.id, reason);
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video_ai.job.cancel",
            entity: "ai_video_jobs",
            entityId: id,
            diff: { reason, previousStatus: row.status, estimatedCostRial: Number(row.estimated_cost_rial) },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ job: toJob(cancelled) });
    },
  );

  app.post(
    "/v1/admin/video-ai/jobs/:id/review",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const input = parseInput(ReviewInput, request.body);
      const reviewed = await db.transaction!(async (tx) => {
        const existing = await tx.query<JobRow>(`SELECT * FROM ai_video_jobs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("کار تولید ویدئوی AI پیدا نشد.");
        if (row.status !== "in_review") throw conflict("فقط کار در انتظار بازبینی انسانی قابل تأیید یا رد است.");
        if (!row.checks_passed) throw conflict("بررسی‌های خودکار این کار کامل نشده است.");
        const nextStatus = input.decision === "approve" ? "approved" : "rejected";
        try {
          const result = await tx.query<JobRow>(
            `UPDATE ai_video_jobs
                SET status = $2, reviewed_by = $3, review_notes = $4, reviewed_at = now(), updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id, nextStatus, actor.id, input.notes],
          );
          await addEvent(tx, id, "in_review", nextStatus, actor.id, input.notes, {
            decision: input.decision,
            checksPassed: row.checks_passed,
          });
          await writeAudit(tx, {
            actorId: actor.id,
            action: input.decision === "approve" ? "video_ai.job.approve" : "video_ai.job.reject",
            entity: "ai_video_jobs",
            entityId: id,
            diff: { reason, notes: input.notes, checksPassed: row.checks_passed },
            ip: request.ip,
          });
          return result.rows[0]!;
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({ job: toJob(reviewed) });
    },
  );

  app.post(
    "/v1/admin/video-ai/jobs/:id/publish",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = requireReason(request);
      const { id } = parseInput(IdParams, request.params);
      const result = await db.transaction!(async (tx) => {
        const existing = await tx.query<JobRow>(`SELECT * FROM ai_video_jobs WHERE id = $1 FOR UPDATE`, [id]);
        const row = existing.rows[0];
        if (!row) throw notFound("کار تولید ویدئوی AI پیدا نشد.");
        if (row.status === "published" && row.published_video_id) {
          return { job: row, videoId: row.published_video_id, idempotent: true };
        }
        if (row.status !== "approved") throw conflict("انتشار فقط برای کار تأییدشدهٔ انسانی مجاز است.");
        if (!row.checks_passed) throw conflict("بررسی‌های خودکار باید پیش از انتشار موفق باشند.");
        if (!row.reviewed_by) throw conflict("بازبینی انسانی پیش از انتشار الزامی است.");
        const source = await loadEligibleSource(tx, row.source_kind, row.source_id);
        if (!source) throw conflict("منبع آموزشی این کار دیگر تأییدشده یا در دسترس نیست؛ انتشار متوقف شد.");
        const sourceProvenance = {
          ...(row.source_provenance ?? {}),
          sourceStillEligibleAtPublish: true,
        };
        const slug = `ai-video-${row.id.slice(0, 18)}`;
        const description = [
          row.brief || row.title,
          row.language === "fa"
            ? `این ویدئو با هوش مصنوعی (${row.provider}/${row.model}) تولید و توسط بازبین انسانی تأیید شده است.`
            : `This video was generated with AI (${row.provider}/${row.model}) and approved by a human reviewer.`,
          row.source_title ? (row.language === "fa" ? `منبع آموزشی: ${row.source_title}` : `Educational source: ${row.source_title}`) : "",
        ]
          .filter(Boolean)
          .join("\n");
        let videoId: string;
        try {
          const inserted = await tx.query<{ id: string }>(
            `INSERT INTO video_items
               (slug, title_fa, title_en, description, provider, source_url, embed_url, thumbnail_url,
                duration_seconds, language, subject_slug, grade_level, school_book_id, school_chapter_id,
                school_lesson_id, curriculum_node, topic, level, age_min, age_max, rights_status, rights_type,
                rights_license, rights_holder, rights_evidence_url, rights_expires_at, attribution_text,
                status, version, quality_status, is_ai_generated, ai_job_id, created_by, reviewed_by, reviewed_at)
             VALUES ($1, $2, $3, $4, 'local', $5, NULL, NULL, $6, $7, NULL, NULL, NULL, NULL, NULL,
                     $8, $9, 'intro', 6, 99, 'verified', 'ai_generated', $10, $11, $12, NULL, $13,
                     'draft', 1, 'approved', true, $14, $15, $16, now())
             RETURNING id`,
            [
              slug,
              row.title,
              row.title,
              description,
              `https://dana.local/ai-video/${row.id}`,
              row.target_duration_sec,
              row.language,
              row.curriculum_node,
              row.title,
              `AI-generated original — ${row.provider}/${row.model} — prompt ${row.prompt_version}`,
              "DANA AI Studio",
              `https://dana.local/provenance/${row.id}`,
              row.language === "fa"
                ? `تولیدشده با هوش مصنوعی دانا (${row.provider}/${row.model})؛ بازبینی انسانی انجام شده است.`
                : `Generated by DANA AI (${row.provider}/${row.model}); human-reviewed.`,
              row.id,
              row.created_by,
              row.reviewed_by,
            ],
          );
          videoId = inserted.rows[0]!.id;
          const scenes = Array.isArray(row.storyboard) ? (row.storyboard as StoryboardScene[]) : [];
          for (const [index, scene] of scenes.entries()) {
            if (!scene || typeof scene.narration !== "string" || !scene.narration.trim()) continue;
            await tx.query(
              `INSERT INTO video_transcript_segments (video_id, start_seconds, end_seconds, text, order_idx)
               VALUES ($1, $2, $3, $4, $5)`,
              [videoId, Math.max(0, Number(scene.startSec) || 0), Math.max(0, Number(scene.endSec) || 0), scene.narration, index],
            );
          }
          await tx.query(
            `UPDATE video_items SET status = 'published', published_at = now(), updated_at = now() WHERE id = $1`,
            [videoId],
          );
          const updatedJob = await tx.query<JobRow>(
            `UPDATE ai_video_jobs
                SET status = 'published', published_video_id = $2, source_provenance = $3::jsonb, updated_at = now()
              WHERE id = $1 RETURNING *`,
            [id, videoId, JSON.stringify(sourceProvenance)],
          );
          await addEvent(tx, id, "approved", "published", actor.id, reason, {
            videoId,
            aiLabel: "AI_GENERATED",
            watermark: true,
          });
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video_ai.job.publish",
            entity: "ai_video_jobs",
            entityId: id,
            diff: {
              reason,
              videoId,
              slug,
              reviewedBy: row.reviewed_by,
              provider: row.provider,
              model: row.model,
              actualCostRial: Number(row.actual_cost_rial),
              sourceProvenance,
            },
            ip: request.ip,
          });
          await writeAudit(tx, {
            actorId: actor.id,
            action: "video.item.publish_ai",
            entity: "video_items",
            entityId: videoId,
            diff: { reason, jobId: id, isAiGenerated: true, aiLabel: "AI_GENERATED", humanReviewedBy: row.reviewed_by },
            ip: request.ip,
          });
          return { job: updatedJob.rows[0]!, videoId, idempotent: false };
        } catch (error) {
          translateGuard(error);
        }
      });
      return reply.send({
        job: toJob(result.job),
        videoId: result.videoId,
        idempotent: result.idempotent,
        aiLabel: "AI_GENERATED",
      });
    },
  );

  app.get(
    "/v1/admin/video-ai/stats",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      const result = await db.query<Record<string, string>>(
        `SELECT
           (SELECT count(*)::text FROM ai_video_jobs) AS jobs,
           (SELECT count(*)::text FROM ai_video_jobs WHERE status = 'queued') AS queued,
           (SELECT count(*)::text FROM ai_video_jobs WHERE status = 'in_review') AS in_review,
           (SELECT count(*)::text FROM ai_video_jobs WHERE status = 'approved') AS approved,
           (SELECT count(*)::text FROM ai_video_jobs WHERE status = 'published') AS published,
           (SELECT count(*)::text FROM ai_video_jobs WHERE status = 'cancelled') AS cancelled,
           (SELECT count(*)::text FROM ai_video_jobs WHERE status = 'failed') AS failed,
           (SELECT COALESCE(SUM(estimated_cost_rial), 0)::text FROM ai_video_jobs) AS estimated_cost,
           (SELECT COALESCE(SUM(actual_cost_rial), 0)::text FROM ai_video_jobs) AS actual_cost,
           (SELECT COALESCE(SUM(actual_cost_rial), 0)::text FROM ai_video_jobs WHERE created_at >= date_trunc('day', now())) AS actual_cost_today`,
      );
      const row = result.rows[0] ?? {};
      const num = (key: string): number => Number(row[key] ?? 0);
      return reply.send({
        jobs: num("jobs"),
        queued: num("queued"),
        inReview: num("in_review"),
        approved: num("approved"),
        published: num("published"),
        cancelled: num("cancelled"),
        failed: num("failed"),
        estimatedCostRial: num("estimated_cost"),
        actualCostRial: num("actual_cost"),
        actualCostTodayRial: num("actual_cost_today"),
      });
    },
  );
}
