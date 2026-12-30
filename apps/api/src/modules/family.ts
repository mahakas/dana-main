import { OtpSchema, PhoneSchema } from "@dana/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { isUniqueViolation } from "../db.js";
import { buildDocx } from "../lib/docx.js";
import {
  isUnder13For,
  loadChildProgress,
  loadGamification,
  type ChildProgress,
  type GamificationStatus,
} from "../lib/gamification.js";
import { generateOtp, hashOtp, verifyOtpHash } from "../lib/otp.js";
import { conflict, notFound, problem } from "../lib/problem.js";
import { buildProgressReportLines } from "../lib/report.js";
import { loadParentalControls } from "../lib/safety.js";
import { readSettingValue } from "../lib/settings.js";
import { parseInput } from "../lib/validate.js";

/**
 * خانواده (فاز ۷، سند ۰۱ §۳٫۱۰ و سند ۰۲ §۶٫۷): لینک والد با کد یک‌بارمصرف
 * ۶ رقمی (هش scrypt، TTL و سقف تلاش از تنظیم ادمین، مثل OTP ورود)، داشبورد
 * والد فقط برای فرزند لینک‌شده، لغو لینک از هر دو طرف و انتقال اشتراک.
 *
 * مدل دسترسی رابطه‌محور است (OWASP Authorization): نقش به‌تنهایی چیزی را باز
 * نمی‌کند؛ هر درخواست داشبورد/گزارش/انتقال اول لینک فعال همان والد-فرزند را
 * سمت سرور چک می‌کند و نبود رابطه یعنی 404 (بدون افشای وجود کاربر دیگر).
 * محتوای پیام‌های چت فرزند هرگز در این مسیرها برنمی‌گردد.
 */

const IdParamsSchema = z.object({ id: z.string().uuid("شناسه معتبر نیست") });

const CreateLinkCodeSchema = z.object({}).strict();

const RedeemLinkCodeSchema = z.object({
  phone: PhoneSchema,
  code: OtpSchema,
});

const ConsentSchema = z.object({
  parentEmail: z.string().email("ایمیل معتبر نیست").max(200).optional(),
}).strict();

const NotificationPrefSchema = z.object({
  weeklyDigest: z.boolean(),
}).strict();

const ParentalControlsSchema = z
  .object({
    blockedTopics: z
      .array(z.string().trim().min(2, "هر موضوع دست‌کم ۲ نویسه باشد").max(40, "هر موضوع حداکثر ۴۰ نویسه"))
      .max(20, "حداکثر ۲۰ موضوع")
      .optional(),
    crisisAlertsEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.blockedTopics !== undefined || value.crisisAlertsEnabled !== undefined, {
    message: "حداقل یک تنظیم لازم است.",
  });

interface ParentLinkSummaryRow {
  id: string;
  created_at: string | Date;
  weekly_digest_enabled?: boolean | null;
  last_digest_at?: string | Date | null;
}

interface LinkCodeRow {
  id: string;
  child_user_id: string;
  code_hash: string;
  attempts: number | string;
  expires_at: string | Date;
}

interface LinkRow {
  id: string;
  parent_user_id: string;
  child_user_id: string;
  status: string;
  created_at: string | Date;
}

interface ManagedUserRow {
  id: string;
  name: string | null;
  email?: string | null;
  role: string;
  grade_level?: string | null;
  birth_year?: number | null;
  birth_date?: string | Date | null;
  birth_date_text?: string | null;
  parent_email?: string | null;
  parent_consent_at?: string | Date | null;
}

interface ChildLinkListRow extends ManagedUserRow {
  link_id: string;
  linked_at: string | Date;
  weekly_digest_enabled?: boolean | null;
  last_digest_at?: string | Date | null;
}

function toIso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function registerFamilyRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, mailer } = deps;

  const assertParentEnabled = async (): Promise<void> => {
    if (!(await readSettingValue(db, "parent_enabled"))) {
      throw problem({
        status: 503,
        title: "داشبورد والد",
        detail: "داشبورد والد و لینک فرزند در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
  };

  const loadLinkedChild = async (parentId: string, childId: string): Promise<ManagedUserRow> => {
    const result = await db.query<ManagedUserRow>(
      `SELECT u.id, u.name, u.email, u.role, u.grade_level, u.birth_year, u.birth_date, u.birth_date::text AS birth_date_text, u.parent_email, u.parent_consent_at
         FROM parent_links l JOIN users u ON u.id = l.child_user_id
        WHERE l.parent_user_id = $1 AND l.child_user_id = $2 AND l.status = 'active'
          AND u.deleted_at IS NULL
        LIMIT 1`,
      [parentId, childId],
    );
    const row = result.rows[0];
    if (!row) throw notFound("فرزند پیدا نشد.");
    return row;
  };

  const loadChildOverview = async (
    childId: string,
  ): Promise<{ gamification: GamificationStatus; progress: ChildProgress }> => {
    const [gamification, progress] = await Promise.all([
      loadGamification(db, childId),
      loadChildProgress(db, childId),
    ]);
    return { gamification, progress };
  };

  const buildSummary = (
    child: ManagedUserRow,
    link: ParentLinkSummaryRow,
    overview: { gamification: GamificationStatus; progress: ChildProgress },
  ) => {
    const { gamification, progress } = overview;
    const under13 = isUnder13For({
      birthDate: child.birth_date_text ?? child.birth_date ?? null,
      birthYear: child.birth_year ?? null,
    });
    return {
      linkId: link.id,
      linkedAt: toIso(link.created_at),
      weeklyDigestEnabled: Boolean(link.weekly_digest_enabled),
      lastDigestAt: toIso(link.last_digest_at),
      child: {
        id: child.id,
        name: child.name,
        grade: child.grade_level ?? null,
        role: child.role,
      },
      streakDays: gamification.streakDays,
      xp: gamification.xp,
      studyMinutesLast7Days: progress.totalStudyMinutesLast7Days,
      badges: gamification.badges,
      progress: {
        totalPreps: progress.totalPreps,
        totalTopics: progress.totalTopics,
        masteredCount: progress.masteredCount,
        learningCount: progress.learningCount,
        averageMasteryScore: progress.averageMasteryScore,
        plan: progress.plan,
        planEndsAt: progress.planEndsAt,
      },
      consent: {
        under13,
        needsConsent: under13 && !child.parent_consent_at,
        parentEmailSet: Boolean(child.parent_email),
        consentAt: toIso(child.parent_consent_at),
      },
    };
  };

  // دانش‌آموز کد یک‌بارمصرف می‌سازد؛ کد قبلی مصرف‌نشده باطل می‌شود و خام برنمی‌گردد جز همین‌جا یک‌بار.
  app.post("/v1/family/link-codes", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    parseInput(CreateLinkCodeSchema, request.body);
    await assertParentEnabled();
    const ttlMinutes = await readSettingValue(db, "family_link_code_ttl_minutes");
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const code = generateOtp();
    await db.query(
      `UPDATE family_link_codes SET consumed_at = now() WHERE child_user_id = $1 AND consumed_at IS NULL`,
      [user.id],
    );
    const codeHash = await hashOtp(code);
    const inserted = await db.query<{ id: string; expires_at: string | Date }>(
      `INSERT INTO family_link_codes (child_user_id, code_hash, expires_at)
       VALUES ($1, $2, $3) RETURNING id, expires_at`,
      [user.id, codeHash, expiresAt.toISOString()],
    );
    const row = inserted.rows[0];
    if (!row) {
      throw problem({ status: 500, title: "خطای سرور", detail: "ساخت کد لینک ناموفق بود." });
    }
    return reply.code(201).send({ code, expiresAt: toIso(row.expires_at) });
  });

  // والد با شماره دانش‌آموز + کد، لینک فعال می‌سازد؛ کد مصرف می‌شود و دانش‌آموزِ
  // مصرف‌کننده به نقش والد ارتقا پیدا می‌کند (دسترسی اما رابطه‌محور می‌ماند).
  app.post("/v1/family/link-codes/redeem", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(RedeemLinkCodeSchema, request.body);
    await assertParentEnabled();

    const childResult = await db.query<ManagedUserRow>(
      `SELECT id, name, role FROM users WHERE phone = $1 AND deleted_at IS NULL LIMIT 1`,
      [body.phone],
    );
    const child = childResult.rows[0];
    // پیام و کد یکسان برای شمارهٔ ثبت‌نشده و کد نامعتبر: جلوگیری از شمارش شماره‌های ثبت‌شده.
    if (!child) throw conflict("شماره یا کد لینک نامعتبر است؛ از فرزندتان کد تازه بخواهید.");
    if (child.id === user.id) throw conflict("نمی‌توانید خودتان را به‌عنوان فرزند لینک کنید.");

    const codeResult = await db.query<LinkCodeRow>(
      `SELECT id, child_user_id, code_hash, attempts, expires_at
         FROM family_link_codes
        WHERE child_user_id = $1 AND consumed_at IS NULL AND expires_at > now()
        ORDER BY expires_at DESC LIMIT 1`,
      [child.id],
    );
    const linkCode = codeResult.rows[0];
    if (!linkCode) throw conflict("کد لینک نامعتبر است یا منقضی شده است؛ از فرزندتان کد تازه بخواهید.");

    const maxAttempts = await readSettingValue(db, "family_link_code_max_attempts");
    const attempts = typeof linkCode.attempts === "string" ? Number.parseInt(linkCode.attempts, 10) : linkCode.attempts;
    if (attempts >= maxAttempts) {
      await db.query(`UPDATE family_link_codes SET consumed_at = now(), consumed_by = $2 WHERE id = $1`, [
        linkCode.id,
        user.id,
      ]);
      throw conflict("تعداد تلاش برای این کد تمام شده است؛ از فرزندتان کد تازه بخواهید.");
    }
    if (!(await verifyOtpHash(body.code, linkCode.code_hash))) {
      // افزایش اتمیک و سقف‌دار تلاش تا درخواست‌های هم‌زمان از سقف عبور نکنند.
      const incremented = await db.query<{ attempts: number }>(
        `UPDATE family_link_codes SET attempts = attempts + 1
          WHERE id = $1 AND consumed_at IS NULL AND attempts < $2 RETURNING attempts`,
        [linkCode.id, maxAttempts],
      );
      if (!incremented.rows[0]) {
        await db.query(
          `UPDATE family_link_codes SET consumed_at = now(), consumed_by = $2 WHERE id = $1 AND consumed_at IS NULL`,
          [linkCode.id, user.id],
        );
        throw conflict("تعداد تلاش برای این کد تمام شده است؛ از فرزندتان کد تازه بخواهید.");
      }
      throw conflict("کد لینک نامعتبر است یا منقضی شده است؛ از فرزندتان کد تازه بخواهید.");
    }

    const existingResult = await db.query<{ id: string }>(
      `SELECT id FROM parent_links WHERE parent_user_id = $1 AND child_user_id = $2 AND status = 'active' LIMIT 1`,
      [user.id, child.id],
    );
    if (existingResult.rows[0]) throw conflict("این فرزند قبلاً لینک شده است.");

    // مصرف اتمیک کد: از دو درخواست هم‌زمان با یک کد فقط یکی لینک می‌سازد.
    const consumed = await db.query<{ id: string }>(
      `UPDATE family_link_codes SET consumed_at = now(), consumed_by = $2
        WHERE id = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING id`,
      [linkCode.id, user.id],
    );
    if (!consumed.rows[0]) {
      throw conflict("کد لینک نامعتبر است یا منقضی شده است؛ از فرزندتان کد تازه بخواهید.");
    }

    let link: LinkRow | undefined;
    try {
      const inserted = await db.query<LinkRow>(
        `INSERT INTO parent_links (parent_user_id, child_user_id) VALUES ($1, $2) RETURNING *`,
        [user.id, child.id],
      );
      link = inserted.rows[0];
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict("این فرزند قبلاً لینک شده است.");
      throw error;
    }
    if (!link) {
      throw problem({ status: 500, title: "خطای سرور", detail: "ساخت لینک والد ناموفق بود." });
    }
    await db.query(`UPDATE users SET role = 'parent', updated_at = now() WHERE id = $1 AND role = 'student'`, [
      user.id,
    ]);
    await writeAudit(db, {
      actorId: user.id,
      action: "family.link.create",
      entity: "parent_link",
      entityId: link.id,
      diff: { childId: child.id },
      ip: request.ip,
    });
    return reply.code(201).send({
      id: link.id,
      parentId: link.parent_user_id,
      childId: link.child_user_id,
      createdAt: toIso(link.created_at),
    });
  });

  app.get("/v1/family/children", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<ChildLinkListRow>(
      `SELECT l.id AS link_id, l.created_at AS linked_at,
              l.weekly_digest_enabled, l.last_digest_at,
              u.id, u.name, u.email, u.role, u.grade_level, u.birth_year, u.birth_date, u.birth_date::text AS birth_date_text, u.parent_email, u.parent_consent_at
         FROM parent_links l JOIN users u ON u.id = l.child_user_id
        WHERE l.parent_user_id = $1 AND l.status = 'active' AND u.deleted_at IS NULL
        ORDER BY l.created_at DESC`,
      [user.id],
    );
    const items = await Promise.all(
      result.rows.map(async (row) => {
        const overview = await loadChildOverview(row.id);
        return buildSummary(
          row,
          {
            id: row.link_id,
            created_at: row.linked_at,
            weekly_digest_enabled: row.weekly_digest_enabled,
            last_digest_at: row.last_digest_at,
          },
          overview,
        );
      }),
    );
    return reply.send({ items });
  });

  app.get("/v1/family/children/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const child = await loadLinkedChild(user.id, id);
    const linkResult = await db.query<ParentLinkSummaryRow>(
      `SELECT id, created_at, weekly_digest_enabled, last_digest_at FROM parent_links
        WHERE parent_user_id = $1 AND child_user_id = $2 AND status = 'active' LIMIT 1`,
      [user.id, child.id],
    );
    const link = linkResult.rows[0];
    if (!link) throw notFound("فرزند پیدا نشد.");
    const overview = await loadChildOverview(child.id);
    const summary = buildSummary(child, link, overview);
    const progress = overview.progress;
    const digestResult = await db.query<{ title: string; body: string | null; created_at: string | Date }>(
      `SELECT title, body, created_at FROM notifications
        WHERE user_id = $1 AND kind = 'weekly_digest' AND data->>'childId' = $2
        ORDER BY created_at DESC LIMIT 1`,
      [user.id, child.id],
    );
    const lastDigestRow = digestResult.rows[0];
    return reply.send({
      ...summary,
      topics: progress.topics,
      recentQuizzes: progress.recentQuizzes,
      activityLast7Days: progress.activityLast7Days,
      studyTimeLast7Days: progress.studyTimeLast7Days,
      totalStudyMinutesLast7Days: progress.totalStudyMinutesLast7Days,
      usageLast30Days: progress.usageLast30Days,
      lastDigest: lastDigestRow
        ? {
            title: lastDigestRow.title,
            body: lastDigestRow.body,
            createdAt: toIso(lastDigestRow.created_at),
          }
        : null,
    });
  });

  // انتخاب والد برای دریافت خلاصه هفتگی همان فرزند (سند ۱۶ §۵٫۷)؛ فقط با لینک فعال.
  app.patch("/v1/family/children/:id/notifications", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(NotificationPrefSchema, request.body);
    await assertParentEnabled();
    const child = await loadLinkedChild(user.id, id);
    if (body.weeklyDigest && !(await readSettingValue(db, "parent_weekly_digest_enabled"))) {
      throw problem({
        status: 503,
        title: "اعلان هفتگی والد",
        detail: "اعلان هفتگی والد در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    const updated = await db.query<{ id: string; weekly_digest_enabled: boolean; last_digest_at: string | Date | null }>(
      `UPDATE parent_links SET weekly_digest_enabled = $3
        WHERE parent_user_id = $1 AND child_user_id = $2 AND status = 'active'
        RETURNING id, weekly_digest_enabled, last_digest_at`,
      [user.id, child.id, body.weeklyDigest],
    );
    const link = updated.rows[0];
    if (!link) throw notFound("فرزند پیدا نشد.");
    await writeAudit(db, {
      actorId: user.id,
      action: "family.notification.update",
      entity: "parent_link",
      entityId: link.id,
      diff: { childId: child.id, weeklyDigest: body.weeklyDigest },
      ip: request.ip,
    });
    return reply.send({
      childId: child.id,
      weeklyDigestEnabled: Boolean(link.weekly_digest_enabled),
      lastDigestAt: toIso(link.last_digest_at),
    });
  });

  // کنترل والدین: موضوع‌های مسدود و هشدار ایمنی فرزند؛ فقط با لینک فعال.
  app.get("/v1/family/children/:id/controls", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    await assertParentEnabled();
    const child = await loadLinkedChild(user.id, id);
    const controls = await loadParentalControls(db, child.id);
    return reply.send({ childId: child.id, ...controls });
  });

  app.patch("/v1/family/children/:id/controls", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(ParentalControlsSchema, request.body);
    await assertParentEnabled();
    const child = await loadLinkedChild(user.id, id);
    const current = await loadParentalControls(db, child.id);
    const blockedTopics = [...new Set(body.blockedTopics ?? current.blockedTopics)];
    const crisisAlertsEnabled = body.crisisAlertsEnabled ?? current.crisisAlertsEnabled;
    const updated = await db.query<{
      blocked_topics: string[];
      crisis_alerts_enabled: boolean;
      updated_at: string | Date;
    }>(
      `INSERT INTO parental_controls (child_user_id, updated_by, blocked_topics, crisis_alerts_enabled)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (child_user_id) DO UPDATE
         SET updated_by = EXCLUDED.updated_by,
             blocked_topics = EXCLUDED.blocked_topics,
             crisis_alerts_enabled = EXCLUDED.crisis_alerts_enabled,
             updated_at = now()
       RETURNING blocked_topics, crisis_alerts_enabled, updated_at`,
      [child.id, user.id, blockedTopics, crisisAlertsEnabled],
    );
    const row = updated.rows[0];
    if (!row) throw problem({ status: 500, title: "خطای سرور", detail: "ذخیره کنترل والدین ناموفق بود." });
    await writeAudit(db, {
      actorId: user.id,
      action: "family.controls.update",
      entity: "parental_controls",
      entityId: child.id,
      diff: { blockedTopics, crisisAlertsEnabled },
      ip: request.ip,
    });
    return reply.send({
      childId: child.id,
      blockedTopics: row.blocked_topics,
      crisisAlertsEnabled: row.crisis_alerts_enabled,
      updatedAt: toIso(row.updated_at),
    });
  });

  app.delete("/v1/family/children/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const result = await db.query<{ id: string }>(
      `UPDATE parent_links SET status = 'revoked', revoked_at = now(), revoked_by = $2
        WHERE parent_user_id = $1 AND child_user_id = $3 AND status = 'active' RETURNING id`,
      [user.id, user.id, id],
    );
    const link = result.rows[0];
    if (!link) throw notFound("لینک والد پیدا نشد.");
    await writeAudit(db, {
      actorId: user.id,
      action: "family.link.revoke",
      entity: "parent_link",
      entityId: link.id,
      diff: { childId: id, by: "parent" },
      ip: request.ip,
    });
    return reply.code(204).send();
  });

  app.get("/v1/family/parents", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await db.query<{ link_id: string; linked_at: string | Date; id: string; name: string | null }>(
      `SELECT l.id AS link_id, l.created_at AS linked_at, u.id, u.name
         FROM parent_links l JOIN users u ON u.id = l.parent_user_id
        WHERE l.child_user_id = $1 AND l.status = 'active' AND u.deleted_at IS NULL
        ORDER BY l.created_at DESC`,
      [user.id],
    );
    return reply.send({
      items: result.rows.map((row) => ({
        linkId: row.link_id,
        linkedAt: toIso(row.linked_at),
        parent: { id: row.id, name: row.name },
      })),
    });
  });

  app.delete("/v1/family/parents/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const result = await db.query<{ id: string }>(
      `UPDATE parent_links SET status = 'revoked', revoked_at = now(), revoked_by = $2
        WHERE child_user_id = $1 AND parent_user_id = $3 AND status = 'active' RETURNING id`,
      [user.id, user.id, id],
    );
    const link = result.rows[0];
    if (!link) throw notFound("لینک والد پیدا نشد.");
    await writeAudit(db, {
      actorId: user.id,
      action: "family.link.revoke",
      entity: "parent_link",
      entityId: link.id,
      diff: { parentId: id, by: "student" },
      ip: request.ip,
    });
    return reply.code(204).send();
  });

  // رضایت والد برای زیر ۱۳ سال (سند ۰۱): فقط والد لینک‌شده ثبت می‌کند؛ خودِ دانش‌آموز نمی‌تواند.
  app.post("/v1/family/children/:id/consent", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(ConsentSchema, request.body);
    await assertParentEnabled();
    const child = await loadLinkedChild(user.id, id);
    if (
      !isUnder13For({
        birthDate: child.birth_date_text ?? child.birth_date ?? null,
        birthYear: child.birth_year ?? null,
      })
    ) {
      throw conflict("این دانش‌آموز زیر ۱۳ سال نیست؛ رضایت والد لازم ندارد.");
    }
    let parentEmail = body.parentEmail ?? null;
    if (!parentEmail) {
      const callerResult = await db.query<{ email: string | null }>(`SELECT email FROM users WHERE id = $1 LIMIT 1`, [
        user.id,
      ]);
      parentEmail = callerResult.rows[0]?.email ?? null;
    }
    if (!parentEmail) {
      throw conflict("برای ثبت رضایت، ایمیل والد لازم است؛ در پروفایل ایمیل بگذارید یا ایمیل را همراه درخواست بفرستید.");
    }
    const updated = await db.query<{ parent_email: string | null; parent_consent_at: string | Date | null }>(
      `UPDATE users SET parent_email = $2, parent_consent_at = now(), updated_at = now()
        WHERE id = $1 RETURNING parent_email, parent_consent_at`,
      [child.id, parentEmail],
    );
    const row = updated.rows[0];
    const consentAt = toIso(row?.parent_consent_at);
    // ایمیل اطلاع‌رسانی رضایت (سند ۱۱): فقط اگر تنظیم ادمین روشن و SMTP در env
    // تنظیم شده باشد؛ شکست ایمیل رضایت ثبت‌شده را برنمی‌گرداند ولی صادقانه گزارش می‌شود.
    let emailSent = false;
    if (mailer.configured && (await readSettingValue(db, "parent_consent_email_enabled"))) {
      try {
        const dashboardOrigin = env.WEB_ORIGIN.split(",")[0]?.trim() || "http://localhost:3000";
        emailSent = await mailer.sendConsentEmail({
          to: row?.parent_email ?? parentEmail,
          childName: child.name,
          consentAtIso: consentAt ?? new Date().toISOString(),
          dashboardUrl: `${dashboardOrigin}/a/parent`,
        });
      } catch (mailError) {
        request.log.warn({ err: mailError }, "ارسال ایمیل رضایت والد ناموفق بود");
        emailSent = false;
      }
    }
    await writeAudit(db, {
      actorId: user.id,
      action: "family.consent.grant",
      entity: "user",
      entityId: child.id,
      diff: { parentEmail: row?.parent_email ?? parentEmail, emailSent },
      ip: request.ip,
    });
    return reply.send({
      childId: child.id,
      parentEmail: row?.parent_email ?? parentEmail,
      consentAt,
      under13: false,
      needsConsent: false,
      emailSent,
    });
  });

  // انتقال اشتراک فعال والد به فرزند لینک‌شده (سند ۰۱ §۳٫۱۰)؛ کیف پول و سفارش‌ها جابه‌جا نمی‌شوند.
  app.post(
    "/v1/family/children/:id/transfer-subscription",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = currentUser(request);
      const { id } = parseInput(IdParamsSchema, request.params);
      await assertParentEnabled();
      if (!(await readSettingValue(db, "family_subscription_transfer_enabled"))) {
        throw problem({
          status: 503,
          title: "داشبورد والد",
          detail: "انتقال اشتراک در حال حاضر بسته است.",
        });
      }
      const child = await loadLinkedChild(user.id, id);
      const result = await db.query<{ id: string; plan_id: string; ends_at: string | Date }>(
        `UPDATE subscriptions SET user_id = $1
          WHERE user_id = $2 AND status = 'active' AND ends_at > now()
          RETURNING id, plan_id, ends_at`,
        [child.id, user.id],
      );
      if (result.rows.length === 0) throw conflict("اشتراک فعالی برای انتقال ندارید.");
      const latest = result.rows.reduce((best, row) =>
        new Date(row.ends_at).getTime() > new Date(best.ends_at).getTime() ? row : best,
      );
      const planResult = await db.query<{ code: string }>(`SELECT code FROM plans WHERE id = $1 LIMIT 1`, [
        latest.plan_id,
      ]);
      await writeAudit(db, {
        actorId: user.id,
        action: "family.subscription.transfer",
        entity: "user",
        entityId: child.id,
        diff: { subscriptionIds: result.rows.map((row) => row.id), count: result.rows.length },
        ip: request.ip,
      });
      return reply.send({
        childId: child.id,
        transferredCount: result.rows.length,
        plan: planResult.rows[0]?.code ?? null,
        planEndsAt: toIso(latest.ends_at),
      });
    },
  );

  app.get("/v1/family/children/:id/report", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const { id } = parseInput(IdParamsSchema, request.params);
    const format = (request.query as { format?: unknown } | null)?.format;
    if (format !== undefined && format !== "pdf" && format !== "docx") {
      throw problem({
        status: 422,
        title: "درخواست نامعتبر",
        detail: "فرمت خروجی باید pdf یا docx باشد.",
      });
    }
    await assertParentEnabled();
    const child = await loadLinkedChild(user.id, id);
    const { gamification, progress } = await loadChildOverview(child.id);
    const lines = buildProgressReportLines({
      title: "گزارش پیشرفت فرزند در دانا",
      subjectName: child.name ?? "",
      gamification,
      progress,
    });
    if (format === "docx") {
      return reply
        .type("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        .header("Content-Disposition", 'attachment; filename="child-report.docx"')
        .send(buildDocx(lines));
    }
    let pdf: Buffer;
    try {
      pdf = await deps.reportPdf(lines);
    } catch {
      throw problem({
        status: 502,
        title: "ساخت PDF گزارش ناموفق بود",
        detail: "در حال حاضر ساخت PDF گزارش ممکن نیست؛ کمی بعد دوباره تلاش کنید.",
      });
    }
    return reply
      .type("application/pdf")
      .header("Content-Disposition", 'attachment; filename="child-report.pdf"')
      .send(pdf);
  });
}
