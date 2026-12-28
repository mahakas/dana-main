import { buildEssayGradeMessages, parseEssayGradeJson, redactSensitiveText } from "@dana/ai";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { generateJsonWithRetry } from "../lib/aiJson.js";
import { currentUser } from "../lib/auth.js";
import { notFound, problem } from "../lib/problem.js";
import { toIso } from "../lib/serialize.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * DANA-WRITING-33 — تمرین نوشتار فارسی با بازخورد rubric:
 * دانش‌آموز با موضوع دلخواه (و اختیاراً یک مادهٔ درسی) متن فارسی می‌نویسد؛ متن با
 * rubric ثابت فارسی ارزیابی می‌شود. هر نوشته فقط برای خود کاربر ذخیره و دیده می‌شود.
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");

const CreateWritingSchema = z
  .object({
    topic: z.string().trim().min(2, "موضوع نوشته خیلی کوتاه است").max(200, "موضوع نوشته حداکثر ۲۰۰ نویسه"),
    text: z
      .string()
      .trim()
      .min(30, "نوشته باید دست‌کم ۳۰ نویسه باشد")
      .max(5000, "نوشته حداکثر ۵۰۰۰ نویسه"),
    materialId: Uuid.optional(),
  })
  .strict();

const ListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const SubmissionParamsSchema = z.object({ id: Uuid });

const ShareSchema = z.object({ shared: z.boolean() }).strict();

export const PERSIAN_WRITING_RUBRIC =
  "رعایت موضوع و محتوا (۳ نمره)؛ ساختار و نظم نوشته (۲ نمره)؛ انسجام و پیوستگی جمله‌ها (۲ نمره)؛ درستی املا، نشانه‌گذاری و دستور زبان (۲ نمره)؛ واژگان و بیان رسا (۱ نمره)";

interface WritingRow {
  id: string;
  user_id: string;
  material_id: string | null;
  topic: string;
  text: string;
  word_count: number;
  score: number;
  feedback: string;
  per_criterion: Array<{ criterion: string; max: number; given: number; why?: string }>;
  created_at: string | Date;
  shared_with_teacher?: boolean | null;
  teacher_feedback?: string | null;
  teacher_score?: number | string | null;
  teacher_reviewed_at?: string | Date | null;
}

function serializeWriting(row: WritingRow) {
  return {
    id: row.id,
    materialId: row.material_id,
    topic: row.topic,
    text: row.text,
    wordCount: Number(row.word_count ?? 0),
    score: Number(row.score ?? 0),
    feedback: row.feedback ?? "",
    perCriterion: Array.isArray(row.per_criterion) ? row.per_criterion : [],
    createdAt: toIso(row.created_at) ?? "",
    sharedWithTeacher: Boolean(row.shared_with_teacher),
    teacherFeedback: row.teacher_feedback ?? null,
    teacherScore:
      row.teacher_score === null || row.teacher_score === undefined ? null : Number(row.teacher_score),
    teacherReviewedAt: toIso(row.teacher_reviewed_at ?? null),
  };
}

function countWords(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

export async function registerWritingRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, providers } = deps;

  app.post("/v1/writing/submissions", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateWritingSchema, request.body);
    if (!(await readSettingValue(db, "writing_practice_enabled"))) {
      throw problem({
        status: 503,
        title: "تمرین نوشتار",
        detail: "تمرین نوشتار در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    if (body.materialId) {
      const material = await db.query<{ id: string }>(
        `SELECT id FROM materials WHERE id = $1 AND user_id = $2 AND status = 'ready'`,
        [body.materialId, user.id],
      );
      if (!material.rows[0]) throw notFound("ماده درسی پیدا نشد یا آماده نیست.");
    }

    const maxTokens = await readSettingValue(db, "writing_max_tokens");
    let graded: ReturnType<typeof parseEssayGradeJson>;
    try {
      const generated = await generateJsonWithRetry({
        db,
        providers,
        env,
        userId: user.id,
        feature: "writing",
        maxTokens,
        temperature: 0,
        messages: buildEssayGradeMessages({
          prompt: `موضوع نوشته: ${body.topic}`,
          rubric: PERSIAN_WRITING_RUBRIC,
          studentAnswer: redactSensitiveText(body.text),
        }),
        parse: parseEssayGradeJson,
      });
      graded = generated.value;
    } catch (error) {
      request.log.warn({ err: error }, "ارزیابی نوشتار ناموفق بود");
      throw problem({
        status: 422,
        title: "ارزیابی نوشتار ناموفق",
        detail: "ارزیابی نوشته انجام نشد؛ کمی بعد دوباره تلاش کنید.",
      });
    }

    const scorePercent = Math.max(0, Math.min(100, Math.round(graded.score * 10)));
    const result = await db.query<WritingRow>(
      `INSERT INTO writing_submissions (user_id, material_id, topic, text, word_count, score, feedback, per_criterion)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING *`,
      [
        user.id,
        body.materialId ?? null,
        body.topic,
        body.text,
        countWords(body.text),
        scorePercent,
        graded.feedback,
        JSON.stringify(graded.perCriterion ?? []),
      ],
    );
    const row = result.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت نوشته ناموفق بود." });
    return reply.code(201).send(serializeWriting(row));
  });

  // اشتراک اختیاری یک نوشته با معلم کلاس (پیش‌فرض خصوصی)؛ دانش‌آموز هر زمان می‌تواند روشن یا خاموش کند.
  app.patch("/v1/writing/submissions/:id/share", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(SubmissionParamsSchema, request.params);
    const body = parseInput(ShareSchema, request.body);
    const updated = await db.query<WritingRow>(
      `UPDATE writing_submissions SET shared_with_teacher = $3
        WHERE id = $1 AND user_id = $2 RETURNING *`,
      [id, user.id, body.shared],
    );
    const row = updated.rows[0];
    if (!row) throw notFound("نوشته پیدا نشد.");
    return reply.send(serializeWriting(row));
  });

  app.get("/v1/writing/submissions", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(ListQuerySchema, request.query);
    const result = await db.query<WritingRow>(
      `SELECT * FROM writing_submissions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [user.id, query.limit],
    );
    return reply.send({ items: result.rows.map(serializeWriting) });
  });
}
