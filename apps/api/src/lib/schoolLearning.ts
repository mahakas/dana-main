import type { Db } from "../db.js";
import { computeFsrsReview, type FsrsCardState } from "./fsrs.js";

export type TeachingStyle = "simple" | "complete" | "concise" | "example" | "socratic";

export interface SchoolQuizEvidenceInput {
  userId: string;
  quizId: string;
  attemptId: string;
  bookId: string;
  chapterId?: string | null;
  lessonId?: string | null;
  scorePercent: number;
  questionCount: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Recompute a mastery projection only from append-only evidence.
 * This conservative policy is provisional (weights/calibration are an owner decision):
 * - no evidence → no_evidence
 * - fewer than 2 objective attempts → insufficient
 * - <50% average → weak
 * - <80% average or fewer than 3 attempts → developing
 * - ≥80% average with at least 3 objective attempts → secure
 */
export function masteryStatusFor(evidenceCount: number, average: number): {
  status: "no_evidence" | "insufficient" | "weak" | "developing" | "secure";
  confidence: number;
} {
  if (evidenceCount === 0) return { status: "no_evidence", confidence: 0 };
  if (evidenceCount < 2) return { status: "insufficient", confidence: 0.3 };
  let status: "weak" | "developing" | "secure";
  if (average < 0.5) status = "weak";
  else if (average < 0.8 || evidenceCount < 3) status = "developing";
  else status = "secure";
  return { status, confidence: clamp01(Math.min(0.95, 0.3 + evidenceCount * 0.15)) };
}

export async function recomputeSchoolMastery(
  db: Db,
  input: {
    userId: string;
    bookId: string;
    chapterId?: string | null;
    lessonId?: string | null;
  },
): Promise<void> {
  const scopes: Array<{ type: "book" | "chapter" | "lesson"; id: string }> = [
    { type: "book", id: input.bookId },
  ];
  if (input.chapterId) scopes.push({ type: "chapter", id: input.chapterId });
  if (input.lessonId) scopes.push({ type: "lesson", id: input.lessonId });

  for (const scope of scopes) {
    const aggregates = await db.query<{ evidence_count: number; average: number | null }>(
      `SELECT count(*)::int AS evidence_count,
              avg(CASE WHEN max_score > 0 THEN score / max_score END)::float8 AS average
         FROM learning_evidence_events
        WHERE user_id = $1 AND book_id = $2
          AND evidence_class IN ('objective_performance', 'retrieval_practice', 'teacher_assessment')
          AND (
            $3 = 'book'
            OR ($3 = 'chapter' AND chapter_id = $4::uuid)
            OR ($3 = 'lesson' AND lesson_id = $4::uuid)
          )`,
      [
        input.userId,
        input.bookId,
        scope.type,
        scope.type === "book" ? input.bookId : scope.id,
      ],
    );
    const row = aggregates.rows[0];
    const count = row?.evidence_count ?? 0;
    const average = clamp01(row?.average ?? 0);
    const { status, confidence } = masteryStatusFor(count, average);
    await db.query(
      `INSERT INTO school_mastery
         (user_id, book_id, scope_type, scope_id, mastery_estimate, confidence, evidence_count, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (user_id, scope_type, scope_id) DO UPDATE SET
         book_id = EXCLUDED.book_id,
         mastery_estimate = EXCLUDED.mastery_estimate,
         confidence = EXCLUDED.confidence,
         evidence_count = EXCLUDED.evidence_count,
         status = EXCLUDED.status,
         updated_at = now()`,
      [input.userId, input.bookId, scope.type, scope.id, average, confidence, count, status],
    );
  }
}

/** Update spaced-review state for a lesson from an actual performance signal. */
export async function reviewLessonProgress(
  db: Db,
  input: {
    userId: string;
    bookId: string;
    chapterId: string;
    lessonId: string;
    quality: number;
    scorePercent?: number | null;
    now?: Date;
  },
): Promise<{ nextReviewAt: Date }> {
  const now = input.now ?? new Date();
  const existing = await db.query<{
    stability: number;
    difficulty: number;
    reps: number;
    lapses: number;
    interval_days: number;
    last_studied_at: string | Date | null;
  }>(
    `SELECT stability, difficulty, reps, lapses, interval_days, last_studied_at
       FROM learner_lesson_progress WHERE user_id = $1 AND lesson_id = $2`,
    [input.userId, input.lessonId],
  );
  const row = existing.rows[0];
  const state: FsrsCardState = {
    stability: row?.stability ?? 0,
    difficulty: row?.difficulty ?? 5,
    reps: row?.reps ?? 0,
    lapses: row?.lapses ?? 0,
    intervalDays: row?.interval_days ?? 0,
    lastReviewedAt: row?.last_studied_at ?? null,
  };
  const reviewed = computeFsrsReview(state, input.quality, { desiredRetention: 0.9 }, now);
  await db.query(
    `INSERT INTO learner_lesson_progress
       (user_id, lesson_id, book_id, chapter_id, last_studied_at, next_review_at,
        stability, difficulty, reps, lapses, interval_days, last_score, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $5)
     ON CONFLICT (user_id, lesson_id) DO UPDATE SET
       book_id = EXCLUDED.book_id,
       chapter_id = EXCLUDED.chapter_id,
       last_studied_at = EXCLUDED.last_studied_at,
       next_review_at = EXCLUDED.next_review_at,
       stability = EXCLUDED.stability,
       difficulty = EXCLUDED.difficulty,
       reps = EXCLUDED.reps,
       lapses = EXCLUDED.lapses,
       interval_days = EXCLUDED.interval_days,
       last_score = COALESCE(EXCLUDED.last_score, learner_lesson_progress.last_score),
       updated_at = EXCLUDED.updated_at`,
    [
      input.userId,
      input.lessonId,
      input.bookId,
      input.chapterId,
      now,
      reviewed.dueAt,
      reviewed.stability,
      reviewed.difficulty,
      reviewed.reps,
      reviewed.lapses,
      reviewed.intervalDays,
      input.scorePercent ?? null,
    ],
  );
  return { nextReviewAt: reviewed.dueAt };
}

/**
 * Persist a completed school-scoped quiz attempt as objective evidence, then rebuild
 * derived mastery. Idempotent by (user, source_type, source_id, event_type).
 */
export async function recordSchoolQuizEvidence(
  db: Db,
  input: SchoolQuizEvidenceInput,
): Promise<{ recorded: boolean; nextReviewAt: Date | null }> {
  const score = Math.max(0, Math.min(100, input.scorePercent)) / 100;
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO learning_evidence_events
       (user_id, event_type, source_type, source_id, book_id, chapter_id, lesson_id,
        score, max_score, confidence, actor_type, evidence_class, metadata)
     VALUES ($1, 'quiz_attempt', 'quiz_attempt', $2, $3, $4, $5, $6, 1, 0.8, 'system',
             'objective_performance', $7::jsonb)
     ON CONFLICT (user_id, source_type, source_id, event_type) DO NOTHING
     RETURNING id`,
    [
      input.userId,
      input.attemptId,
      input.bookId,
      input.chapterId ?? null,
      input.lessonId ?? null,
      score,
      JSON.stringify({
        quizId: input.quizId,
        scorePercent: Math.round(Math.max(0, Math.min(100, input.scorePercent))),
        questionCount: input.questionCount,
        grading: "deterministic_quiz_key",
      }),
    ],
  );
  if (inserted.rows.length === 0) return { recorded: false, nextReviewAt: null };

  await recomputeSchoolMastery(db, {
    userId: input.userId,
    bookId: input.bookId,
    chapterId: input.chapterId ?? null,
    lessonId: input.lessonId ?? null,
  });

  let nextReviewAt: Date | null = null;
  if (input.chapterId && input.lessonId) {
    const quality =
      input.scorePercent >= 80 ? 4 : input.scorePercent >= 60 ? 3 : input.scorePercent >= 40 ? 2 : 1;
    nextReviewAt = (
      await reviewLessonProgress(db, {
        userId: input.userId,
        bookId: input.bookId,
        chapterId: input.chapterId,
        lessonId: input.lessonId,
        quality,
        scorePercent: Math.max(0, Math.min(100, input.scorePercent)),
      })
    ).nextReviewAt;
  }
  return { recorded: true, nextReviewAt };
}
