import { buildConceptMapMessages, parseConceptMapJson } from "@dana/ai";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { generateJsonWithRetry } from "../lib/aiJson.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { badRequest, notFound, problem } from "../lib/problem.js";
import { toIso } from "../lib/serialize.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";
import { todayTehran } from "./examPrep.js";

/**
 * حلقهٔ یادگیری نسل بعدی ۳:
 * - DANA-LOOP-34: برنامهٔ مرور روزانهٔ یکپارچه (فلش‌کارت سررسید، اشتباه باز،
 *   موضوع‌های ضعیف تشخیصی و تمرین نوشتار) با ترتیب اولویت: مرور سررسید، سپس
 *   خطاهای اخیر، سپس موضوع‌های ضعیف و در آخر تمرین تازه.
 * - DANA-MAP-37: نقشهٔ پیش‌نیاز مفاهیم بین موضوع‌های یک برنامهٔ امتحان.
 * - DANA-REMIND-41: تنظیمات یادآوری ملایم درون‌برنامه‌ای؛ ارسال واقعی در کارگر
 *   (`lib/reminders.ts`) و فقط برای کاربرانی که خودشان روشن کرده‌اند.
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");

const ConceptMapBodySchema = z.object({ examPrepId: Uuid }).strict();

const ConceptMapQuerySchema = z.object({ examPrepId: Uuid });

const ReminderSettingsSchema = z
  .object({
    enabled: z.boolean(),
    maxPerWeek: z.number().int().min(1, "سقف هفتگی دست‌کم ۱ است").max(7, "سقف هفتگی حداکثر ۷ است").optional(),
    quietStart: z.number().int().min(0).max(23).optional(),
    quietEnd: z.number().int().min(0).max(23).optional(),
  })
  .strict();

interface ReminderRow {
  enabled: boolean;
  max_per_week: number;
  quiet_start: number;
  quiet_end: number;
  last_sent_at: string | Date | null;
}

interface DiagnosticRow {
  id: string;
  weak_topics: Array<{ title?: string }>;
}

function normalizeTitle(title: string): string {
  return title.trim().replace(/[\s\u200c]+/g, "").toLocaleLowerCase("fa");
}

function weakTitlesOf(row: DiagnosticRow | undefined): string[] {
  if (!row || !Array.isArray(row.weak_topics)) return [];
  return row.weak_topics
    .map((item) => String(item.title ?? "").trim())
    .filter((title) => title.length > 0)
    .slice(0, 20);
}

function serializeReminder(row: ReminderRow | undefined) {
  return {
    enabled: Boolean(row?.enabled ?? false),
    maxPerWeek: Number(row?.max_per_week ?? 3),
    quietStart: Number(row?.quiet_start ?? 22),
    quietEnd: Number(row?.quiet_end ?? 7),
    lastSentAt: toIso(row?.last_sent_at ?? null),
  };
}

export async function registerStudyLoopRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, providers } = deps;

  const loadLatestDiagnostic = async (userId: string): Promise<DiagnosticRow | undefined> => {
    const result = await db.query<DiagnosticRow>(
      `SELECT id, weak_topics FROM diagnostic_assessments
        WHERE user_id = $1 AND status = 'completed'
        ORDER BY completed_at DESC NULLS LAST, created_at DESC LIMIT 1`,
      [userId],
    );
    return result.rows[0];
  };

  app.get("/v1/daily-review", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    if (!(await readSettingValue(db, "daily_review_enabled"))) {
      throw problem({
        status: 503,
        title: "برنامهٔ مرور روزانه",
        detail: "برنامهٔ مرور روزانه در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }

    const dueResult = await db.query<{ count: number | string }>(
      `SELECT count(*)::int AS count FROM flashcards WHERE user_id = $1 AND due_at <= now()`,
      [user.id],
    );
    const dueSample = await db.query<{ front: string }>(
      `SELECT front FROM flashcards WHERE user_id = $1 AND due_at <= now() ORDER BY due_at ASC LIMIT 3`,
      [user.id],
    );
    const openResult = await db.query<{ count: number | string }>(
      `SELECT count(*)::int AS count FROM mistake_entries WHERE user_id = $1 AND resolved_at IS NULL`,
      [user.id],
    );
    const openSample = await db.query<{ prompt: string }>(
      `SELECT prompt FROM mistake_entries WHERE user_id = $1 AND resolved_at IS NULL
        ORDER BY last_wrong_at DESC LIMIT 3`,
      [user.id],
    );
    const diagnostic = await loadLatestDiagnostic(user.id);

    const dueCards = Number(dueResult.rows[0]?.count ?? 0);
    const openMistakes = Number(openResult.rows[0]?.count ?? 0);
    const items: Array<{
      kind: "flashcards" | "mistakes" | "weak_topic" | "writing";
      count: number;
      href: string;
      title?: string;
      sample: string[];
    }> = [];

    if (dueCards > 0) {
      items.push({
        kind: "flashcards",
        count: dueCards,
        href: "/a/flashcards",
        sample: dueSample.rows.map((row) => row.front.slice(0, 120)),
      });
    }
    if (openMistakes > 0) {
      items.push({
        kind: "mistakes",
        count: openMistakes,
        href: "/a/mistakes",
        sample: openSample.rows.map((row) => row.prompt.slice(0, 120)),
      });
    }
    for (const title of weakTitlesOf(diagnostic)) {
      items.push({ kind: "weak_topic", count: 1, href: "/a/diagnostic", title, sample: [] });
    }
    items.push({ kind: "writing", count: 0, href: "/a/writing", sample: [] });

    return reply.send({ date: todayTehran(), items });
  });

  // DANA-OFFLINE-PACK: بستهٔ آفلاین کم‌حجم از موضوع‌های ضعیف، فلش‌کارت‌ها،
  // اشتباه‌های باز و درس‌های ضعیف مدرسه؛ طول هر بخش سقف دارد تا حجم بسته کوچک بماند.
  app.get("/v1/offline-pack", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    if (!(await readSettingValue(db, "offline_pack_enabled"))) {
      throw problem({
        status: 503,
        title: "بستهٔ آفلاین",
        detail: "بستهٔ آفلاین در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    const diagnostic = await loadLatestDiagnostic(user.id);
    const weakTopics = weakTitlesOf(diagnostic).map((title) => ({ title }));
    const cards = await db.query<{ front: string; back: string }>(
      `SELECT front, back FROM flashcards WHERE user_id = $1 ORDER BY due_at ASC LIMIT 200`,
      [user.id],
    );
    const mistakes = await db.query<{ prompt: string; explanation: string | null }>(
      `SELECT prompt, explanation FROM mistake_entries WHERE user_id = $1 AND resolved_at IS NULL
        ORDER BY last_wrong_at DESC LIMIT 50`,
      [user.id],
    );
    const lessons = await db.query<{ title: string; content: string }>(
      `SELECT l.title, l.content FROM school_mastery m
         JOIN school_book_lessons l ON l.id = m.scope_id AND m.scope_type = 'lesson'
        WHERE m.user_id = $1 AND m.status = 'weak'
        ORDER BY m.mastery_estimate ASC LIMIT 10`,
      [user.id],
    );
    const pack = {
      generatedAt: new Date().toISOString(),
      weakTopics,
      flashcards: cards.rows.map((row) => ({
        front: row.front.slice(0, 2000),
        back: row.back.slice(0, 4000),
      })),
      mistakes: mistakes.rows.map((row) => ({
        prompt: row.prompt.slice(0, 2000),
        explanation: row.explanation ? row.explanation.slice(0, 2000) : null,
      })),
      lessons: lessons.rows.map((row) => ({
        title: row.title.slice(0, 200),
        content: row.content.slice(0, 8000),
      })),
    };
    const sizeBytes = Buffer.byteLength(JSON.stringify(pack), "utf8");
    if (sizeBytes > 5 * 1024 * 1024) {
      throw problem({
        status: 413,
        title: "بستهٔ آفلاین",
        detail: "حجم بستهٔ آفلاین از سقف ۵ مگابایت بیشتر شد؛ اول چند کارت یا اشتباه را ببند و دوباره تلاش کن.",
      });
    }
    return reply.send({ ...pack, sizeBytes });
  });

  app.post("/v1/concept-map", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(ConceptMapBodySchema, request.body);
    if (!(await readSettingValue(db, "concept_map_enabled"))) {
      throw problem({
        status: 503,
        title: "نقشهٔ مفاهیم",
        detail: "نقشهٔ پیش‌نیاز مفاهیم در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    const prepResult = await db.query<{ id: string }>(
      `SELECT id FROM exam_preps WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [body.examPrepId, user.id],
    );
    if (!prepResult.rows[0]) throw notFound("برنامه امتحان پیدا نشد.");
    const topicResult = await db.query<{ title: string; summary: string | null }>(
      `SELECT title, summary FROM exam_topics WHERE exam_prep_id = $1 ORDER BY order_idx ASC LIMIT 40`,
      [body.examPrepId],
    );
    const topics = topicResult.rows.filter((topic) => topic.title.trim().length > 0);
    if (topics.length < 2) {
      throw badRequest("برای ساخت نقشهٔ مفاهیم، برنامه باید دست‌کم دو موضوع داشته باشد.");
    }
    const diagnostic = await loadLatestDiagnostic(user.id);
    const weakTitles = weakTitlesOf(diagnostic);

    const maxTokens = await readSettingValue(db, "concept_map_max_tokens");
    let parsed: ReturnType<typeof parseConceptMapJson>;
    try {
      const generated = await generateJsonWithRetry({
        db,
        providers,
        env,
        userId: user.id,
        feature: "concept_map",
        maxTokens,
        temperature: 0.2,
        messages: buildConceptMapMessages({ topics, weakTopics: weakTitles }),
        parse: parseConceptMapJson,
      });
      parsed = generated.value;
    } catch (error) {
      request.log.warn({ err: error }, "ساخت نقشهٔ مفاهیم ناموفق بود");
      throw problem({
        status: 422,
        title: "ساخت نقشهٔ مفاهیم ناموفق",
        detail: "ساخت نقشهٔ پیش‌نیازها انجام نشد؛ کمی بعد دوباره تلاش کنید.",
      });
    }

    const byKey = new Map(topics.map((topic) => [normalizeTitle(topic.title), topic.title]));
    // مدل گاهی عنوان را به شکل «عنوان — خلاصه» یا با فاصلهٔ اضافه برمی‌گرداند؛
    // اول تطابق دقیق و بعد تطابق پیشوندی/شامل‌بودن با عنوان‌های همان برنامه.
    const resolveTitle = (raw: string): string | undefined => {
      const key = normalizeTitle(raw);
      if (key.length === 0) return undefined;
      const exact = byKey.get(key);
      if (exact) return exact;
      for (const [titleKey, title] of byKey) {
        if (key.includes(titleKey) || titleKey.includes(key)) return title;
      }
      return undefined;
    };
    const seen = new Set<string>();
    const links: Array<{ topic: string; prerequisite: string }> = [];
    for (const link of parsed.links) {
      const topic = resolveTitle(link.topic);
      const prerequisite = resolveTitle(link.prerequisite);
      if (!topic || !prerequisite || topic === prerequisite) continue;
      const key = `${topic}→${prerequisite}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ topic, prerequisite });
      if (links.length >= 15) break;
    }

    await db.query(`DELETE FROM concept_links WHERE user_id = $1 AND exam_prep_id = $2`, [
      user.id,
      body.examPrepId,
    ]);
    for (const link of links) {
      await db.query(
        `INSERT INTO concept_links (user_id, exam_prep_id, topic_title, prerequisite_title)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [user.id, body.examPrepId, link.topic, link.prerequisite],
      );
    }
    await writeAudit(db, {
      actorId: user.id,
      action: "study.concept_map.generate",
      entity: "exam_prep",
      entityId: body.examPrepId,
      diff: { linkCount: links.length },
      ip: request.ip,
    });
    const weakKeys = new Set(weakTitles.map(normalizeTitle));
    return reply.code(201).send({
      examPrepId: body.examPrepId,
      weakTopics: weakTitles,
      links: links.map((link) => ({
        ...link,
        isWeak: weakKeys.has(normalizeTitle(link.topic)) || weakKeys.has(normalizeTitle(link.prerequisite)),
      })),
    });
  });

  app.get("/v1/concept-map", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(ConceptMapQuerySchema, request.query);
    const stored = await db.query<{ topic_title: string; prerequisite_title: string }>(
      `SELECT topic_title, prerequisite_title FROM concept_links
        WHERE user_id = $1 AND exam_prep_id = $2
        ORDER BY created_at ASC, topic_title ASC`,
      [user.id, query.examPrepId],
    );
    const diagnostic = await loadLatestDiagnostic(user.id);
    const weakTitles = weakTitlesOf(diagnostic);
    const weakKeys = new Set(weakTitles.map(normalizeTitle));
    return reply.send({
      examPrepId: query.examPrepId,
      weakTopics: weakTitles,
      links: stored.rows.map((row) => ({
        topic: row.topic_title,
        prerequisite: row.prerequisite_title,
        isWeak:
          weakKeys.has(normalizeTitle(row.topic_title)) || weakKeys.has(normalizeTitle(row.prerequisite_title)),
      })),
    });
  });

  app.get("/v1/reminders", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<ReminderRow>(
      `SELECT enabled, max_per_week, quiet_start, quiet_end, last_sent_at
         FROM reminder_preferences WHERE user_id = $1`,
      [user.id],
    );
    return reply.send({
      ...serializeReminder(result.rows[0]),
      available: await readSettingValue(db, "study_reminders_enabled"),
    });
  });

  app.put("/v1/reminders", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(ReminderSettingsSchema, request.body);
    if (!(await readSettingValue(db, "study_reminders_enabled"))) {
      throw problem({
        status: 503,
        title: "یادآوری مطالعه",
        detail: "یادآوری مطالعه در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    const existing = await db.query<ReminderRow>(
      `SELECT enabled, max_per_week, quiet_start, quiet_end, last_sent_at
         FROM reminder_preferences WHERE user_id = $1`,
      [user.id],
    );
    const current = serializeReminder(existing.rows[0]);
    const saved = await db.query<ReminderRow>(
      `INSERT INTO reminder_preferences (user_id, enabled, max_per_week, quiet_start, quiet_end)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) DO UPDATE
         SET enabled = EXCLUDED.enabled,
             max_per_week = EXCLUDED.max_per_week,
             quiet_start = EXCLUDED.quiet_start,
             quiet_end = EXCLUDED.quiet_end,
             updated_at = now()
       RETURNING enabled, max_per_week, quiet_start, quiet_end, last_sent_at`,
      [
        user.id,
        body.enabled,
        body.maxPerWeek ?? current.maxPerWeek,
        body.quietStart ?? current.quietStart,
        body.quietEnd ?? current.quietEnd,
      ],
    );
    return reply.send({ ...serializeReminder(saved.rows[0]), available: true });
  });
}
