import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { currentUser } from "../lib/auth.js";
import { conflict, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * دفترچهٔ اشتباهات و تمرین هدفمند (DANA-MISTAKE-23).
 *
 * - هر ردیف فقط متعلق به کاربر خودش است؛ همهٔ کوئری‌ها با `user_id = $currentUser`
 *   محدودند و شناسهٔ کاربر از توکن می‌آید.
 * - پاسخ غلط عینی کوییز در مسیر نمره‌دهی (`modules/quizzes.ts`) اینجا ثبت می‌شود؛
 *   پاسخ تشریحیِ بدون نمرهٔ قطعی هرگز اشتباه ثبت نمی‌کند.
 * - «تمرین هدفمند» یک کوییز تمرینی از سؤال‌های اشتباه باز می‌سازد: بدون فراخوانی مدل،
 *   بدون مصرف سهمیهٔ روزانهٔ کوییز و با ارجاع به سؤال اصلی تا پاسخ درست، زنجیرهٔ
 *   درست را جلو ببرد و پس از سقف تنظیم ادمین اشتباه را حل‌شده کند.
 * - خاموش‌کردن `mistakes_enabled` فقط ساخت تمرین تازه را می‌بندد؛ فهرست قبلی می‌ماند.
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");

const ListQuery = z.object({
  status: z.enum(["open", "resolved", "all"]).default("open"),
  topicId: Uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const PracticeBody = z.object({
  topicId: Uuid.optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

const ErrorTypeSchema = z
  .object({
    errorType: z.enum(["careless", "concept", "misread"]).nullable(),
  })
  .strict();

const MistakeIdParamsSchema = z.object({ id: Uuid });

interface MistakeRow {
  id: string;
  quiz_id: string;
  question_id: string;
  topic_id: string | null;
  question_type: string;
  prompt: string;
  options: unknown;
  answer: unknown;
  explanation: string | null;
  wrong_count: number;
  correct_streak: number;
  resolved_at: string | Date | null;
  last_wrong_at: string | Date;
  error_type?: string | null;
}

interface MistakeListItem {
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
  errorType: "careless" | "concept" | "misread" | null;
}

function toListItem(row: MistakeRow): MistakeListItem {
  return {
    id: row.id,
    quizId: row.quiz_id,
    questionId: row.question_id,
    topicId: row.topic_id ?? null,
    questionType: row.question_type,
    prompt: row.prompt,
    options: row.options ?? null,
    explanation: row.explanation ?? null,
    wrongCount: Number(row.wrong_count ?? 1),
    correctStreak: Number(row.correct_streak ?? 0),
    resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
    lastWrongAt: new Date(row.last_wrong_at).toISOString(),
    errorType:
      row.error_type === "careless" || row.error_type === "concept" || row.error_type === "misread"
        ? row.error_type
        : null,
  };
}

export async function registerMistakeRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  app.get("/v1/mistakes", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(ListQuery, request.query);
    const result = await db.query<MistakeRow>(
      `SELECT id, quiz_id, question_id, topic_id, question_type, prompt, options, answer, explanation,
              wrong_count, correct_streak, resolved_at, last_wrong_at, error_type
         FROM mistake_entries
        WHERE user_id = $1
          AND ($2::text = 'all'
               OR ($2 = 'open' AND resolved_at IS NULL)
               OR ($2 = 'resolved' AND resolved_at IS NOT NULL))
          AND ($3::uuid IS NULL OR topic_id = $3::uuid)
        ORDER BY (resolved_at IS NULL) DESC, last_wrong_at DESC
        LIMIT $4`,
      [user.id, query.status, query.topicId ?? null, query.limit],
    );
    return reply.send({ items: result.rows.map(toListItem) });
  });

  app.get("/v1/mistakes/stats", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<{
      open: number;
      resolved: number;
      total_wrong: number;
      careless: number | string;
      concept: number | string;
      misread: number | string;
    }>(
      `SELECT count(*) FILTER (WHERE resolved_at IS NULL)::int AS open,
              count(*) FILTER (WHERE resolved_at IS NOT NULL)::int AS resolved,
              coalesce(sum(wrong_count), 0)::int AS total_wrong,
              count(*) FILTER (WHERE error_type = 'careless')::int AS careless,
              count(*) FILTER (WHERE error_type = 'concept')::int AS concept,
              count(*) FILTER (WHERE error_type = 'misread')::int AS misread
         FROM mistake_entries
        WHERE user_id = $1`,
      [user.id],
    );
    const row = result.rows[0];
    return reply.send({
      open: Number(row?.open ?? 0),
      resolved: Number(row?.resolved ?? 0),
      totalWrong: Number(row?.total_wrong ?? 0),
      byErrorType: {
        careless: Number(row?.careless ?? 0),
        concept: Number(row?.concept ?? 0),
        misread: Number(row?.misread ?? 0),
      },
    });
  });

  // نوع خطا را خود دانش‌آموز ثبت می‌کند (بی‌دقتی، نفهمیدن مفهوم، بدخوانی صورت
  // سؤال) تا تمرین بعدی هدفمندتر شود؛ فقط روی اشتباه خود کاربر کار می‌کند.
  app.patch("/v1/mistakes/:id/error-type", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(MistakeIdParamsSchema, request.params);
    const body = parseInput(ErrorTypeSchema, request.body);
    const updated = await db.query<{ id: string; error_type: string | null }>(
      `UPDATE mistake_entries SET error_type = $3, updated_at = now()
        WHERE id = $1 AND user_id = $2 RETURNING id, error_type`,
      [id, user.id, body.errorType],
    );
    const row = updated.rows[0];
    if (!row) throw notFound("اشتباه پیدا نشد.");
    return reply.send({ id: row.id, errorType: row.error_type ?? null });
  });

  app.post("/v1/mistakes/practice", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(PracticeBody, request.body ?? {});

    if (!(await readSettingValue(db, "mistakes_enabled"))) {
      throw problem({
        status: 503,
        title: "تمرین اشتباهات",
        detail: "تمرین هدفمند اشتباهات در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }

    const maxQuestions = await readSettingValue(db, "mistakes_practice_max_questions");
    const limit = Math.min(body.limit ?? maxQuestions, maxQuestions);
    const rows = await db.query<MistakeRow>(
      `SELECT id, quiz_id, question_id, topic_id, question_type, prompt, options, answer, explanation,
              wrong_count, correct_streak, resolved_at, last_wrong_at
         FROM mistake_entries
        WHERE user_id = $1
          AND resolved_at IS NULL
          AND ($2::uuid IS NULL OR topic_id = $2::uuid)
        ORDER BY last_wrong_at DESC
        LIMIT $3`,
      [user.id, body.topicId ?? null, limit],
    );
    if (rows.rows.length === 0) {
      throw conflict("هنوز اشتباه بازی برای تمرین نیست؛ اول یک کوییز بده تا اشتباه‌هایت اینجا ثبت شود.");
    }

    const quizResult = await db.query<{ id: string }>(
      `INSERT INTO quizzes (user_id, title, status, source) VALUES ($1, $2, 'ready', 'practice') RETURNING id`,
      [user.id, "تمرین هدفمند اشتباهات"],
    );
    const quiz = quizResult.rows[0];
    if (!quiz) throw problem({ status: 500, title: "خطای سرور", detail: "ساخت تمرین ناموفق بود." });

    for (const [index, row] of rows.rows.entries()) {
      await db.query(
        `INSERT INTO quiz_questions (quiz_id, idx, type, prompt, options, answer, explanation, source_question_id)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)`,
        [
          quiz.id,
          index,
          row.question_type,
          row.prompt,
          row.options ? JSON.stringify(row.options) : null,
          JSON.stringify(row.answer ?? {}),
          row.explanation ?? null,
          row.question_id,
        ],
      );
    }

    return reply.code(201).send({ quizId: quiz.id, questionCount: rows.rows.length });
  });
}
