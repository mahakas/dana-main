import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { currentUser } from "../lib/auth.js";
import { writeAudit } from "../lib/audit.js";
import { isUniqueViolation } from "../db.js";
import {
  assertNotLastActiveOwner,
  lockAdminOwnerState,
  runInOwnerTx,
} from "../lib/admin-owner-guard.js";
import { isUnder13For, tehranDayKey } from "../lib/gamification.js";
import { enqueueStorageDeleteOutbox } from "../lib/outboxStorageCleanup.js";
import { conflict, notFound, problem } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import { clearRefreshCookie } from "../lib/sessions.js";
import type { UserRow } from "../lib/serialize.js";
import { toUser } from "../lib/serialize.js";
import { parseInput } from "../lib/validate.js";

/**
 * ویرایش پروفایل؛ نقش (role) عمداً در اسکیما نیست و با دست‌کاری همین مسیر
 * معلم/والد شدن ممکن نیست (فاز ۷): نقش فقط با درخواست کاربر و تأیید ادمین
 * یا مسیر ادمین عوض می‌شود و اسکیما strict است، پس role ناشناخته رد می‌شود.
 */
const MePatchSchema = z
  .object({
    name: z.string().trim().max(80, "نام حداکثر ۸۰ نویسه است").optional(),
    grade: z.string().trim().max(40).optional(),
    email: z.string().email("ایمیل معتبر نیست").max(200).optional(),
    birthYear: z
      .number({ message: "سال تولد باید عدد صحیح باشد" })
      .int("سال تولد باید عدد صحیح باشد")
      .min(1920, "سال تولد معتبر نیست")
      .max(2100, "سال تولد معتبر نیست")
      .optional(),
    // تاریخ تولد کامل (فاز ۷ تکمیل): سن زیر ۱۳ سال با ماه/روز دقیق سنجیده می‌شود و سال تولد از آن مشتق می‌شود.
    birthDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ تولد باید کامل باشد (سال-ماه-روز)")
      .refine((value) => {
        const year = Number(value.slice(0, 4));
        const parsed = new Date(`${value}T00:00:00Z`);
        return (
          !Number.isNaN(parsed.getTime()) &&
          parsed.toISOString().slice(0, 10) === value &&
          year >= 1920 &&
          value <= tehranDayKey()
        );
      }, "تاریخ تولد معتبر نیست")
      .optional(),
    parentEmail: z.string().email("ایمیل والد معتبر نیست").max(200).optional(),
    // آواتار انتخابی پروفایل؛ فقط دو گزینه و مقدار خالی برای برگشت به حرف نام.
    avatar: z.enum(["female", "male"], { message: "آواتار معتبر نیست" }).nullable().optional(),
  })
  .strict();

const RoleRequestCreateSchema = z
  .object({
    role: z.enum(["teacher", "parent"]),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

const MeDeleteSchema = z.object({ confirm: z.literal(true) }).strict();

const ConsentSchema = z
  .object({
    document: z.enum(["terms", "privacy", "child_safety", "refund", "cookies"]),
    version: z.string().trim().min(1).max(20).default("1"),
  })
  .strict();

async function loadUser(deps: RouteDeps, userId: string): Promise<UserRow> {
  const result = await deps.db.query<UserRow>(`SELECT *, birth_date::text AS birth_date_text FROM users WHERE id = $1`, [userId]);
  const row = result.rows[0];
  if (!row) throw notFound("کاربر پیدا نشد.");
  return row;
}

async function loadPlanCode(deps: RouteDeps, userId: string): Promise<string | null> {
  const result = await deps.db.query<{ code: string }>(
    `SELECT p.code FROM subscriptions s
     JOIN plans p ON p.id = s.plan_id
     WHERE s.user_id = $1 AND s.status = 'active' AND s.ends_at > now()
     ORDER BY s.ends_at DESC LIMIT 1`,
    [userId],
  );
  return result.rows[0]?.code ?? null;
}

export async function registerMeRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { env } = deps;
  app.get("/v1/me", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const row = await loadUser(deps, user.id);
    const plan = await loadPlanCode(deps, user.id);
    return reply.send(toUser({ ...row, plan }, { includePrivate: true }));
  });

  app.patch("/v1/me", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(MePatchSchema, request.body);
    try {
      // رضایت والد زیر ۱۳ سال (سند ۰۱): اگر سال تولد یا ایمیل والد عوض می‌شود و
      // سن مؤثر زیر ۱۳ است، ایمیل والد باید باشد؛ رضایت نهایی را والد لینک‌شده
      // ثبت می‌کند (parent_consent_at)، نه خود کاربر.
      if (body.birthYear !== undefined || body.birthDate !== undefined || body.parentEmail !== undefined) {
        const current = await loadUser(deps, user.id);
        const effectiveBirthDate = body.birthDate ?? current.birth_date_text ?? current.birth_date ?? null;
        const effectiveBirthYear = body.birthDate
          ? Number.parseInt(body.birthDate.slice(0, 4), 10)
          : (body.birthYear ?? current.birth_year ?? null);
        const effectiveParentEmail = body.parentEmail ?? current.parent_email ?? null;
        if (
          isUnder13For({ birthDate: effectiveBirthDate, birthYear: effectiveBirthYear }) &&
          !effectiveParentEmail
        ) {
          throw problem({
            status: 422,
            title: "درخواست نامعتبر",
            detail: "برای سن زیر ۱۳ سال، ایمیل والد لازم است.",
          });
        }
      }
      const effectiveBirthYearParam = body.birthDate
        ? Number.parseInt(body.birthDate.slice(0, 4), 10)
        : (body.birthYear ?? null);
      const clearBirthDate = body.birthDate === undefined && body.birthYear !== undefined;
      const result = await deps.db.query<UserRow>(
        `UPDATE users SET
           name = COALESCE($2, name),
           grade_level = COALESCE($3, grade_level),
           email = COALESCE($4, email),
           birth_year = COALESCE($5, birth_year),
           birth_date = CASE WHEN $7 THEN NULL ELSE COALESCE($6::date, birth_date) END,
           parent_email = COALESCE($8, parent_email),
           avatar = CASE WHEN $10 THEN NULL ELSE COALESCE($9, avatar) END,
           updated_at = now()
         WHERE id = $1
         RETURNING *, birth_date::text AS birth_date_text`,
        [
          user.id,
          body.name,
          body.grade,
          body.email,
          effectiveBirthYearParam,
          body.birthDate ?? null,
          clearBirthDate,
          body.parentEmail ?? null,
          body.avatar ?? null,
          body.avatar === null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw notFound("کاربر پیدا نشد.");
      const plan = await loadPlanCode(deps, user.id);
      return reply.send(toUser({ ...row, plan }, { includePrivate: true }));
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict("این ایمیل قبلاً برای حساب دیگری ثبت شده است.");
      throw error;
    }
  });

  /**
   * درخواست تغییر نقش به معلم/والد (فاز ۷): کاربر درخواست می‌دهد و ادمین با
   * دلیل تأیید یا رد می‌کند (مسیرهای /v1/admin/role-requests)؛ تا تأیید، نقش
   * عوض نمی‌شود و کاربر عادی با دست‌کاری پروفایل معلم نمی‌شود.
   */
  app.post("/v1/me/role-requests", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(RoleRequestCreateSchema, request.body);
    if (body.role === "teacher") {
      if (!(await readSettingValue(deps.db, "teacher_enabled"))) {
        throw problem({
          status: 503,
          title: "فضای معلم",
          detail: "فضای معلم در حال حاضر توسط مدیریت غیرفعال است.",
        });
      }
    } else if (!(await readSettingValue(deps.db, "parent_enabled"))) {
      throw problem({
        status: 503,
        title: "داشبورد والد",
        detail: "داشبورد والد و لینک فرزند در حال حاضر توسط مدیریت غیرفعال است.",
      });
    }
    const row = await loadUser(deps, user.id);
    if (row.role === body.role) throw conflict("شما همین حالا این نقش را دارید.");
    const pending = await deps.db.query<{ id: string }>(
      `SELECT id FROM role_requests WHERE user_id = $1 AND role = $2 AND status = 'pending' LIMIT 1`,
      [user.id, body.role],
    );
    if (pending.rows[0]) throw conflict("درخواست این نقش قبلاً ثبت شده و در انتظار بررسی است.");
    const inserted = await deps.db.query<{
      id: string;
      role: string;
      note: string | null;
      status: string;
      created_at: string | Date;
    }>(
      `INSERT INTO role_requests (user_id, role, note) VALUES ($1, $2, $3) RETURNING *`,
      [user.id, body.role, body.note ?? null],
    );
    const created = inserted.rows[0];
    if (!created) {
      throw problem({ status: 500, title: "خطای سرور", detail: "ثبت درخواست نقش ناموفق بود." });
    }
    return reply.code(201).send({
      id: created.id,
      role: created.role,
      note: created.note,
      status: created.status,
      createdAt: created.created_at instanceof Date ? created.created_at.toISOString() : String(created.created_at),
    });
  });

  app.get("/v1/me/role-requests", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await deps.db.query<{
      id: string;
      role: string;
      note: string | null;
      status: string;
      review_note: string | null;
      created_at: string | Date;
      reviewed_at: string | Date | null;
    }>(
      `SELECT id, role, note, status, review_note, created_at, reviewed_at
         FROM role_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [user.id],
    );
    return reply.send({
      items: result.rows.map((row) => ({
        id: row.id,
        role: row.role,
        note: row.note,
        status: row.status,
        reviewNote: row.review_note,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        reviewedAt:
          row.reviewed_at instanceof Date
            ? row.reviewed_at.toISOString()
            : row.reviewed_at === null
              ? null
              : String(row.reviewed_at),
      })),
    });
  });

  /** رضایت‌نامه‌های ثبت‌شده برای همین حساب (نسخه و زمان پذیرش). */
  app.get("/v1/me/consents", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const result = await deps.db.query<{
      document: string;
      version: string;
      method: string;
      accepted_at: string | Date;
    }>(
      `SELECT document, version, method, accepted_at
         FROM user_consents WHERE user_id = $1 ORDER BY accepted_at DESC`,
      [user.id],
    );
    return reply.send({
      items: result.rows.map((row) => ({
        document: row.document,
        version: row.version,
        method: row.method,
        acceptedAt: row.accepted_at instanceof Date ? row.accepted_at.toISOString() : String(row.accepted_at),
      })),
    });
  });

  /** ثبت پذیرش یک سند حقوقی؛ تکرار همان نسخه کاری نمی‌کند (idempotent). */
  app.post("/v1/me/consent", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const body = parseInput(ConsentSchema, request.body);
    const inserted = await deps.db.query<{ id: string }>(
      `INSERT INTO user_consents (user_id, document, version, accepted_by, method, ip, user_agent)
       VALUES ($1, $2, $3, $1, 'checkbox', $4::inet, $5)
       ON CONFLICT (user_id, document, version, accepted_by) DO NOTHING
       RETURNING id`,
      [user.id, body.document, body.version, request.ip, request.headers["user-agent"] ?? null],
    );
    return reply.code(inserted.rows[0] ? 201 : 200).send({ ok: true, recorded: Boolean(inserted.rows[0]) });
  });

  /**
   * خروجی دادهٔ شخصی (قابلیت انتقال داده): پروفایل، رضایت‌ها، محتوا و سابقهٔ
   * مالی خود کاربر در یک JSON. هش رمز، کد OTP و نشست‌ها عمداً بیرون می‌مانند.
   */
  app.get("/v1/me/export", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    const row = await loadUser(deps, user.id);
    const plan = await loadPlanCode(deps, user.id);
    const [consents, threads, materials, flashcards, quizAttempts, orders, wallet, support, family, badges, study, challenges] =
      await Promise.all([
        deps.db.query(`SELECT document, version, method, accepted_at FROM user_consents WHERE user_id = $1 ORDER BY accepted_at ASC`, [user.id]),
        deps.db.query(
          `SELECT id, title, mode, created_at, updated_at FROM chat_threads WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at ASC`,
          [user.id],
        ),
        deps.db.query(
          `SELECT id, title, kind, mime, bytes, pages, status, created_at FROM materials WHERE user_id = $1 ORDER BY created_at ASC`,
          [user.id],
        ),
        deps.db.query(
          `SELECT id, front, back, ease, interval_days, due_at, reps, lapses, created_at FROM flashcards WHERE user_id = $1 ORDER BY created_at ASC`,
          [user.id],
        ),
        deps.db.query(
          `SELECT id, quiz_id, started_at, finished_at, score FROM quiz_attempts WHERE user_id = $1 ORDER BY started_at ASC`,
          [user.id],
        ),
        deps.db.query(
          `SELECT id, kind, plan_id, amount_rial, discount_rial, total_rial, status, created_at, paid_at
             FROM orders WHERE user_id = $1 ORDER BY created_at ASC`,
          [user.id],
        ),
        deps.db.query(`SELECT balance_rial FROM wallets WHERE user_id = $1`, [user.id]),
        deps.db.query(
          `SELECT id, category, subject, message, status, admin_note, created_at FROM support_requests WHERE user_id = $1 ORDER BY created_at ASC`,
          [user.id],
        ),
        deps.db.query(
          `SELECT id, parent_user_id, child_user_id, status, created_at, revoked_at
             FROM parent_links WHERE parent_user_id = $1 OR child_user_id = $1 ORDER BY created_at ASC`,
          [user.id],
        ),
        deps.db.query(
          `SELECT b.code, b.title_fa, ub.earned_at
             FROM user_badges ub JOIN badges b ON b.id = ub.badge_id
            WHERE ub.user_id = $1 ORDER BY ub.earned_at ASC`,
          [user.id],
        ),
        deps.db.query(`SELECT day, seconds FROM study_time_daily WHERE user_id = $1 ORDER BY day ASC`, [user.id]),
        deps.db.query(
          `SELECT day, title, status, chosen_index, correct_index, xp_awarded, completed_at
             FROM daily_challenges WHERE user_id = $1 ORDER BY day ASC`,
          [user.id],
        ),
      ]);
    const filename = `dana-export-${new Date().toISOString().slice(0, 10)}.json`;
    reply.header("Content-Disposition", `attachment; filename="${filename}"`);
    return reply.send({
      exportedAt: new Date().toISOString(),
      user: toUser({ ...row, plan }, { includePrivate: true }),
      consents: consents.rows,
      chatThreads: threads.rows,
      materials: materials.rows,
      flashcards: flashcards.rows,
      quizAttempts: quizAttempts.rows,
      orders: orders.rows,
      wallet: wallet.rows[0] ?? null,
      supportRequests: support.rows,
      familyLinks: family.rows,
      badges: badges.rows,
      studyTime: study.rows,
      dailyChallenges: challenges.rows,
    });
  });

  /**
   * حذف حساب (روال سند ۰۴): محتوای کاربر و فایل‌ها حذف، نشست‌ها و کدها پاک،
   * عملگر audit ناشناس و کاربر نرم‌حذف و بی‌هویت می‌شود؛ سفارش‌ها و سوابق مالی
   * با ردیف ناشناس‌شده کاربر می‌مانند. ناشناس‌سازی در پایان است تا خطای میانی
   * امکان تلاش دوباره بدهد.
   */
  app.delete("/v1/me", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    parseInput(MeDeleteSchema, request.body);
    const row = await loadUser(deps, user.id);

    await runInOwnerTx(deps.db, async (tx) => {
      // WP-B09-OWNER-RACE-01: سریال‌سازی حذف حساب با قرارداد قفل مشترک B06-01 (72006001)
      // تا آخرین owner فعال هرگز در رقابت هم‌زمان حذف یا غیرفعال نشود.
      await lockAdminOwnerState(tx);
      const adminMember = await assertNotLastActiveOwner(
        tx,
        user.id,
        "شما آخرین مالک ادمین هستید؛ پیش از حذف حساب، مالک دیگری تعیین کنید.",
      );
      const adminRole = adminMember && !adminMember.revoked_at ? adminMember.role : undefined;

      const files = await tx.query<{ s3_key: string }>(
        `SELECT s3_key FROM materials WHERE user_id = $1`,
        [user.id],
      );

      // WP-B09-STORAGE-RETRY-01-B: ثبت اتمیک درخواست حذف فایل‌های materials در outbox موجود
      // داخل همان تراکنش حذف حساب تا شکست/crash پس از COMMIT هرگز درخواست حذف را گم نکند.
      for (const file of files.rows) {
        await enqueueStorageDeleteOutbox(tx, {
          key: file.s3_key,
          ownerUserId: user.id,
          source: "me.delete",
          sourceTable: "materials",
        });
      }

      await tx.query(`DELETE FROM materials WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM quiz_attempts WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM quizzes WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM chat_threads WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM notifications WHERE user_id = $1`, [user.id]);
      // فاز ۷: رابطه‌ها و گیمیفیکیشن کاربر هم پاک می‌شوند تا لینک/کلاس یتیم نماند.
      await tx.query(
        `DELETE FROM parent_links WHERE parent_user_id = $1 OR child_user_id = $1`,
        [user.id],
      );
      await tx.query(
        `DELETE FROM family_link_codes WHERE child_user_id = $1 OR consumed_by = $1`,
        [user.id],
      );
      await tx.query(`DELETE FROM teacher_classes WHERE teacher_user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM class_members WHERE student_user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM role_requests WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM user_badges WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM streaks WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM daily_challenges WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM study_time_daily WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM teacher_lessons WHERE teacher_user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM user_consents WHERE user_id = $1`, [user.id]);
      await tx.query(`DELETE FROM sessions WHERE user_id = $1`, [user.id]);
      if (row.phone) {
        await tx.query(`DELETE FROM otp_codes WHERE target = $1`, [row.phone]);
      }
      await tx.query(`UPDATE ai_usage SET user_id = NULL WHERE user_id = $1`, [user.id]);
      await writeAudit(tx, {
        actorId: user.id,
        action: "user.account.delete",
        entity: "user",
        entityId: user.id,
        ip: request.ip,
      });
      await tx.query(`UPDATE audit_logs SET actor_id = NULL WHERE actor_id = $1`, [user.id]);
      if (adminRole) {
        await tx.query(
          `UPDATE admin_members SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
          [user.id],
        );
      }
      await tx.query(`UPDATE content_reports SET reporter_id = NULL WHERE reporter_id = $1`, [user.id]);
      await tx.query(`UPDATE content_reports SET handled_by = NULL WHERE handled_by = $1`, [user.id]);
      await tx.query(
        `UPDATE users SET
           name = 'کاربر حذف‌شده',
           phone = NULL,
           email = NULL,
           password_hash = NULL,
           parent_email = NULL,
           parent_consent_at = NULL,
           birth_year = NULL,
            birth_date = NULL,
           grade_level = NULL,
           avatar = NULL,
           deleted_at = now(),
           updated_at = now()
         WHERE id = $1`,
        [user.id],
      );
    });

    clearRefreshCookie(reply, env);
    return reply.code(204).send();
  });
}
