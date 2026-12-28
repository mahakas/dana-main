import { randomUUID } from "node:crypto";
import { buildMockExamMessages, parseQuizJson, type ParsedQuizQuestion } from "@dana/ai";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { generateJsonWithRetry } from "../lib/aiJson.js";
import { currentUser } from "../lib/auth.js";
import { loadMaterialContext } from "../lib/materialContext.js";
import { badRequest, conflict, notFound, problem, tooManyRequests } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { getMockExamQuota, releaseQuotaReservation, reserveQuota } from "../lib/usage.js";
import { normalizeShortAnswer } from "./quizzes.js";
import { parseInput } from "../lib/validate.js";

/**
 * امتحان آزمایشی زمان‌دار (تکمیل فاز ۴، سند ۰۱ §۳.۷ کتبی، سند ۰۲ §۶.۴، سند ۰۴ §۸):
 * سؤال‌ها از برنامه امتحان یا مواد آماده ساخته می‌شوند (فقط انواع با تصحیح قطعی
 * single/multi/short)، مهلت پاسخ از شروع تلاش سمت سرور حساب می‌شود و نتیجه
 * نمره ۰ تا ۱۰۰ با تفکیک موضوع و فهرست ضعیف‌ترین موضوع‌ها برمی‌گرداند.
 * کلید تصحیح فقط در questions دیتابیس می‌ماند و هرگز در پاسخ شروع امتحان نمی‌آید.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه امتحان معتبر نیست") });
const AttemptParamsSchema = z.object({
  id: z.string().uuid("شناسه امتحان معتبر نیست"),
  attemptId: z.string().uuid("شناسه تلاش امتحان معتبر نیست"),
});

const CreateMockExamSchema = z
  .object({
    title: z.string().trim().min(1, "عنوان امتحان خالی است").max(200).optional(),
    examPrepId: z.string().uuid("شناسه برنامه امتحان معتبر نیست").optional(),
    materialIds: z.array(z.string().uuid()).min(1, "حداقل یک ماده درسی لازم است").max(20).optional(),
    durationMin: z.number().int().min(5, "مدت امتحان دست‌کم ۵ دقیقه است").max(180, "مدت امتحان بیش از ۱۸۰ دقیقه نمی‌شود").optional(),
    count: z.number().int().min(3, "حداقل ۳ سؤال").max(30, "حداکثر ۳۰ سؤال").optional(),
    adaptive: z.boolean().optional(),
  })
  .refine((value) => Boolean(value.examPrepId) || (value.materialIds && value.materialIds.length > 0), {
    message: "حداقل یک برنامه امتحان یا یک ماده درسی لازم است.",
  });

const SubmitMockAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid("شناسه سؤال معتبر نیست"),
        choice: z.number().int().min(0).optional(),
        choices: z.array(z.number().int().min(0)).max(20).optional(),
        text: z.string().max(4000).optional(),
      }),
    )
    .min(1, "حداقل یک پاسخ لازم است"),
});

/** مهلت شبکه بعد از پایان وقت امتحان برای ثبت پاسخ (ثانیه). */
const SUBMIT_GRACE_SECONDS = 120;

type MockQuestionType = "single" | "multi" | "short";

interface StoredMockQuestion {
  id: string;
  type: MockQuestionType;
  prompt: string;
  choices: string[];
  correctIndex?: number;
  correctIndices?: number[];
  answers?: string[];
  explanation: string | null;
  topicId: string | null;
  topicLabel: string;
}

interface MockExamRow {
  id: string;
  user_id: string;
  exam_prep_id: string | null;
  title: string;
  exam_slug: string;
  duration_min: number;
  status: string;
  questions: unknown;
  created_at: string | Date;
  submitted_at: string | Date | null;
  adaptive?: boolean | null;
}

interface MockAttemptRow {
  id: string;
  mock_exam_id: string;
  user_id: string;
  started_at: string | Date;
  finished_at: string | Date | null;
  score: number | null;
  report: unknown;
  answers: unknown;
}

function storedQuestions(row: MockExamRow): StoredMockQuestion[] {
  const value = typeof row.questions === "string" ? safeParseJson(row.questions) : row.questions;
  return Array.isArray(value) ? (value as StoredMockQuestion[]) : [];
}

function safeParseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function toPublicQuestion(question: StoredMockQuestion) {
  return {
    id: question.id,
    type: question.type,
    prompt: question.prompt,
    choices: question.choices,
    topicLabel: question.topicLabel,
  };
}

function toExamSummary(row: MockExamRow) {
  return {
    id: row.id,
    examPrepId: row.exam_prep_id,
    title: row.title,
    durationMin: row.duration_min,
    status: row.status,
    questionCount: storedQuestions(row).length,
    adaptive: Boolean(row.adaptive),
    createdAt: new Date(row.created_at).toISOString(),
    submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
  };
}

function normalizeTitleKey(title: string): string {
  // فاصله و نیم‌فاصله در عنوان موضوع و topicTitle مدل یکسان نیست (مثلاً
  // «زنجیره‌ای» در برابر «زنجیرهای» از متن استخراج‌شده)؛ بی‌فاصله مقایسه کن.
  return title.trim().replace(/[\s\u200c]+/g, "").toLocaleLowerCase("fa");
}

function toStoredQuestion(
  question: ParsedQuizQuestion,
  topicByTitle: Map<string, { id: string; title: string }>,
): StoredMockQuestion {
  const label = question.topicTitle?.trim() ?? "";
  const labelKey = normalizeTitleKey(label);
  // مدل گاهی topicTitle را به شکل «عنوان — خلاصه» برمی‌گرداند؛ تطابق دقیق
  // نشد، پیشوند عنوان موضوع را هم قبول کن تا بخش‌بندی گزارش به برنامه بچسبد.
  const topic =
    (label ? topicByTitle.get(labelKey) : undefined) ??
    [...topicByTitle.entries()].find(
      ([titleKey]) => labelKey.length >= 3 && (labelKey.startsWith(titleKey) || titleKey.startsWith(labelKey)),
    )?.[1];
  const stored: StoredMockQuestion = {
    id: randomUUID(),
    type: question.type as MockQuestionType,
    prompt: question.prompt,
    choices: question.type === "short" ? [] : question.choices,
    explanation: question.explanation ?? null,
    topicId: topic?.id ?? null,
    topicLabel: topic?.title ?? (label.length > 0 ? label : "عمومی"),
  };
  if (question.type === "single") stored.correctIndex = question.correctIndex ?? 0;
  if (question.type === "multi") stored.correctIndices = question.correctIndices ?? [];
  if (question.type === "short") stored.answers = question.answers ?? [];
  return stored;
}

function sameIndexSet(a: number[], b: number[]): boolean {
  const left = [...new Set(a)].sort((x, y) => x - y);
  const right = [...new Set(b)].sort((x, y) => x - y);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export async function registerMockExamRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, providers } = deps;

  const loadOwnedExam = async (id: string, userId: string): Promise<MockExamRow> => {
    const result = await db.query<MockExamRow>(`SELECT * FROM mock_exams WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    const exam = result.rows[0];
    if (!exam) throw notFound("امتحان آزمایشی پیدا نشد.");
    return exam;
  };

  const assertEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "mock_exam_enabled"))) {
      throw problem({
        status: 503,
        title: "امتحان آزمایشی",
        detail: "ساخت امتحان آزمایشی در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
  };

  app.post("/v1/mock-exams", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateMockExamSchema, request.body);
    await assertEnabled();
    if (body.adaptive && !(await readSettingValue(db, "mock_exam_adaptive_enabled"))) {
      throw problem({
        status: 503,
        title: "امتحان تطبیقی",
        detail: "امتحان آزمایشی تطبیقی در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }

    // سقف ماهانه پلن (mockExamsPerMonth) پیش از هر تولیدی چک می‌شود تا سهمیه
    // پرشده هزینه تولید تازه نسازد؛ همان قرارداد سقف کوییز روزانه.
    const quota = await getMockExamQuota(db, user.id);
    if (quota.usedThisMonth >= quota.limit) {
      throw tooManyRequests("سقف امتحان آزمایشی این ماه پلن شما پر شده است؛ ماه بعد یا با پلن بالاتر دوباره تلاش کنید.");
    }

    let materialIds: string[] = [];
    let topics: Array<{ id: string; title: string; summary: string | null }> = [];
    let prepTitle: string | null = null;
    let examPrepId: string | null = null;
    let examSlug = "materials";

    if (body.examPrepId) {
      const prepResult = await db.query<{ id: string; title: string }>(
        `SELECT id, title FROM exam_preps WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [body.examPrepId, user.id],
      );
      const prep = prepResult.rows[0];
      if (!prep) throw notFound("برنامه امتحان پیدا نشد.");
      examPrepId = prep.id;
      prepTitle = prep.title;
      examSlug = `exam-prep-${prep.id}`;
      const topicResult = await db.query<{ id: string; title: string; summary: string | null }>(
        `SELECT id, title, summary FROM exam_topics WHERE exam_prep_id = $1 ORDER BY order_idx ASC`,
        [prep.id],
      );
      topics = topicResult.rows;
      const mats = await db.query<{ material_id: string }>(
        `SELECT material_id FROM exam_materials WHERE exam_prep_id = $1 ORDER BY material_id ASC`,
        [prep.id],
      );
      materialIds = mats.rows.map((row) => row.material_id);
    }
    materialIds = [...new Set([...(body.materialIds ?? []), ...materialIds])];
    if (materialIds.length === 0) {
      throw badRequest("برای ساخت امتحان آزمایشی ماده آماده‌ای در دسترس نیست؛ اول فایل درسی آپلود کنید.");
    }

    const owned = await db.query<{ id: string }>(
      `SELECT id FROM materials WHERE id = ANY($1::uuid[]) AND user_id = $2 AND status = 'ready'`,
      [materialIds, user.id],
    );
    if (owned.rows.length !== materialIds.length) throw notFound("یکی از مواد درسی پیدا نشد یا آماده نیست.");

    const context = await loadMaterialContext(db, materialIds);
    if (!context) throw badRequest("ماده انتخابی متن استخراج‌شده ندارد.");

    // امتحان تطبیقی: تمرکز بیشتر روی موضوع‌های ضعیف تشخیصی و درس‌های ضعیف
    // مدرسه، ولی پوشش کل مواد حفظ می‌شود (حدود نیمی از سؤال‌ها از نقطه‌ضعف‌ها).
    const focusTopics: string[] = [];
    if (body.adaptive) {
      const diagnostic = await db.query<{ weak_topics: Array<{ title?: string }> }>(
        `SELECT weak_topics FROM diagnostic_assessments
          WHERE user_id = $1 AND status = 'completed'
          ORDER BY completed_at DESC NULLS LAST, created_at DESC LIMIT 1`,
        [user.id],
      );
      const weak = diagnostic.rows[0]?.weak_topics;
      if (Array.isArray(weak)) {
        for (const item of weak.slice(0, 5)) {
          const title = String(item.title ?? "").trim();
          if (title.length > 0) focusTopics.push(title);
        }
      }
      const mastery = await db.query<{ title: string }>(
        `SELECT l.title FROM school_mastery m
           JOIN school_book_lessons l ON l.id = m.scope_id AND m.scope_type = 'lesson'
          WHERE m.user_id = $1 AND m.status = 'weak'
          ORDER BY m.mastery_estimate ASC LIMIT 5`,
        [user.id],
      );
      for (const row of mastery.rows) {
        const title = row.title?.trim();
        if (title && !focusTopics.includes(title)) focusTopics.push(title);
      }
    }

    const count = body.count ?? 10;
    const durationMin = body.durationMin ?? (await readSettingValue(db, "mock_exam_default_duration_min"));
    const maxTokens = await readSettingValue(db, "mock_exam_max_tokens");
    // رزرو اتمیک سهمیه ماهانه پیش از تولید تا درخواست‌های هم‌زمان از سقف عبور نکنند.
    const reserved = await reserveQuota(db, user.id, "mock_exam");
    if (!reserved.ok) {
      throw tooManyRequests("سقف امتحان آزمایشی این ماه پلن شما پر شده است؛ ماه بعد یا با پلن بالاتر دوباره تلاش کنید.");
    }
    try {
      let questions: ParsedQuizQuestion[];
      try {
        const generated = await generateJsonWithRetry({
          db,
          providers,
          env,
          userId: user.id,
          feature: "mock_exam",
          maxTokens,
          messages: buildMockExamMessages({
            materialText: context,
            count,
            topics,
            title: body.title,
            focusTopics,
          }),
          parse: (raw) => {
            const parsed = parseQuizJson(raw);
            const objective = parsed.questions.filter(
              (question) => question.type === "single" || question.type === "multi" || question.type === "short",
            );
            if (objective.length < 3) {
              throw new Error("امتحان آزمایشی دست‌کم ۳ سؤال تصحیح‌پذیر لازم دارد.");
            }
            return { questions: objective };
          },
        });
        questions = generated.value.questions;
      } catch (error) {
        request.log.warn({ err: error }, "تولید امتحان آزمایشی ناموفق بود");
        throw problem({
          status: 422,
          title: "ساخت امتحان آزمایشی ناموفق",
          detail:
            "مدل از متن این فایل سؤال معتبر نساخت؛ اگر متن فایل کوتاه یا ناخواناست فایل کامل‌تری انتخاب کنید، وگرنه دوباره تلاش کنید.",
        });
      }

      const topicByTitle = new Map(topics.map((topic) => [normalizeTitleKey(topic.title), topic]));
      const stored = questions.map((question) => toStoredQuestion(question, topicByTitle));
      const title = (body.title ?? (prepTitle ? `آزمون آزمایشی: ${prepTitle}` : "امتحان آزمایشی")).slice(0, 200);

      const inserted = await db.query<MockExamRow>(
        `INSERT INTO mock_exams (user_id, exam_prep_id, title, exam_slug, duration_min, status, questions, adaptive)
         VALUES ($1, $2, $3, $4, $5, 'in_progress', $6::jsonb, $7) RETURNING *`,
        [user.id, examPrepId, title, examSlug, durationMin, JSON.stringify(stored), Boolean(body.adaptive)],
      );
      const exam = inserted.rows[0];
      if (!exam) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت امتحان آزمایشی ناموفق بود." });

      return reply.code(201).send({
        ...toExamSummary(exam),
        questions: stored.map(toPublicQuestion),
      });
    } finally {
      // ردیف mock_exams ثبت‌شده خودش در سهمیه ماه شمرده می‌شود؛ رزرو در هر دو مسیر آزاد می‌شود.
      await releaseQuotaReservation(db, reserved.reservation.id);
    }
  });

  app.get("/v1/mock-exams", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<MockExamRow>(
      `SELECT * FROM mock_exams WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    return reply.send(result.rows.map(toExamSummary));
  });

  app.post("/v1/mock-exams/:id/start", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const exam = await loadOwnedExam(id, user.id);
    if (exam.status === "graded" || exam.status === "submitted") {
      throw conflict("این امتحان قبلاً ثبت شده است؛ نتیجه‌اش را ببینید یا امتحان تازه‌ای بسازید.");
    }

    const deadlineOf = (startedAt: Date): number => startedAt.getTime() + (exam.duration_min + SUBMIT_GRACE_SECONDS / 60) * 60000;
    const existing = await db.query<MockAttemptRow>(
      `SELECT * FROM mock_attempts
        WHERE mock_exam_id = $1 AND user_id = $2 AND finished_at IS NULL
        ORDER BY started_at DESC LIMIT 1`,
      [exam.id, user.id],
    );
    let attempt = existing.rows[0];
    if (attempt && Date.now() > deadlineOf(new Date(attempt.started_at))) {
      attempt = undefined; // تلاش قبلی منقضی شده؛ تلاش تازه با مهلت تازه شروع می‌شود.
    }
    if (!attempt) {
      const inserted = await db.query<MockAttemptRow>(
        `INSERT INTO mock_attempts (mock_exam_id, user_id) VALUES ($1, $2) RETURNING *`,
        [exam.id, user.id],
      );
      const row = inserted.rows[0];
      if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "شروع امتحان ناموفق بود." });
      attempt = row;
    }

    const startedAt = new Date(attempt.started_at);
    const endsAt = new Date(startedAt.getTime() + exam.duration_min * 60000);
    return reply.send({
      attemptId: attempt.id,
      startedAt: startedAt.toISOString(),
      endsAt: endsAt.toISOString(),
      durationMin: exam.duration_min,
      questions: storedQuestions(exam).map(toPublicQuestion),
    });
  });

  app.post(
    "/v1/mock-exams/:id/attempts/:attemptId/submit",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const { id, attemptId } = parseInput(AttemptParamsSchema, request.params);
      const body = parseInput(SubmitMockAnswersSchema, request.body);
      const exam = await loadOwnedExam(id, user.id);

      const attemptResult = await db.query<MockAttemptRow>(
        `SELECT * FROM mock_attempts WHERE id = $1 AND mock_exam_id = $2 AND user_id = $3`,
        [attemptId, exam.id, user.id],
      );
      const attempt = attemptResult.rows[0];
      if (!attempt) throw notFound("تلاش امتحان پیدا نشد.");
      if (attempt.finished_at) throw conflict("این تلاش قبلاً ثبت شده است.");

      const startedAt = new Date(attempt.started_at);
      const elapsedSeconds = Math.floor((Date.now() - startedAt.getTime()) / 1000);
      const allowedSeconds = exam.duration_min * 60 + SUBMIT_GRACE_SECONDS;
      if (elapsedSeconds > allowedSeconds) {
        throw problem({
          status: 422,
          title: "مهلت امتحان تمام شده است",
          detail: "وقت این امتحان تمام شده و پاسخ دیرهنگام ثبت نمی‌شود؛ امتحان تازه‌ای شروع کنید.",
        });
      }

      const questions = storedQuestions(exam);
      if (questions.length === 0) throw notFound("سؤالی برای این امتحان ثبت نشده است.");
      const givenById = new Map(body.answers.map((answer) => [answer.questionId, answer]));
      for (const given of body.answers) {
        if (!questions.some((question) => question.id === given.questionId)) {
          throw badRequest("یکی از سؤال‌ها متعلق به این امتحان نیست.");
        }
      }

      interface SectionOut {
        topicId: string | null;
        topicLabel: string;
        correct: number;
        total: number;
        percent: number;
      }
      const sectionsByKey = new Map<string, SectionOut>();
      const explanations: Array<{ questionId: string; correct: boolean; earned: number; why: string }> = [];
      let correctCount = 0;

      for (const question of questions) {
        const given = givenById.get(question.id);
        let isCorrect = false;
        if (given) {
          if (question.type === "single") {
            isCorrect = given.choice !== undefined && given.choice === (question.correctIndex ?? -1);
          } else if (question.type === "multi") {
            isCorrect =
              given.choices !== undefined &&
              sameIndexSet(given.choices, question.correctIndices ?? []);
          } else {
            const accepted = (question.answers ?? []).map(normalizeShortAnswer).filter(Boolean);
            const givenNormalized = normalizeShortAnswer(given.text ?? "");
            isCorrect = givenNormalized.length > 0 && accepted.includes(givenNormalized);
          }
        }
        if (isCorrect) correctCount += 1;
        explanations.push({
          questionId: question.id,
          correct: isCorrect,
          earned: isCorrect ? 1 : 0,
          why: question.explanation ?? (isCorrect ? "پاسخ درست است." : "پاسخ درست ثبت نشده است."),
        });

        const key = question.topicId ?? question.topicLabel;
        const section = sectionsByKey.get(key) ?? {
          topicId: question.topicId,
          topicLabel: question.topicLabel,
          correct: 0,
          total: 0,
          percent: 0,
        };
        section.total += 1;
        if (isCorrect) section.correct += 1;
        sectionsByKey.set(key, section);
      }

      const sections = [...sectionsByKey.values()].map((section) => ({
        ...section,
        percent: section.total > 0 ? Math.round((section.correct / section.total) * 100) : 0,
      }));
      const weaknesses = [...sections]
        .sort((a, b) => a.percent - b.percent || b.total - a.total)
        .filter((section) => section.percent < 100)
        .slice(0, 3)
        .map((section) => section.topicLabel);
      const score = Math.round((correctCount / questions.length) * 100);

      const report = {
        score,
        percent: score,
        correct: correctCount,
        total: questions.length,
        durationMin: exam.duration_min,
        elapsedSec: Math.max(0, elapsedSeconds),
        timedOut: elapsedSeconds > exam.duration_min * 60,
        sections,
        weaknesses,
        explanations,
      };

      await db.query(
        `UPDATE mock_attempts SET finished_at = now(), score = $2, report = $3::jsonb, answers = $4::jsonb WHERE id = $1`,
        [attempt.id, score, JSON.stringify(report), JSON.stringify(body.answers)],
      );
      await db.query(
        `UPDATE mock_exams SET status = 'graded', submitted_at = now() WHERE id = $1 AND user_id = $2`,
        [exam.id, user.id],
      );

      return reply.send({ examId: exam.id, attemptId: attempt.id, title: exam.title, ...report });
    },
  );

  app.get("/v1/mock-exams/:id/result", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const exam = await loadOwnedExam(id, user.id);
    const result = await db.query<MockAttemptRow>(
      `SELECT * FROM mock_attempts
        WHERE mock_exam_id = $1 AND user_id = $2 AND finished_at IS NOT NULL
        ORDER BY finished_at DESC LIMIT 1`,
      [exam.id, user.id],
    );
    const attempt = result.rows[0];
    if (!attempt) throw notFound("نتیجه‌ای برای این امتحان ثبت نشده است.");
    const report =
      typeof attempt.report === "string" ? safeParseJson(attempt.report) : attempt.report;
    const reportObject =
      report && typeof report === "object" ? (report as Record<string, unknown>) : { score: attempt.score ?? 0 };
    return reply.send({
      examId: exam.id,
      attemptId: attempt.id,
      title: exam.title,
      durationMin: exam.duration_min,
      ...reportObject,
    });
  });
}
