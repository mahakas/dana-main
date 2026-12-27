import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { badRequest, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * دفترچهٔ شخصی دانش‌آموز (DANA-NOTE-19).
 *
 * قواعد حریم خصوصی که در هر مسیر رعایت می‌شود:
 * - هر کوئری با `user_id = $currentUser` محدود است؛ شناسهٔ کاربر از توکن می‌آید، نه ورودی.
 * - شناسهٔ یادداشت یا پوشهٔ کاربر دیگر با ۴۰۴ پاسخ می‌گیرد (نه ۴۰۳) تا وجود داده لو نرود.
 * - والد، معلم و ادمین هیچ مسیری برای خواندن متن یادداشت ندارند؛ ادمین فقط شمارش تجمیعی می‌بیند.
 * - حذف یادداشت نرم است و نسخهٔ قبلی در `notebook_note_revisions` می‌ماند.
 */

const Uuid = z.string().uuid("شناسه معتبر نیست");
const IdParams = z.object({ id: Uuid });

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "رنگ باید کد شش‌رقمی مثل #1f6feb باشد");

const FolderCreate = z.object({
  name: z.string().trim().min(1, "نام پوشه خالی است").max(120),
  parentId: Uuid.nullish(),
  color: HexColor.nullish(),
  position: z.number().int().min(0).max(10_000).optional(),
});

const FolderUpdate = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    parentId: Uuid.nullish(),
    color: HexColor.nullish(),
    position: z.number().int().min(0).max(10_000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "هیچ تغییری ارسال نشده است." });

const Tag = z.string().trim().min(1).max(40);

const NoteBody = {
  title: z.string().trim().max(300).optional(),
  body: z.string().max(200_000).optional(),
  bodyFormat: z.enum(["markdown", "plain"]).optional(),
  tags: z.array(Tag).max(30).optional(),
  folderId: Uuid.nullish(),
  isPinned: z.boolean().optional(),
  source: z.enum(["manual", "chat", "quiz", "book", "material"]).optional(),
  sourceRef: Uuid.nullish(),
};

const NoteCreate = z
  .object(NoteBody)
  .refine((value) => Boolean(value.title?.trim()) || Boolean(value.body?.trim()), {
    message: "یادداشت باید عنوان یا متن داشته باشد.",
  });

const NoteUpdate = z
  .object(NoteBody)
  .refine((value) => Object.keys(value).length > 0, {
    message: "هیچ تغییری ارسال نشده است.",
  });

const ListQuery = z.object({
  q: z.string().trim().max(200).optional(),
  folderId: Uuid.optional(),
  tag: Tag.optional(),
  pinnedOnly: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});

const AttachmentCreate = z.object({
  kind: z.enum(["text", "url", "material"]),
  label: z.string().trim().min(1, "برچسب پیوست خالی است").max(200),
  content: z.string().max(50_000).optional(),
  materialId: Uuid.optional(),
});

const LinkCreate = z.object({
  target: z.enum(["material", "school_book", "quiz", "flashcard", "chat_thread"]),
  targetId: Uuid,
});

interface FolderRow {
  id: string;
  user_id: string;
  name: string;
  parent_id: string | null;
  color: string | null;
  position: number;
  created_at: string | Date;
  updated_at: string | Date;
}

interface NoteRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  title: string;
  body: string;
  body_format: string;
  tags: string[];
  is_pinned: boolean;
  source: string;
  source_ref: string | null;
  deleted_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
  version?: number;
}

function toFolder(row: FolderRow) {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    color: row.color,
    position: row.position,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function toNote(row: NoteRow) {
  return {
    id: row.id,
    folderId: row.folder_id,
    title: row.title,
    body: row.body,
    bodyFormat: row.body_format,
    tags: row.tags ?? [],
    isPinned: row.is_pinned,
    source: row.source,
    sourceRef: row.source_ref,
    version: row.version ?? 1,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/** نرمال‌سازی برچسب‌ها: یکتا، بی‌فاصلهٔ اضافه، حروف کوچک برای مقایسه. */
function normalizeTags(tags: string[] | undefined): string[] | undefined {
  if (tags === undefined) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    const key = tag.toLocaleLowerCase("fa");
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  if (out.length > 30) throw badRequest("تعداد برچسب‌های هر یادداشت حداکثر ۳۰ است.");
  return out;
}

export async function registerNotebookRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db } = deps;

  const assertEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "notebook_enabled"))) {
      throw problem({
        status: 503,
        title: "دفترچه",
        detail: "ساخت و ویرایش دفترچه در حال حاضر توسط مدیریت غیرفعال است؛ یادداشت‌های قبلی خواندنی می‌مانند.",
      });
    }
  };

  const loadOwnedNote = async (id: string, userId: string): Promise<NoteRow> => {
    const result = await db.query<NoteRow>(
      `SELECT * FROM notebook_notes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [id, userId],
    );
    const note = result.rows[0];
    if (!note) throw notFound("یادداشت پیدا نشد.");
    return note;
  };

  const assertFolderOwned = async (folderId: string | null | undefined, userId: string): Promise<void> => {
    if (!folderId) return;
    const result = await db.query<{ id: string }>(
      `SELECT id FROM notebook_folders WHERE id = $1 AND user_id = $2`,
      [folderId, userId],
    );
    if (!result.rows[0]) throw notFound("پوشه پیدا نشد.");
  };

  const assertAttachmentRefs = async (
    userId: string,
    input: { kind: string; content?: string; materialId?: string },
  ): Promise<void> => {
    if (input.kind === "material") {
      if (!input.materialId) throw badRequest("برای پیوست نوع ماده، شناسهٔ ماده لازم است.");
      const owned = await db.query<{ id: string }>(`SELECT id FROM materials WHERE id = $1 AND user_id = $2`, [
        input.materialId,
        userId,
      ]);
      if (!owned.rows[0]) throw notFound("ماده درسی پیدا نشد.");
      return;
    }
    if (!input.content?.trim()) throw badRequest("متن یا نشانی پیوست خالی است.");
  };

  // ---------- پوشه‌ها ----------

  app.get("/v1/notebook/folders", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<FolderRow>(
      `SELECT * FROM notebook_folders WHERE user_id = $1 ORDER BY position ASC, created_at ASC`,
      [user.id],
    );
    return reply.send(result.rows.map(toFolder));
  });

  app.post("/v1/notebook/folders", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(FolderCreate, request.body);
    await assertEnabled();
    await assertFolderOwned(body.parentId ?? null, user.id);
    if (body.parentId) {
      const depth = await db.query<{ depth: number }>(
        `WITH RECURSIVE chain AS (
           SELECT id, parent_id, 1 AS depth FROM notebook_folders WHERE id = $1 AND user_id = $2
           UNION ALL
           SELECT f.id, f.parent_id, chain.depth + 1
             FROM notebook_folders f JOIN chain ON f.id = chain.parent_id
            WHERE f.user_id = $2 AND chain.depth < 12
         ) SELECT max(depth) AS depth FROM chain`,
        [body.parentId, user.id],
      );
      if ((depth.rows[0]?.depth ?? 0) >= 4) throw badRequest("عمق پوشه‌ها حداکثر چهار سطح است.");
    }
    const inserted = await db.query<FolderRow>(
      `INSERT INTO notebook_folders (user_id, name, parent_id, color, position)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [user.id, body.name, body.parentId ?? null, body.color ?? null, body.position ?? 0],
    );
    const row = inserted.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ساخت پوشه ناموفق بود." });
    return reply.code(201).send(toFolder(row));
  });

  app.patch("/v1/notebook/folders/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const body = parseInput(FolderUpdate, request.body);
    await assertEnabled();
    const existing = await db.query<FolderRow>(
      `SELECT * FROM notebook_folders WHERE id = $1 AND user_id = $2`,
      [id, user.id],
    );
    if (!existing.rows[0]) throw notFound("پوشه پیدا نشد.");
    if (body.parentId !== undefined) {
      if (body.parentId === id) throw badRequest("پوشه نمی‌تواند والد خودش باشد.");
      await assertFolderOwned(body.parentId, user.id);
    }
    const updated = await db.query<FolderRow>(
      `UPDATE notebook_folders SET
         name = COALESCE($3, name),
         parent_id = CASE WHEN $4::boolean THEN $5 ELSE parent_id END,
         color = CASE WHEN $6::boolean THEN $7 ELSE color END,
         position = COALESCE($8, position),
         updated_at = now()
       WHERE id = $1 AND user_id = $2 RETURNING *`,
      [
        id,
        user.id,
        body.name ?? null,
        body.parentId !== undefined,
        body.parentId ?? null,
        body.color !== undefined,
        body.color ?? null,
        body.position ?? null,
      ],
    );
    const row = updated.rows[0];
    if (!row) throw notFound("پوشه پیدا نشد.");
    return reply.send(toFolder(row));
  });

  app.delete("/v1/notebook/folders/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    await assertEnabled();
    const deleted = await db.query<{ id: string }>(
      `DELETE FROM notebook_folders WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, user.id],
    );
    if (!deleted.rows[0]) throw notFound("پوشه پیدا نشد.");
    // یادداشت‌ها با ON DELETE SET NULL به «بدون پوشه» می‌روند و حذف نمی‌شوند.
    return reply.code(204).send();
  });

  // ---------- یادداشت‌ها ----------

  app.get("/v1/notebook/notes", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const query = parseInput(ListQuery, request.query ?? {});
    const conditions = ["user_id = $1", "deleted_at IS NULL"];
    const params: unknown[] = [user.id];
    if (query.folderId) {
      params.push(query.folderId);
      conditions.push(`folder_id = $${params.length}`);
    }
    if (query.tag) {
      params.push(query.tag);
      conditions.push(`EXISTS (SELECT 1 FROM unnest(tags) t WHERE lower(t) = lower($${params.length}))`);
    }
    if (query.pinnedOnly) conditions.push("is_pinned = true");
    if (query.q) {
      params.push(`%${query.q.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`);
      conditions.push(`(title ILIKE $${params.length} OR body ILIKE $${params.length})`);
    }
    params.push(query.limit, query.offset);
    const result = await db.query<NoteRow>(
      `SELECT *, 1 AS version FROM notebook_notes
        WHERE ${conditions.join(" AND ")}
        ORDER BY is_pinned DESC, updated_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return reply.send({ items: result.rows.map(toNote), limit: query.limit, offset: query.offset });
  });

  app.get("/v1/notebook/notes/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const note = await loadOwnedNote(id, user.id);
    const [attachments, links, revisions] = await Promise.all([
      db.query<{ id: string; kind: string; label: string; content: string | null; material_id: string | null; created_at: string | Date }>(
        `SELECT id, kind, label, content, material_id, created_at FROM notebook_attachments
          WHERE note_id = $1 AND user_id = $2 ORDER BY created_at ASC`,
        [id, user.id],
      ),
      db.query<{ id: string; target: string; target_id: string }>(
        `SELECT id, target, target_id FROM notebook_note_links WHERE note_id = $1 AND user_id = $2`,
        [id, user.id],
      ),
      db.query<{ version: number; title: string; body: string; tags: string[]; created_at: string | Date }>(
        `SELECT version, title, body, tags, created_at FROM notebook_note_revisions
          WHERE note_id = $1 AND user_id = $2 ORDER BY version DESC LIMIT 20`,
        [id, user.id],
      ),
    ]);
    return reply.send({
      ...toNote(note),
      attachments: attachments.rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        label: row.label,
        content: row.content,
        materialId: row.material_id,
        createdAt: new Date(row.created_at).toISOString(),
      })),
      links: links.rows.map((row) => ({ id: row.id, target: row.target, targetId: row.target_id })),
      revisions: revisions.rows.map((row) => ({
        version: row.version,
        title: row.title,
        body: row.body,
        tags: row.tags,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  });

  app.post("/v1/notebook/notes", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(NoteCreate, request.body);
    await assertEnabled();
    await assertFolderOwned(body.folderId ?? null, user.id);

    const countResult = await db.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM notebook_notes WHERE user_id = $1 AND deleted_at IS NULL`,
      [user.id],
    );
    const maxNotes = await readSettingValue(db, "notebook_max_notes");
    if (Number(countResult.rows[0]?.total ?? 0) >= maxNotes) {
      throw problem({
        status: 409,
        title: "سقف یادداشت",
        detail: `به سقف ${maxNotes} یادداشت رسیده‌اید؛ برای ساخت یادداشت تازه چند یادداشت قدیمی را پاک کنید.`,
      });
    }

    const inserted = await db.query<NoteRow>(
      `INSERT INTO notebook_notes (user_id, folder_id, title, body, body_format, tags, source, source_ref)
       VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8) RETURNING *, 1 AS version`,
      [
        user.id,
        body.folderId ?? null,
        body.title?.trim() ?? "",
        body.body ?? "",
        body.bodyFormat ?? "markdown",
        normalizeTags(body.tags) ?? [],
        body.source ?? "manual",
        body.sourceRef ?? null,
      ],
    );
    const row = inserted.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت یادداشت ناموفق بود." });
    return reply.code(201).send(toNote(row));
  });

  app.patch("/v1/notebook/notes/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const body = parseInput(NoteUpdate, request.body);
    await assertEnabled();
    const current = await loadOwnedNote(id, user.id);
    if (body.folderId !== undefined) await assertFolderOwned(body.folderId, user.id);

    // نسخهٔ قبلی پیش از بازنویسی نگه داشته می‌شود؛ شمارهٔ نسخه از سقف قبلی یکی بیشتر.
    const lastVersion = await db.query<{ version: number }>(
      `SELECT COALESCE(max(version), 0) AS version FROM notebook_note_revisions WHERE note_id = $1`,
      [id],
    );
    const nextVersion = Number(lastVersion.rows[0]?.version ?? 0) + 1;
    await db.query(
      `INSERT INTO notebook_note_revisions (note_id, user_id, version, title, body, tags)
       VALUES ($1, $2, $3, $4, $5, $6::text[])
       ON CONFLICT (note_id, version) DO NOTHING`,
      [id, user.id, nextVersion, current.title, current.body, current.tags ?? []],
    );

    const updated = await db.query<NoteRow>(
      `UPDATE notebook_notes SET
         title = COALESCE($3, title),
         body = COALESCE($4, body),
         body_format = COALESCE($5, body_format),
         tags = CASE WHEN $6::boolean THEN $7::text[] ELSE tags END,
         folder_id = CASE WHEN $8::boolean THEN $9 ELSE folder_id END,
         is_pinned = COALESCE($10, is_pinned),
         updated_at = now()
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
       RETURNING *, $11::int AS version`,
      [
        id,
        user.id,
        body.title ?? null,
        body.body ?? null,
        body.bodyFormat ?? null,
        body.tags !== undefined,
        normalizeTags(body.tags) ?? null,
        body.folderId !== undefined,
        body.folderId ?? null,
        body.isPinned ?? null,
        nextVersion + 1,
      ],
    );
    const row = updated.rows[0];
    if (!row) throw notFound("یادداشت پیدا نشد.");
    return reply.send(toNote(row));
  });

  app.delete("/v1/notebook/notes/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    await assertEnabled();
    const deleted = await db.query<{ id: string }>(
      `UPDATE notebook_notes SET deleted_at = now(), updated_at = now()
        WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id`,
      [id, user.id],
    );
    if (!deleted.rows[0]) throw notFound("یادداشت پیدا نشد.");
    return reply.code(204).send();
  });

  // ---------- پیوست‌ها و پیوندها ----------

  app.post("/v1/notebook/notes/:id/attachments", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const body = parseInput(AttachmentCreate, request.body);
    await assertEnabled();
    await loadOwnedNote(id, user.id);
    await assertAttachmentRefs(user.id, body);
    const inserted = await db.query<{ id: string; kind: string; label: string; content: string | null; material_id: string | null; created_at: string | Date }>(
      `INSERT INTO notebook_attachments (note_id, user_id, kind, label, content, material_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, kind, label, content, material_id, created_at`,
      [id, user.id, body.kind, body.label, body.content ?? null, body.materialId ?? null],
    );
    const row = inserted.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ثبت پیوست ناموفق بود." });
    return reply.code(201).send({
      id: row.id,
      kind: row.kind,
      label: row.label,
      content: row.content,
      materialId: row.material_id,
      createdAt: new Date(row.created_at).toISOString(),
    });
  });

  app.delete("/v1/notebook/attachments/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    await assertEnabled();
    const deleted = await db.query<{ id: string }>(
      `DELETE FROM notebook_attachments WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, user.id],
    );
    if (!deleted.rows[0]) throw notFound("پیوست پیدا نشد.");
    return reply.code(204).send();
  });

  app.post("/v1/notebook/notes/:id/links", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    const body = parseInput(LinkCreate, request.body);
    await assertEnabled();
    await loadOwnedNote(id, user.id);
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO notebook_note_links (note_id, user_id, target, target_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (note_id, target, target_id) DO UPDATE SET created_at = now()
       RETURNING id`,
      [id, user.id, body.target, body.targetId],
    );
    return reply.code(201).send({ id: inserted.rows[0]?.id, target: body.target, targetId: body.targetId });
  });

  app.delete("/v1/notebook/links/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParams, request.params);
    await assertEnabled();
    const deleted = await db.query<{ id: string }>(
      `DELETE FROM notebook_note_links WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, user.id],
    );
    if (!deleted.rows[0]) throw notFound("پیوند پیدا نشد.");
    return reply.code(204).send();
  });

  // ---------- برچسب‌ها و خروجی ----------

  app.get("/v1/notebook/tags", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<{ tag: string; total: string }>(
      `SELECT t AS tag, count(*)::text AS total
         FROM notebook_notes n, unnest(n.tags) AS t
        WHERE n.user_id = $1 AND n.deleted_at IS NULL
        GROUP BY t ORDER BY count(*) DESC, t ASC LIMIT 200`,
      [user.id],
    );
    return reply.send(result.rows.map((row) => ({ tag: row.tag, count: Number(row.total) })));
  });

  app.get("/v1/notebook/export", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    if (!(await readSettingValue(db, "notebook_export_enabled"))) {
      throw problem({
        status: 503,
        title: "خروجی دفترچه",
        detail: "خروجی گرفتن از دفترچه توسط مدیریت غیرفعال است.",
      });
    }
    const notes = await db.query<NoteRow>(
      `SELECT * FROM notebook_notes WHERE user_id = $1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 5000`,
      [user.id],
    );
    const folders = await db.query<FolderRow>(`SELECT * FROM notebook_folders WHERE user_id = $1`, [user.id]);
    const folderName = new Map(folders.rows.map((row) => [row.id, row.name]));
    const lines: string[] = [`# دفترچهٔ من`, ""];
    lines.push(`تعداد یادداشت: ${notes.rows.length}`);
    lines.push("");
    for (const note of notes.rows) {
      const folder = note.folder_id ? folderName.get(note.folder_id) : null;
      lines.push(`## ${note.title || "بدون عنوان"}`);
      if (folder) lines.push(`پوشه: ${folder}`);
      if (note.tags?.length) lines.push(`برچسب‌ها: ${note.tags.join("، ")}`);
      lines.push("");
      lines.push(note.body ?? "");
      lines.push("");
    }
    await writeAudit(db, {
      actorId: user.id,
      action: "notebook.export",
      entity: "notebook_notes",
      diff: { notes: notes.rows.length },
    });
    return reply
      .header("content-type", "text/markdown; charset=utf-8")
      .header("content-disposition", 'attachment; filename="dana-notebook.md"')
      .send(lines.join("\n"));
  });

  // ---------- آمار خصوصی برای پنل ادمین (بدون متن یادداشت) ----------

  app.get(
    "/v1/admin/notebook/stats",
    { preHandler: [app.authenticate, app.requireAdmin("content.read")] },
    async (_request, reply) => {
      // فقط شمارش و تجمیع؛ هیچ ستون متنی یادداشت در SELECT نیست تا محتوای
      // خصوصی کاربر هرگز به لایهٔ ادمین نرسد.
      const result = await db.query<Record<string, string>>(
        `SELECT
           (SELECT count(*)::text FROM notebook_notes WHERE deleted_at IS NULL) AS notes,
           (SELECT count(*)::text FROM notebook_folders) AS folders,
           (SELECT count(*)::text FROM notebook_attachments) AS attachments,
           (SELECT count(DISTINCT user_id)::text FROM notebook_notes WHERE deleted_at IS NULL) AS active_users,
           (SELECT count(*)::text FROM notebook_notes WHERE deleted_at IS NOT NULL) AS trashed_notes,
           (SELECT count(*)::text FROM notebook_note_revisions) AS revisions,
           (SELECT count(*)::text FROM notebook_note_links) AS links,
           (SELECT count(*)::text FROM notebook_notes
              WHERE deleted_at IS NULL AND created_at >= now() - interval '7 days') AS notes_7d,
           (SELECT count(*)::text FROM notebook_notes
              WHERE deleted_at IS NULL AND created_at >= now() - interval '30 days') AS notes_30d,
           (SELECT count(*)::text FROM notebook_notes
              WHERE deleted_at IS NULL AND updated_at >= now() - interval '7 days') AS edited_7d,
           (SELECT count(DISTINCT user_id)::text FROM notebook_notes
              WHERE deleted_at IS NULL AND updated_at >= now() - interval '7 days') AS active_users_7d,
           (SELECT count(DISTINCT user_id)::text FROM notebook_notes
              WHERE deleted_at IS NULL AND updated_at >= now() - interval '30 days') AS active_users_30d`,
      );
      const row = result.rows[0] ?? {};
      const num = (key: string): number => Number(row[key] ?? 0);
      return reply.send({
        notes: num("notes"),
        folders: num("folders"),
        attachments: num("attachments"),
        activeUsers: num("active_users"),
        trashedNotes: num("trashed_notes"),
        revisions: num("revisions"),
        links: num("links"),
        notes7d: num("notes_7d"),
        notes30d: num("notes_30d"),
        edited7d: num("edited_7d"),
        activeUsers7d: num("active_users_7d"),
        activeUsers30d: num("active_users_30d"),
      });
    },
  );
}
