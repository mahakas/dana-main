import {
  buildTutorMessages,
  IDENTITY_REPLY_EN,
  IDENTITY_REPLY_FA,
  INJECTION_REPLY_EN,
  INJECTION_REPLY_FA,
  isIdentityOrPromptProbe,
  guardUserInput,
  NOT_FOUND_REPLY_EN,
  NOT_FOUND_REPLY_FA,
  OutputStreamGuard,
  redactSensitiveText,
  type ChatMessage,
  type ChatUsage,
} from "@dana/ai";
import { PaginationSchema } from "@dana/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { audioExtensionFromMagic, MediaProcessingError } from "../lib/audio.js";
import { decodeCursor, encodeCursor } from "../lib/pagination.js";
import {
  badRequest,
  forbidden,
  localizeProblemMessage,
  notFound,
  problem,
  ProblemError,
  resolveProblemLocale,
  tooManyRequests,
} from "../lib/problem.js";
import { aiForbiddenTerms, PUBLIC_MODEL_ALIAS } from "../lib/providers.js";
import { embedQuestion, toVectorLiteral } from "../lib/embeddings.js";
import { readSettingValue } from "../lib/settings.js";
import { rankRelevantChunks, tokenize } from "../lib/rag.js";
import {
  BLOCKED_TOPIC_REPLY_EN,
  BLOCKED_TOPIC_REPLY_FA,
  CRISIS_REPLY_EN,
  CRISIS_REPLY_FA,
  screenChatSafety,
} from "../lib/safety.js";
import { rewriteQuestionForSearch } from "../lib/queryRewrite.js";
import { rerankRankedChunks } from "../lib/rerank.js";
import {
  getChatQuota,
  recordAiUsage,
  releaseQuotaReservation,
  reserveQuota,
  secondsUntilTehranMidnight,
  type QuotaReservation,
} from "../lib/usage.js";
import {
  isGenerationStopRequested,
  registerActiveGeneration,
  requestGenerationStop,
  unregisterActiveGeneration,
} from "../lib/generation-control.js";
import type { MessageRow, ThreadRow } from "../lib/serialize.js";
import { isPartialMessage, parseChatAttachmentMaterials, toChatMessage, toThread } from "../lib/serialize.js";
import { parseInput } from "../lib/validate.js";

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه گفتگو معتبر نیست") });
const MessageIdParamsSchema = z.object({ id: z.string().uuid("شناسه پیام معتبر نیست") });
const FeedbackIdParamsSchema = z.object({ id: z.string().uuid("شناسه بازخورد معتبر نیست") });

const FeedbackSchema = z
  .object({
    rating: z.union([z.literal(1), z.literal(-1)]),
    comment: z.string().trim().max(500, "توضیح حداکثر ۵۰۰ نویسه است").optional(),
  })
  .strict();

const AdminFeedbackQuerySchema = z
  .object({
    status: z.enum(["new", "reviewed", "dismissed"]).optional(),
    rating: z.enum(["up", "down"]).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
    offset: z.coerce.number().int().min(0).max(100000).optional(),
  })
  .strict();

const AdminFeedbackUpdateSchema = z
  .object({ status: z.enum(["reviewed", "dismissed"]) })
  .strict();

interface AdminFeedbackRow {
  id: string;
  message_id: string;
  rating: number;
  comment: string | null;
  status: string;
  created_at: string | Date;
  updated_at: string | Date;
  reviewed_at: string | Date | null;
  message_content: string;
  thread_title: string | null;
  user_name: string | null;
  user_phone: string | null;
  reviewed_by_name: string | null;
}

const CreateThreadSchema = z.object({
  title: z.string().trim().max(120, "عنوان حداکثر ۱۲۰ نویسه است").optional(),
  materialIds: z.array(z.string().uuid()).max(20).optional(),
});

const SendMessageSchema = z.object({
  content: z.string().min(1, "پیام خالی است").max(4000, "پیام بیش از ۴۰۰۰ نویسه است"),
  mode: z.enum(["step", "socratic"]).default("step"),
  // پیوست مستقیم عکس/PDF در چت (فاز ۶): فایل اول به‌عنوان ماده آپلود و آماده
  // می‌شود، بعد شناسه‌اش با پیام می‌آید و گفتگو از همان پیام به آن ماده‌ها بسته می‌شود.
  materialIds: z.array(z.string().uuid("شناسه ماده معتبر نیست")).max(20).optional(),
});

const ThreadListQuerySchema = PaginationSchema.extend({
  q: z.string().trim().max(120, "عبارت جستجو حداکثر ۱۲۰ نویسه است").optional(),
});

const PatchThreadSchema = z
  .object({
    title: z.string().trim().min(1, "عنوان خالی است").max(120, "عنوان حداکثر ۱۲۰ نویسه است").optional(),
    pinned: z.boolean().optional(),
  })
  .refine((value) => value.title !== undefined || value.pinned !== undefined, {
    message: "عنوان یا وضعیت پین را ارسال کنید.",
  });

interface HistoryRow {
  role: string;
  content: string;
  attachments?: unknown;
}

interface MaterialChunkRow {
  id: string;
  material_id: string;
  page: number | null;
  idx: number;
  content: string;
  title: string;
  /** فقط در مسیر جستجوی معنایی: شباهت کسینوسی پرسش با این تکه. */
  cosine?: number | null;
  /** فقط در مسیر جستجوی متن کامل: امتیاز ts_rank دیتابیس. */
  textRank?: number | null;
}

interface VectorChunkRow extends MaterialChunkRow {
  similarity: number | null;
}

async function loadOwnedThread(deps: RouteDeps, threadId: string, userId: string): Promise<ThreadRow> {
  const result = await deps.db.query<ThreadRow>(
    `SELECT * FROM chat_threads WHERE id = $1 AND deleted_at IS NULL AND context = 'general'`,
    [threadId],
  );
  const thread = result.rows[0];
  if (!thread || thread.user_id !== userId) throw notFound("گفتگو پیدا نشد.");
  return thread;
}

/** کرسر فهرست گفتگوها؛ ترتیب فهرست پین‌شده‌ها اول است، پس کرسر زمان پین را هم نگه می‌دارد. */
interface ThreadCursor {
  pinnedAt: string | null;
  createdAt: string;
  id: string;
}

const ThreadCursorSchema = z.object({
  p: z.string().min(1).nullable(),
  t: z.string().min(1),
  id: z.string().min(1),
});

function toIsoString(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function encodeThreadCursor(row: ThreadRow): string {
  const payload = {
    p: toIsoString(row.pinned_at),
    t: toIsoString(row.created_at) ?? new Date(0).toISOString(),
    id: row.id,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeThreadCursor(raw?: string): ThreadCursor | null {
  if (!raw) return null;
  try {
    const parsed = ThreadCursorSchema.parse(
      JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown,
    );
    return { pinnedAt: parsed.p, createdAt: parsed.t, id: parsed.id };
  } catch {
    throw new ProblemError({
      status: 422,
      title: "درخواست نامعتبر",
      detail: "مقدار cursor معتبر نیست.",
    });
  }
}

function writeEvent(raw: FastifyReply["raw"], event: string, data: unknown): void {
  if (raw.writableEnded || raw.destroyed) return;
  try {
    raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // کلاینت اتصال را بسته است؛ تولید ادامه می‌یابد تا پیام کامل ذخیره شود.
  }
}

export async function registerChatRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, providers, mailer } = deps;

  app.post("/v1/chat/threads", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(CreateThreadSchema, request.body ?? {});

    const uniqueMaterialIds =
      body.materialIds && body.materialIds.length > 0 ? [...new Set(body.materialIds)] : [];
    let ownedMaterials: Array<{ id: string; title: string }> = [];
    if (uniqueMaterialIds.length > 0) {
      const owned = await db.query<{ id: string; title: string }>(
        `SELECT id, title FROM materials WHERE id = ANY($1::uuid[]) AND user_id = $2`,
        [uniqueMaterialIds, user.id],
      );
      if (owned.rows.length !== uniqueMaterialIds.length) throw notFound("یکی از مواد درسی پیدا نشد.");
      ownedMaterials = owned.rows;
    }

    const locale = resolveProblemLocale(request.headers["accept-language"]);
    const result = await db.query<ThreadRow>(
      `INSERT INTO chat_threads (user_id, title, context) VALUES ($1, $2, 'general') RETURNING *`,
      [user.id, body.title && body.title.length > 0 ? body.title : locale === "en" ? "New conversation" : "گفتگوی جدید"],
    );
    const thread = result.rows[0];
    if (!thread) throw notFound("ساخت گفتگو ناموفق بود.");

    if (uniqueMaterialIds.length > 0) {
      await db.query(
        `INSERT INTO chat_messages (thread_id, role, content, attachments)
         VALUES ($1, 'system', '', $2::jsonb)`,
        [thread.id, JSON.stringify({ materialIds: uniqueMaterialIds, materials: ownedMaterials })],
      );
    }

    return reply.code(201).send(toThread(thread));
  });

  app.get("/v1/chat/threads", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(ThreadListQuerySchema, request.query);
    const cursor = decodeThreadCursor(query.cursor);
    const search = query.q && query.q.length > 0 ? query.q : null;
    // پین‌شده‌ها اول (تازه‌پین‌شده‌تر بالا)، بعد بقیه با ترتیب قبلی؛ کرسر هر دو بخش را پوشش می‌دهد.
    const result = await db.query<ThreadRow>(
      `SELECT t.*,
         (SELECT max(m.created_at) FROM chat_messages m WHERE m.thread_id = t.id) AS last_message_at
       FROM chat_threads t
       WHERE t.user_id = $1 AND t.deleted_at IS NULL AND t.context = 'general'
         AND ($3::text IS NULL OR position(lower($3) in lower(t.title)) > 0)
         AND (
           $4::boolean IS NULL
           OR ($4 AND t.pinned_at IS NOT NULL
               AND (t.pinned_at, t.created_at, t.id) < ($5::timestamptz, $6::timestamptz, $7::uuid))
           OR ($4 AND t.pinned_at IS NULL)
           OR (NOT $4 AND t.pinned_at IS NULL
               AND (t.created_at, t.id) < ($6::timestamptz, $7::uuid))
         )
       ORDER BY t.pinned_at DESC NULLS LAST, t.created_at DESC, t.id DESC
       LIMIT $2`,
      [
        user.id,
        query.limit,
        search,
        cursor ? cursor.pinnedAt !== null : null,
        cursor?.pinnedAt ?? null,
        cursor?.createdAt ?? null,
        cursor?.id ?? null,
      ],
    );
    const last = result.rows[result.rows.length - 1];
    return reply.send({
      items: result.rows.map(toThread),
      nextCursor: result.rows.length === query.limit && last ? encodeThreadCursor(last) : null,
    });
  });

  app.get("/v1/chat/threads/:id/messages", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await loadOwnedThread(deps, id, user.id);
    const query = parseInput(PaginationSchema, request.query);
    const cursor = decodeCursor(query.cursor);
    // بازخورد خود کاربر به هر پیام همراه فهرست می‌آید تا دکمه‌ها وضعیت درست را نشان دهند.
    const result = await db.query<MessageRow>(
      `SELECT m.id, m.thread_id, m.role, m.content, m.attachments, m.created_at,
              f.rating AS feedback_rating, f.comment AS feedback_comment
         FROM chat_messages m
         LEFT JOIN chat_message_feedback f ON f.message_id = m.id AND f.user_id = $5
        WHERE m.thread_id = $1 AND m.role <> 'system'
          AND ($2::timestamptz IS NULL OR (m.created_at, m.id) > ($2::timestamptz, $3::uuid))
        ORDER BY m.created_at ASC, m.id ASC
        LIMIT $4`,
      [id, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit, user.id],
    );
    const last = result.rows[result.rows.length - 1];
    return reply.send({
      items: result.rows.map(toChatMessage),
      nextCursor: result.rows.length === query.limit && last ? encodeCursor(last.created_at, last.id) : null,
    });
  });

  app.patch("/v1/chat/threads/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(PatchThreadSchema, request.body);
    await loadOwnedThread(deps, id, user.id);

    if (body.pinned !== undefined && !(await readSettingValue(db, "chat_pinning_enabled"))) {
      throw forbidden("پین‌کردن گفتگو در حال حاضر توسط مدیریت غیرفعال است.");
    }

    const [updateSql, params]: [string, unknown[]] =
      body.title !== undefined && body.pinned !== undefined
        ? [
            `UPDATE chat_threads SET title = $2, pinned_at = CASE WHEN $3 THEN now() ELSE NULL END, updated_at = now()
             WHERE id = $1 AND user_id = $4 AND deleted_at IS NULL RETURNING *`,
            [id, body.title, body.pinned, user.id],
          ]
        : body.pinned !== undefined
          ? [
              `UPDATE chat_threads SET pinned_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now()
               WHERE id = $1 AND user_id = $3 AND deleted_at IS NULL RETURNING *`,
              [id, body.pinned, user.id],
            ]
          : [
              `UPDATE chat_threads SET title = $2, updated_at = now()
               WHERE id = $1 AND user_id = $3 AND deleted_at IS NULL RETURNING *`,
              [id, body.title, user.id],
            ];
    const result = await db.query<ThreadRow>(updateSql, params);
    const thread = result.rows[0];
    if (!thread) throw notFound("گفتگو پیدا نشد.");
    return reply.send(toThread(thread));
  });

  // حذف نرم: ردیف و پیام‌ها می‌مانند (حذف حساب سخت پاک می‌کند) ولی گفتگو از فهرست و دسترسی کاربر خارج می‌شود.
  app.delete("/v1/chat/threads/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await loadOwnedThread(deps, id, user.id);
    requestGenerationStop(`${user.id}:${id}`);
    const result = await db.query<{ id: string }>(
      `UPDATE chat_threads SET deleted_at = now(), updated_at = now()
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id`,
      [id, user.id],
    );
    if (!result.rows[0]) throw notFound("گفتگو پیدا نشد.");
    return reply.code(204).send();
  });

  app.post("/v1/chat/threads/:id/messages", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(SendMessageSchema, request.body);
    const thread = await loadOwnedThread(deps, id, user.id);

    // تاریخچه پیش از درج پیام جاری خوانده می‌شود.
    const historyResult = await db.query<HistoryRow>(
      `SELECT role, content, attachments FROM chat_messages
       WHERE thread_id = $1 AND role IN ('user', 'assistant')
       ORDER BY created_at DESC LIMIT 20`,
      [id],
    );
    const history: ChatMessage[] = historyResult.rows
      // پاسخ ناتمام به‌عنوان گفته کامل دستیار به مدل خورانده نمی‌شود.
      .filter((row) => !isPartialMessage(row.attachments))
      .slice()
      .reverse()
      .map((row) => ({
        role: row.role === "assistant" ? "assistant" : "user",
        // تاریخچه فقط برای ارسال به مدل خارجی است؛ اطلاعات حساس پیش از ارسال حذف می‌شود.
        content: redactSensitiveText(row.content),
      }));

    // دروازه ورودی: حذف اطلاعات حساس و تشخیص تزریق پرامپت پیش از هر فراخوانی مدل.
    const guarded = guardUserInput(body.content);
    // ایمنی کودک: پیام بحرانی پاسخ ثابت همدلانه می‌گیرد و والد لینک‌شده خبردار می‌شود؛
    // موضوع مسدودشده توسط والد هم به مدل نمی‌رسد.
    const safety = await screenChatSafety(db, mailer, { id: user.id }, body.content, {
      alertsEnabled: await readSettingValue(db, "parent_safety_alerts_enabled"),
      dashboardUrl: `${env.WEB_ORIGIN.split(",")[0]?.trim() ?? ""}/a/parent`,
    });
    const identityProbe = isIdentityOrPromptProbe(body.content);
    const locale = resolveProblemLocale(request.headers["accept-language"]);
    const identityReply = locale === "en" ? IDENTITY_REPLY_EN : IDENTITY_REPLY_FA;
    const injectionBlocked =
      !identityProbe &&
      guarded.injection &&
      (await readSettingValue(db, "ai_prompt_injection_block_enabled"));
    const injectionReply = locale === "en" ? INJECTION_REPLY_EN : INJECTION_REPLY_FA;
    const lang = request.headers["accept-language"];

    // سقف روزانه پلن پیش از بازیابی و ذخیره پیام چک می‌شود تا پیام بلا‌جواب در
    // تاریخچه نماند و کار پرشده هزینه تولید نسازد. پرسش هویت پاسخ ثابت سروری
    // است و هزینه مدل ندارد، پس از سقف مستثناست؛ پاسخ «پیدا نشد» هم مدل
    // فراخوانی نمی‌کند ولی مثل پیام عادی تابع همین سقف است.
    // رزرو اتمیک پیش از هر کار سنگین گرفته می‌شود؛ اگر پاسخ ثابت/غیرفعال یا
    // تولید بی‌نتیجه باشد در پایان آزاد می‌شود تا سهمیه نسوزد.
    let quota: { limit: number; usedToday: number };
    let quotaReservation: QuotaReservation | null = null;
    // پاسخ ایمنی بحران هم ثابت و بدون مدل است و نباید به سقف روزانه بخورد.
    if (identityProbe || safety.crisis) {
      quota = await getChatQuota(db, user.id);
    } else {
      const reserved = await reserveQuota(db, user.id, "chat");
      if (!reserved.ok) {
        reply.header("Retry-After", String(await secondsUntilTehranMidnight(db)));
        throw tooManyRequests("سقف پیام چت امروز شما پر شده است؛ فردا دوباره تلاش کنید.");
      }
      quotaReservation = reserved.reservation;
      quota = { limit: reserved.reservation.limit, usedToday: reserved.reservation.used };
    }

    const attachedIds = [...new Set(body.materialIds ?? [])];
    let attachedMaterials: { id: string; title: string }[] = [];
    if (attachedIds.length > 0) {
      const owned = await db.query<{ id: string; title: string }>(
        `SELECT id, title FROM materials WHERE id = ANY($1::uuid[]) AND user_id = $2`,
        [attachedIds, user.id],
      );
      if (owned.rows.length !== attachedIds.length) throw notFound("یکی از مواد درسی پیدا نشد.");
      attachedMaterials = owned.rows;
    }

    if (attachedMaterials.length > 0) {
      await db.query(
        `INSERT INTO chat_messages (thread_id, role, content, attachments) VALUES ($1, 'user', $2, $3::jsonb)`,
        [id, body.content, JSON.stringify({ materialIds: attachedIds, materials: attachedMaterials })],
      );
    } else {
      await db.query(`INSERT INTO chat_messages (thread_id, role, content) VALUES ($1, 'user', $2)`, [
        id,
        body.content,
      ]);
    }

    // عنوان پیش‌فرض گفتگو با اولین پیام کاربر از متن همان پیام ساخته می‌شود
    // تا فهرست گفتگوها به‌جای «گفتگوی جدید» عنوان واقعی را نشان دهد.
    if (historyResult.rows.length === 0) {
      const currentTitle = thread.title?.trim() ?? "";
      const isDefaultTitle =
        currentTitle === "" || currentTitle === "گفتگوی جدید" || currentTitle === "New conversation";
      const snippet = body.content.trim().replace(/\s+/g, " ").slice(0, 60);
      if (isDefaultTitle && snippet) {
        await db.query(
          `UPDATE chat_threads SET updated_at = now(), title = $2
           WHERE id = $1 AND (title IS NULL OR btrim(title) = '' OR title IN ('گفتگوی جدید', 'New conversation'))`,
          [id, snippet],
        );
      }
    }

    const marker = await db.query<{ id: string; attachments: unknown }>(
      `SELECT id, attachments FROM chat_messages
       WHERE thread_id = $1 AND role = 'system'
       ORDER BY created_at ASC LIMIT 1`,
      [id],
    );
    const markerIds = readMaterialIds(marker.rows[0]?.attachments);
    const materialIds = [...new Set([...markerIds, ...attachedIds])];
    const boundToMaterials = materialIds.length > 0;

    // پیوست تازه گفتگو را از همین پیام به ماده‌ها می‌بندد تا پیام‌های بعدی هم
    // در همان بافت و با دروازه «پیدا نشد» ادامه پیدا کنند (همان نشانگر ساخت گفتگو).
    if (attachedIds.length > 0) {
      const knownMaterials = parseChatAttachmentMaterials(marker.rows[0]?.attachments);
      const byId = new Map(knownMaterials.map((material) => [material.id, material]));
      for (const material of attachedMaterials) byId.set(material.id, material);
      const mergedMaterials = [...byId.values()];
      if (marker.rows[0]) {
        await db.query(`UPDATE chat_messages SET attachments = $2::jsonb WHERE id = $1`, [
          marker.rows[0].id,
          JSON.stringify({ materialIds, materials: mergedMaterials }),
        ]);
      } else {
        await db.query(
          `INSERT INTO chat_messages (thread_id, role, content, attachments)
           VALUES ($1, 'system', '', $2::jsonb)`,
          [id, JSON.stringify({ materialIds, materials: mergedMaterials })],
        );
      }
    }

    const chunks =
      boundToMaterials
        ? await db.query<MaterialChunkRow>(
            `SELECT c.id, c.material_id, c.page, c.idx, c.content, m.title FROM material_chunks c
             JOIN materials m ON m.id = c.material_id
             WHERE m.user_id = $1 AND m.status = 'ready' AND m.id = ANY($2::uuid[])
             ORDER BY c.material_id ASC, c.idx ASC LIMIT 1000`,
            [user.id, materialIds],
          )
        : await db.query<MaterialChunkRow>(
            `SELECT c.id, c.material_id, c.page, c.idx, c.content, m.title FROM material_chunks c
             JOIN materials m ON m.id = c.material_id
             WHERE m.user_id = $1 AND m.status = 'ready'
             ORDER BY c.material_id ASC, c.idx ASC LIMIT 1000`,
            [user.id],
          );

    // نسخه امن سؤال و منابع برای ارسال به ارائه‌دهنده خارجی (اصل در DB می‌ماند).
    const safeQuestion = guarded.text;

    // نامزدهای معنایی از pgvector (سند ۰۸ §۴): نزدیک‌ترین بردارها با فاصله
    // کسینوسی؛ نبود سرویس بردار یعنی ادامه با جستجوی واژه‌ای خالص.
    let candidateChunks: MaterialChunkRow[] = chunks.rows;
    // بازنویسی اختیاری پرسش (سند ۰۸ §۴، تنظیم ادمین، پیش‌فرض خاموش): فقط متن
    // بردار جستجو با بازنویسی کامل‌شده تقویت می‌شود؛ پرسش اصلی هرگز حذف نمی‌شود
    // و رتبه واژه‌ای و دروازه «پیدا نشد» همچنان با پرسش اصلی کار می‌کنند.
    let rewrittenQuestion: string | null = null;
    if (
      candidateChunks.length > 0 &&
      (await readSettingValue(db, "rag_embeddings_enabled"))
    ) {
      if (!identityProbe && (await readSettingValue(db, "rag_query_rewrite_enabled"))) {
        rewrittenQuestion = await rewriteQuestionForSearch(
          { db, providers },
          {
            userId: user.id,
            question: safeQuestion,
            recentUserQuestions: history
              .filter((message) => message.role === "user")
              .map((message) => message.content),
          },
        );
      }
      const semanticQuestion = rewrittenQuestion
        ? `${safeQuestion}\n${rewrittenQuestion}`
        : safeQuestion;
      const questionEmbedding = await embedQuestion(providers, semanticQuestion);
      const vectorLiteral = questionEmbedding ? toVectorLiteral(questionEmbedding) : null;
      if (vectorLiteral) {
        try {
          const vectorRows = await db.query<VectorChunkRow>(
            `SELECT c.id, c.material_id, c.page, c.idx, c.content, m.title,
                    (1 - (c.embedding <=> $3::vector)) AS similarity
             FROM material_chunks c
             JOIN materials m ON m.id = c.material_id
             WHERE m.user_id = $1 AND m.status = 'ready' AND c.embedding IS NOT NULL
               AND ($2::uuid[] IS NULL OR c.material_id = ANY($2::uuid[]))
             ORDER BY c.embedding <=> $3::vector LIMIT 20`,
            [user.id, boundToMaterials ? materialIds : null, vectorLiteral],
          );
          const byId = new Map(candidateChunks.map((chunk) => [chunk.id, chunk]));
          for (const row of vectorRows.rows) {
            const cosine = typeof row.similarity === "number" && Number.isFinite(row.similarity) ? row.similarity : null;
            const existing = byId.get(row.id);
            if (existing) existing.cosine = cosine;
            else byId.set(row.id, { ...row, cosine });
          }
          candidateChunks = [...byId.values()];
        } catch (error) {
          request.log.warn({ err: error }, "جستجوی معنایی مواد ناموفق بود؛ جستجوی واژه‌ای ادامه می‌یابد");
        }
      }
    }

    // جست‌وجوی متن کامل (نیمهٔ دوم بازیابی ترکیبی): تطابق واژه‌های پرسش با ایندکس
    // tsvector دیتابیس، مستقل از سرویس بردار. نتایج با نامزدهای معنایی بر اساس id
    // یکی می‌شوند تا هم متن دقیق و هم مفهوم پیدا شود.
    if (candidateChunks.length > 0 && (await readSettingValue(db, "rag_hybrid_search_enabled"))) {
      const searchText = [...new Set(tokenize(safeQuestion))].join(" ");
      if (searchText.length > 0) {
        try {
          const textRows = await db.query<MaterialChunkRow & { text_rank: number | null }>(
            `SELECT c.id, c.material_id, c.page, c.idx, c.content, m.title,
                    ts_rank(c.search_vector, plainto_tsquery('simple', $3)) AS text_rank
               FROM material_chunks c
               JOIN materials m ON m.id = c.material_id
              WHERE m.user_id = $1 AND m.status = 'ready'
                AND ($2::uuid[] IS NULL OR c.material_id = ANY($2::uuid[]))
                AND c.search_vector @@ plainto_tsquery('simple', $3)
              ORDER BY text_rank DESC LIMIT 20`,
            [user.id, boundToMaterials ? materialIds : null, searchText],
          );
          const byId = new Map(candidateChunks.map((chunk) => [chunk.id, chunk]));
          for (const row of textRows.rows) {
            const textRank =
              typeof row.text_rank === "number" && Number.isFinite(row.text_rank)
                ? row.text_rank
                : null;
            const existing = byId.get(row.id);
            if (existing) existing.textRank = textRank;
            else byId.set(row.id, { ...row, textRank });
          }
          candidateChunks = [...byId.values()];
        } catch (error) {
          request.log.warn(
            { err: error },
            "جستجوی متن کامل مواد ناموفق بود؛ جستجوی فعلی ادامه می‌یابد",
          );
        }
      }
    }

    // سند ۰۸ §۴: بعد از بازیابی ترکیبی و رتبه‌بندی، حداکثر ۸ تکه زمینه چت می‌شود.
    // رتبه‌بندی دوبارهٔ کراس‌انکودر (تنظیم ادمین، پیش‌فرض خاموش) فقط ترتیب ۲۰ نامزد
    // مرتبط را از نو می‌چیند؛ مرتبط‌بودن و دروازه «پیدا نشد» همان قبلی می‌ماند.
    const rerankEnabled =
      !identityProbe && (await readSettingValue(db, "rag_rerank_enabled"));
    let ranked = rankRelevantChunks(safeQuestion, candidateChunks, rerankEnabled ? 20 : 8);
    if (rerankEnabled && ranked.length > 1) {
      ranked = (
        await rerankRankedChunks(providers, rewrittenQuestion ?? safeQuestion, ranked, 8)
      ).slice(0, 8);
    }
    // دروازه سند ۰۸ §۴/§۱۱: در گفتگوی متصل به ماده، نبود هیچ منبع مرتبط یعنی
    // پاسخ ثابت سروری «پیدا نشد» و اصلاً فراخوانی مدل انجام نمی‌شود.
    const notFoundReply =
      !identityProbe && boundToMaterials && ranked.length === 0
        ? locale === "en"
          ? NOT_FOUND_REPLY_EN
          : NOT_FOUND_REPLY_FA
        : null;
    const safetyReply = safety.crisis
      ? locale === "en"
        ? CRISIS_REPLY_EN
        : CRISIS_REPLY_FA
      : safety.blockedTopic
        ? locale === "en"
          ? BLOCKED_TOPIC_REPLY_EN
          : BLOCKED_TOPIC_REPLY_FA
        : null;
    const cannedReply =
      safetyReply ?? (identityProbe ? identityReply : injectionBlocked ? injectionReply : notFoundReply);

    const context = ranked.map((item) => redactSensitiveText(item.chunk.content));
    const sourcesEnabled =
      ranked.length > 0 && (await readSettingValue(db, "chat_sources_enabled"));
    const sources = sourcesEnabled
      ? ranked.map((item, index) => ({
          index: index + 1,
          materialId: item.chunk.material_id,
          title: item.chunk.title,
          ...(item.chunk.page ? { page: item.chunk.page } : {}),
        }))
      : [];

    const messages = buildTutorMessages({
      question: safeQuestion,
      history,
      mode: body.mode,
      materials: context,
    });
    const aiDisabled = !cannedReply && !(await readSettingValue(db, "ai_chat_enabled"));
    const chatMaxTokens = await readSettingValue(db, "chat_max_tokens");

    reply.hijack();
    const raw = reply.raw;
    // پاسخ hijack شده از هوک CORS فست‌فای رد نمی‌شود؛ هدرها را دستی می‌گذاریم
    // وگرنه مرورگر بدنهٔ SSE را مسدود می‌کند (سرور سالم است ولی رابط خطای شبکه می‌بیند).
    const allowedOrigins = env.WEB_ORIGIN.split(",").map((origin) => origin.trim());
    const requestOrigin = request.headers.origin;
    const corsOrigin =
      requestOrigin && allowedOrigins.includes(requestOrigin)
        ? requestOrigin
        : (allowedOrigins[0] ?? "http://localhost:3000");
    raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Access-Control-Allow-Origin": corsOrigin,
      "Access-Control-Allow-Credentials": "true",
      Vary: "Origin",
    });

    const tokensIn = Math.ceil(messages.reduce((sum, message) => sum + message.content.length, 0) / 4);
    let content = "";
    let savedId: string | null = null;
    let streamError: unknown = null;

    const guard = new OutputStreamGuard(aiForbiddenTerms(env));
    const usageCapture: { current: ChatUsage | null } = { current: null };
    const generationKey = `${user.id}:${id}`;
    if (!cannedReply && !aiDisabled) registerActiveGeneration(generationKey);
    const generationStartedAt = Date.now();
    let firstProviderChunkAt: number | null = null;
    let firstEmitAt: number | null = null;
    let partialReason: "provider_error" | "length_limit" | "stopped" | null = null;
    try {
      if (cannedReply) {
        // پرسش هویت/استخراج پرامپت یا «پیدا نشد» در منابع: مدل بالادست اصلاً فراخوانی نمی‌شود.
        content = cannedReply;
        firstProviderChunkAt = Date.now();
        firstEmitAt = Date.now();
        writeEvent(raw, "token", { token: cannedReply });
      } else if (aiDisabled) {
        streamError = new Error("AI chat disabled by admin setting");
      } else {
        for await (const token of providers.chat.chat(messages, {
          temperature: 0.4,
          maxTokens: chatMaxTokens,
          onUsage: (usage) => {
            usageCapture.current = usage;
          },
        })) {
          if (firstProviderChunkAt === null) firstProviderChunkAt = Date.now();
          if (isGenerationStopRequested(generationKey)) {
            partialReason = "stopped";
            break;
          }
          const safe = guard.push(token);
          if (safe.length > 0) {
            if (firstEmitAt === null) firstEmitAt = Date.now();
            writeEvent(raw, "token", { token: safe });
          }
          content = guard.text;
          if (guard.rawLength > 20000) {
            partialReason = "length_limit";
            break; // سقف مصرف خروجی (OWASP LLM10)
          }
        }
        const rest = guard.flush();
        if (rest.length > 0) {
          if (firstEmitAt === null) firstEmitAt = Date.now();
          writeEvent(raw, "token", { token: rest });
        }
        content = guard.text;
      }
    } catch (error) {
      streamError = error;
      partialReason = "provider_error";
      if (!identityProbe) {
        const rest = guard.flush();
        if (rest.length > 0) {
          if (firstEmitAt === null) firstEmitAt = Date.now();
          writeEvent(raw, "token", { token: rest });
        }
        content = guard.text;
      }
      request.log.error({ err: error }, "خطا در تولید پاسخ چت");
    }
    if (!cannedReply && !aiDisabled) unregisterActiveGeneration(generationKey);
    request.log.info(
      {
        ttftMs: firstProviderChunkAt === null ? null : firstProviderChunkAt - generationStartedAt,
        firstTokenMs: firstEmitAt === null ? null : firstEmitAt - generationStartedAt,
        durationMs: Date.now() - generationStartedAt,
      },
      "زمان‌بندی تولید پاسخ چت",
    );

    if (content.length > 0) {
      try {
        // توکن واقعی اگر ارائه‌دهنده گزارش کرده باشد؛ وگرنه تخمین نویسه/۴ (مثل قبل).
        const tokensInFinal = usageCapture.current?.promptTokens ?? tokensIn;
        const tokensOutFinal = usageCapture.current?.completionTokens ?? Math.ceil(content.length / 4);
        const attachmentsForSave: Record<string, unknown> = {};
        if (partialReason) {
          attachmentsForSave.partial = true;
          attachmentsForSave.reason = partialReason;
        }
        if (sources.length > 0) attachmentsForSave.sources = sources;
        const saved = await db.query<{ id: string }>(
          `INSERT INTO chat_messages (thread_id, role, content, model, tokens_in, tokens_out, attachments)
           VALUES ($1, 'assistant', $2, $3, $4, $5, $6::jsonb) RETURNING id`,
          [
            id,
            content,
            PUBLIC_MODEL_ALIAS,
            tokensInFinal,
            tokensOutFinal,
            Object.keys(attachmentsForSave).length > 0 ? JSON.stringify(attachmentsForSave) : "[]",
          ],
        );
        savedId = saved.rows[0]?.id ?? null;
        await db.query(`UPDATE chat_threads SET updated_at = now() WHERE id = $1`, [id]);
        if (!cannedReply) {
          try {
            await recordAiUsage(db, { userId: user.id, tokensIn: tokensInFinal, tokensOut: tokensOutFinal });
          } catch (usageError) {
            request.log.error({ err: usageError }, "ثبت مصرف چت ناموفق بود");
          }
        }
        const used = cannedReply ? quota.usedToday : quota.usedToday + 1;
        writeEvent(raw, "usage", {
          tokensIn: tokensInFinal,
          tokensOut: tokensOutFinal,
          used,
          limit: quota.limit,
          remaining: Math.max(0, quota.limit - used),
        });
      } catch (error) {
        request.log.error({ err: error }, "ذخیره پاسخ چت ناموفق بود");
        writeEvent(raw, "error", { message: localizeProblemMessage("ذخیره پاسخ ناموفق بود.", lang) });
      }
    }

    if (aiDisabled) {
      writeEvent(raw, "error", {
        message: localizeProblemMessage("چت معلم در حال حاضر توسط مدیریت غیرفعال است.", lang),
      });
    } else if (partialReason === "stopped") {
      writeEvent(raw, "error", {
        message: localizeProblemMessage("تولید پاسخ متوقف شد.", lang),
      });
    } else if (partialReason === "length_limit") {
      writeEvent(raw, "error", {
        message: localizeProblemMessage(
          "پاسخ طولانی‌تر از حد مجاز بود و کامل تولید نشد؛ خلاصه‌تر بپرسید.",
          lang,
        ),
      });
    } else if (streamError) {
      writeEvent(raw, "error", {
        message: localizeProblemMessage("تولید پاسخ با خطا مواجه شد؛ دوباره تلاش کنید.", lang),
      });
    } else if (savedId) {
      writeEvent(
        raw,
        "done",
        sources.length > 0 ? { messageId: savedId, sources } : { messageId: savedId },
      );
    } else {
      writeEvent(raw, "error", { message: localizeProblemMessage("پاسخی تولید نشد؛ دوباره تلاش کنید.", lang) });
    }

    raw.end();
    if (quotaReservation) await releaseQuotaReservation(db, quotaReservation.id);
  });

  // توقف صریح کاربر: فقط تولید جاری همین پروسس متوقف می‌شود؛ قطع اتصال مسیر جدا دارد.
  app.post("/v1/chat/threads/:id/stop", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await loadOwnedThread(deps, id, user.id);
    return reply.send({ stopped: requestGenerationStop(`${user.id}:${id}`) });
  });

  /**
   * رونویسی صدای ضبط‌شده در باکس پیام چت (دکمهٔ میکروفون).
   *
   * همین موتور Whisper امتحان شفاهی استفاده می‌شود (STT_BASE_URL یا مدل محلی)؛
   * متن فقط در پاسخ برمی‌گردد و نه ذخیره می‌شود و نه لاگ. خاموش‌بودن
   * media_stt_enabled یعنی سرور رونویسی نمی‌کند و کاربر باید تایپ کند.
   */
  app.post("/v1/chat/transcribe", { preHandler: [app.authenticate] }, async (request) => {
    currentUser(request);
    if (!(await readSettingValue(db, "media_stt_enabled"))) {
      throw problem({
        status: 503,
        title: "رونویسی گفتار",
        detail: "تبدیل گفتار به متن روی سرور توسط مدیریت خاموش است؛ پیامتان را تایپ کنید.",
      });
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
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE"
      ) {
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
        detail: `حداکثر حجم صدای ارسالی ${Math.round(effectiveMaxBytes / (1024 * 1024))} مگابایت است.`,
      });
    }

    const extension = audioExtensionFromMagic(buffer);
    if (!extension) {
      throw badRequest("این فایل صوتی پشتیبانی نمی‌شود؛ با دکمهٔ میکروفون دوباره ضبط کنید.");
    }

    let text: string;
    try {
      text = (await deps.transcriber.transcribe(buffer, extension)).trim().slice(0, 4000);
    } catch (error) {
      // خطای موتور رونویسی (نبود مدل/باینری یا فایل ناخوانا) پاسخ خوانای فارسی
      // می‌گیرد نه ۵۰۰ مبهم؛ retryable یعنی مشکل زیرساخت است (۵۰۳) وگرنه ورودی (۴۲۲).
      if (error instanceof MediaProcessingError) {
        throw problem({
          status: error.retryable ? 503 : 422,
          title: "رونویسی گفتار",
          detail: error.message,
        });
      }
      throw error;
    }
    return { text };
  });

  /** ثبت/به‌روزرسانی بازخورد مفید/نامفید کاربر به یک پاسخ معلم در گفتگوی خودش. */
  app.put(
    "/v1/chat/messages/:id/feedback",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const { id } = parseInput(MessageIdParamsSchema, request.params);
      const body = parseInput(FeedbackSchema, request.body);
      const owned = await db.query<{ id: string; role: string }>(
        `SELECT m.id, m.role
           FROM chat_messages m JOIN chat_threads t ON t.id = m.thread_id
          WHERE m.id = $1 AND t.user_id = $2 AND t.deleted_at IS NULL AND t.context IN ('general', 'school')`,
        [id, user.id],
      );
      const message = owned.rows[0];
      if (!message) throw notFound("پیام پیدا نشد.");
      if (message.role !== "assistant") {
        throw badRequest("بازخورد فقط برای پاسخ معلم ثبت می‌شود.");
      }
      const comment = body.comment && body.comment.length > 0 ? body.comment : null;
      const saved = await db.query<{
        message_id: string;
        rating: number;
        comment: string | null;
        updated_at: string | Date;
      }>(
        `INSERT INTO chat_message_feedback (message_id, user_id, rating, comment)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (message_id, user_id)
         DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, updated_at = now()
         RETURNING message_id, rating, comment, updated_at`,
        [id, user.id, body.rating, comment],
      );
      const row = saved.rows[0];
      if (!row) {
        throw problem({ status: 500, title: "خطای سرور", detail: "ثبت بازخورد ناموفق بود." });
      }
      return reply.send({
        messageId: row.message_id,
        rating: row.rating,
        comment: row.comment,
        updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
      });
    },
  );

  /** فهرست بازخورد پاسخ‌ها برای ادمین؛ فقط متن پاسخ و فراداده، بدون کل گفتگو. */
  app.get(
    "/v1/admin/feedback",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (request, reply) => {
      const query = parseInput(AdminFeedbackQuerySchema, request.query);
      const status = query.status ?? null;
      const rating = query.rating === "down" ? -1 : query.rating === "up" ? 1 : null;
      const limit = query.limit ?? 20;
      const offset = query.offset ?? 0;
      const countsResult = await db.query<{ new: number | string; reviewed: number | string; dismissed: number | string }>(
        `SELECT count(*) FILTER (WHERE status = 'new')::int AS new,
                count(*) FILTER (WHERE status = 'reviewed')::int AS reviewed,
                count(*) FILTER (WHERE status = 'dismissed')::int AS dismissed
           FROM chat_message_feedback`,
      );
      const countsRow = countsResult.rows[0];
      const counts = {
        new: Number(countsRow?.new ?? 0),
        reviewed: Number(countsRow?.reviewed ?? 0),
        dismissed: Number(countsRow?.dismissed ?? 0),
      };
      const total = status ? counts[status] : counts.new + counts.reviewed + counts.dismissed;
      const result = await db.query<AdminFeedbackRow>(
        `SELECT f.id, f.message_id, f.rating, f.comment, f.status, f.created_at, f.updated_at,
                f.reviewed_at, m.content AS message_content, t.title AS thread_title,
                u.name AS user_name, u.phone AS user_phone, r.name AS reviewed_by_name
           FROM chat_message_feedback f
           JOIN chat_messages m ON m.id = f.message_id
           JOIN chat_threads t ON t.id = m.thread_id
           JOIN users u ON u.id = f.user_id
           LEFT JOIN users r ON r.id = f.reviewed_by
          WHERE ($1::text IS NULL OR f.status = $1)
            AND ($2::int IS NULL OR f.rating = $2)
          ORDER BY f.created_at DESC, f.id DESC
          LIMIT $3 OFFSET $4`,
        [status, rating, limit, offset],
      );
      return reply.send({
        total,
        counts,
        items: result.rows.map((row) => ({
          id: row.id,
          messageId: row.message_id,
          rating: row.rating,
          comment: row.comment,
          status: row.status,
          messageContent: row.message_content,
          threadTitle: row.thread_title,
          userName: row.user_name,
          userPhone: row.user_phone,
          reviewedByName: row.reviewed_by_name ?? null,
          reviewedAt: toIsoString(row.reviewed_at),
          createdAt: toIsoString(row.created_at) ?? "",
          updatedAt: toIsoString(row.updated_at) ?? "",
        })),
      });
    },
  );

  /** تعیین وضعیت بازخورد توسط ادمین (بررسی‌شده یا ردشده) با ثبت در گزارش ممیزی. */
  app.patch(
    "/v1/admin/feedback/:id",
    { preHandler: [app.authenticate, app.requireAdmin("content.write")] },
    async (request, reply) => {
      const actor = currentUser(request);
      const { id } = parseInput(FeedbackIdParamsSchema, request.params);
      const body = parseInput(AdminFeedbackUpdateSchema, request.body);
      const result = await db.query<{ id: string; status: string; reviewed_at: string | Date | null }>(
        `UPDATE chat_message_feedback
            SET status = $2, reviewed_by = $3, reviewed_at = now(), updated_at = now()
          WHERE id = $1
          RETURNING id, status, reviewed_at`,
        [id, body.status, actor.id],
      );
      const row = result.rows[0];
      if (!row) throw notFound("بازخورد پیدا نشد.");
      await writeAudit(db, {
        actorId: actor.id,
        action: "feedback.update",
        entity: "chat_message_feedback",
        entityId: row.id,
        diff: { status: body.status, adminReason: request.adminReason },
        ip: request.ip,
      });
      return reply.send({
        id: row.id,
        status: row.status,
        reviewedAt: toIsoString(row.reviewed_at),
      });
    },
  );
}

function readMaterialIds(attachments: unknown): string[] {
  if (!attachments || typeof attachments !== "object") return [];
  const value = (attachments as { materialIds?: unknown }).materialIds;
  const ids = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  // نشانگرهای تازه عنوان مواد هم دارند؛ شناسه از همان‌ها هم خوانده می‌شود تا
  // شکل attachments به یک فیلد گره نخورد.
  const fromMaterials = parseChatAttachmentMaterials(attachments).map((material) => material.id);
  return [...new Set([...ids, ...fromMaterials])];
}
