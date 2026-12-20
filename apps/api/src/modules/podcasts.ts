import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { currentUser } from "../lib/auth.js";
import { MediaProcessingError } from "../lib/audio.js";
import { processPodcastJob } from "../lib/mediaProcessing.js";
import { badRequest, conflict, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * پادکست درسی (فاز ۶، سند ۰۱ §۳.۸ و سند ۰۸ §۳.۷): درخواست از مواد آماده یا یک
 * موضوع برنامه، اسکریپت دوصدا با هوش مصنوعی، صداسازی هر بخش و مونتاژ MP3 در
 * صف رسانه (یا هم‌زمان اگر ادمین صف را خاموش کند). دانلود فقط مالک و فقط
 * وقتی آماده است؛ فایل منقضی نگه‌داری (سند ۰۴) پیام فارسی روشن می‌دهد.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه پادکست معتبر نیست") });

const CreatePodcastSchema = z
  .object({
    materialIds: z.array(z.string().uuid("شناسه ماده معتبر نیست")).max(10).optional(),
    topicId: z.string().uuid("شناسه موضوع معتبر نیست").optional(),
    voice: z.enum(["female", "male"]).default("female"),
  })
  .refine((value) => (value.materialIds && value.materialIds.length > 0) || value.topicId !== undefined, {
    message: "برای ساخت پادکست دست‌کم یک ماده یا یک موضوع انتخاب کنید.",
  });

interface PodcastRow {
  id: string;
  user_id: string;
  topic_id: string | null;
  material_ids: string[];
  title: string;
  voice: string;
  script: string | null;
  audio_key: string | null;
  duration_sec: number | null;
  status: string;
  error: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

function parseScriptSegments(script: string | null): unknown {
  if (!script) return null;
  try {
    const parsed = JSON.parse(script) as { segments?: unknown };
    return Array.isArray(parsed.segments) ? parsed.segments : null;
  } catch {
    return null;
  }
}

export function toPodcast(row: PodcastRow) {
  return {
    id: row.id,
    topicId: row.topic_id,
    materialIds: Array.isArray(row.material_ids) ? row.material_ids : [],
    title: row.title,
    voice: row.voice,
    status: row.status,
    durationSec: row.duration_sec,
    script: parseScriptSegments(row.script),
    error: row.error,
    hasAudio: typeof row.audio_key === "string" && row.audio_key.length > 0,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function registerPodcastRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  const assertEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "podcasts_enabled"))) {
      throw problem({
        status: 503,
        title: "پادکست درسی",
        detail: "ساخت پادکست در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
  };

  const loadOwned = async (id: string, userId: string): Promise<PodcastRow> => {
    const result = await db.query<PodcastRow>(`SELECT * FROM podcasts WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    const row = result.rows[0];
    if (!row) throw notFound("پادکست پیدا نشد.");
    return row;
  };

  const mediaDeps = () => ({
    db: deps.db,
    env: deps.env,
    providers: deps.providers,
    storage: deps.storage,
    transcriber: deps.transcriber,
    tts: deps.tts,
    audioTools: deps.audioTools,
  });

  app.post("/v1/podcasts", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreatePodcastSchema, request.body);
    await assertEnabled();

    const materialIds = [...new Set(body.materialIds ?? [])];
    let title = "پادکست درسی";
    if (materialIds.length > 0) {
      const owned = await db.query<{ id: string; title: string; status: string }>(
        `SELECT id, title, status FROM materials WHERE id = ANY($1::uuid[]) AND user_id = $2`,
        [materialIds, user.id],
      );
      if (owned.rows.length !== materialIds.length) throw notFound("یکی از مواد درسی پیدا نشد.");
      if (owned.rows.some((row) => row.status !== "ready")) {
        throw badRequest("بعضی مواد انتخاب‌شده هنوز آماده نیستند؛ صبر کنید آماده شوند و دوباره تلاش کنید.");
      }
      title = owned.rows[0]?.title ?? title;
    }
    if (body.topicId) {
      const topic = await db.query<{ title: string }>(
        `SELECT t.title FROM exam_topics t
         JOIN exam_preps p ON p.id = t.exam_prep_id
         WHERE t.id = $1 AND p.user_id = $2 AND p.deleted_at IS NULL`,
        [body.topicId, user.id],
      );
      if (!topic.rows[0]) throw notFound("موضوع پیدا نشد.");
      title = topic.rows[0].title;
    }

    const inserted = await db.query<PodcastRow>(
      `INSERT INTO podcasts (user_id, topic_id, material_ids, title, voice, status)
       VALUES ($1, $2, $3, $4, $5, 'queued') RETURNING *`,
      [user.id, body.topicId ?? null, materialIds, title, body.voice],
    );
    const row = inserted.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت پادکست ناموفق بود." });

    if (await readSettingValue(db, "media_processing_queue_enabled")) {
      try {
        await deps.mediaQueue.enqueuePodcast(row.id);
      } catch {
        await db.query(`DELETE FROM podcasts WHERE id = $1`, [row.id]).catch(() => undefined);
        throw problem({
          status: 503,
          title: "صف پردازش",
          detail: "صف ساخت پادکست در دسترس نیست؛ کمی بعد دوباره تلاش کنید.",
        });
      }
      return reply.code(202).send(toPodcast(row));
    }

    try {
      await processPodcastJob(mediaDeps(), row.id);
    } catch (error) {
      if (!(error instanceof MediaProcessingError)) throw error;
    }
    return reply.code(202).send(toPodcast(await loadOwned(row.id, user.id)));
  });

  app.get("/v1/podcasts", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<PodcastRow>(
      `SELECT * FROM podcasts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    return reply.send(result.rows.map(toPodcast));
  });

  app.get("/v1/podcasts/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    return reply.send(toPodcast(await loadOwned(id, user.id)));
  });

  app.get("/v1/podcasts/:id/audio", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const podcast = await loadOwned(id, user.id);
    if (podcast.status !== "ready") {
      throw conflict("پادکست هنوز آماده پخش نیست؛ کمی صبر کنید.");
    }
    if (!podcast.audio_key) {
      throw problem({
        status: 410,
        title: "فایل صوتی منقضی شده",
        detail: "فایل صوتی این پادکست منقضی شده است؛ اسکریپت آن می‌ماند ولی صدا پاک شده است.",
      });
    }
    const buffer = await deps.storage.read(podcast.audio_key).catch(() => null);
    if (!buffer) throw notFound("فایل صوتی پادکست پیدا نشد.");
    reply.type("audio/mpeg");
    reply.header("content-disposition", `inline; filename="podcast-${podcast.id}.mp3"`);
    return reply.send(buffer);
  });
}
