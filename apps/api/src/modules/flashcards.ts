import { buildFlashcardMessages, parseFlashcardsJson } from "@dana/ai";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { generateJsonWithRetry } from "../lib/aiJson.js";
import { currentUser } from "../lib/auth.js";
import { loadMaterialContext, loadTopicMaterialContext } from "../lib/materialContext.js";
import { badRequest, notFound, problem } from "../lib/problem.js";
import { computeFsrsReview, ratingFromQuality } from "../lib/fsrs.js";
import { readSettingValue } from "../lib/settings.js";
import { computeSm2Review } from "../lib/sm2.js";
import { parseInput } from "../lib/validate.js";

/**
 * فلش‌کارت‌های مرور فاصله‌دار (فاز ۴، سند ۰۱ §۳.۶، سند ۰۴ §۷):
 * ساخت دستی یا با هوش مصنوعی از مواد/موضوع، و مرور فاصله‌دار با FSRS (پیش‌فرض)
 * یا SM-2 قابل انتخاب در تنظیمات ادمین؛ هر مرور با احتمال یادآوری پیش‌بینی‌شده ثبت می‌شود.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه فلش‌کارت معتبر نیست") });

const GenerateFlashcardsSchema = z
  .object({
    materialIds: z.array(z.string().uuid()).min(1).max(20).optional(),
    topicId: z.string().uuid("شناسه موضوع معتبر نیست").optional(),
    count: z.number().int().min(1).max(30).default(10),
  })
  .refine((value) => Boolean(value.topicId) || (value.materialIds && value.materialIds.length > 0), {
    message: "حداقل یک ماده درسی یا یک موضوع لازم است.",
  });

const CreateFlashcardSchema = z.object({
  front: z.string().trim().min(1, "روی کارت خالی است").max(2000),
  back: z.string().trim().min(1, "پشت کارت خالی است").max(4000),
  topicId: z.string().uuid("شناسه موضوع معتبر نیست").optional(),
});

const ReviewFlashcardSchema = z.object({
  quality: z.number().int().min(0, "کیفیت مرور باید بین ۰ تا ۵ باشد").max(5, "کیفیت مرور باید بین ۰ تا ۵ باشد"),
});

const DueQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

interface FlashcardRow {
  id: string;
  user_id: string;
  topic_id: string | null;
  front: string;
  back: string;
  ease: number;
  interval_days: number;
  due_at: string | Date;
  reps: number;
  lapses: number;
  stability?: number | null;
  difficulty?: number | null;
  fsrs_state?: string | null;
  last_reviewed_at?: string | Date | null;
  elapsed_days?: number | null;
  scheduled_days?: number | null;
  created_at?: string | Date;
}

function toFlashcard(row: FlashcardRow) {
  return {
    id: row.id,
    topicId: row.topic_id,
    front: row.front,
    back: row.back,
    ease: row.ease,
    intervalDays: row.interval_days,
    dueAt: new Date(row.due_at).toISOString(),
    reps: row.reps,
    lapses: row.lapses,
    stability: row.stability ?? 0,
    difficulty: row.difficulty ?? 0,
    schedulerState: row.fsrs_state ?? "new",
    lastReviewedAt: row.last_reviewed_at ? new Date(row.last_reviewed_at).toISOString() : null,
  };
}

export async function registerFlashcardRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, providers } = deps;

  const loadOwnedCard = async (id: string, userId: string): Promise<FlashcardRow> => {
    const result = await db.query<FlashcardRow>(
      `SELECT * FROM flashcards WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const card = result.rows[0];
    if (!card) throw notFound("فلش‌کارت پیدا نشد.");
    return card;
  };

  const assertFlashcardsEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "flashcards_enabled"))) {
      throw problem({
        status: 503,
        title: "فلش‌کارت",
        detail: "ساخت فلش‌کارت در حال حاضر توسط مدیریت غیرفعال است؛ مرور کارت‌های قبلی ادامه دارد.",
      });
    }
  };

  const resolveTopicMaterials = async (
    topicId: string,
    userId: string,
  ): Promise<{ topic: { title: string; summary: string | null }; materialIds: string[] }> => {
    const topicResult = await db.query<{ title: string; summary: string | null }>(
      `SELECT t.title, t.summary FROM exam_topics t
       JOIN exam_preps p ON p.id = t.exam_prep_id
       WHERE t.id = $1 AND p.user_id = $2 AND p.deleted_at IS NULL`,
      [topicId, userId],
    );
    const topic = topicResult.rows[0];
    if (!topic) throw notFound("موضوع پیدا نشد.");
    const materialsResult = await db.query<{ material_id: string }>(
      `SELECT material_id FROM exam_materials WHERE exam_prep_id = (
         SELECT exam_prep_id FROM exam_topics WHERE id = $1
       ) ORDER BY material_id ASC`,
      [topicId],
    );
    return { topic, materialIds: materialsResult.rows.map((row) => row.material_id) };
  };

  app.post("/v1/flashcards/generate", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(GenerateFlashcardsSchema, request.body);
    await assertFlashcardsEnabled();

    let materialIds = body.materialIds ? [...new Set(body.materialIds)] : [];
    let topic: { title: string; summary: string | null } | null = null;
    if (body.topicId) {
      const resolved = await resolveTopicMaterials(body.topicId, user.id);
      topic = resolved.topic;
      materialIds = [...new Set([...materialIds, ...resolved.materialIds])];
    }
    if (materialIds.length === 0) {
      throw badRequest("برای این برنامه ماده آماده‌ای پیوند نخورده است؛ اول ماده درسی اضافه کنید.");
    }

    const owned = await db.query<{ id: string }>(
      `SELECT id FROM materials WHERE id = ANY($1::uuid[]) AND user_id = $2 AND status = 'ready'`,
      [materialIds, user.id],
    );
    if (owned.rows.length !== materialIds.length) throw notFound("یکی از مواد درسی پیدا نشد یا آماده نیست.");

    const context = topic
      ? await loadTopicMaterialContext(db, providers, materialIds, `${topic.title} ${topic.summary ?? ""}`.trim())
      : await loadMaterialContext(db, materialIds);
    if (!context) throw badRequest("ماده انتخابی متن استخراج‌شده ندارد.");

    let parsed: Awaited<ReturnType<typeof parseFlashcardsJson>>;
    try {
      const generated = await generateJsonWithRetry({
        db,
        providers,
        env,
        userId: user.id,
        feature: "flashcards",
        maxTokens: 2000,
        messages: buildFlashcardMessages({
          materialText: context,
          count: body.count,
          topicTitle: topic?.title,
          topicSummary: topic?.summary ?? undefined,
        }),
        parse: parseFlashcardsJson,
      });
      parsed = generated.value;
    } catch (error) {
      request.log.warn({ err: error }, "تولید فلش‌کارت ناموفق بود");
      throw problem({
        status: 422,
        title: "ساخت فلش‌کارت ناموفق",
        detail: "مدل از متن این فایل کارت معتبر نساخت؛ فایل کامل‌تری انتخاب کنید یا دوباره تلاش کنید.",
      });
    }

    const cards: FlashcardRow[] = [];
    for (const card of parsed.cards) {
      const inserted = await db.query<FlashcardRow>(
        `INSERT INTO flashcards (user_id, topic_id, front, back) VALUES ($1, $2, $3, $4) RETURNING *`,
        [user.id, body.topicId ?? null, card.front, card.back],
      );
      const row = inserted.rows[0];
      if (row) cards.push(row);
    }
    return reply.code(201).send({ cards: cards.map(toFlashcard), count: cards.length });
  });

  app.post("/v1/flashcards", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateFlashcardSchema, request.body);
    await assertFlashcardsEnabled();
    if (body.topicId) await resolveTopicMaterials(body.topicId, user.id);
    const inserted = await db.query<FlashcardRow>(
      `INSERT INTO flashcards (user_id, topic_id, front, back) VALUES ($1, $2, $3, $4) RETURNING *`,
      [user.id, body.topicId ?? null, body.front, body.back],
    );
    const row = inserted.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت فلش‌کارت ناموفق بود." });
    return reply.code(201).send(toFlashcard(row));
  });

  app.get("/v1/flashcards/due", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(DueQuerySchema, request.query ?? {});
    const result = await db.query<FlashcardRow>(
      `SELECT * FROM flashcards WHERE user_id = $1 AND due_at <= now() ORDER BY due_at ASC LIMIT $2`,
      [user.id, query.limit],
    );
    return reply.send(result.rows.map(toFlashcard));
  });

  app.get("/v1/flashcards", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(DueQuerySchema, request.query ?? {});
    const result = await db.query<FlashcardRow>(
      `SELECT * FROM flashcards WHERE user_id = $1 ORDER BY due_at ASC LIMIT $2`,
      [user.id, query.limit],
    );
    return reply.send(result.rows.map(toFlashcard));
  });

  app.post("/v1/flashcards/:id/review", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(ReviewFlashcardSchema, request.body);
    const card = await loadOwnedCard(id, user.id);

    // الگوریتم از تنظیمات ادمین می‌آید؛ پیش‌فرض FSRS و SM-2 فقط برای مقایسه می‌ماند.
    const scheduler = (await readSettingValue(db, "flashcard_scheduler")) === "sm2" ? "sm2" : "fsrs";
    const lastReviewedAt = card.last_reviewed_at ? new Date(card.last_reviewed_at) : null;
    const elapsedDays = lastReviewedAt
      ? Math.max(0, Math.floor((Date.now() - lastReviewedAt.getTime()) / 86_400_000))
      : 0;

    let intervalDays: number;
    let dueAt: Date;
    let ease = card.ease;
    let reps: number;
    let lapses: number;
    let stability = card.stability ?? 0;
    let difficulty = card.difficulty ?? 0;
    let fsrsState = card.fsrs_state ?? "new";
    let rating = ratingFromQuality(body.quality);
    let predictedRetention: number | null = null;

    if (scheduler === "fsrs") {
      const retentionPercent = await readSettingValue(db, "flashcard_desired_retention");
      const reviewed = computeFsrsReview(
        {
          stability: card.stability ?? 0,
          difficulty: card.difficulty ?? 0,
          reps: card.reps,
          lapses: card.lapses,
          lastReviewedAt: card.last_reviewed_at ?? null,
          intervalDays: card.interval_days,
        },
        body.quality,
        { desiredRetention: retentionPercent / 100 },
      );
      intervalDays = reviewed.intervalDays;
      dueAt = reviewed.dueAt;
      reps = reviewed.reps;
      lapses = reviewed.lapses;
      stability = reviewed.stability;
      difficulty = reviewed.difficulty;
      fsrsState = reviewed.state;
      rating = reviewed.rating;
      predictedRetention = reviewed.predictedRetention;
    } else {
      const [firstIntervalDays, secondIntervalDays] = await Promise.all([
        readSettingValue(db, "flashcard_first_interval_days"),
        readSettingValue(db, "flashcard_second_interval_days"),
      ]);
      const reviewed = computeSm2Review(
        { ease: card.ease, intervalDays: card.interval_days, reps: card.reps, lapses: card.lapses },
        body.quality,
        { firstIntervalDays, secondIntervalDays },
      );
      intervalDays = reviewed.intervalDays;
      dueAt = reviewed.dueAt;
      ease = reviewed.ease;
      reps = reviewed.reps;
      lapses = reviewed.lapses;
    }

    const updated = await db.query<FlashcardRow>(
      `UPDATE flashcards
       SET ease = $2, interval_days = $3, reps = $4, lapses = $5, due_at = $6::timestamptz,
           stability = $8, difficulty = $9, fsrs_state = $10, elapsed_days = $11,
           scheduled_days = $3, last_reviewed_at = now(), updated_at = now()
       WHERE id = $1 AND user_id = $7
       RETURNING *`,
      [
        id,
        ease,
        intervalDays,
        reps,
        lapses,
        dueAt.toISOString(),
        user.id,
        stability,
        difficulty,
        fsrsState,
        elapsedDays,
      ],
    );
    // گزارش مرور برای مقایسهٔ پیش‌بینی FSRS با نتیجهٔ واقعی؛ خطای ثبت مرور را نباید از کارت گرفتن جلوگیری کند.
    try {
      await db.query(
        `INSERT INTO flashcard_reviews
           (card_id, user_id, algorithm, rating, quality, interval_days, stability, difficulty, predicted_retention)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, user.id, scheduler, rating, body.quality, intervalDays, stability, difficulty, predictedRetention],
      );
    } catch (error) {
      request.log.warn({ err: error }, "ثبت گزارش مرور فلش‌کارت ناموفق بود");
    }
    const row = updated.rows[0];
    if (!row) throw notFound("فلش‌کارت پیدا نشد.");
    return reply.send(toFlashcard(row));
  });

  app.delete("/v1/flashcards/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await loadOwnedCard(id, user.id);
    await db.query(`DELETE FROM flashcards WHERE id = $1 AND user_id = $2`, [id, user.id]);
    return reply.code(204).send();
  });
}
