import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { currentUser } from "../lib/auth.js";
import { correctIndexFromAnswer } from "../lib/examImport.js";
import { badRequest, conflict, notFound, problem, tooManyRequests } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * آرشیو امتحانات رسمی (سند ۰۱ §۳٫۵): کاتالوگ عمومی بر اساس پایه/کشور/امتحان،
 * جزئیات با موضوعات و نمونه سؤال دارای پاسخ/توضیح، و آزمون زمان‌دار با snapshot
 * سمت سرور. پاسخ صحیح و نمره هرگز از کلاینت پذیرفته نمی‌شود و تا پایان آزمون
 * پاسخ‌ها به کلاینت برنمی‌گردد.
 */

interface ExamRow {
  id: string;
  slug: string;
  name_fa: string;
  name_en: string | null;
  country: string | null;
  grade: string | null;
  exam_type: string | null;
  description: string | null;
  instructions: string | null;
  topics: unknown;
  duration_minutes: number;
  is_active: boolean;
  version: number;
  published_at: string | Date | null;
  question_count?: number;
}

interface QuestionRow {
  id: string;
  prompt: string;
  options: unknown;
  answer: unknown;
  explanation: string | null;
  difficulty: number;
  year: number | null;
  order_idx: number;
}

interface AttemptRow {
  id: string;
  exam_id: string;
  user_id: string;
  status: "in_progress" | "submitted" | "expired";
  snapshot: unknown;
  answers: unknown;
  score: number | null;
  correct_count: number | null;
  total_count: number;
  started_at: string | Date;
  ends_at: string | Date;
  submitted_at: string | Date | null;
  duration_seconds: number | null;
}

interface SnapshotQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
  difficulty: number;
  year: number | null;
  orderIdx: number;
}

interface Snapshot {
  exam: {
    id: string;
    slug: string;
    nameFa: string;
    nameEn: string | null;
    country: string | null;
    grade: string | null;
    examType: string | null;
    durationMinutes: number;
    version: number;
  };
  questions: SnapshotQuestion[];
}

const SlugParamsSchema = z.object({ slug: z.string().trim().min(1).max(120) });
const IdParamsSchema = z.object({ id: z.string().uuid("شناسه معتبر نیست") });

const CatalogQuerySchema = z.object({
  grade: z.string().trim().max(80).optional(),
  country: z.string().trim().max(80).optional(),
  examType: z.string().trim().max(80).optional(),
  q: z.string().trim().max(120).optional(),
});

const AnswerBodySchema = z.object({
  questionId: z.string().uuid("شناسه سؤال معتبر نیست"),
  optionIndex: z.number().int().min(0).max(10).nullable(),
});

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoOrNull(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return toIso(value);
}

function optionsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.map((option) => String(option)) : [];
}

function parseSnapshot(raw: unknown): Snapshot {
  const record = (raw && typeof raw === "object" ? raw : {}) as Partial<Snapshot>;
  return {
    exam: record.exam ?? {
      id: "",
      slug: "",
      nameFa: "",
      nameEn: null,
      country: null,
      grade: null,
      examType: null,
      durationMinutes: 60,
      version: 1,
    },
    questions: Array.isArray(record.questions) ? record.questions : [],
  };
}

function publicQuestion(question: SnapshotQuestion | QuestionRow) {
  const options = optionsOf(question.options);
  return {
    id: question.id,
    prompt: question.prompt,
    options,
    difficulty: question.difficulty,
    year: question.year,
  };
}

async function ensureArchiveEnabled(deps: RouteDeps): Promise<void> {
  if (!(await readSettingValue(deps.db, "exam_archive_enabled"))) {
    throw problem({
      status: 503,
      title: "آرشیو امتحانات غیرفعال است",
      detail: "آرشیو امتحانات رسمی در حال حاضر توسط مدیریت غیرفعال شده است.",
      code: "archive-disabled",
    });
  }
}

function normalizeAnswers(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0) result[key] = value;
  }
  return result;
}

function gradeSnapshot(snapshot: Snapshot, answersRaw: unknown) {
  const answers = normalizeAnswers(answersRaw);
  let correct = 0;
  let answered = 0;
  for (const question of snapshot.questions) {
    const selected = answers[question.id];
    if (selected === undefined) continue;
    if (selected >= 0 && selected < question.options.length) answered += 1;
    if (selected === question.correctIndex) correct += 1;
  }
  const total = snapshot.questions.length;
  const score = total > 0 ? Math.round((correct / total) * 100) : 0;
  return { correctCount: correct, totalCount: total, answeredCount: answered, score };
}

function resultOf(attempt: AttemptRow) {
  return {
    attemptId: attempt.id,
    examId: attempt.exam_id,
    status: attempt.status,
    score: attempt.score ?? 0,
    correctCount: attempt.correct_count ?? 0,
    totalCount: attempt.total_count,
    answeredCount: Object.keys(normalizeAnswers(attempt.answers)).length,
    startedAt: toIso(attempt.started_at),
    endsAt: toIso(attempt.ends_at),
    submittedAt: toIsoOrNull(attempt.submitted_at),
    durationSeconds: attempt.duration_seconds,
  };
}

export async function registerExamArchiveRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  // کاتالوگ عمومی: فقط امتحان‌های فعال و حذف‌نشده.
  app.get("/v1/exam-archive", async (request, reply) => {
    await ensureArchiveEnabled(deps);
    const query = parseInput(CatalogQuerySchema, request.query ?? {});
    const clauses = ["is_active = true", "deleted_at IS NULL"];
    const params: unknown[] = [];
    if (query.grade) {
      params.push(query.grade);
      clauses.push(`grade = $${params.length}`);
    }
    if (query.country) {
      params.push(query.country);
      clauses.push(`country = $${params.length}`);
    }
    if (query.examType) {
      params.push(query.examType);
      clauses.push(`exam_type = $${params.length}`);
    }
    if (query.q) {
      params.push(`%${query.q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
      clauses.push(
        `(name_fa ILIKE $${params.length} OR coalesce(name_en, '') ILIKE $${params.length} OR coalesce(description, '') ILIKE $${params.length})`,
      );
    }
    const where = clauses.join(" AND ");
    const result = await db.query<ExamRow>(
      `SELECT e.id, e.slug, e.name_fa, e.name_en, e.country, e.grade, e.exam_type, e.description,
              e.instructions, e.topics, e.duration_minutes, e.is_active, e.version, e.published_at,
              (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count
         FROM official_exams e
        WHERE ${where}
        ORDER BY e.grade NULLS LAST, e.name_fa ASC
        LIMIT 100`,
      params,
    );
    const facets = await db.query<{ grade: string | null; country: string | null }>(
      `SELECT DISTINCT grade, country FROM official_exams WHERE is_active = true AND deleted_at IS NULL`,
    );
    const grades = Array.from(new Set(facets.rows.map((row) => row.grade).filter((v): v is string => Boolean(v)))).sort();
    const countries = Array.from(
      new Set(facets.rows.map((row) => row.country).filter((v): v is string => Boolean(v))),
    ).sort();
    return reply.send({
      enabled: true,
      items: result.rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        nameFa: row.name_fa,
        nameEn: row.name_en,
        country: row.country,
        grade: row.grade,
        examType: row.exam_type,
        description: row.description,
        topics: Array.isArray(row.topics) ? row.topics : [],
        durationMinutes: row.duration_minutes,
        questionCount: row.question_count ?? 0,
        version: row.version,
        publishedAt: toIsoOrNull(row.published_at),
      })),
      filters: { grades, countries },
    });
  });

  app.get("/v1/exam-archive/:slug", async (request, reply) => {
    await ensureArchiveEnabled(deps);
    const { slug } = parseInput(SlugParamsSchema, request.params);
    const examResult = await db.query<ExamRow>(
      `SELECT e.*, (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count
         FROM official_exams e
        WHERE e.slug = $1 AND e.is_active = true AND e.deleted_at IS NULL`,
      [slug],
    );
    const exam = examResult.rows[0];
    if (!exam) throw notFound("امتحان پیدا نشد.");
    // نمونه سؤال‌ها با پاسخ و توضیح برای مطالعهٔ پیش از آزمون؛ حداکثر ۵ سؤال.
    const sampleResult = await db.query<QuestionRow>(
      `SELECT id, prompt, options, answer, explanation, difficulty, year, order_idx
         FROM official_exam_questions WHERE exam_id = $1
        ORDER BY order_idx ASC, id ASC LIMIT 5`,
      [exam.id],
    );
    const topicsResult = await db.query<{ topic: string }>(
      `SELECT DISTINCT jsonb_array_elements_text(topics) AS topic FROM official_exams WHERE id = $1`,
      [exam.id],
    );
    return reply.send({
      exam: {
        id: exam.id,
        slug: exam.slug,
        nameFa: exam.name_fa,
        nameEn: exam.name_en,
        country: exam.country,
        grade: exam.grade,
        examType: exam.exam_type,
        description: exam.description,
        instructions: exam.instructions,
        topics: Array.isArray(exam.topics) ? exam.topics : [],
        durationMinutes: exam.duration_minutes,
        questionCount: exam.question_count ?? 0,
        version: exam.version,
        publishedAt: toIsoOrNull(exam.published_at),
      },
      topics: Array.from(new Set(topicsResult.rows.map((row) => row.topic))),
      sampleQuestions: sampleResult.rows.map((row) => ({
        ...publicQuestion(row),
        correctIndex: correctIndexFromAnswer(row.answer),
        explanation: row.explanation,
      })),
    });
  });

  // شروع آزمون زمان‌دار: snapshot سمت سرور با پاسخ‌ها ساخته می‌شود.
  app.post(
    "/v1/exam-archive/:slug/attempts",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      await ensureArchiveEnabled(deps);
      const user = currentUser(request);
      const { slug } = parseInput(SlugParamsSchema, request.params);
      const examResult = await db.query<ExamRow>(
        `SELECT e.*, (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count
           FROM official_exams e
          WHERE e.slug = $1 AND e.is_active = true AND e.deleted_at IS NULL`,
        [slug],
      );
      const exam = examResult.rows[0];
      if (!exam) throw notFound("امتحان پیدا نشد.");
      if ((exam.question_count ?? 0) === 0) throw conflict("این امتحان هنوز سؤالی ندارد.");

      const limit = await readSettingValue(db, "exam_archive_max_attempts_per_day");
      const recent = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM official_exam_attempts
          WHERE user_id = $1 AND created_at > now() - interval '24 hours'`,
        [user.id],
      );
      if ((recent.rows[0]?.count ?? 0) >= limit) {
        throw tooManyRequests(`سقف شروع آزمون در ۲۴ ساعت گذشته (${limit} آزمون) پر شده است؛ بعداً تلاش کنید.`);
      }

      const questionsResult = await db.query<QuestionRow>(
        `SELECT id, prompt, options, answer, explanation, difficulty, year, order_idx
           FROM official_exam_questions WHERE exam_id = $1
          ORDER BY order_idx ASC, id ASC`,
        [exam.id],
      );
      const snapshot: Snapshot = {
        exam: {
          id: exam.id,
          slug: exam.slug,
          nameFa: exam.name_fa,
          nameEn: exam.name_en,
          country: exam.country,
          grade: exam.grade,
          examType: exam.exam_type,
          durationMinutes: exam.duration_minutes,
          version: exam.version,
        },
        questions: questionsResult.rows.map((row, index) => ({
          id: row.id,
          prompt: row.prompt,
          options: optionsOf(row.options),
          correctIndex: correctIndexFromAnswer(row.answer) ?? -1,
          explanation: row.explanation,
          difficulty: row.difficulty,
          year: row.year,
          orderIdx: row.order_idx ?? index,
        })),
      };
      const inserted = await db.query<AttemptRow>(
        `INSERT INTO official_exam_attempts (exam_id, user_id, snapshot, total_count, ends_at)
         VALUES ($1, $2, $3::jsonb, $4, now() + make_interval(mins => $5))
         RETURNING *`,
        [exam.id, user.id, JSON.stringify(snapshot), snapshot.questions.length, exam.duration_minutes],
      );
      const attempt = inserted.rows[0];
      if (!attempt) throw problem({ status: 500, title: "خطای سرور", detail: "ساخت آزمون ناموفق بود." });
      return reply.code(201).send({
        attemptId: attempt.id,
        exam: {
          slug: snapshot.exam.slug,
          nameFa: snapshot.exam.nameFa,
          durationMinutes: snapshot.exam.durationMinutes,
          questionCount: snapshot.questions.length,
        },
        questions: snapshot.questions.map(publicQuestion),
        startedAt: toIso(attempt.started_at),
        endsAt: toIso(attempt.ends_at),
        serverTime: new Date().toISOString(),
      });
    },
  );

  app.get(
    "/v1/exam-archive/attempts",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const result = await db.query<
        AttemptRow & { exam_slug: string; exam_name_fa: string; exam_duration_minutes: number }
      >(
        `SELECT a.*, e.slug AS exam_slug, e.name_fa AS exam_name_fa, e.duration_minutes AS exam_duration_minutes
           FROM official_exam_attempts a
           JOIN official_exams e ON e.id = a.exam_id
          WHERE a.user_id = $1
          ORDER BY a.created_at DESC
          LIMIT 50`,
        [user.id],
      );
      return reply.send({
        items: result.rows.map((row) => ({
          ...resultOf(row),
          examSlug: row.exam_slug,
          examNameFa: row.exam_name_fa,
          examDurationMinutes: row.exam_duration_minutes,
        })),
      });
    },
  );

  app.get(
    "/v1/exam-archive/attempts/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const { id } = parseInput(IdParamsSchema, request.params);
      const result = await db.query<AttemptRow>(
        `SELECT * FROM official_exam_attempts WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      const attempt = result.rows[0];
      if (!attempt) throw notFound("آزمون پیدا نشد.");
      const snapshot = parseSnapshot(attempt.snapshot);
      if (attempt.status !== "in_progress") {
        return reply.send({
          ...resultOf(attempt),
          exam: snapshot.exam,
          finalized: true,
        });
      }
      const expired = new Date(attempt.ends_at).getTime() <= Date.now();
      if (expired) {
        const finalized = await finalizeAttempt(id, user.id, true);
        return reply.send({ ...resultOf(finalized), exam: snapshot.exam, finalized: true });
      }
      const answers = normalizeAnswers(attempt.answers);
      return reply.send({
        attemptId: attempt.id,
        exam: snapshot.exam,
        questions: snapshot.questions.map(publicQuestion),
        answers,
        startedAt: toIso(attempt.started_at),
        endsAt: toIso(attempt.ends_at),
        serverTime: new Date().toISOString(),
        finalized: false,
      });
    },
  );

  async function finalizeAttempt(attemptId: string, userId: string, expired: boolean): Promise<AttemptRow> {
    const run = db.transaction ?? (<T>(work: (tx: typeof db) => Promise<T>) => work(db));
    return run(async (tx) => {
      const currentResult = await tx.query<AttemptRow>(
        `SELECT * FROM official_exam_attempts WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [attemptId, userId],
      );
      const current = currentResult.rows[0];
      if (!current) throw notFound("آزمون پیدا نشد.");
      if (current.status !== "in_progress") return current;
      const snapshot = parseSnapshot(current.snapshot);
      const graded = gradeSnapshot(snapshot, current.answers);
      const isExpired = expired || new Date(current.ends_at).getTime() <= Date.now();
      const startedMs = new Date(current.started_at).getTime();
      const durationSeconds = Math.max(0, Math.min(Math.floor((Date.now() - startedMs) / 1000), Math.round((new Date(current.ends_at).getTime() - startedMs) / 1000)));
      const updated = await tx.query<AttemptRow>(
        `UPDATE official_exam_attempts
            SET status = $2, score = $3, correct_count = $4, total_count = $5,
                submitted_at = now(), duration_seconds = $6
          WHERE id = $1 AND status = 'in_progress'
          RETURNING *`,
        [attemptId, isExpired ? "expired" : "submitted", graded.score, graded.correctCount, graded.totalCount, durationSeconds],
      );
      return updated.rows[0] ?? current;
    });
  }

  app.patch(
    "/v1/exam-archive/attempts/:id/answers",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      await ensureArchiveEnabled(deps);
      const user = currentUser(request);
      const { id } = parseInput(IdParamsSchema, request.params);
      const body = parseInput(AnswerBodySchema, request.body);
      const result = await db.query<AttemptRow>(
        `SELECT * FROM official_exam_attempts WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      const attempt = result.rows[0];
      if (!attempt) throw notFound("آزمون پیدا نشد.");
      if (attempt.status !== "in_progress") throw conflict("این آزمون پایان یافته و قابل تغییر نیست.");
      if (new Date(attempt.ends_at).getTime() <= Date.now()) {
        const finalized = await finalizeAttempt(id, user.id, true);
        return reply.code(409).send({
          error: "expired",
          detail: "زمان آزمون به پایان رسیده است.",
          result: resultOf(finalized),
        });
      }
      const snapshot = parseSnapshot(attempt.snapshot);
      const question = snapshot.questions.find((item) => item.id === body.questionId);
      if (!question) throw badRequest("این سؤال در آزمون وجود ندارد.");
      if (body.optionIndex !== null && body.optionIndex >= question.options.length) {
        throw badRequest("شماره گزینه خارج از محدوده است.");
      }
      const answers = normalizeAnswers(attempt.answers);
      if (body.optionIndex === null) delete answers[body.questionId];
      else answers[body.questionId] = body.optionIndex;
      const updated = await db.query<AttemptRow>(
        `UPDATE official_exam_attempts SET answers = $3::jsonb
          WHERE id = $1 AND user_id = $2 AND status = 'in_progress' RETURNING *`,
        [id, user.id, JSON.stringify(answers)],
      );
      if (!updated.rows[0]) throw conflict("این آزمون پایان یافته و قابل تغییر نیست.");
      return reply.send({
        attemptId: id,
        saved: true,
        questionId: body.questionId,
        optionIndex: body.optionIndex,
        answeredCount: Object.keys(answers).length,
        endsAt: toIso(updated.rows[0].ends_at),
        serverTime: new Date().toISOString(),
      });
    },
  );

  app.post(
    "/v1/exam-archive/attempts/:id/submit",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const { id } = parseInput(IdParamsSchema, request.params);
      const existing = await db.query<AttemptRow>(
        `SELECT * FROM official_exam_attempts WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      const attempt = existing.rows[0];
      if (!attempt) throw notFound("آزمون پیدا نشد.");
      const finalized = await finalizeAttempt(id, user.id, false);
      return reply.send({ ...resultOf(finalized), alreadySubmitted: attempt.status !== "in_progress" });
    },
  );

  app.get(
    "/v1/exam-archive/attempts/:id/review",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const { id } = parseInput(IdParamsSchema, request.params);
      const result = await db.query<AttemptRow>(
        `SELECT * FROM official_exam_attempts WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      const attempt = result.rows[0];
      if (!attempt) throw notFound("آزمون پیدا نشد.");
      if (attempt.status === "in_progress") throw conflict("پس از پایان آزمون، پاسخ‌ها و توضیح‌ها نمایش داده می‌شوند.");
      const snapshot = parseSnapshot(attempt.snapshot);
      const answers = normalizeAnswers(attempt.answers);
      return reply.send({
        ...resultOf(attempt),
        exam: snapshot.exam,
        questions: snapshot.questions.map((question) => {
          const selected = answers[question.id];
          return {
            id: question.id,
            prompt: question.prompt,
            options: question.options,
            orderIdx: question.orderIdx,
            difficulty: question.difficulty,
            year: question.year,
            explanation: question.explanation,
            selectedIndex: selected ?? null,
            correctIndex: question.correctIndex,
            isCorrect: selected !== undefined && selected === question.correctIndex,
          };
        }),
      });
    },
  );
}
