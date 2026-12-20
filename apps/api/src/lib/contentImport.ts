import type { Db } from "../db.js";
import {
  computeImportPreview,
  parseImportContent,
  validateImportPayload,
  type ExistingExamSummary,
  type ImportExam,
  type ImportPreview,
} from "./examImport.js";

export interface PreviewResult {
  preview: ImportPreview;
  exams: ImportExam[];
}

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
  duration_minutes: number;
  topics: unknown;
  is_active: boolean;
  version: number;
  published_at: string | Date | null;
  deleted_at: string | Date | null;
}

interface QuestionRow {
  id: string;
  exam_id: string;
  subject_id: string | null;
  prompt: string;
  options: unknown;
  answer: unknown;
  explanation: string | null;
  difficulty: number;
  year: number | null;
  order_idx: number;
}

async function loadExistingSummaries(db: Db, slugs: string[]): Promise<ExistingExamSummary[]> {
  if (slugs.length === 0) return [];
  const result = await db.query<ExistingExamSummary>(
    `SELECT e.id, e.slug, e.name_fa, e.duration_minutes, e.is_active, e.version, e.deleted_at,
            (SELECT count(*)::int FROM official_exam_questions q WHERE q.exam_id = e.id) AS question_count
       FROM official_exams e
      WHERE e.slug = ANY($1::text[])`,
    [slugs],
  );
  return result.rows;
}

function collectSlugs(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return [];
  const maybe = raw as { exams?: unknown; slug?: unknown };
  const list = Array.isArray(raw) ? raw : Array.isArray(maybe.exams) ? maybe.exams : [maybe];
  return list
    .map((item) => (item && typeof item === "object" ? (item as { slug?: unknown }).slug : undefined))
    .filter((slug): slug is string => typeof slug === "string" && slug.trim().length > 0);
}

/**
 * پیش‌نمایش ایمپورت: تجزیه، اعتبارسنجی zod و diff با DB. خطای تجزیه به‌جای
 * استثنا در errors برمی‌گردد تا پنل ادمین گزارش قابل‌نمایش داشته باشد.
 */
export async function previewExamImport(
  db: Db,
  content: string,
  format: "json" | "markdown",
): Promise<PreviewResult> {
  let raw: unknown;
  try {
    raw = parseImportContent(content, format);
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطای تجزیه";
    return {
      preview: {
        format,
        summary: { create: 0, update: 0, errors: 1, totalQuestions: 0 },
        create: [],
        update: [],
        errors: [{ path: "content", message: `ساختار فایل قابل خواندن نیست: ${message}` }],
      },
      exams: [],
    };
  }
  const slugs = collectSlugs(raw);
  const existing = await loadExistingSummaries(db, slugs);
  const { preview, exams } = computeImportPreview(raw, existing, format);
  return { preview, exams };
}

async function snapshotExam(db: Db, examId: string): Promise<{
  exam: Record<string, unknown> | null;
  questions: Array<Record<string, unknown>>;
}> {
  const examResult = await db.query<ExamRow>(`SELECT * FROM official_exams WHERE id = $1`, [examId]);
  const questionsResult = await db.query<QuestionRow>(
    `SELECT * FROM official_exam_questions WHERE exam_id = $1 ORDER BY order_idx ASC, id ASC`,
    [examId],
  );
  const exam = examResult.rows[0];
  return {
    exam: exam
      ? {
          id: exam.id,
          slug: exam.slug,
          nameFa: exam.name_fa,
          nameEn: exam.name_en,
          country: exam.country,
          grade: exam.grade,
          examType: exam.exam_type,
          description: exam.description,
          instructions: exam.instructions,
          durationMinutes: exam.duration_minutes,
          topics: exam.topics,
          isActive: exam.is_active,
          version: exam.version,
          deletedAt: exam.deleted_at,
        }
      : null,
    questions: questionsResult.rows.map((question) => ({
      id: question.id,
      subjectId: question.subject_id,
      prompt: question.prompt,
      options: question.options,
      answer: question.answer,
      explanation: question.explanation,
      difficulty: question.difficulty,
      year: question.year,
      orderIdx: question.order_idx,
    })),
  };
}

async function insertQuestions(db: Db, examId: string, exam: ImportExam): Promise<void> {
  for (let index = 0; index < exam.questions.length; index += 1) {
    const question = exam.questions[index];
    if (!question) continue;
    await db.query(
      `INSERT INTO official_exam_questions
         (exam_id, subject_id, prompt, options, answer, explanation, difficulty, year, order_idx)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9)`,
      [
        examId,
        question.subjectId ?? null,
        question.prompt,
        JSON.stringify(question.options),
        JSON.stringify({ correct: question.answer }),
        question.explanation ?? null,
        question.difficulty,
        question.year ?? null,
        question.orderIdx ?? index,
      ],
    );
  }
}

export interface ImportJobRow {
  id: string;
  kind: string;
  format: "json" | "markdown";
  filename: string | null;
  raw_content: string;
  payload: unknown;
  preview: unknown;
  report: unknown;
  status: string;
  error: string | null;
  created_by: string;
  confirmed_by: string | null;
}

export interface ImportRowReport {
  slug: string;
  status: "created" | "updated" | "skipped" | "failed";
  examId?: string;
  version?: number;
  questionCount?: number;
  message?: string;
}

export interface ImportReport {
  summary: {
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    questions: number;
    errors: number;
  };
  rows: ImportRowReport[];
  errors: Array<{ path: string; message: string }>;
  completedAt: string;
}

/**
 * اعمال ایمپورت تأییدشده در کارگر: هر امتحان در یک تراکنش جدا اعمال می‌شود،
 * نسخهٔ قبلی و جدید در official_exam_versions snapshot می‌شوند و گزارش ردیفی
 * برای دانلود در content_import_jobs.report ذخیره می‌شود.
 */
export async function processExamImportJob(db: Db, jobId: string): Promise<ImportReport | null> {
  const jobResult = await db.query<ImportJobRow>(`SELECT * FROM content_import_jobs WHERE id = $1`, [jobId]);
  const job = jobResult.rows[0];
  if (!job) return null;
  if (job.status === "completed") {
    return (job.report as ImportReport | null) ?? null;
  }
  await db.query(
    `UPDATE content_import_jobs SET status = 'processing', error = NULL WHERE id = $1 AND status IN ('queued', 'processing', 'failed')`,
    [jobId],
  );

  const report: ImportReport = {
    summary: { created: 0, updated: 0, skipped: 0, failed: 0, questions: 0, errors: 0 },
    rows: [],
    errors: [],
    completedAt: new Date().toISOString(),
  };

  let raw: unknown;
  try {
    raw = parseImportContent(job.raw_content, job.format);
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطای تجزیه";
    report.errors.push({ path: "content", message });
    report.summary.errors = 1;
    report.summary.failed = 1;
    report.completedAt = new Date().toISOString();
    await db.query(
      `UPDATE content_import_jobs SET status = 'failed', error = $2, report = $3::jsonb, completed_at = now() WHERE id = $1`,
      [jobId, message, JSON.stringify(report)],
    );
    return report;
  }

  const validation = validateImportPayload(raw);
  if (validation.errors.length > 0) {
    report.errors = validation.errors;
    report.summary.errors = validation.errors.length;
    report.summary.failed = validation.errors.length;
    report.completedAt = new Date().toISOString();
    await db.query(
      `UPDATE content_import_jobs SET status = 'failed', error = 'validation', report = $2::jsonb, completed_at = now() WHERE id = $1`,
      [jobId, JSON.stringify(report)],
    );
    return report;
  }

  const actorId = job.confirmed_by ?? job.created_by;
  const runInTransaction = db.transaction ?? (<T>(work: (tx: Db) => Promise<T>) => work(db));

  for (const exam of validation.exams) {
    try {
      const row = await runInTransaction(async (tx) => {
        const existingResult = await tx.query<ExamRow>(
          `SELECT * FROM official_exams WHERE slug = $1 FOR UPDATE`,
          [exam.slug],
        );
        const existing = existingResult.rows[0];
        if (existing?.deleted_at) {
          return {
            slug: exam.slug,
            status: "skipped" as const,
            message: "امتحان آرشیو شده است؛ ابتدا بازگردانی کنید یا اسلاگ تازه بدهید.",
          };
        }

        let examId: string;
        let version: number;
        if (existing) {
          // snapshot نسخهٔ فعلی پیش از تغییر (اگر از قبل ثبت نشده باشد).
          const previous = await snapshotExam(tx, existing.id);
          await tx.query(
            `INSERT INTO official_exam_versions (exam_id, version, snapshot, reason, created_by)
             VALUES ($1, $2, $3::jsonb, $4, $5)
             ON CONFLICT (exam_id, version) DO NOTHING`,
            [existing.id, existing.version, JSON.stringify(previous), `import:${jobId} (before update)`, actorId],
          );
          examId = existing.id;
          version = existing.version + 1;
          await tx.query(
            `UPDATE official_exams
                SET name_fa = $2, name_en = $3, country = $4, grade = $5, exam_type = $6,
                    description = $7, instructions = $8, duration_minutes = $9, topics = $10::jsonb,
                    is_active = $11, version = $12, updated_at = now(), updated_by = $13,
                    published_at = CASE WHEN $11 AND published_at IS NULL THEN now() ELSE published_at END
              WHERE id = $1`,
            [
              examId,
              exam.nameFa,
              exam.nameEn ?? null,
              exam.country ?? null,
              exam.grade ?? null,
              exam.examType ?? null,
              exam.description ?? null,
              exam.instructions ?? null,
              exam.durationMinutes,
              JSON.stringify(exam.topics),
              exam.isActive,
              version,
              actorId,
            ],
          );
          await tx.query(`DELETE FROM official_exam_questions WHERE exam_id = $1`, [examId]);
        } else {
          const inserted = await tx.query<{ id: string }>(
            `INSERT INTO official_exams
               (slug, name_fa, name_en, country, grade, exam_type, description, instructions,
                duration_minutes, topics, is_active, version, published_at, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, 1,
                     CASE WHEN $11 THEN now() ELSE NULL END, $12, $12)
             RETURNING id`,
            [
              exam.slug,
              exam.nameFa,
              exam.nameEn ?? null,
              exam.country ?? null,
              exam.grade ?? null,
              exam.examType ?? null,
              exam.description ?? null,
              exam.instructions ?? null,
              exam.durationMinutes,
              JSON.stringify(exam.topics),
              exam.isActive,
              actorId,
            ],
          );
          examId = inserted.rows[0]?.id ?? "";
          if (!examId) throw new Error("exam insert failed");
          version = 1;
        }

        await insertQuestions(tx, examId, exam);
        const current = await snapshotExam(tx, examId);
        await tx.query(
          `INSERT INTO official_exam_versions (exam_id, version, snapshot, reason, created_by)
           VALUES ($1, $2, $3::jsonb, $4, $5)
           ON CONFLICT (exam_id, version) DO UPDATE SET snapshot = EXCLUDED.snapshot, reason = EXCLUDED.reason`,
          [examId, version, JSON.stringify(current), `import:${jobId}`, actorId],
        );
        return {
          slug: exam.slug,
          status: existing ? ("updated" as const) : ("created" as const),
          examId,
          version,
          questionCount: exam.questions.length,
        };
      });
      if (row.status === "skipped") {
        report.summary.skipped += 1;
      } else if (row.status === "updated") {
        report.summary.updated += 1;
        report.summary.questions += row.questionCount ?? 0;
      } else {
        report.summary.created += 1;
        report.summary.questions += row.questionCount ?? 0;
      }
      report.rows.push(row);
    } catch (error) {
      const message = error instanceof Error ? error.message : "خطای اعمال ایمپورت";
      report.summary.failed += 1;
      report.rows.push({ slug: exam.slug, status: "failed", message });
    }
  }

  report.completedAt = new Date().toISOString();
  const finalStatus = report.summary.failed > 0 && report.summary.created + report.summary.updated === 0 ? "failed" : "completed";
  await db.query(
    `UPDATE content_import_jobs
        SET status = $2, report = $3::jsonb, error = $4, completed_at = now()
      WHERE id = $1`,
    [
      jobId,
      finalStatus,
      JSON.stringify(report),
      finalStatus === "failed" ? "import failed" : null,
    ],
  );
  return report;
}
