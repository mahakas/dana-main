import {
  buildOralGradeMessages,
  buildPodcastScriptMessages,
  parseOralGradeJson,
  parsePodcastScriptJson,
  redactSensitiveText,
  type ParsedOralGrade,
  type Providers,
} from "@dana/ai";
import type { Db } from "../db.js";
import type { Env } from "../env.js";
import { generateJsonWithRetry } from "./aiJson.js";
import { MediaProcessingError, type AudioTools } from "./audio.js";
import { loadMaterialContext, loadTopicMaterialContext } from "./materialContext.js";
import { readSettingValue } from "./settings.js";
import type { StorageOps } from "./storage.js";
import type { Transcriber } from "./stt.js";
import type { TtsProvider } from "./tts.js";

/**
 * هستهٔ پردازش رسانه فاز ۶: رونویسی+نمره‌دهی پاسخ صوتی شفاهی (سند ۰۸ §۳.۶ و §۷)
 * و ساخت پادکست (اسکریپت شش‌خطی سند ۰۸ §۳.۷ + صداسازی + مونتاژ MP3).
 * این هسته هم از صف کارگر صف رسانه صدا زده می‌شود و هم —وقتی ادمین صف را
 * خاموش کند— داخل همان درخواست؛ رفتار و پیام خطا در هر دو مسیر یکی است.
 * خطای قابل تلاش دوباره (موتور پایین/فضای ذخیره) پرتاب می‌شود تا تلاش بعدی
 * صف آن را از سر بگیرد؛ خطای قطعی همان فایل (بلندتر از سقف، بی‌گفتار،
 * اسکریپت نامعتبر) وضعیت failed با پیام فارسی می‌گذارد و تمام می‌شود.
 */

export interface MediaProcessingDeps {
  db: Db;
  env: Env;
  providers: Providers;
  storage: StorageOps;
  transcriber: Transcriber;
  tts: TtsProvider;
  audioTools: AudioTools;
}

interface OralExamJobRow {
  id: string;
  user_id: string;
  question: string;
  rubric: string | null;
  status: string;
  audio_key: string | null;
  transcript: string | null;
}

interface PodcastJobRow {
  id: string;
  user_id: string;
  topic_id: string | null;
  material_ids: string[];
  title: string;
  voice: string;
  status: string;
}

/** نمره‌دهی یک پاسخ شفاهی با rubric ذخیره‌شده سرور؛ مسیر تایپ‌شده و صوتی یکی است. */
export async function gradeOralAnswer(
  deps: Pick<MediaProcessingDeps, "db" | "env" | "providers">,
  input: { userId: string; question: string; rubric: string; transcript: string },
): Promise<ParsedOralGrade> {
  const maxTokens = await readSettingValue(deps.db, "oral_exam_max_tokens");
  const generated = await generateJsonWithRetry({
    db: deps.db,
    providers: deps.providers,
    env: deps.env,
    userId: input.userId,
    feature: "oral_grading",
    maxTokens,
    temperature: 0,
    messages: buildOralGradeMessages({
      question: input.question,
      rubric: input.rubric,
      transcript: redactSensitiveText(input.transcript),
    }),
    parse: parseOralGradeJson,
  });
  return generated.value;
}

function extensionOfKey(key: string): string {
  const dot = key.lastIndexOf(".");
  const ext = dot >= 0 ? key.slice(dot + 1).toLowerCase() : "";
  return /^[a-z0-9]{2,5}$/.test(ext) ? ext : "webm";
}

const failOral = async (deps: MediaProcessingDeps, examId: string, message: string): Promise<void> => {
  await deps.db
    .query(`UPDATE oral_exams SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [
      examId,
      message.slice(0, 500),
    ])
    .catch(() => undefined);
};

async function isActiveOwner(db: Db, userId: string): Promise<boolean> {
  const owner = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  return Boolean(owner.rows[0]);
}

export async function processOralGradeJob(deps: MediaProcessingDeps, examId: string): Promise<void> {
  const loaded = await deps.db.query<OralExamJobRow>(`SELECT * FROM oral_exams WHERE id = $1`, [examId]);
  const exam = loaded.rows[0];
  if (!exam || exam.status === "graded") return;
  if (!(await isActiveOwner(deps.db, exam.user_id))) return;

  try {
    if (!exam.rubric || exam.rubric.trim().length === 0) {
      throw new MediaProcessingError("معیار تصحیح این سؤال ثبت نشده است؛ سؤال تازه‌ای بگیرید.", false);
    }

    let transcript = exam.transcript;
    // تلاش دوباره صف بعد از رونویسی موفق (وضعیت grading) رونویسی را تکرار نمی‌کند.
    if (!(exam.status === "grading" && transcript && transcript.trim().length > 0)) {
      await deps.db.query(`UPDATE oral_exams SET status = 'transcribing', error = NULL, updated_at = now() WHERE id = $1`, [
        examId,
      ]);
      if (!exam.audio_key) {
        throw new MediaProcessingError("فایل صوتی این پاسخ پیدا نشد؛ دوباره پاسخ صوتی بفرستید.", false);
      }
      const buffer = await deps.storage.read(exam.audio_key).catch(() => null);
      if (!buffer || buffer.byteLength === 0) {
        throw new MediaProcessingError("فایل صوتی خوانده نشد؛ کمی بعد دوباره تلاش کنید.", true);
      }
      const extension = extensionOfKey(exam.audio_key);
      const durationSec = await deps.audioTools.probeDurationSec(buffer, extension);
      const maxSeconds = await readSettingValue(deps.db, "media_audio_max_seconds");
      if (durationSec > maxSeconds) {
        throw new MediaProcessingError(
          `فایل صوتی ${Math.round(durationSec)} ثانیه است و از سقف ${maxSeconds} ثانیه بیشتر است؛ کوتاه‌تر صحبت کنید.`,
          false,
        );
      }
      transcript = (await deps.transcriber.transcribe(buffer, extension)).trim().slice(0, 4000);
      if (transcript.length === 0) {
        throw new MediaProcessingError("گفتاری در فایل صوتی پیدا نشد؛ واضح‌تر صحبت کنید یا پاسخ را تایپ کنید.", false);
      }
      await deps.db.query(
        `UPDATE oral_exams SET status = 'grading', transcript = $2, updated_at = now() WHERE id = $1`,
        [examId, transcript],
      );
    }

    const feedback = await gradeOralAnswer(deps, {
      userId: exam.user_id,
      question: exam.question,
      rubric: exam.rubric,
      transcript: transcript ?? "",
    });
    await deps.db.query(
      `UPDATE oral_exams
       SET transcript = $2, score = $3, feedback = $4::jsonb, status = 'graded', error = NULL, updated_at = now()
       WHERE id = $1`,
      [examId, transcript ?? "", feedback.score, JSON.stringify(feedback)],
    );
  } catch (error) {
    const retryable = error instanceof MediaProcessingError ? error.retryable : true;
    const message =
      error instanceof MediaProcessingError
        ? error.message
        : "پردازش پاسخ صوتی ناموفق بود؛ کمی بعد دوباره تلاش کنید یا پاسخ را تایپ کنید.";
    await failOral(deps, examId, message);
    if (retryable) throw new MediaProcessingError(message, true);
  }
}

/** شکستن متن یک بخش اسکریپت به قطعه‌های کوتاه‌تر از سقف TTS (سند ۰۸ §۷: قطعه < ۵۰۰ نویسه). */
export function splitTextForTts(text: string, maxChars = 400): string[] {
  const sentences = text
    .split(/(?<=[.!؟?؛\n])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const chunks: string[] = [];
  let current = "";
  const pushLong = (part: string): void => {
    for (let index = 0; index < part.length; index += maxChars) {
      chunks.push(part.slice(index, index + maxChars));
    }
  };
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current.length > 0) {
        chunks.push(current);
        current = "";
      }
      pushLong(sentence);
    } else if (current.length === 0) {
      current = sentence;
    } else if (current.length + 1 + sentence.length <= maxChars) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      current = sentence;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.length > 0 ? chunks : [text];
}

const failPodcast = async (deps: MediaProcessingDeps, podcastId: string, message: string): Promise<void> => {
  await deps.db
    .query(`UPDATE podcasts SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [
      podcastId,
      message.slice(0, 500),
    ])
    .catch(() => undefined);
};

export async function processPodcastJob(deps: MediaProcessingDeps, podcastId: string): Promise<void> {
  const loaded = await deps.db.query<PodcastJobRow>(`SELECT * FROM podcasts WHERE id = $1`, [podcastId]);
  const podcast = loaded.rows[0];
  if (!podcast || podcast.status === "ready") return;
  if (!(await isActiveOwner(deps.db, podcast.user_id))) return;

  try {
    await deps.db.query(`UPDATE podcasts SET status = 'generating', error = NULL, updated_at = now() WHERE id = $1`, [
      podcastId,
    ]);

    let context = "";
    let defaultTitle = podcast.title;
    if (podcast.topic_id) {
      const topic = await deps.db.query<{ title: string; summary: string | null; prep_id: string }>(
        `SELECT t.title, t.summary, t.exam_prep_id AS prep_id FROM exam_topics t WHERE t.id = $1`,
        [podcast.topic_id],
      );
      const topicRow = topic.rows[0];
      if (topicRow) {
        defaultTitle = topicRow.title;
        const mats = await deps.db.query<{ material_id: string }>(
          `SELECT material_id FROM exam_materials WHERE exam_prep_id = $1 ORDER BY material_id ASC`,
          [topicRow.prep_id],
        );
        const materialIds = mats.rows.map((row) => row.material_id);
        if (materialIds.length > 0) {
          context = await loadTopicMaterialContext(
            deps.db,
            deps.providers,
            materialIds,
            `${topicRow.title} ${topicRow.summary ?? ""}`.trim(),
          );
        }
      }
    } else {
      const materialIds = Array.isArray(podcast.material_ids) ? podcast.material_ids : [];
      if (materialIds.length > 0) {
        context = await loadMaterialContext(deps.db, materialIds);
        const first = await deps.db.query<{ title: string }>(`SELECT title FROM materials WHERE id = $1`, [
          materialIds[0],
        ]);
        if (first.rows[0]?.title) defaultTitle = first.rows[0].title;
      }
    }
    if (!context || context.trim().length === 0) {
      throw new MediaProcessingError("متن ماده‌ای برای ساخت پادکست پیدا نشد؛ ماده آماده‌ای انتخاب کنید.", false);
    }

    const maxTokens = await readSettingValue(deps.db, "podcast_max_tokens");
    let script: Awaited<ReturnType<typeof parsePodcastScriptJson>>;
    try {
      const generated = await generateJsonWithRetry({
        db: deps.db,
        providers: deps.providers,
        env: deps.env,
        userId: podcast.user_id,
        feature: "podcast_script",
        maxTokens,
        messages: buildPodcastScriptMessages({ materialText: context, sourceTitle: defaultTitle }),
        parse: parsePodcastScriptJson,
      });
      script = generated.value;
    } catch {
      throw new MediaProcessingError(
        "مدل اسکریپت معتبر پادکست نساخت؛ ماده کامل‌تری انتخاب کنید یا دوباره تلاش کنید.",
        false,
      );
    }

    const variant = podcast.voice === "male" ? "male" : "female";
    const wavSegments: Buffer[] = [];
    for (const segment of script.segments) {
      for (const chunk of splitTextForTts(segment.text)) {
        wavSegments.push(await deps.tts.synthesize(chunk, segment.speaker, variant));
      }
    }
    const assembled = await deps.audioTools.assemblePodcastMp3(wavSegments);
    const audioKey = `podcasts/${podcast.user_id}/${podcast.id}.mp3`;
    await deps.storage.put(audioKey, assembled.buffer, "audio/mpeg");
    await deps.db.query(
      `UPDATE podcasts
       SET status = 'ready', title = $2, script = $3, audio_key = $4, duration_sec = $5, error = NULL, updated_at = now()
       WHERE id = $1`,
      [
        podcastId,
        script.title ?? podcast.title,
        JSON.stringify({ segments: script.segments }),
        audioKey,
        assembled.durationSec,
      ],
    );
  } catch (error) {
    const retryable = error instanceof MediaProcessingError ? error.retryable : true;
    const message =
      error instanceof MediaProcessingError
        ? error.message
        : "ساخت پادکست ناموفق بود؛ کمی بعد دوباره تلاش کنید.";
    await failPodcast(deps, podcastId, message);
    if (retryable) throw new MediaProcessingError(message, true);
  }
}

export interface MediaSweepResult {
  oralAudioDeleted: number;
  podcastAudioDeleted: number;
}

/**
 * پاک‌سازی نگه‌داری سند ۰۴: فایل صوتی اصلی شفاهی ۳۰ روز پس از نمره‌دهی و
 * MP3 پادکست ۹۰ روز پس از ساخت از فضای ذخیره حذف می‌شود (روزها از تنظیم
 * ادمین). رونویسی، نمره و اسکریپت می‌مانند؛ کلید فایل حذف‌شده null می‌شود.
 */
export async function sweepExpiredMedia(deps: MediaProcessingDeps): Promise<MediaSweepResult> {
  const oralDays = await readSettingValue(deps.db, "media_audio_retention_days");
  const podcastDays = await readSettingValue(deps.db, "podcast_retention_days");

  const oral = await deps.db.query<{ id: string; audio_key: string }>(
    `SELECT id, audio_key FROM oral_exams
     WHERE status = 'graded' AND audio_key IS NOT NULL
       AND updated_at < now() - ($1::int * interval '1 day')
     ORDER BY updated_at ASC LIMIT 200`,
    [oralDays],
  );
  let oralAudioDeleted = 0;
  for (const row of oral.rows) {
    try {
      await deps.storage.delete(row.audio_key);
      await deps.db.query(`UPDATE oral_exams SET audio_key = NULL WHERE id = $1`, [row.id]);
      oralAudioDeleted += 1;
    } catch {
      // اگر حذف فایل از storage شکست خورد، audio_key حفظ می‌شود تا در sweep بعدی دوباره تلاش شود.
    }
  }

  const podcasts = await deps.db.query<{ id: string; audio_key: string }>(
    `SELECT id, audio_key FROM podcasts
     WHERE status = 'ready' AND audio_key IS NOT NULL
       AND created_at < now() - ($1::int * interval '1 day')
     ORDER BY created_at ASC LIMIT 200`,
    [podcastDays],
  );
  let podcastAudioDeleted = 0;
  for (const row of podcasts.rows) {
    try {
      await deps.storage.delete(row.audio_key);
      await deps.db.query(`UPDATE podcasts SET audio_key = NULL WHERE id = $1`, [row.id]);
      podcastAudioDeleted += 1;
    } catch {
      // اگر حذف فایل از storage شکست خورد، audio_key حفظ می‌شود تا در sweep بعدی دوباره تلاش شود.
    }
  }

  return { oralAudioDeleted, podcastAudioDeleted };
}
