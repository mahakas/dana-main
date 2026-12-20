import { buildOralQuestionMessages, parseOralQuestionJson } from "@dana/ai";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { generateJsonWithRetry } from "../lib/aiJson.js";
import { currentUser } from "../lib/auth.js";
import { loadTopicMaterialContext } from "../lib/materialContext.js";
import { MediaProcessingError } from "../lib/audio.js";
import { gradeOralAnswer, processOralGradeJob } from "../lib/mediaProcessing.js";
import { badRequest, conflict, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * امتحان شفاهی (تکمیل فاز ۴ + فاز ۶ رسانه، سند ۰۱ §۳.۷، سند ۰۸ §۳.۶ و §۷):
 * سرور سؤال و rubric را از موضوع برنامه می‌سازد و در oral_exams نگه می‌دارد.
 * پاسخ یا تایپ/رونویسی مرورگر است، یا فایل صوتی ضبط‌شده که سرور با Whisper
 * رونویسی و همان رونویسی را با rubric ذخیره‌شده نمره می‌دهد — به سؤال/rubric
 * ارسالی کاربر اعتماد نمی‌شود. پردازش صوت در صف رسانه است (یا هم‌زمان اگر
 * ادمین صف را خاموش کند) و وضعیتش با GET تکی ‏oral-exams/:id دنبال می‌شود.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه امتحان شفاهی معتبر نیست") });

const CreateOralQuestionSchema = z.object({
  topicId: z.string().uuid("شناسه موضوع معتبر نیست"),
});

const SubmitOralAnswerSchema = z.object({
  transcript: z
    .string()
    .trim()
    .min(1, "متن پاسخ شفاهی خالی است؛ با صدا بگو یا بنویس.")
    .max(4000, "پاسخ شفاهی بیش از حد طولانی است."),
});

interface OralExamRow {
  id: string;
  user_id: string;
  topic_id: string | null;
  question: string;
  rubric: string | null;
  status: string;
  audio_key: string | null;
  error: string | null;
  transcript: string | null;
  score: number | null;
  feedback: unknown;
  created_at: string | Date;
}

/** تشخیص ظرف صوت از امضای واقعی بایت‌ها (اصل به پسوند/نوع ارسالی کلاینت نیست). */
function audioExtensionFromMagic(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WAVE") {
    return "wav";
  }
  if (buffer.subarray(0, 4).toString("ascii") === "OggS") return "ogg";
  if (buffer.subarray(0, 3).toString("ascii") === "ID3") return "mp3";
  if (buffer[0] === 0xff && (buffer[1]! & 0xe0) === 0xe0) return "mp3";
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "webm";
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") return "m4a";
  return null;
}

const AUDIO_MIME: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  webm: "audio/webm",
  m4a: "audio/mp4",
};

function parseFeedback(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function toOralExam(row: OralExamRow) {
  return {
    id: row.id,
    topicId: row.topic_id,
    question: row.question,
    rubric: row.rubric,
    status: row.status,
    transcript: row.transcript,
    score: row.score,
    feedback: parseFeedback(row.feedback),
    hasAudio: typeof row.audio_key === "string" && row.audio_key.length > 0,
    error: row.error,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function registerOralExamRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, providers } = deps;

  const assertEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "oral_exam_enabled"))) {
      throw problem({
        status: 503,
        title: "امتحان شفاهی",
        detail: "امتحان شفاهی در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
  };

  const assertSttEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "media_stt_enabled"))) {
      throw problem({
        status: 503,
        title: "رونویسی گفتار روی سرور",
        detail: "تبدیل گفتار به متن روی سرور توسط مدیریت خاموش است؛ پاسختان را تایپ کنید تا نمره بگیرد.",
      });
    }
  };

  const loadOwnedExam = async (id: string, userId: string): Promise<OralExamRow> => {
    const result = await db.query<OralExamRow>(`SELECT * FROM oral_exams WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    const exam = result.rows[0];
    if (!exam) throw notFound("امتحان شفاهی پیدا نشد.");
    return exam;
  };

  app.post("/v1/oral-exams/question", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateOralQuestionSchema, request.body);
    await assertEnabled();

    const topicResult = await db.query<{ id: string; title: string; summary: string | null; prep_id: string }>(
      `SELECT t.id, t.title, t.summary, t.exam_prep_id AS prep_id FROM exam_topics t
       JOIN exam_preps p ON p.id = t.exam_prep_id
       WHERE t.id = $1 AND p.user_id = $2 AND p.deleted_at IS NULL`,
      [body.topicId, user.id],
    );
    const topic = topicResult.rows[0];
    if (!topic) throw notFound("موضوع پیدا نشد.");

    const mats = await db.query<{ material_id: string }>(
      `SELECT material_id FROM exam_materials WHERE exam_prep_id = $1 ORDER BY material_id ASC`,
      [topic.prep_id],
    );
    const materialIds = mats.rows.map((row) => row.material_id);
    if (materialIds.length === 0) {
      throw badRequest("برای این برنامه ماده آماده‌ای پیوند نخورده است؛ اول ماده درسی اضافه کنید.");
    }
    const context = await loadTopicMaterialContext(
      db,
      providers,
      materialIds,
      `${topic.title} ${topic.summary ?? ""}`.trim(),
    );
    if (!context) throw badRequest("ماده انتخابی متن استخراج‌شده ندارد.");

    const maxTokens = await readSettingValue(db, "oral_exam_max_tokens");
    let parsed: Awaited<ReturnType<typeof parseOralQuestionJson>>;
    try {
      const generated = await generateJsonWithRetry({
        db,
        providers,
        env,
        userId: user.id,
        feature: "oral_question",
        maxTokens,
        messages: buildOralQuestionMessages({
          materialText: context,
          topicTitle: topic.title,
          topicSummary: topic.summary,
        }),
        parse: parseOralQuestionJson,
      });
      parsed = generated.value;
    } catch (error) {
      request.log.warn({ err: error }, "ساخت سؤال شفاهی ناموفق بود");
      throw problem({
        status: 422,
        title: "ساخت سؤال شفاهی ناموفق",
        detail: "مدل برای این موضوع سؤال معتبر نساخت؛ فایل کامل‌تری انتخاب کنید یا دوباره تلاش کنید.",
      });
    }

    const inserted = await db.query<OralExamRow>(
      `INSERT INTO oral_exams (user_id, topic_id, question, rubric, status)
       VALUES ($1, $2, $3, $4, 'awaiting_answer') RETURNING *`,
      [user.id, topic.id, parsed.question, parsed.rubric],
    );
    const row = inserted.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت سؤال شفاهی ناموفق بود." });

    return reply.code(201).send({
      id: row.id,
      topicId: row.topic_id,
      question: row.question,
      rubric: row.rubric,
      status: row.status,
      ...(parsed.expectedPoints ? { expectedPoints: parsed.expectedPoints } : {}),
      createdAt: new Date(row.created_at).toISOString(),
    });
  });

  app.post("/v1/oral-exams/:id/answer", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(SubmitOralAnswerSchema, request.body);
    await assertEnabled();

    const examResult = await db.query<OralExamRow>(
      `SELECT * FROM oral_exams WHERE id = $1 AND user_id = $2`,
      [id, user.id],
    );
    const exam = examResult.rows[0];
    if (!exam) throw notFound("امتحان شفاهی پیدا نشد.");
    if (exam.status === "graded") throw conflict("این پاسخ شفاهی قبلاً نمره گرفته است.");
    if (exam.status === "transcribing" || exam.status === "grading") {
      throw conflict("پاسخ صوتی شما در حال پردازش است؛ کمی صبر کنید.");
    }
    if (!exam.rubric || exam.rubric.trim().length === 0) {
      throw badRequest("معیار تصحیح این سؤال ثبت نشده است؛ سؤال تازه‌ای بگیرید.");
    }

    let feedback: Awaited<ReturnType<typeof gradeOralAnswer>>;
    try {
      feedback = await gradeOralAnswer(
        { db, env, providers },
        { userId: user.id, question: exam.question, rubric: exam.rubric, transcript: body.transcript },
      );
    } catch (error) {
      request.log.warn({ err: error }, "نمره‌دهی شفاهی ناموفق بود");
      throw problem({
        status: 422,
        title: "نمره‌دهی شفاهی ناموفق",
        detail: "مدل نتوانست این پاسخ را نمره بدهد؛ پاسخ شما نگه داشته نشده است — دوباره بفرستید.",
      });
    }

    const updated = await db.query<OralExamRow>(
      `UPDATE oral_exams
       SET transcript = $2, score = $3, feedback = $4::jsonb, status = 'graded', error = NULL, updated_at = now()
       WHERE id = $1 AND user_id = $5 RETURNING *`,
      [id, body.transcript, feedback.score, JSON.stringify(feedback), user.id],
    );
    const row = updated.rows[0] ?? { ...exam, transcript: body.transcript, score: feedback.score, feedback, status: "graded" };
    return reply.send(toOralExam(row));
  });

  /**
   * پاسخ صوتی: فایل ضبط‌شده (webm/mp3/wav/m4a/ogg) با آپلود یکپارچه فرستاده
   * می‌شود، در فضای ذخیره می‌نشیند و رونویسی+نمره‌دهی در صف رسانه انجام
   * می‌شود. پاسخ همیشه 202 است و وضعیت با GET تکی دنبال می‌شود؛ خطای قطعی
   * پردازش در فیلد error همان سؤال می‌نشیند تا صفحه نشان دهد.
   */
  app.post("/v1/oral-exams/:id/audio", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await assertEnabled();
    await assertSttEnabled();
    const exam = await loadOwnedExam(id, user.id);
    if (exam.status === "graded") throw conflict("این پاسخ شفاهی قبلاً نمره گرفته است.");
    if (exam.status === "transcribing" || exam.status === "grading") {
      throw conflict("پاسخ صوتی قبلی شما در حال پردازش است؛ کمی صبر کنید.");
    }
    if (!request.isMultipart()) {
      throw problem({
        status: 415,
        title: "نوع محتوا پشتیبانی نمی‌شود",
        detail: "فایل صوتی را با multipart/form-data ارسال کنید.",
      });
    }

    let buffer: Buffer | null = null;
    try {
      for await (const part of request.parts()) {
        if (part.type === "file") {
          if (buffer) {
            part.file.resume();
            continue;
          }
          buffer = await part.toBuffer();
        }
      }
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
        throw problem({
          status: 413,
          title: "حجم فایل بیش از حد مجاز",
          detail: "فایل صوتی بیش از سقف آپلود سرور است.",
        });
      }
      throw error;
    }
    if (!buffer || buffer.byteLength === 0) {
      throw badRequest("فایل صوتی ارسال نشده یا خالی است.");
    }

    const maxMbSetting = await readSettingValue(db, "media_audio_max_mb");
    const effectiveMaxBytes = Math.min(maxMbSetting, env.MAX_UPLOAD_MB) * 1024 * 1024;
    if (buffer.byteLength > effectiveMaxBytes) {
      throw problem({
        status: 413,
        title: "حجم فایل بیش از حد مجاز",
        detail: `حداکثر حجم فایل صوتی ${Math.round(effectiveMaxBytes / (1024 * 1024))} مگابایت است.`,
      });
    }

    const extension = audioExtensionFromMagic(buffer);
    if (!extension) {
      throw badRequest("این فایل صوتی پشتیبانی نمی‌شود؛ با دکمه ضبط صدا بگویید یا فایل webm، mp3، wav یا m4a بفرستید.");
    }

    const previousKey = exam.audio_key;
    const audioKey = `oral/${user.id}/${exam.id}-${randomUUID()}.${extension}`;
    await deps.storage.put(audioKey, buffer, AUDIO_MIME[extension] ?? "application/octet-stream");
    await db.query(
      `UPDATE oral_exams SET audio_key = $2, status = 'transcribing', transcript = NULL, error = NULL, updated_at = now()
       WHERE id = $1 AND user_id = $3`,
      [id, audioKey, user.id],
    );
    if (previousKey && previousKey !== audioKey) {
      await deps.storage.delete(previousKey).catch(() => undefined);
    }

    if (await readSettingValue(db, "media_processing_queue_enabled")) {
      try {
        await deps.mediaQueue.enqueueOralGrade(exam.id);
      } catch {
        await db
          .query(
            `UPDATE oral_exams SET status = 'awaiting_answer', error = $2, updated_at = now() WHERE id = $1`,
            [id, "صف پردازش پاسخ صوتی در دسترس نیست؛ کمی بعد دوباره تلاش کنید."],
          )
          .catch(() => undefined);
        throw problem({
          status: 503,
          title: "صف پردازش",
          detail: "صف پردازش پاسخ صوتی در دسترس نیست؛ کمی بعد دوباره تلاش کنید.",
        });
      }
      return reply.code(202).send(toOralExam(await loadOwnedExam(id, user.id)));
    }

    try {
      await processOralGradeJob(
        {
          db,
          env,
          providers,
          storage: deps.storage,
          transcriber: deps.transcriber,
          tts: deps.tts,
          audioTools: deps.audioTools,
        },
        exam.id,
      );
    } catch (error) {
      if (!(error instanceof MediaProcessingError)) throw error;
    }
    return reply.code(202).send(toOralExam(await loadOwnedExam(id, user.id)));
  });

  app.get("/v1/oral-exams/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    return reply.send(toOralExam(await loadOwnedExam(id, user.id)));
  });

  app.get("/v1/oral-exams", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<OralExamRow>(
      `SELECT * FROM oral_exams WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    return reply.send(result.rows.map(toOralExam));
  });
}
