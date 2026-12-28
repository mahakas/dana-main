import { createHash, randomBytes } from "node:crypto";
import { buildExamPlanMessages, parseExamPlanJson } from "@dana/ai";
import { MasteryLevelSchema } from "@dana/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { generateJsonWithRetry } from "../lib/aiJson.js";
import { currentUser } from "../lib/auth.js";
import { loadMaterialContext } from "../lib/materialContext.js";
import { badRequest, notFound, problem, tooManyRequests } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * برنامه‌های آمادگی امتحان (فاز ۴، سند ۰۱ §۳.۴، سند ۰۲ §۶.۴، سند ۰۴ §۶):
 * ساخت برنامه از مواد آماده با استخراج موضوع (۸ تا ۲۰)، پخش روی روزها تا
 * تاریخ امتحان، و ویرایش کامل موضوع‌ها. mastery از نتیجه کوییز موضوع به‌روز می‌شود.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه برنامه معتبر نیست") });
const ShareTokenParamsSchema = z.object({ token: z.string().min(1).max(200) });
const TopicParamsSchema = z.object({
  id: z.string().uuid("شناسه برنامه معتبر نیست"),
  topicId: z.string().uuid("شناسه موضوع معتبر نیست"),
});

const DateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ باید به شکل ۲۰۲۶-۰۱-۳۱ باشد");

const CreateExamPrepSchema = z.object({
  title: z.string().trim().min(1, "عنوان برنامه خالی است").max(200).optional(),
  subjectId: z.string().uuid("شناسه درس معتبر نیست").optional(),
  examDate: DateStringSchema,
  materialIds: z.array(z.string().uuid()).min(1, "حداقل یک ماده درسی لازم است").max(20),
});

const PatchExamPrepSchema = z
  .object({
    title: z.string().trim().min(1, "عنوان برنامه خالی است").max(200).optional(),
    examDate: DateStringSchema.optional(),
  })
  .refine((value) => value.title !== undefined || value.examDate !== undefined, {
    message: "حداقل یک فیلد برای تغییر لازم است.",
  });

const TopicFieldsSchema = z.object({
  title: z.string().trim().min(1, "عنوان موضوع خالی است").max(200).optional(),
  summary: z.string().trim().max(2000).nullable().optional(),
  weight: z.number().int().min(1).max(5).optional(),
  estMinutes: z.number().int().min(1).max(600).optional(),
  studyDate: DateStringSchema.nullable().optional(),
  mastery: MasteryLevelSchema.optional(),
});

const CreateTopicSchema = TopicFieldsSchema.extend({
  title: z.string().trim().min(1, "عنوان موضوع خالی است").max(200),
});

const PatchTopicSchema = TopicFieldsSchema.refine(
  (value) => Object.values(value).some((item) => item !== undefined),
  { message: "حداقل یک فیلد برای تغییر لازم است." },
);

const ReorderTopicsSchema = z.object({
  topicIds: z.array(z.string().uuid()).min(1, "فهرست موضوع‌ها خالی است"),
});

interface ExamPrepRow {
  id: string;
  user_id: string;
  title: string;
  subject_id: string | null;
  exam_date: string;
  /** هش SHA-256 توکن اشتراک (نه خود توکن)؛ نبودنش یعنی لینک اشتراک فعالی نیست. */
  share_token?: string | null;
  created_at: string | Date;
}

interface ExamTopicRow {
  id: string;
  exam_prep_id: string;
  title: string;
  summary: string | null;
  weight: number;
  est_minutes: number;
  order_idx: number;
  mastery: string;
  mastery_score: number;
  study_date: string | null;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function assertUsableExamDate(value: string): void {
  if (!isValidDateString(value)) throw badRequest("تاریخ امتحان معتبر نیست.");
  if (value < todayTehran()) throw badRequest("تاریخ امتحان گذشته است؛ تاریخی امروز یا آینده انتخاب کنید.");
}

/** امروز به وقت تهران (Asia/Tehran) به شکل YYYY-MM-DD. */
export function todayTehran(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Tehran" });
}

export function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

/**
 * پخش یکنواخت موضوع‌ها روی روزهای امروز تا روز امتحان (شامل دو سر):
 * موضوع iاُم روی روز floor(i * days / count) می‌نشیند؛ اگر موضوع‌ها بیشتر از
 * روزها باشند چند موضوع در یک روز می‌افتند.
 */
export function distributeStudyDates(count: number, examDate: string, startDate: string = todayTehran()): string[] {
  const start = startDate <= examDate ? startDate : examDate;
  const msPerDay = 24 * 60 * 60 * 1000;
  const toMs = (value: string) => {
    const [year, month, day] = value.split("-").map(Number) as [number, number, number];
    return Date.UTC(year, month - 1, day);
  };
  const days = Math.max(1, Math.round((toMs(examDate) - toMs(start)) / msPerDay) + 1);
  return Array.from({ length: count }, (_item, index) =>
    addDays(start, Math.min(days - 1, Math.floor((index * days) / Math.max(1, count)))),
  );
}

/** ستون‌های date در pg به‌صورت Date برمی‌گردند؛ خروجی API همیشه YYYY-MM-DD است. */
function dateOnly(value: string | Date | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value.slice(0, 10);
}

/**
 * توکن اشتراک برنامه (سند ۰۱ §۳.۴ بند ۵): ۳۲ بایت تصادفی رمزنگاری‌شده (۲۵۶ بیت،
 * خیلی بالاتر از کف ۱۲۸ بیت OWASP ASVS برای مقدارهای حدس‌ناپذیر و راهنمای
 * capability URL در W3C). فقط هش آن در ستون share_token می‌نشیند تا نشت
 * دیتابیس لینک قابل‌استفاده ندهد؛ توکن خام فقط یک بار در پاسخ ساخت برمی‌گردد.
 */
export function hashShareToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateShareToken(): string {
  return randomBytes(32).toString("base64url");
}

const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function toTopic(row: ExamTopicRow) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    weight: row.weight,
    estMinutes: row.est_minutes,
    order: row.order_idx,
    mastery: row.mastery,
    masteryScore: row.mastery_score,
    studyDate: dateOnly(row.study_date),
  };
}

export async function registerExamPrepRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, providers } = deps;

  const loadOwnedPrep = async (id: string, userId: string): Promise<ExamPrepRow> => {
    const result = await db.query<ExamPrepRow>(
      `SELECT * FROM exam_preps WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [id, userId],
    );
    const prep = result.rows[0];
    if (!prep) throw notFound("برنامه امتحان پیدا نشد.");
    return prep;
  };

  const loadTopics = async (prepId: string): Promise<ExamTopicRow[]> => {
    const result = await db.query<ExamTopicRow>(
      `SELECT * FROM exam_topics WHERE exam_prep_id = $1 ORDER BY order_idx ASC`,
      [prepId],
    );
    return result.rows;
  };

  const loadMaterialIds = async (prepId: string): Promise<string[]> => {
    const result = await db.query<{ material_id: string }>(
      `SELECT material_id FROM exam_materials WHERE exam_prep_id = $1 ORDER BY material_id ASC`,
      [prepId],
    );
    return result.rows.map((row) => row.material_id);
  };

  const serializePrep = async (prep: ExamPrepRow, topics?: ExamTopicRow[]) => {
    const rows = topics ?? (await loadTopics(prep.id));
    const materialIds = await loadMaterialIds(prep.id);
    const masteredCount = rows.filter((topic) => topic.mastery === "mastered").length;
    const averageMasteryScore =
      rows.length > 0 ? Math.round(rows.reduce((sum, topic) => sum + topic.mastery_score, 0) / rows.length) : 0;
    return {
      id: prep.id,
      title: prep.title,
      subjectId: prep.subject_id,
      examDate: dateOnly(prep.exam_date),
      materialIds,
      topics: rows.map(toTopic),
      isShared: Boolean(prep.share_token),
      createdAt: new Date(prep.created_at).toISOString(),
      progress: {
        totalTopics: rows.length,
        masteredCount,
        averageMasteryScore,
      },
    };
  };

  app.post("/v1/exam-preps", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateExamPrepSchema, request.body);
    assertUsableExamDate(body.examDate);

    if (!(await readSettingValue(db, "exam_prep_enabled"))) {
      throw problem({
        status: 503,
        title: "برنامه امتحان",
        detail: "ساخت برنامه امتحان در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }

    if (body.subjectId) {
      const subject = await db.query<{ id: string }>(`SELECT id FROM subjects WHERE id = $1`, [body.subjectId]);
      if (!subject.rows[0]) throw badRequest("درس انتخاب‌شده پیدا نشد.");
    }

    const unique = [...new Set(body.materialIds)];
    const owned = await db.query<{ id: string }>(
      `SELECT id FROM materials WHERE id = ANY($1::uuid[]) AND user_id = $2 AND status = 'ready'`,
      [unique, user.id],
    );
    if (owned.rows.length !== unique.length) throw notFound("یکی از مواد درسی پیدا نشد یا آماده نیست.");

    const context = await loadMaterialContext(db, unique);
    if (!context) throw badRequest("ماده انتخابی متن استخراج‌شده ندارد.");

    const maxTokens = await readSettingValue(db, "exam_prep_max_tokens");
    let parsed: Awaited<ReturnType<typeof parseExamPlanJson>>;
    try {
      const generated = await generateJsonWithRetry({
        db,
        providers,
        env,
        userId: user.id,
        feature: "exam_plan",
        maxTokens,
        messages: buildExamPlanMessages({
          materialText: context,
          title: body.title,
          examDate: body.examDate,
        }),
        parse: parseExamPlanJson,
      });
      parsed = generated.value;
    } catch (error) {
      request.log.warn({ err: error }, "تولید برنامه امتحان ناموفق بود");
      throw problem({
        status: 422,
        title: "ساخت برنامه ناموفق",
        detail:
          "مدل از متن این فایل موضوع‌های معتبر نساخت؛ اگر متن فایل کوتاه یا ناخواناست فایل کامل‌تری انتخاب کنید، وگرنه دوباره تلاش کنید.",
      });
    }

    const prepResult = await db.query<ExamPrepRow>(
      `INSERT INTO exam_preps (user_id, title, subject_id, exam_date)
       VALUES ($1, $2, $3, $4::date) RETURNING *`,
      [user.id, body.title ?? "برنامه امتحان", body.subjectId ?? null, body.examDate],
    );
    const prep = prepResult.rows[0];
    if (!prep) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت برنامه ناموفق بود." });

    for (const materialId of unique) {
      await db.query(`INSERT INTO exam_materials (exam_prep_id, material_id) VALUES ($1, $2)`, [
        prep.id,
        materialId,
      ]);
    }

    const studyDates = distributeStudyDates(parsed.topics.length, body.examDate);
    const topicRows: ExamTopicRow[] = [];
    for (const [index, topic] of parsed.topics.entries()) {
      const inserted = await db.query<ExamTopicRow>(
        `INSERT INTO exam_topics (exam_prep_id, title, summary, weight, est_minutes, order_idx, study_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date) RETURNING *`,
        [
          prep.id,
          topic.title,
          topic.summary ?? null,
          topic.weight,
          topic.estMinutes,
          index,
          studyDates[index] ?? body.examDate,
        ],
      );
      const row = inserted.rows[0];
      if (row) topicRows.push(row);
    }

    return reply.code(201).send(await serializePrep(prep, topicRows));
  });

  app.get("/v1/exam-preps", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<ExamPrepRow>(
      `SELECT * FROM exam_preps WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC`,
      [user.id],
    );
    const items = [];
    for (const prep of result.rows) items.push(await serializePrep(prep));
    return reply.send(items);
  });

  app.get("/v1/exam-preps/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const prep = await loadOwnedPrep(id, user.id);
    return reply.send(await serializePrep(prep));
  });

  app.patch("/v1/exam-preps/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(PatchExamPrepSchema, request.body);
    const prep = await loadOwnedPrep(id, user.id);

    if (body.examDate !== undefined) assertUsableExamDate(body.examDate);

    await db.query(
      `UPDATE exam_preps SET title = COALESCE($2, title), exam_date = COALESCE($3::date, exam_date), updated_at = now()
       WHERE id = $1 AND user_id = $4`,
      [id, body.title ?? null, body.examDate ?? null, user.id],
    );

    if (body.examDate !== undefined) {
      const topics = await loadTopics(id);
      const studyDates = distributeStudyDates(topics.length, body.examDate);
      for (const [index, topic] of topics.entries()) {
        await db.query(`UPDATE exam_topics SET study_date = $2::date WHERE id = $1`, [
          topic.id,
          studyDates[index] ?? body.examDate,
        ]);
      }
    }

    const fresh = await loadOwnedPrep(id, user.id);
    return reply.send(await serializePrep(fresh));
  });

  app.delete("/v1/exam-preps/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await loadOwnedPrep(id, user.id);
    await db.query(`UPDATE exam_preps SET deleted_at = now(), updated_at = now() WHERE id = $1 AND user_id = $2`, [
      id,
      user.id,
    ]);
    return reply.code(204).send();
  });

  // سقف درخواست نمای عمومی اشتراک برای هر IP؛ توکن ۲۵۶بیتی حدس‌زدنی نیست ولی
  // شمارش بیهوده هم نباید بی‌سقف بماند (همان الگوی سقف مسیرهای پرهزینه در app.ts).
  const shareHits = new Map<string, number[]>();
  const assertShareViewAllowed = (ip: string): void => {
    const now = Date.now();
    const windowMs = 60_000;
    const hits = (shareHits.get(ip) ?? []).filter((stamp) => now - stamp < windowMs);
    hits.push(now);
    shareHits.set(ip, hits);
    if (hits.length > 60) {
      throw tooManyRequests("درخواست‌های مشاهده لینک اشتراک زیاد شده است؛ کمی صبر کنید و دوباره تلاش کنید.");
    }
  };

  app.post("/v1/exam-preps/:id/share", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await loadOwnedPrep(id, user.id);
    if (!(await readSettingValue(db, "exam_prep_sharing_enabled"))) {
      throw problem({
        status: 503,
        title: "اشتراک‌گذاری برنامه",
        detail: "ساخت لینک اشتراک در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    const token = generateShareToken();
    await db.query(`UPDATE exam_preps SET share_token = $2, updated_at = now() WHERE id = $1 AND user_id = $3`, [
      id,
      hashShareToken(token),
      user.id,
    ]);
    return reply.code(201).send({
      shareToken: token,
      sharePath: `/shared/exam-prep/${token}`,
      shared: true,
    });
  });

  app.delete("/v1/exam-preps/:id/share", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await loadOwnedPrep(id, user.id);
    await db.query(`UPDATE exam_preps SET share_token = NULL, updated_at = now() WHERE id = $1 AND user_id = $2`, [
      id,
      user.id,
    ]);
    return reply.code(204).send();
  });

  app.get("/v1/exam-preps/shared/:token", async (request, reply) => {
    assertShareViewAllowed(request.ip);
    const { token } = parseInput(ShareTokenParamsSchema, request.params);
    if (!SHARE_TOKEN_RE.test(token)) throw notFound("لینک اشتراک معتبر نیست.");
    if (!(await readSettingValue(db, "exam_prep_sharing_enabled"))) {
      throw problem({
        status: 503,
        title: "اشتراک‌گذاری برنامه",
        detail: "نمایش برنامه اشتراکی در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    const result = await db.query<ExamPrepRow>(
      `SELECT * FROM exam_preps WHERE share_token = $1 AND deleted_at IS NULL`,
      [hashShareToken(token)],
    );
    const prep = result.rows[0];
    if (!prep) throw notFound("لینک اشتراک معتبر نیست.");
    const serialized = await serializePrep(prep);
    const { materialIds: _materialIds, ...sharedView } = serialized;
    return reply.send({ ...sharedView, isShared: true, shared: true });
  });

  app.post("/v1/exam-preps/:id/topics", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(CreateTopicSchema, request.body);
    const prep = await loadOwnedPrep(id, user.id);
    if (body.studyDate && !isValidDateString(body.studyDate)) {
      throw badRequest("تاریخ مطالعه معتبر نیست.");
    }
    const existing = await loadTopics(id);
    const orderIdx = existing.reduce((max, topic) => Math.max(max, topic.order_idx), -1) + 1;
    const inserted = await db.query<ExamTopicRow>(
      `INSERT INTO exam_topics (exam_prep_id, title, summary, weight, est_minutes, order_idx, mastery, study_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date) RETURNING *`,
      [
        id,
        body.title,
        body.summary ?? null,
        body.weight ?? 3,
        body.estMinutes ?? 30,
        orderIdx,
        body.mastery ?? "new",
        body.studyDate ?? null,
      ],
    );
    const row = inserted.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت موضوع ناموفق بود." });
    return reply.code(201).send({ ...toTopic(row), prepId: prep.id });
  });

  app.post("/v1/exam-preps/:id/topics/reorder", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(ReorderTopicsSchema, request.body);
    await loadOwnedPrep(id, user.id);
    const topics = await loadTopics(id);
    const currentIds = new Set(topics.map((topic) => topic.id));
    const requested = [...new Set(body.topicIds)];
    if (requested.length !== body.topicIds.length || requested.length !== currentIds.size || requested.some((topicId) => !currentIds.has(topicId))) {
      throw badRequest("فهرست موضوع‌ها با موضوع‌های این برنامه یکی نیست.");
    }
    for (const [index, topicId] of requested.entries()) {
      await db.query(`UPDATE exam_topics SET order_idx = $2 WHERE id = $1 AND exam_prep_id = $3`, [
        topicId,
        index,
        id,
      ]);
    }
    return reply.send({ topics: (await loadTopics(id)).map(toTopic) });
  });

  app.patch("/v1/exam-preps/:id/topics/:topicId", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id, topicId } = parseInput(TopicParamsSchema, request.params);
    const body = parseInput(PatchTopicSchema, request.body);
    await loadOwnedPrep(id, user.id);
    if (body.studyDate && !isValidDateString(body.studyDate)) {
      throw badRequest("تاریخ مطالعه معتبر نیست.");
    }
    const result = await db.query<ExamTopicRow>(
      `UPDATE exam_topics SET
         title = COALESCE($2, title),
         summary = CASE WHEN $3::boolean THEN $4 ELSE summary END,
         weight = COALESCE($5, weight),
         est_minutes = COALESCE($6, est_minutes),
         study_date = CASE WHEN $7::boolean THEN $8::date ELSE study_date END,
         mastery = COALESCE($9, mastery)
       WHERE id = $1 AND exam_prep_id = $10
       RETURNING *`,
      [
        topicId,
        body.title ?? null,
        body.summary !== undefined,
        body.summary ?? null,
        body.weight ?? null,
        body.estMinutes ?? null,
        body.studyDate !== undefined,
        body.studyDate ?? null,
        body.mastery ?? null,
        id,
      ],
    );
    const row = result.rows[0];
    if (!row) throw notFound("موضوع پیدا نشد.");
    return reply.send(toTopic(row));
  });

  app.delete("/v1/exam-preps/:id/topics/:topicId", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id, topicId } = parseInput(TopicParamsSchema, request.params);
    await loadOwnedPrep(id, user.id);
    const result = await db.query(`DELETE FROM exam_topics WHERE id = $1 AND exam_prep_id = $2`, [topicId, id]);
    if ((result.rowCount ?? 0) === 0) throw notFound("موضوع پیدا نشد.");
    return reply.code(204).send();
  });
}
