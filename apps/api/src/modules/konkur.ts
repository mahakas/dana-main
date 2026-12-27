import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import type { Db } from "../db.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser, normalizeAdminReason } from "../lib/auth.js";
import { badRequest, conflict, notFound, problem } from "../lib/problem.js";
import { triggerFault } from "../lib/test-faults.js";
import { parseInput } from "../lib/validate.js";

/**
 * شبیه‌ساز کنکور (DANA-KONKUR-18).
 *
 * قواعدی که در هر مسیر رعایت می‌شود:
 * - blueprint نسخه‌دار است؛ نسخه منتشرشده ویرایش نمی‌شود و ویرایش یعنی نسخه تازه.
 * - کلید تصحیح هرگز به کلاینت نمی‌رود؛ پاسخ‌ها فقط در سمت سرور نمره می‌گیرند.
 * - نمره‌دهی قطعی و بازتولیدپذیر است: سؤال‌های تحویل‌شده در `question_snapshot`
 *   قفل می‌شوند و همان تصویر همیشه دوباره نمره می‌دهد.
 * - هر تلاش مالک دارد؛ تلاش کاربر دیگر ۴۰۴ می‌گیرد نه ۴۰۳.
 * - ذخیره خودکار پاسخ با شماره ترتیب است و ذخیره قدیمی‌تر روی جدیدتر نوشته نمی‌شود،
 *   بنابراین قطع اتصال پاسخ تأییدشده را از بین نمی‌برد.
 * - تخمین رتبه همیشه با برچسب روش، سطح اطمینان و disclaimer برمی‌گردد و از نتیجه
 *   رسمی جدا می‌ماند.
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");
const AttemptParams = z.object({ id: Uuid });
const BlueprintParams = z.object({ id: Uuid });

const BlueprintQuery = z.object({
  group: z.string().trim().max(40).optional(),
});

const CreateBlueprintSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,60}$/, "شناسه blueprint باید لاتین کوچک و خط تیره باشد"),
  titleFa: z.string().trim().min(1, "عنوان فارسی الزامی است").max(200),
  titleEn: z.string().trim().min(1, "عنوان انگلیسی الزامی است").max(200),
  examGroup: z.string().trim().min(1, "گروه آزمون الزامی است").max(40),
  durationMin: z.number().int().min(5, "مدت آزمون دست‌کم ۵ دقیقه است").max(360, "مدت آزمون بیش از ۳۶۰ دقیقه نمی‌شود"),
  totalQuestions: z.number().int().min(1).max(400),
  rules: z
    .object({
      calculator: z.boolean().optional(),
      negativeMarkPerWrong: z.number().min(0).max(1).optional(),
      allowBacktrack: z.boolean().optional(),
    })
    .optional(),
  sections: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(40),
        titleFa: z.string().trim().min(1).max(120),
        questionCount: z.number().int().min(1).max(200),
        minutes: z.number().int().min(1).max(360),
      }),
    )
    .min(1, "دست‌کم یک بخش لازم است")
    .max(20),
  items: z
    .array(
      z.object({
        subjectId: z.string().trim().min(1).max(60),
        /** منبع قطعی سؤال؛ اگر بیاید بر `subjectId` اولویت دارد. */
        officialExamId: z.string().uuid("شناسه آزمون رسمی معتبر نیست").nullish(),
        topicId: z.string().trim().max(80).nullish(),
        questionCount: z.number().int().min(1).max(200),
        weight: z.number().min(0.001).max(100).optional(),
        difficulty: z.enum(["easy", "medium", "hard", "mixed"]).optional(),
        position: z.number().int().min(0).max(1000).optional(),
      }),
    )
    .min(1, "دست‌کم یک قلم ترکیب سؤال لازم است")
    .max(100),
});

const UpdateBlueprintSchema = z.object({
  titleFa: z.string().trim().min(1).max(200).optional(),
  titleEn: z.string().trim().min(1).max(200).optional(),
  durationMin: z.number().int().min(5).max(360).optional(),
  totalQuestions: z.number().int().min(1).max(400).optional(),
  rules: z.record(z.unknown()).optional(),
  sections: z.array(z.record(z.unknown())).min(1).max(20).optional(),
});

const StartAttemptSchema = z.object({
  blueprintId: Uuid,
});

const AnswerItem = z.object({
  questionId: z.string().trim().min(1).max(80),
  selected: z.number().int().min(0).max(20).nullish(),
  timeSpentSec: z.number().int().min(0).max(86_400).optional(),
});

const AutosaveSchema = z.object({
  seq: z.number().int().min(1),
  answers: z.array(AnswerItem).max(400),
});

const SubmitSchema = z.object({
  answers: z.array(AnswerItem).max(400).optional(),
});

const AnomalySchema = z.object({
  kind: z.enum(["tab_blur", "rapid_answers", "paste_attempt", "resume_after_gap", "duplicate_device", "manual"]),
  severity: z.enum(["low", "medium", "high"]).optional(),
  details: z.record(z.unknown()).optional(),
});

const AdminListQuery = z.object({
  group: z.string().trim().max(40).optional(),
  status: z.enum(["draft", "published", "retired"]).optional(),
});

interface BlueprintRow {
  id: string;
  slug: string;
  title_fa: string;
  title_en: string;
  exam_group: string;
  version: number;
  status: string;
  duration_min: number;
  total_questions: number;
  rules: unknown;
  sections: unknown;
  scoring_policy: string;
  /** Snapshot قفل‌شدهٔ سؤال‌ها؛ فقط نسخه‌های منتشرشده دارند. */
  question_snapshot: unknown;
  published_at: Date | null;
  retired_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface AttemptRow {
  id: string;
  user_id: string;
  blueprint_id: string;
  blueprint_version: number;
  status: string;
  started_at: Date;
  ends_at: Date;
  last_saved_at: Date;
  autosave_seq: number;
  submitted_at: Date | null;
  graded_at: Date | null;
  attempts_count: number;
  draft_answers: unknown;
  question_snapshot: unknown;
  score: string | null;
  raw_score: number | null;
  max_raw_score: number | null;
  result: unknown;
  scoring_policy: string | null;
}

interface SnapshotQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
  sectionKey: string;
  subjectId: string;
  topicId: string | null;
  difficulty: "easy" | "medium" | "hard";
  scoreMax: number;
}

/**
 * سند Snapshot منتشرشده که روی خودِ ردیف نسخه ذخیره می‌شود
 * (`konkur_blueprints.question_snapshot`). کاملاً خودبسنده است تا تغییر بعدی
 * بانک سؤال روی آزمون منتشرشده یا تلاش‌های قبلی اثر نگذارد.
 */
interface PublishedSnapshot {
  schema_version: 1;
  blueprint_id: string;
  blueprint_slug: string;
  blueprint_version: number;
  published_at: string;
  total_questions: number;
  duration_min: number;
  scoring_policy: string;
  /** منبع هر قلم ترکیب، برای ردیابی منشأ هر سؤال. */
  items: Array<{
    subjectId: string;
    officialExamId: string | null;
    questionCount: number;
    sectionKey: string;
  }>;
  /** ترتیب این آرایه، ترتیب قطعی نمایش سؤال‌ها است. */
  questions: SnapshotQuestion[];
}

interface DraftAnswer {
  questionId: string;
  selected: number | null;
  timeSpentSec?: number;
  savedAt: string;
}

function toBlueprint(row: BlueprintRow) {
  return {
    id: row.id,
    slug: row.slug,
    titleFa: row.title_fa,
    titleEn: row.title_en,
    examGroup: row.exam_group,
    version: row.version,
    status: row.status,
    durationMin: row.duration_min,
    totalQuestions: row.total_questions,
    rules: row.rules ?? {},
    sections: row.sections ?? [],
    scoringPolicy: row.scoring_policy,
    /** برای نمایش وضعیت ترمیم در پنل ادمین؛ خودِ سند Snapshot هرگز به کلاینت نمی‌رود. */
    hasSnapshot: row.question_snapshot !== null && row.question_snapshot !== undefined,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    retiredAt: row.retired_at ? new Date(row.retired_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/** پاسخ‌های ذخیره‌شده را به شکل امن و محدود به سؤال‌های همین آزمون درمی‌آورد. */
function normalizeDrafts(raw: unknown, validIds: Set<string>): DraftAnswer[] {
  if (!Array.isArray(raw)) return [];
  const out: DraftAnswer[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const value = entry as Record<string, unknown>;
    const questionId = typeof value.questionId === "string" ? value.questionId : null;
    if (!questionId || !validIds.has(questionId)) continue;
    const selected = typeof value.selected === "number" && Number.isInteger(value.selected) ? value.selected : null;
    const timeSpentSec =
      typeof value.timeSpentSec === "number" && Number.isFinite(value.timeSpentSec) && value.timeSpentSec >= 0
        ? Math.floor(value.timeSpentSec)
        : undefined;
    const savedAt = typeof value.savedAt === "string" ? value.savedAt : new Date(0).toISOString();
    out.push({ questionId, selected, timeSpentSec, savedAt });
  }
  return out;
}

function difficultyFromInt(value: number): "easy" | "medium" | "hard" {
  if (value <= 2) return "easy";
  if (value === 3) return "medium";
  return "hard";
}

export async function registerKonkurRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  const loadOwnedAttempt = async (id: string, userId: string): Promise<AttemptRow> => {
    const result = await db.query<AttemptRow>(`SELECT * FROM konkur_attempts WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    const row = result.rows[0];
    if (!row) throw notFound("تلاش کنکور پیدا نشد.");
    return row;
  };

  /**
   * سؤال‌ها را از بانک سؤال رسمی برمی‌دارد و تصویر قفل‌شده می‌سازد.
   *
   * اولویت منبع کاملاً صریح است (DANA-KONKUR-18، تصمیم مالک):
   *  ۱. اگر قلم `official_exam_id` معتبر دارد، همان مرجع قطعی است.
   *  ۲. وگرنه مسیر قدیمی `subject_id` فقط وقتی معتبر است که درس وجود داشته باشد و
   *     دست‌کم یک سؤال با همان `subject_id` در بانک باشد.
   *  ۳. در هر حالت دیگری انتشار با ۴۲۲ و کد `QUESTION_SOURCE_UNRESOLVED` متوقف
   *     می‌شود؛ هیچ سؤالی حدسی انتخاب نمی‌شود.
   *
   * سؤال تکراری در یک آزمون ممکن نیست: شناسه‌های مصرف‌شده در `usedIds` نگه داشته
   * می‌شوند و قلم‌های بعدی آن‌ها را دوباره برنمی‌دارند.
   */
  interface SnapshotItemRow {
    id: string;
    subject_id: string;
    official_exam_id: string | null;
    topic_id: string | null;
    question_count: number;
    difficulty: string;
    position: number;
  }

  /** خواندن اقلام ترکیب؛ باید پس از گرفتن قفل ردیف والد انجام شود. */
  const loadItemsForSnapshot = async (tx: Db, blueprintId: string): Promise<SnapshotItemRow[]> => {
    const itemsResult = await tx.query<SnapshotItemRow>(
      `SELECT id, subject_id, official_exam_id, topic_id, question_count, difficulty, position
       FROM konkur_blueprint_items WHERE blueprint_id = $1 ORDER BY position, id`,
      [blueprintId],
    );
    return itemsResult.rows;
  };

  /**
   * ساخت سند Snapshot منتشرشده. مسیر انتشار و مسیر Backfill هر دو از همین یک
   * تابع استفاده می‌کنند تا ساختار سند در دو جا واگرا نشود.
   */
  const buildSnapshotDocument = (
    row: BlueprintRow,
    items: SnapshotItemRow[],
    questions: SnapshotQuestion[],
  ): PublishedSnapshot => {
    const sectionOfSubject = new Map<string, string>();
    for (const question of questions) {
      if (!sectionOfSubject.has(question.subjectId)) sectionOfSubject.set(question.subjectId, question.sectionKey);
    }
    return {
      schema_version: 1,
      blueprint_id: row.id,
      blueprint_slug: row.slug,
      blueprint_version: row.version,
      published_at: new Date().toISOString(),
      total_questions: row.total_questions,
      duration_min: row.duration_min,
      scoring_policy: row.scoring_policy,
      items: items.map((item) => ({
        subjectId: item.subject_id,
        officialExamId: item.official_exam_id,
        questionCount: item.question_count,
        sectionKey: sectionOfSubject.get(item.subject_id) ?? "general",
      })),
      questions,
    };
  };

  const buildSnapshot = async (
    tx: Db,
    blueprintId: string,
    sections: unknown,
    totalQuestions: number,
    items: SnapshotItemRow[],
  ): Promise<SnapshotQuestion[]> => {
    const itemsResult = { rows: items };

    const unresolved = (itemId: string, reason: string): never => {
      // جزئیات تشخیصی فقط در لاگ سرور می‌ماند و به کلاینت نمی‌رسد.
      app.log.warn({ blueprintId, itemId, reason }, "konkur question source unresolved");
      throw problem({
        status: 422,
        title: "منبع سؤال نامعتبر",
        code: "QUESTION_SOURCE_UNRESOLVED",
        detail:
          "منبع سؤال برای یک یا چند قلم آزمون مشخص نیست یا اعتبارسنجی نشده است. ابتدا منبع سؤال را اصلاح کنید و سپس دوباره انتشار دهید.",
      });
    };
    const sectionList = Array.isArray(sections)
      ? (sections as Array<{ key?: unknown; questionCount?: unknown }>)
      : [];
    const sectionKeys = sectionList
      .map((entry) => (typeof entry.key === "string" ? entry.key : null))
      .filter((key): key is string => Boolean(key));

    const snapshot: SnapshotQuestion[] = [];
    const usedIds = new Set<string>();
    let sectionIndex = 0;
    for (const item of itemsResult.rows) {
      const remainingInItem = item.question_count;
      let sectionKey = sectionKeys[Math.min(sectionIndex, Math.max(sectionKeys.length - 1, 0))] ?? "general";

      // مسیر ۱: آزمون رسمی منبع، مرجع قطعی.
      if (item.official_exam_id) {
        const examResult = await tx.query<{ id: string }>(
          `SELECT id FROM official_exams WHERE id = $1 AND deleted_at IS NULL`,
          [item.official_exam_id],
        );
        if (examResult.rows.length === 0) {
          return unresolved(item.id, "official_exam_id references a missing or deleted exam");
        }
        // بررسی ناسازگاری: اگر آزمون رسمی مشخص است ولی درسِ اعلام‌شده در
        // فهرست دروس وجود ندارد، دو شناسه با هم نمی‌خوانند و منبع قابل اثبات نیست.
        if (item.subject_id) {
          const subjectResult = await tx.query<{ id: string }>(`SELECT id FROM subjects WHERE slug = $1`, [
            item.subject_id,
          ]);
          if (subjectResult.rows.length === 0) {
            return unresolved(
              item.id,
              `official_exam_id is set but declared subject "${item.subject_id}" is not in the catalog`,
            );
          }
        }
        const questionResult = await tx.query<{
          id: string;
          prompt: string;
          options: unknown;
          answer: unknown;
          explanation: string | null;
          difficulty: number;
        }>(
          `SELECT q.id, q.prompt, q.options, q.answer, q.explanation, q.difficulty
           FROM official_exam_questions q
           WHERE q.exam_id = $1
           ORDER BY q.order_idx, q.id
           LIMIT $2`,
          [item.official_exam_id, remainingInItem + usedIds.size],
        );
        for (const question of questionResult.rows) {
          if (usedIds.has(question.id)) continue;
          const mapped = toSnapshotQuestion(question, {
            sectionKey,
            subjectId: item.subject_id,
            topicId: item.topic_id,
          });
          if (!mapped) continue;
          usedIds.add(mapped.id);
          snapshot.push(mapped);
          if (snapshot.length >= totalQuestions) break;
        }
        sectionIndex += 1;
        if (snapshot.length >= totalQuestions) break;
        continue;
      }

      // مسیر ۲: سازگاری با `subject_id`، فقط اگر درس و سؤال‌هایش واقعاً وجود دارند.
      const subjectResult = await tx.query<{ id: string }>(`SELECT id FROM subjects WHERE slug = $1`, [
        item.subject_id,
      ]);
      if (subjectResult.rows.length === 0) {
        return unresolved(item.id, `subject slug "${item.subject_id}" not found`);
      }
      const questionResult = await tx.query<{
        id: string;
        prompt: string;
        options: unknown;
        answer: unknown;
        explanation: string | null;
        difficulty: number;
      }>(
        `SELECT q.id, q.prompt, q.options, q.answer, q.explanation, q.difficulty
         FROM official_exam_questions q
         JOIN subjects s ON s.id = q.subject_id
         WHERE s.slug = $1
         ORDER BY q.year DESC NULLS LAST, q.order_idx, q.id
         LIMIT $2`,
        [item.subject_id, remainingInItem + usedIds.size],
      );
      if (questionResult.rows.length === 0) {
        // ستون `subject_id` در بانک فعلی خالی است؛ این حالت یعنی منبع قابل اثبات
        // نیست و نباید با حدس جایگزین شود.
        return unresolved(item.id, `no questions tagged with subject "${item.subject_id}"`);
      }
      for (const question of questionResult.rows) {
        if (usedIds.has(question.id)) continue;
        const mapped = toSnapshotQuestion(question, {
          sectionKey,
          subjectId: item.subject_id,
          topicId: item.topic_id,
        });
        if (!mapped) continue;
        usedIds.add(mapped.id);
        snapshot.push(mapped);
        if (snapshot.length >= totalQuestions) break;
      }
      sectionIndex += 1;
      if (snapshot.length >= totalQuestions) break;
    }
    return snapshot;
  };

  /** تبدیل یک ردیف سؤال به تصویر عمومی؛ کلید تصحیح فقط در snapshot سرور می‌ماند. */
  const toSnapshotQuestion = (
    question: {
      id: string;
      prompt: string;
      options: unknown;
      answer: unknown;
      explanation: string | null;
      difficulty: number;
    },
    context: { sectionKey: string; subjectId: string; topicId: string | null },
  ): SnapshotQuestion | null => {
    const options = Array.isArray(question.options) ? question.options.map((option) => String(option)) : [];
    const answerRaw = (question.answer ?? {}) as { correct?: unknown };
    const correctIndex = typeof answerRaw.correct === "number" ? answerRaw.correct : -1;
    if (options.length < 2 || correctIndex < 0 || correctIndex >= options.length) return null;
    return {
      id: question.id,
      prompt: question.prompt,
      options,
      correctIndex,
      explanation: question.explanation,
      sectionKey: context.sectionKey,
      subjectId: context.subjectId,
      topicId: context.topicId,
      difficulty: difficultyFromInt(question.difficulty),
      scoreMax: 1,
    };
  };

  /** نمره‌دهی قطعی: فقط از تصویر قفل‌شده و پاسخ‌های تحویل‌شده. */
  const gradeAttempt = (
    snapshot: SnapshotQuestion[],
    answers: DraftAnswer[],
    negativePerWrong: number,
  ): {
    rawScore: number;
    maxRawScore: number;
    score: number;
    counts: { correct: number; wrong: number; blank: number };
    bySubject: Record<string, { correct: number; wrong: number; blank: number }>;
    weakTopics: Array<{ topicId: string; correct: number; total: number }>;
    byDifficulty: Record<string, { correct: number; total: number }>;
    items: Array<{
      questionId: string;
      sectionKey: string;
      subjectId: string;
      topicId: string | null;
      difficulty: string;
      selected: string | null;
      correct: string;
      isCorrect: boolean | null;
      scoreAwarded: number;
      scoreMax: number;
      timeSpentSec: number | null;
    }>;
  } => {
    const answerMap = new Map(answers.map((answer) => [answer.questionId, answer]));
    let rawScore = 0;
    let maxRawScore = 0;
    const counts = { correct: 0, wrong: 0, blank: 0 };
    const bySubject: Record<string, { correct: number; wrong: number; blank: number }> = {};
    const byTopic = new Map<string, { correct: number; total: number }>();
    const byDifficulty: Record<string, { correct: number; total: number }> = {};
    const items = snapshot.map((question) => {
      const answer = answerMap.get(question.id);
      const selected = answer?.selected ?? null;
      maxRawScore += question.scoreMax;
      const subject = (bySubject[question.subjectId] ??= { correct: 0, wrong: 0, blank: 0 });
      const difficulty = (byDifficulty[question.difficulty] ??= { correct: 0, total: 0 });
      difficulty.total += 1;
      if (question.topicId) {
        const topic = byTopic.get(question.topicId) ?? { correct: 0, total: 0 };
        topic.total += 1;
        byTopic.set(question.topicId, topic);
      }
      if (selected === null) {
        counts.blank += 1;
        subject.blank += 1;
        return {
          questionId: question.id,
          sectionKey: question.sectionKey,
          subjectId: question.subjectId,
          topicId: question.topicId,
          difficulty: question.difficulty,
          selected: null,
          correct: String(question.correctIndex),
          isCorrect: null,
          scoreAwarded: 0,
          scoreMax: question.scoreMax,
          timeSpentSec: answer?.timeSpentSec ?? null,
        };
      }
      const isCorrect = selected === question.correctIndex;
      let awarded = 0;
      if (isCorrect) {
        counts.correct += 1;
        subject.correct += 1;
        difficulty.correct += 1;
        awarded = question.scoreMax;
        if (question.topicId) {
          const topic = byTopic.get(question.topicId);
          if (topic) topic.correct += 1;
        }
      } else {
        counts.wrong += 1;
        subject.wrong += 1;
        awarded = -negativePerWrong * question.scoreMax;
      }
      rawScore += awarded;
      return {
        questionId: question.id,
        sectionKey: question.sectionKey,
        subjectId: question.subjectId,
        topicId: question.topicId,
        difficulty: question.difficulty,
        selected: String(selected),
        correct: String(question.correctIndex),
        isCorrect,
        scoreAwarded: Number(awarded.toFixed(3)),
        scoreMax: question.scoreMax,
        timeSpentSec: answer?.timeSpentSec ?? null,
      };
    });
    const score = maxRawScore > 0 ? Math.max(0, Math.min(100, (rawScore / maxRawScore) * 100)) : 0;
    const weakTopics = [...byTopic.entries()]
      .map(([topicId, value]) => ({ topicId, correct: value.correct, total: value.total }))
      .filter((entry) => entry.total > 0)
      .sort((a, b) => a.correct / a.total - b.correct / b.total)
      .slice(0, 8);
    return {
      rawScore: Number(rawScore.toFixed(3)),
      maxRawScore,
      score: Number(score.toFixed(2)),
      counts,
      bySubject,
      weakTopics,
      byDifficulty,
      items,
    };
  };

  // فهرست blueprintهای منتشرشده برای دانش‌آموز.
  app.get("/v1/konkur/blueprints", { preHandler: [app.authenticate] }, async (request, reply) => {
    const query = parseInput(BlueprintQuery, request.query ?? {});
    const result = await db.query<BlueprintRow>(
      `SELECT * FROM konkur_blueprints
       WHERE status = 'published' AND ($1::text IS NULL OR exam_group = $1)
       ORDER BY published_at DESC NULLS LAST, slug`,
      [query.group ?? null],
    );
    return reply.send({ items: result.rows.map(toBlueprint) });
  });

  app.get("/v1/konkur/blueprints/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = parseInput(BlueprintParams, request.params);
    const result = await db.query<BlueprintRow>(
      `SELECT * FROM konkur_blueprints WHERE id = $1 AND status IN ('published', 'retired')`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw notFound("آزمون کنکور پیدا نشد.");
    return reply.send({ blueprint: toBlueprint(row) });
  });

  /**
   * Snapshot ذخیره‌شده روی نسخه منتشرشده را اعتبارسنجی ساختاری می‌کند.
   * خروجی `null` یعنی سند قابل استفاده نیست و شروع آزمون باید خطای کنترل‌شده بدهد.
   */
  const parsePublishedSnapshot = (raw: unknown): PublishedSnapshot | null => {
    if (!raw || typeof raw !== "object") return null;
    const doc = raw as Partial<PublishedSnapshot>;
    if (doc.schema_version !== 1) return null;
    if (typeof doc.blueprint_id !== "string" || typeof doc.blueprint_slug !== "string") return null;
    if (typeof doc.blueprint_version !== "number") return null;
    if (!Array.isArray(doc.questions) || doc.questions.length === 0) return null;
    const questions: SnapshotQuestion[] = [];
    for (const entry of doc.questions) {
      if (!entry || typeof entry !== "object") return null;
      const question = entry as Partial<SnapshotQuestion>;
      if (typeof question.id !== "string" || typeof question.prompt !== "string") return null;
      if (!Array.isArray(question.options) || question.options.length < 2) return null;
      if (typeof question.correctIndex !== "number") return null;
      if (question.correctIndex < 0 || question.correctIndex >= question.options.length) return null;
      if (typeof question.scoreMax !== "number") return null;
      questions.push({
        id: question.id,
        prompt: question.prompt,
        options: question.options.map((option) => String(option)),
        correctIndex: question.correctIndex,
        explanation: typeof question.explanation === "string" ? question.explanation : null,
        sectionKey: typeof question.sectionKey === "string" ? question.sectionKey : "general",
        subjectId: typeof question.subjectId === "string" ? question.subjectId : "",
        topicId: typeof question.topicId === "string" ? question.topicId : null,
        difficulty:
          question.difficulty === "hard" || question.difficulty === "medium" ? question.difficulty : "easy",
        scoreMax: question.scoreMax,
      });
    }
    // شناسه تکراری یعنی Snapshot خراب؛ آزمون با سؤال تکراری ساخته نمی‌شود.
    if (new Set(questions.map((question) => question.id)).size !== questions.length) return null;
    return {
      schema_version: 1,
      blueprint_id: doc.blueprint_id,
      blueprint_slug: doc.blueprint_slug,
      blueprint_version: doc.blueprint_version,
      published_at: typeof doc.published_at === "string" ? doc.published_at : "",
      total_questions: typeof doc.total_questions === "number" ? doc.total_questions : questions.length,
      duration_min: typeof doc.duration_min === "number" ? doc.duration_min : 0,
      scoring_policy: typeof doc.scoring_policy === "string" ? doc.scoring_policy : "raw-v1",
      items: Array.isArray(doc.items) ? doc.items : [],
      questions,
    };
  };

  // شروع تلاش: اگر تلاش باز وجود دارد همان برگردانده می‌شود (resume policy).
  // WP-KONKUR-START-SNAPSHOT-01: شروع آزمون فقط Snapshot منتشرشده را می‌خواند و
  // هرگز آن را از بانک سؤال بازتولید نمی‌کند.
  app.post("/v1/konkur/attempts", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(StartAttemptSchema, request.body ?? {});

    const outcome = await db.transaction!(async (tx) => {
      // قرارداد مشترک قفل: ابتدا ردیف Blueprint، سپس هر خواندن/نوشتن دیگر.
      const blueprintResult = await tx.query<BlueprintRow>(
        `SELECT * FROM konkur_blueprints WHERE id = $1 FOR UPDATE`,
        [body.blueprintId],
      );
      const blueprint = blueprintResult.rows[0];
      if (!blueprint || blueprint.status !== "published") {
        throw notFound("آزمون منتشرشدهٔ کنکور پیدا نشد.");
      }

      const existing = await tx.query<AttemptRow>(
        `SELECT * FROM konkur_attempts WHERE user_id = $1 AND blueprint_id = $2 AND status = 'in_progress'`,
        [user.id, body.blueprintId],
      );
      const open = existing.rows[0];
      if (open) {
        const snapshot = (open.question_snapshot ?? []) as SnapshotQuestion[];
        const drafts = normalizeDrafts(open.draft_answers, new Set(snapshot.map((question) => question.id)));
        return { kind: "resumed" as const, attempt: open, questions: snapshot, answers: drafts };
      }

      // فقط Snapshot منتشرشده؛ بدون fallback به بانک سؤال و بدون تولید حدسی.
      const published = parsePublishedSnapshot(blueprint.question_snapshot);
      if (!published || published.blueprint_id !== blueprint.id) {
        throw problem({
          status: 409,
          title: "آزمون آمادهٔ شروع نیست",
          code: "SNAPSHOT_MISSING",
          detail:
            "این نسخه از آزمون Snapshot منتشرشدهٔ معتبر ندارد. ابتدا آزمون را دوباره منتشر کنید تا سؤال‌ها قفل شوند.",
        });
      }

      const endsAt = new Date(Date.now() + blueprint.duration_min * 60_000);
      const inserted = await tx.query<AttemptRow>(
        `INSERT INTO konkur_attempts
           (user_id, blueprint_id, blueprint_version, ends_at, question_snapshot, scoring_policy)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         RETURNING *`,
        [
          user.id,
          blueprint.id,
          blueprint.version,
          endsAt,
          JSON.stringify(published.questions),
          blueprint.scoring_policy,
        ],
      );
      const attempt = inserted.rows[0];
      if (!attempt) throw conflict("ساخت تلاش کنکور ناموفق بود.");
      return {
        kind: "created" as const,
        attempt,
        questions: published.questions,
        answers: [] as DraftAnswer[],
      };
    });

    if (outcome.kind === "resumed") {
      return reply.send({
        attempt: buildAttemptView(outcome.attempt),
        questions: outcome.questions.map(publicQuestion),
        answers: outcome.answers,
        resumed: true,
      });
    }
    return reply.status(201).send({
      attempt: buildAttemptView(outcome.attempt),
      questions: outcome.questions.map(publicQuestion),
      answers: [],
      resumed: false,
    });
  });

  // ادامه تلاش: وضعیت و پاسخ‌های ذخیره‌شده، بدون کلید تصحیح.
  app.get("/v1/konkur/attempts/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(AttemptParams, request.params);
    const attempt = await loadOwnedAttempt(id, user.id);
    const snapshot = (attempt.question_snapshot ?? []) as SnapshotQuestion[];
    const drafts = normalizeDrafts(attempt.draft_answers, new Set(snapshot.map((question) => question.id)));
    return reply.send({
      attempt: buildAttemptView(attempt),
      questions: snapshot.map(publicQuestion),
      answers: drafts,
    });
  });

  // ذخیره خودکار پاسخ‌ها: ذخیره قدیمی‌تر از seq فعلی نادیده گرفته می‌شود.
  app.patch("/v1/konkur/attempts/:id/answers", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(AttemptParams, request.params);
    const body = parseInput(AutosaveSchema, request.body ?? {});
    const attempt = await loadOwnedAttempt(id, user.id);
    if (attempt.status !== "in_progress") throw conflict("این تلاش بسته شده و پاسخ تازه نمی‌پذیرد.");
    if (new Date(attempt.ends_at).getTime() < Date.now()) {
      throw conflict("زمان این آزمون تمام شده است؛ پاسخ تازه ذخیره نمی‌شود.");
    }
    if (body.seq <= attempt.autosave_seq) {
      return reply.send({ saved: false, seq: attempt.autosave_seq, reason: "stale_seq" });
    }

    const snapshot = (attempt.question_snapshot ?? []) as SnapshotQuestion[];
    const validIds = new Set(snapshot.map((question) => question.id));
    const incoming = normalizeDrafts(
      body.answers.map((answer) => ({
        questionId: answer.questionId,
        selected: answer.selected ?? null,
        timeSpentSec: answer.timeSpentSec,
        savedAt: new Date().toISOString(),
      })),
      validIds,
    );
    // ادغام با ذخیرهٔ قبلی: پاسخ‌هایی که در این بسته نیامده‌اند حفظ می‌شوند.
    const merged = new Map<string, DraftAnswer>();
    for (const draft of normalizeDrafts(attempt.draft_answers, validIds)) merged.set(draft.questionId, draft);
    for (const draft of incoming) merged.set(draft.questionId, draft);

    await db.query(
      `UPDATE konkur_attempts
       SET draft_answers = $2::jsonb, autosave_seq = $3, last_saved_at = now(), updated_at = now()
       WHERE id = $1`,
      [attempt.id, JSON.stringify([...merged.values()]), body.seq],
    );
    return reply.send({ saved: true, seq: body.seq, savedAt: new Date().toISOString() });
  });

  // تحویل آزمون و نمره‌دهی قطعی.
  app.post("/v1/konkur/attempts/:id/submit", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(AttemptParams, request.params);
    const body = parseInput(SubmitSchema, request.body ?? {});
    const attempt = await loadOwnedAttempt(id, user.id);
    if (attempt.status !== "in_progress") {
      const existing = attempt.result;
      if (existing) return reply.send({ attempt: buildAttemptView(attempt), result: existing, alreadySubmitted: true });
      throw conflict("این تلاش قبلاً تحویل شده است.");
    }

    const snapshot = (attempt.question_snapshot ?? []) as SnapshotQuestion[];
    const validIds = new Set(snapshot.map((question) => question.id));
    const fromBody = normalizeDrafts(
      (body.answers ?? []).map((answer) => ({
        questionId: answer.questionId,
        selected: answer.selected ?? null,
        timeSpentSec: answer.timeSpentSec,
        savedAt: new Date().toISOString(),
      })),
      validIds,
    );
    const merged = new Map<string, DraftAnswer>();
    for (const draft of normalizeDrafts(attempt.draft_answers, validIds)) merged.set(draft.questionId, draft);
    for (const draft of fromBody) merged.set(draft.questionId, draft);

    const rules = await db.query<{ rules: unknown }>(`SELECT rules FROM konkur_blueprints WHERE id = $1`, [
      attempt.blueprint_id,
    ]);
    const rulesRaw = (rules.rows[0]?.rules ?? {}) as { negativeMarkPerWrong?: unknown };
    const negative = typeof rulesRaw.negativeMarkPerWrong === "number" ? rulesRaw.negativeMarkPerWrong : 0;

    const graded = gradeAttempt(snapshot, [...merged.values()], negative);
    const result = {
      score: graded.score,
      rawScore: graded.rawScore,
      maxRawScore: graded.maxRawScore,
      counts: graded.counts,
      bySubject: graded.bySubject,
      byDifficulty: graded.byDifficulty,
      weakTopics: graded.weakTopics,
      items: graded.items,
      gradedAt: new Date().toISOString(),
      scoringPolicy: attempt.scoring_policy ?? "raw-v1",
      disclaimerFa: "این نتیجه تحلیل تمرینی DANA است و نتیجهٔ رسمی سازمان سنجش نیست.",
      disclaimerEn: "This is DANA practice analysis, not an official national exam result.",
    };

    await db.query(
      `UPDATE konkur_attempts
       SET status = 'graded', submitted_at = now(), graded_at = now(),
           draft_answers = $2::jsonb, score = $3, raw_score = $4, max_raw_score = $5,
           result = $6::jsonb, updated_at = now()
       WHERE id = $1`,
      [attempt.id, JSON.stringify([...merged.values()]), graded.score, graded.rawScore, graded.maxRawScore, JSON.stringify(result)],
    );

    if (graded.items.length > 0) {
      const values: unknown[] = [];
      const placeholders: string[] = [];
      graded.items.forEach((item, index) => {
        const base = index * 10;
        placeholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10})`,
        );
        values.push(
          attempt.id,
          item.questionId,
          item.sectionKey,
          item.subjectId,
          item.topicId,
          item.difficulty,
          item.selected,
          item.correct,
          item.isCorrect,
          item.scoreAwarded,
        );
      });
      await db.query(
        `INSERT INTO konkur_answer_sheet_items
           (attempt_id, question_id, section_key, subject_id, topic_id, difficulty,
            selected, correct, is_correct, score_awarded)
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (attempt_id, question_id) DO NOTHING`,
        values,
      );
    }

    const updated = await loadOwnedAttempt(attempt.id, user.id);
    return reply.send({ attempt: buildAttemptView(updated), result });
  });

  // پاسخ‌نامه و تحلیل نتیجه.
  app.get("/v1/konkur/attempts/:id/result", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(AttemptParams, request.params);
    const attempt = await loadOwnedAttempt(id, user.id);
    if (attempt.status !== "graded" || !attempt.result) throw notFound("نتیجهٔ این تلاش هنوز آماده نیست.");
    const estimate = await db.query<{
      estimate_low: number | null;
      estimate_high: number | null;
      confidence: string;
      method_note_fa: string;
      method_note_en: string;
      disclaimer_fa: string;
      disclaimer_en: string;
      model_version: string;
    }>(
      `SELECT estimate_low, estimate_high, confidence, method_note_fa, method_note_en,
              disclaimer_fa, disclaimer_en, model_version
       FROM konkur_rank_estimates WHERE attempt_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [attempt.id],
    );
    const row = estimate.rows[0];
    return reply.send({
      attempt: buildAttemptView(attempt),
      result: attempt.result,
      rankEstimate: row
        ? {
            low: row.estimate_low,
            high: row.estimate_high,
            confidence: row.confidence,
            modelVersion: row.model_version,
            noteFa: row.method_note_fa,
            noteEn: row.method_note_en,
            disclaimerFa: row.disclaimer_fa,
            disclaimerEn: row.disclaimer_en,
          }
        : null,
    });
  });

  // ثبت سیگنال ناهنجاری (بازبینی انسانی، نه محکومیت خودکار).
  app.post("/v1/konkur/attempts/:id/anomalies", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(AttemptParams, request.params);
    const body = parseInput(AnomalySchema, request.body ?? {});
    const attempt = await loadOwnedAttempt(id, user.id);
    await db.query(
      `INSERT INTO konkur_anomaly_reports (attempt_id, user_id, kind, severity, details)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [attempt.id, user.id, body.kind, body.severity ?? "low", JSON.stringify(body.details ?? {})],
    );
    return reply.status(201).send({ recorded: true });
  });

  // ---- مسیرهای ادمین ----

  app.get(
    "/v1/admin/konkur/blueprints",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(AdminListQuery, request.query ?? {});
      const result = await db.query<BlueprintRow>(
        `SELECT * FROM konkur_blueprints
         WHERE ($1::text IS NULL OR exam_group = $1) AND ($2::text IS NULL OR status = $2)
         ORDER BY updated_at DESC LIMIT 200`,
        [query.group ?? null, query.status ?? null],
      );
      return reply.send({ items: result.rows.map(toBlueprint) });
    },
  );

  app.post(
    "/v1/admin/konkur/blueprints",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = normalizeAdminReason(request.headers["x-admin-reason"]);
      if (!reason) throw badRequest("دلیل تغییر الزامی است.");
      const body = parseInput(CreateBlueprintSchema, request.body ?? {});

      const itemTotal = body.items.reduce((sum, item) => sum + item.questionCount, 0);
      if (itemTotal !== body.totalQuestions) {
        throw badRequest("مجموع تعداد سؤال اقلام ترکیب باید برابر تعداد کل سؤال باشد.");
      }

      // WP-KONKUR-BLUEPRINT-LOCK-CONSISTENCY-01: ردیف هنوز وجود ندارد، پس
      // قفل ردیف ممکن نیست. به‌جای آن روی خودِ `slug` قفل مشورتی تراکنشی
      // گرفته می‌شود تا شمارش نسخه و درج نسخهٔ تازه اتمیک و بدون تکرار باشد.
      // ترتیب قفل هم‌راستا با بقیهٔ مسیرهاست: اول کلید منطقی (slug)، بعد writes.
      const blueprint = await db.transaction!<BlueprintRow>(async (tx) => {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`konkur-blueprint:${body.slug}`]);

        const nextVersion = await tx.query<{ next: number }>(
          `SELECT COALESCE(max(version), 0) + 1 AS next FROM konkur_blueprints WHERE slug = $1`,
          [body.slug],
        );
        const version = nextVersion.rows[0]?.next ?? 1;

        const created = await tx.query<BlueprintRow>(
          `INSERT INTO konkur_blueprints
             (slug, title_fa, title_en, exam_group, version, duration_min, total_questions,
              rules, sections, scoring_policy, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, 'raw-v1', $10)
           RETURNING *`,
          [
            body.slug,
            body.titleFa,
            body.titleEn,
            body.examGroup,
            version,
            body.durationMin,
            body.totalQuestions,
            JSON.stringify(body.rules ?? {}),
            JSON.stringify(body.sections),
            actor.id,
          ],
        );
        const createdRow = created.rows[0];
        if (!createdRow) throw conflict("ساخت blueprint ناموفق بود.");

        const values: unknown[] = [];
        const placeholders: string[] = [];
        body.items.forEach((item, index) => {
          const base = index * 8;
          placeholders.push(
            `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`,
          );
          values.push(
            createdRow.id,
            item.subjectId,
            item.officialExamId ?? null,
            item.topicId ?? null,
            item.questionCount,
            item.weight ?? 1,
            item.difficulty ?? "mixed",
            item.position ?? index,
          );
        });
        await tx.query(
          `INSERT INTO konkur_blueprint_items
             (blueprint_id, subject_id, official_exam_id, topic_id, question_count, weight, difficulty, position)
           VALUES ${placeholders.join(", ")}`,
          values,
        );

        await writeAudit(tx, {
          actorId: actor.id,
          action: "konkur.blueprint.create",
          entity: "konkur_blueprints",
          entityId: createdRow.id,
          diff: { slug: body.slug, version, reason },
          ip: request.ip,
        });
        return createdRow;
      });
      return reply.status(201).send({ blueprint: toBlueprint(blueprint) });
    },
  );

  app.patch(
    "/v1/admin/konkur/blueprints/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = normalizeAdminReason(request.headers["x-admin-reason"]);
      if (!reason) throw badRequest("دلیل تغییر الزامی است.");
      const { id } = parseInput(BlueprintParams, request.params);
      const body = parseInput(UpdateBlueprintSchema, request.body ?? {});

      // WP-KONKUR-BLUEPRINT-LIFECYCLE-LOCK-01: قفل ردیف پیش از هر تغییر،
      // با همان ترتیب مسیرهای انتشار و شروع (اول Blueprint، بعد نوشتن).
      const result = await db.transaction!<BlueprintRow>(async (tx) => {
        const existing = await tx.query<BlueprintRow>(
          `SELECT * FROM konkur_blueprints WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const row = existing.rows[0];
        if (!row) throw notFound("blueprint پیدا نشد.");
        // وضعیت پس از گرفتن قفل بررسی می‌شود تا انتشار هم‌زمان نادیده نماند.
        if (row.status === "published") {
          throw conflict("نسخهٔ منتشرشده تغییر نمی‌کند؛ برای تغییر، نسخهٔ تازه بسازید.");
        }
        if (row.status === "retired") {
          throw conflict("نسخهٔ بازنشسته تغییر نمی‌کند.");
        }

        const updated = await tx.query<BlueprintRow>(
          `UPDATE konkur_blueprints
           SET title_fa = COALESCE($2, title_fa),
               title_en = COALESCE($3, title_en),
               duration_min = COALESCE($4, duration_min),
               total_questions = COALESCE($5, total_questions),
               rules = COALESCE($6::jsonb, rules),
               sections = COALESCE($7::jsonb, sections),
               updated_at = now()
           WHERE id = $1 RETURNING *`,
          [
            id,
            body.titleFa ?? null,
            body.titleEn ?? null,
            body.durationMin ?? null,
            body.totalQuestions ?? null,
            body.rules ? JSON.stringify(body.rules) : null,
            body.sections ? JSON.stringify(body.sections) : null,
          ],
        );
        const changed = updated.rows[0];
        if (!changed) throw notFound("blueprint پیدا نشد.");
        await writeAudit(tx, {
          actorId: actor.id,
          action: "konkur.blueprint.update",
          entity: "konkur_blueprints",
          entityId: id,
          diff: { reason, fields: Object.keys(body) },
          ip: request.ip,
        });
        return changed;
      });
      return reply.send({ blueprint: toBlueprint(result) });
    },
  );

  app.post(
    "/v1/admin/konkur/blueprints/:id/publish",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = normalizeAdminReason(request.headers["x-admin-reason"]);
      if (!reason) throw badRequest("دلیل تغییر الزامی است.");
      const { id } = parseInput(BlueprintParams, request.params);

      // WP-KONKUR-ATOMIC-LOCK-01: تمام مراحل انتشار در یک تراکنش و پشت قفل
      // ردیف Blueprint اجرا می‌شود. قفل پیش از هر خواندن مؤثر گرفته می‌شود تا
      // دو درخواست هم‌زمان نتوانند اسنپ‌شات متناقض بسازند یا دوباره منتشر کنند.
      const published = await db.transaction!<BlueprintRow>(async (tx) => {
        const existing = await tx.query<BlueprintRow>(
          `SELECT * FROM konkur_blueprints WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const row = existing.rows[0];
        if (!row) throw notFound("blueprint پیدا نشد.");
        // وضعیت پس از گرفتن قفل دوباره بررسی می‌شود؛ ممکن است درخواست دیگری
        // در همین فاصله منتشر کرده باشد.
        if (row.status === "published") throw conflict("این نسخه از قبل منتشر شده است.");
        if (row.status === "retired") throw conflict("نسخهٔ بازنشسته دوباره منتشر نمی‌شود.");

        // ترتیب اعتبارسنجی (DANA-KONKUR-18):
        //  ۱. اعتبار و قابلیت اثبات منبع سؤال → ۴۲۲ QUESTION_SOURCE_UNRESOLVED
        //  ۲. کفایت تعداد سؤال → ۴۰۹ INSUFFICIENT_QUESTIONS
        //  ۳. انتخاب بدون تکرار (همان buildSnapshot)
        //  ۴. انتشار اتمیک؛ در هر خطا وضعیت نسخه دست‌نخورده می‌ماند.
        const items = await loadItemsForSnapshot(tx, row.id);
        const available = await buildSnapshot(tx, row.id, row.sections, row.total_questions, items);
        if (available.length < row.total_questions) {
          throw problem({
            status: 409,
            title: "سؤال کافی نیست",
            code: "INSUFFICIENT_QUESTIONS",
            detail: `سؤال کافی در بانک نیست: ${available.length} از ${row.total_questions}. انتشار متوقف شد.`,
          });
        }

        // سند خودبسندهٔ Snapshot؛ از این لحظه آزمون به بانک سؤال وابسته نیست.
        const document = buildSnapshotDocument(row, items, available);

        // نقطه‌های تزریق خطای تست (فقط NODE_ENV=test؛ بیرون آن بی‌اثر است).
        // در این مسیر، ذخیرهٔ Snapshot و تغییر وضعیت یک دستور UPDATE هستند؛ این
        // دو نقطه هر دو پیش از همان نوشتن قرار دارند تا بتوان شکست «ساخت Snapshot»
        // و شکست «UPDATE وضعیت» را جداگانه مسلح کرد.
        triggerFault("publish.update");
        triggerFault("publish.snapshot");

        const updated = await tx.query<BlueprintRow>(
          `UPDATE konkur_blueprints
           SET status = 'published', published_at = now(), updated_at = now(),
               question_snapshot = $2::jsonb
           WHERE id = $1 RETURNING *`,
          [id, JSON.stringify(document)],
        );
        const result = updated.rows[0];
        if (!result) throw notFound("blueprint پیدا نشد.");
        // نقطهٔ تزریق خطای تست پیش از ثبت Audit.
        triggerFault("publish.audit");
        // Audit داخل همان تراکنش؛ اگر ثبت آن شکست بخورد، انتشار هم برمی‌گردد.
        await writeAudit(tx, {
          actorId: actor.id,
          action: "konkur.blueprint.publish",
          entity: "konkur_blueprints",
          entityId: id,
          diff: { reason, version: row.version, questions: available.length },
          ip: request.ip,
        });
        return result;
      });
      return reply.send({ blueprint: toBlueprint(published) });
    },
  );

  app.post(
    "/v1/admin/konkur/blueprints/:id/retire",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = normalizeAdminReason(request.headers["x-admin-reason"]);
      if (!reason) throw badRequest("دلیل تغییر الزامی است.");
      const { id } = parseInput(BlueprintParams, request.params);
      // بازنشستگی با همان قرارداد قفل؛ Attemptهای شروع‌شده Snapshot مستقل خود را
      // دارند و این تغییر روی آن‌ها اثری ندارد.
      const result = await db.transaction!<BlueprintRow>(async (tx) => {
        const existing = await tx.query<BlueprintRow>(
          `SELECT * FROM konkur_blueprints WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const row = existing.rows[0];
        if (!row) throw notFound("نسخهٔ منتشرشدهٔ فعال پیدا نشد.");
        if (row.status !== "published") {
          throw conflict("فقط نسخهٔ منتشرشده بازنشسته می‌شود.");
        }

        const updated = await tx.query<BlueprintRow>(
          `UPDATE konkur_blueprints SET status = 'retired', retired_at = now(), updated_at = now()
           WHERE id = $1 RETURNING *`,
          [id],
        );
        const changed = updated.rows[0];
        if (!changed) throw notFound("نسخهٔ منتشرشدهٔ فعال پیدا نشد.");
        await writeAudit(tx, {
          actorId: actor.id,
          action: "konkur.blueprint.retire",
          entity: "konkur_blueprints",
          entityId: id,
          diff: { reason },
          ip: request.ip,
        });
        return changed;
      });
      return reply.send({ blueprint: toBlueprint(result) });
    },
  );

  /**
   * ترمیم Snapshot نخست برای نسخه‌های منتشرشدهٔ قدیمی (D-024).
   *
   * نسخه‌هایی که پیش از مهاجرت ۰۰۳۰ منتشر شده‌اند، Snapshot ندارند و شروع آزمون
   * برای آن‌ها ۴۰۹ می‌دهد. این تنها مسیر مجاز برای نوشتن Snapshot روی ردیف
   * منتشرشده است؛ محافظ دیتابیس (۰۰۳۴) هر نوشتن دیگری را رد می‌کند.
   *
   * گیت‌ها به ترتیب:
   *  ۱. ادمین با مجوز content.publish و دلیل اجباری (حداقل ۵ نویسه).
   *  ۲. قفل ردیف با FOR UPDATE، تا Backfill هم‌زمان با Backfill دیگر یا انتشار
   *     ردیف دیگر روی یک نسخه اثر نگذارد.
   *  ۳. فقط نسخهٔ published که Snapshot ندارد (draft و retired رد می‌شوند).
   *  ۴. پرچم نشست `dana.konkur_backfill=on` فقط داخل همین تراکنش روشن می‌شود
   *     (set_config با is_local=true) تا محافظ دیتابیس اجازهٔ نوشتن بدهد.
   *  ۵. سند با همان buildSnapshotDocument ساخته می‌شود؛ ساختار از مسیر انتشار
   *     واگرا نمی‌شود.
   *  ۶. Audit با action مشخص و شمارش سؤال در همان تراکنش ثبت می‌شود.
   *
   * این مسیر Snapshot موجود را تغییر نمی‌دهد؛ فقط جای خالی را یک‌بار پر می‌کند.
   */
  app.post(
    "/v1/admin/konkur/blueprints/:id/backfill-snapshot",
    { preHandler: [app.authenticate, app.requireAdmin("content.publish")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const reason = normalizeAdminReason(request.headers["x-admin-reason"]);
      if (!reason) throw badRequest("دلیل تغییر الزامی است.");
      const { id } = parseInput(BlueprintParams, request.params);

      const repaired = await db.transaction!<BlueprintRow>(async (tx) => {
        // پرچم محافظ فقط تا پایان این تراکنش زنده است.
        await tx.query(`SELECT set_config('dana.konkur_backfill', 'on', true)`);

        const existing = await tx.query<BlueprintRow>(
          `SELECT * FROM konkur_blueprints WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const row = existing.rows[0];
        if (!row) throw notFound("blueprint پیدا نشد.");
        if (row.status !== "published") {
          throw conflict("ترمیم Snapshot فقط برای نسخهٔ منتشرشده مجاز است.");
        }
        if (row.question_snapshot !== null && row.question_snapshot !== undefined) {
          throw conflict("این نسخه Snapshot دارد و تغییرناپذیر است.");
        }

        // اقلام و سؤال‌ها پس از قفل خوانده می‌شوند تا تصویر ترمیم‌شده با همان
        // ترکیب لحظهٔ ترمیم ساخته شود.
        const items = await loadItemsForSnapshot(tx, row.id);
        if (items.length === 0) {
          throw problem({
            status: 422,
            title: "ترکیب آزمون خالی است",
            code: "QUESTION_SOURCE_UNRESOLVED",
            detail: "این نسخه هیچ قلم آزمونی ندارد؛ ابتدا ترکیب را کامل کنید.",
          });
        }
        const available = await buildSnapshot(tx, row.id, row.sections, row.total_questions, items);
        if (available.length < row.total_questions) {
          throw problem({
            status: 409,
            title: "سؤال کافی نیست",
            code: "INSUFFICIENT_QUESTIONS",
            detail: `سؤال کافی در بانک نیست: ${available.length} از ${row.total_questions}. ترمیم متوقف شد.`,
          });
        }
        const document = buildSnapshotDocument(row, items, available);

        const updated = await tx.query<BlueprintRow>(
          `UPDATE konkur_blueprints
           SET question_snapshot = $2::jsonb, updated_at = now()
           WHERE id = $1 AND question_snapshot IS NULL
           RETURNING *`,
          [id, JSON.stringify(document)],
        );
        const result = updated.rows[0];
        if (!result) {
          // ردیف در همین فاصله توسط تراکنش دیگری ترمیم شده است.
          throw conflict("این نسخه Snapshot دارد و تغییرناپذیر است.");
        }

        await writeAudit(tx, {
          actorId: actor.id,
          action: "konkur.blueprint.backfill_snapshot",
          entity: "konkur_blueprints",
          entityId: id,
          diff: { reason, version: row.version, questions: available.length, items: items.length },
          ip: request.ip,
        });
        return result;
      });

      return reply.send({ blueprint: toBlueprint(repaired) });
    },
  );

  // آمار تجمیعی ادمین: شمارش و نمره میانگین، بدون متن پاسخ دانش‌آموز.
  app.get(
    "/v1/admin/konkur/stats",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      const result = await db.query<Record<string, string>>(
        `SELECT
           (SELECT count(*)::text FROM konkur_blueprints) AS blueprints,
           (SELECT count(*)::text FROM konkur_blueprints WHERE status = 'published') AS published,
           (SELECT count(*)::text FROM konkur_attempts) AS attempts,
           (SELECT count(*)::text FROM konkur_attempts WHERE status = 'in_progress') AS in_progress,
           (SELECT count(*)::text FROM konkur_attempts WHERE status = 'graded') AS graded,
           (SELECT count(DISTINCT user_id)::text FROM konkur_attempts) AS students,
           (SELECT COALESCE(round(avg(score), 2), 0)::text FROM konkur_attempts WHERE status = 'graded') AS avg_score,
           (SELECT count(*)::text FROM konkur_attempts
              WHERE status = 'graded' AND graded_at >= now() - interval '7 days') AS graded_7d,
           (SELECT count(*)::text FROM konkur_anomaly_reports WHERE reviewed_at IS NULL) AS open_anomalies,
           (SELECT count(*)::text FROM konkur_answer_sheet_items) AS answer_items`,
      );
      const row = result.rows[0] ?? {};
      const num = (key: string): number => Number(row[key] ?? 0);
      return reply.send({
        blueprints: num("blueprints"),
        published: num("published"),
        attempts: num("attempts"),
        inProgress: num("in_progress"),
        graded: num("graded"),
        students: num("students"),
        avgScore: num("avg_score"),
        graded7d: num("graded_7d"),
        openAnomalies: num("open_anomalies"),
        answerItems: num("answer_items"),
      });
    },
  );
}

/** نمای تلاش برای کلاینت؛ بدون کلید تصحیح و بدون تصویر سؤال. */
function buildAttemptView(attempt: AttemptRow) {
  return {
    id: attempt.id,
    blueprintId: attempt.blueprint_id,
    blueprintVersion: attempt.blueprint_version,
    status: attempt.status,
    startedAt: new Date(attempt.started_at).toISOString(),
    endsAt: new Date(attempt.ends_at).toISOString(),
    lastSavedAt: new Date(attempt.last_saved_at).toISOString(),
    autosaveSeq: attempt.autosave_seq,
    submittedAt: attempt.submitted_at ? new Date(attempt.submitted_at).toISOString() : null,
    gradedAt: attempt.graded_at ? new Date(attempt.graded_at).toISOString() : null,
    score: attempt.score === null ? null : Number(attempt.score),
    rawScore: attempt.raw_score,
    maxRawScore: attempt.max_raw_score,
    remainingSeconds: Math.max(0, Math.floor((new Date(attempt.ends_at).getTime() - Date.now()) / 1000)),
  };
}

/** سؤال عمومی: همه‌چیز جز کلید تصحیح و توضیح. */
function publicQuestion(question: SnapshotQuestion) {
  return {
    id: question.id,
    prompt: question.prompt,
    options: question.options,
    sectionKey: question.sectionKey,
    subjectId: question.subjectId,
    topicId: question.topicId,
    difficulty: question.difficulty,
    scoreMax: question.scoreMax,
  };
}
