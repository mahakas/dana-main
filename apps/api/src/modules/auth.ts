import { randomUUID } from "node:crypto";
import { OtpSchema, PhoneSchema } from "@dana/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { isUniqueViolation } from "../db.js";
import { ACCESS_TOKEN_TYP, currentUser } from "../lib/auth.js";
import { generateOtp, hashOtp, verifyOtpHash } from "../lib/otp.js";
import { burnPasswordTime, hashPassword, verifyPassword } from "../lib/password.js";
import { conflict, forbidden, problem, tooManyRequests, unauthorized } from "../lib/problem.js";
import { readSettingValue } from "../lib/settings.js";
import {
  REFRESH_COOKIE_NAME,
  claimSessionForRotation,
  clearRefreshCookie,
  createSession,
  hashRefreshToken,
  revokeAllSessions,
  revokeSessionById,
  revokeSessionByTokenHash,
  sessionMetaFromRequest,
  setRefreshCookie,
} from "../lib/sessions.js";
import { toUser, type UserRow } from "../lib/serialize.js";
import { parseInput } from "../lib/validate.js";

const OtpRequestSchema = z.object({ phone: PhoneSchema });
const OtpVerifySchema = z.object({ phone: PhoneSchema, code: OtpSchema });

const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200, "ایمیل حداکثر ۲۰۰ نویسه است")
  .email("ایمیل معتبر نیست");

const EmailRegisterSchema = z.object({
  name: z.string().trim().min(1, "نام نباید خالی باشد").max(80, "نام حداکثر ۸۰ نویسه است"),
  email: EmailSchema,
  password: z
    .string()
    .min(8, "رمز عبور باید حداقل ۸ نویسه باشد")
    .max(200, "رمز عبور حداکثر ۲۰۰ نویسه است"),
});

const EmailLoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, "رمز عبور را وارد کنید").max(200),
});

/** حداکثر تلاش ناموفق رمز و مدت قفل (OWASP Authentication: محدودسازی تلاش). */
const PASSWORD_MAX_FAILED = 5;
const PASSWORD_LOCK_MINUTES = 15;

interface OtpRow {
  id: string;
  code_hash: string;
  attempts: number;
  expires_at: string | Date;
}

interface EmailUserRow extends UserRow {
  password_hash?: string | null;
  password_failed_attempts?: number | null;
  password_locked_until?: string | Date | null;
}

interface RefreshSessionRow {
  id: string;
  user_id: string;
  expires_at: string | Date;
  revoked_at: string | Date | null;
  role: string;
  is_suspended: boolean | null;
  deleted_at: string | Date | null;
}

/**
 * مهلت مسابقه دو تب: استفاده از توکن تازه‌ابطال‌شده تا ۳۰ ثانیه سرقت تلقی نمی‌شود؛
 * بعد از آن، استفاده دوباره (RFC 9700 §4.14) یعنی سرقت و همه نشست‌ها باطل می‌شوند.
 */
const REUSE_GRACE_MS = 30_000;

export async function registerAuthRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env } = deps;

  // مدت نشست از رجیستری تنظیم‌های ادمین می‌آید (روز → ثانیه) تا بدون ری‌استارت
  // قابل تغییر باشد؛ هر تمدید، مهلت را از نو می‌شمارد.
  async function readSessionTtlSeconds(): Promise<number> {
    return (await readSettingValue(db, "session_ttl_days")) * 86_400;
  }

  async function readAuthMethods(): Promise<{ sms: boolean; email: boolean }> {
    return {
      sms: await readSettingValue(db, "auth_sms_enabled"),
      email: await readSettingValue(db, "auth_email_enabled"),
    };
  }

  /** ساخت نشست تازه، کوکی refresh و توکن دسترسی؛ مشترک بین OTP و ایمیل/رمز. */
  async function issueSession(
    user: UserRow,
    request: FastifyRequest,
    reply: FastifyReply,
  ) {
    const sessionTtlSeconds = await readSessionTtlSeconds();
    const refreshToken = await createSession(
      db,
      env,
      user.id,
      sessionMetaFromRequest(request),
      sessionTtlSeconds,
    );
    setRefreshCookie(reply, env, refreshToken, sessionTtlSeconds);
    const accessToken = app.jwt.sign(
      { sub: user.id, role: user.role, jti: randomUUID() },
      { header: { alg: "HS256", typ: ACCESS_TOKEN_TYP } },
    );
    return reply.send({
      accessToken,
      expiresIn: env.ACCESS_TTL_SECONDS,
      user: toUser(user),
    });
  }

  // روش‌های ورود فعال برای صفحه ورود (بدون نشست): ادمین از تنظیمات روشن/خاموش می‌کند.
  app.get("/v1/auth/methods", async (_request, reply) => {
    return reply.send(await readAuthMethods());
  });

  app.post("/v1/auth/email/register", async (request, reply) => {
    const body = parseInput(EmailRegisterSchema, request.body);
    if (!(await readSettingValue(db, "auth_email_enabled"))) {
      throw forbidden("ورود با ایمیل و رمز عبور در حال حاضر غیرفعال است.");
    }

    let row: UserRow | undefined;
    try {
      const passwordHash = await hashPassword(body.password);
      const inserted = await db.query<UserRow>(
        `INSERT INTO users (email, password_hash, name, email_verified_at)
         VALUES ($1, $2, $3, now())
         RETURNING *`,
        [body.email, passwordHash, body.name],
      );
      row = inserted.rows[0];
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict("این ایمیل قبلاً ثبت شده است؛ وارد شوید یا ایمیل دیگری بدهید.");
      }
      throw error;
    }
    if (!row) {
      throw problem({ status: 500, title: "خطای سرور", detail: "ساخت حساب کاربری ناموفق بود." });
    }
    return issueSession(row, request, reply);
  });

  app.post("/v1/auth/email/login", async (request, reply) => {
    const body = parseInput(EmailLoginSchema, request.body);
    if (!(await readSettingValue(db, "auth_email_enabled"))) {
      throw forbidden("ورود با ایمیل و رمز عبور در حال حاضر غیرفعال است.");
    }

    const found = await db.query<EmailUserRow>(
      `SELECT * FROM users WHERE email = $1 LIMIT 1`,
      [body.email],
    );
    const user = found.rows[0];
    if (!user || !user.password_hash) {
      // زمان پاسخ برای ایمیل ناموجود شبیه ایمیل موجود باشد تا ایمیل‌ها شمارش نشوند.
      await burnPasswordTime(body.password);
      throw unauthorized("ایمیل یا رمز عبور درست نیست.");
    }
    if (user.password_locked_until && new Date(user.password_locked_until).getTime() > Date.now()) {
      reply.header("Retry-After", String(PASSWORD_LOCK_MINUTES * 60));
      throw tooManyRequests(
        `به دلیل تلاش‌های ناموفق زیاد، ورود این حساب موقتاً قفل است؛ ${PASSWORD_LOCK_MINUTES} دقیقه بعد دوباره تلاش کنید.`,
      );
    }
    if (!(await verifyPassword(body.password, user.password_hash))) {
      // افزایش اتمیک تلاش و قفل موقت پس از رسیدن به سقف.
      await db.query(
        `UPDATE users SET
           password_failed_attempts = CASE
             WHEN password_failed_attempts + 1 >= $2 THEN 0
             ELSE password_failed_attempts + 1 END,
           password_locked_until = CASE
             WHEN password_failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3)
             ELSE password_locked_until END,
           updated_at = now()
         WHERE id = $1`,
        [user.id, PASSWORD_MAX_FAILED, PASSWORD_LOCK_MINUTES],
      );
      throw unauthorized("ایمیل یا رمز عبور درست نیست.");
    }
    if (user.is_suspended || user.deleted_at) {
      throw problem({
        status: 403,
        title: "دسترسی مجاز نیست",
        detail: "حساب شما تعلیق یا حذف شده است.",
      });
    }
    if ((user.password_failed_attempts ?? 0) > 0 || user.password_locked_until) {
      await db.query(
        `UPDATE users SET password_failed_attempts = 0, password_locked_until = NULL, updated_at = now()
         WHERE id = $1`,
        [user.id],
      );
    }
    return issueSession(user, request, reply);
  });

  app.post("/v1/auth/otp/request", async (request, reply) => {
    const body = parseInput(OtpRequestSchema, request.body);

    if (!(await readSettingValue(db, "auth_sms_enabled"))) {
      throw forbidden("ورود با کد پیامکی در حال حاضر غیرفعال است؛ از روش‌های دیگر ورود استفاده کنید.");
    }

    if (await readSettingValue(db, "maintenance_mode")) {
      throw problem({
        status: 503,
        title: "تعمیر در حال انجام است",
        detail: "ورود با کد پیامکی موقتاً بسته است؛ کمی بعد تلاش کنید.",
      });
    }

    // پارامترهای OTP تنظیم زمان‌اجرای ادمین‌اند (رجیستری settings)؛ پیش‌فرض‌ها
    // همان رفتار قبلی‌اند: اعتبار ۵ دقیقه، سقف ۱۰ کد در ساعت برای هر IP، ۳ کد در ۱۰ دقیقه برای هر شماره.
    const otpTtlSeconds = await readSettingValue(db, "otp_ttl_seconds");
    const otpIpLimitPerHour = await readSettingValue(db, "otp_ip_limit_per_hour");
    const otpPhoneCodesPer10Min = await readSettingValue(db, "otp_phone_codes_per_10min");

    // سقف هر IP در ساعت (سند ۱۱): IP روی هر کد ثبت می‌شود.
    const ipWindow = Math.max(otpTtlSeconds, 3600 - otpTtlSeconds);
    const ipRecent = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM otp_codes
       WHERE ip = $1 AND purpose = 'login' AND expires_at > now() - make_interval(secs => $2)`,
      [request.ip, ipWindow],
    );
    if ((ipRecent.rows[0]?.count ?? 0) >= otpIpLimitPerHour) {
      reply.header("Retry-After", "3600");
      throw tooManyRequests("تعداد کدهای درخواستی از این شبکه زیاد است؛ یک ساعت بعد دوباره تلاش کنید.");
    }

    // حداکثر کد برای هر شماره در ۱۰ دقیقه (تنظیم ادمین، پیش‌فرض ۳؛ بر اساس عمر کدها).
    const recent = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM otp_codes
       WHERE target = $1 AND purpose = 'login' AND expires_at > now() - make_interval(secs => $2)`,
      [body.phone, Math.max(otpTtlSeconds, 600 - otpTtlSeconds)],
    );
    if ((recent.rows[0]?.count ?? 0) >= otpPhoneCodesPer10Min) {
      reply.header("Retry-After", "600");
      throw tooManyRequests("تعداد کدهای ارسالی زیاد است؛ چند دقیقه بعد دوباره تلاش کنید.");
    }

    const isProduction = env.NODE_ENV === "production";
    // در production بدون ارائه‌دهندهٔ واقعی پیامک، کد ساخته نمی‌شود؛ کاربر نباید منتظر پیامکی بماند که نمی‌آید.
    if (isProduction && !deps.sms.isReal) {
      request.log.error("SMS provider is not configured in production");
      throw problem({
        status: 503,
        title: "ارسال کد ممکن نیست",
        detail: "سرویس پیامک هنوز آماده نیست؛ کمی بعد دوباره تلاش کنید.",
      });
    }
    const code = isProduction ? generateOtp() : env.OTP_DEV_CODE;
    const codeHash = await hashOtp(code);
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO otp_codes (target, code_hash, purpose, ip, expires_at)
       VALUES ($1, $2, 'login', $3, now() + make_interval(secs => $4))
       RETURNING id`,
      [body.phone, codeHash, request.ip, otpTtlSeconds],
    );

    if (!isProduction) {
      request.log.info({ phone: body.phone.slice(0, 4) + "***", code }, "کد یک‌بارمصرف (فقط توسعه)");
      return reply.send({ expiresIn: otpTtlSeconds, devCode: code });
    }
    try {
      await deps.sms.send(body.phone, `کد ورود شما به دانا: ${code}`);
    } catch (error) {
      // کد ارسال‌نشده نباید معتبر بماند.
      await db.query(`UPDATE otp_codes SET consumed_at = now() WHERE id = $1`, [
        inserted.rows[0]?.id,
      ]);
      request.log.error({ err: error }, "SMS delivery failed");
      throw problem({
        status: 503,
        title: "ارسال کد ممکن نیست",
        detail: "ارسال پیامک ناموفق بود؛ کمی بعد دوباره تلاش کنید.",
      });
    }
    return reply.send({ expiresIn: otpTtlSeconds });
  });

  app.post("/v1/auth/otp/verify", async (request, reply) => {
    const body = parseInput(OtpVerifySchema, request.body);

    if (!(await readSettingValue(db, "auth_sms_enabled"))) {
      throw forbidden("ورود با کد پیامکی در حال حاضر غیرفعال است؛ از روش‌های دیگر ورود استفاده کنید.");
    }

    const otpResult = await db.query<OtpRow>(
      `SELECT id, code_hash, attempts, expires_at FROM otp_codes
       WHERE target = $1 AND purpose = 'login' AND consumed_at IS NULL
       ORDER BY expires_at DESC LIMIT 1`,
      [body.phone],
    );
    const otp = otpResult.rows[0];
    if (!otp || new Date(otp.expires_at).getTime() < Date.now()) {
      throw unauthorized("کد تأیید منقضی شده یا وجود ندارد؛ کد جدید بگیرید.");
    }
    const otpMaxAttempts = await readSettingValue(db, "otp_max_attempts");
    if (otp.attempts >= otpMaxAttempts) {
      await db.query(`UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL`, [otp.id]);
      throw unauthorized("تعداد تلاش‌های ناموفق زیاد است؛ کد جدید بگیرید.");
    }
    if (!(await verifyOtpHash(body.code, otp.code_hash))) {
      // افزایش اتمیک و سقف‌دار تلاش: درخواست‌های هم‌زمان نمی‌توانند از سقف عبور کنند.
      const incremented = await db.query<{ attempts: number }>(
        `UPDATE otp_codes SET attempts = attempts + 1
          WHERE id = $1 AND consumed_at IS NULL AND attempts < $2
          RETURNING attempts`,
        [otp.id, otpMaxAttempts],
      );
      if (!incremented.rows[0]) {
        await db.query(`UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL`, [otp.id]);
        throw unauthorized("تعداد تلاش‌های ناموفق زیاد است؛ کد جدید بگیرید.");
      }
      throw unauthorized("کد وارد شده صحیح نیست.");
    }
    // مصرف اتمیک کد: از دو درخواست هم‌زمان با یک کد درست فقط یکی وارد می‌شود.
    const consumed = await db.query<{ id: string }>(
      `UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id`,
      [otp.id],
    );
    if (!consumed.rows[0]) {
      throw unauthorized("کد تأیید منقضی شده یا وجود ندارد؛ کد جدید بگیرید.");
    }

    const userResult = await db.query<UserRow>(
      `INSERT INTO users (phone, name, phone_verified_at)
       VALUES ($1, '', now())
       ON CONFLICT (phone) DO UPDATE SET phone_verified_at = now()
       RETURNING *`,
      [body.phone],
    );
    const user = userResult.rows[0];
    if (!user) {
      throw problem({ status: 500, title: "خطای سرور", detail: "ساخت حساب کاربری ناموفق بود." });
    }
    if (user.is_suspended || user.deleted_at) {
      throw problem({
        status: 403,
        title: "دسترسی مجاز نیست",
        detail: "حساب شما تعلیق یا حذف شده است.",
      });
    }

    return issueSession(user, request, reply);
  });

  // تمدید نشست: refresh چرخشی؛ هر استفاده، توکن قبلی را باطل و توکن تازه صادر می‌کند.
  app.post("/v1/auth/refresh", async (request, reply) => {
    const token = request.cookies?.[REFRESH_COOKIE_NAME];
    if (!token) throw unauthorized();

    const sessionResult = await db.query<RefreshSessionRow>(
      `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, u.role, u.is_suspended, u.deleted_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.refresh_hash = $1`,
      [hashRefreshToken(token)],
    );
    const session = sessionResult.rows[0];
    if (!session) {
      clearRefreshCookie(reply, env);
      throw unauthorized();
    }
    if (session.revoked_at) {
      const revokedAt = new Date(session.revoked_at).getTime();
      if (Date.now() - revokedAt > REUSE_GRACE_MS) {
        // استفاده دوباره از توکن چرخیده پس از مهلت مسابقه: نشانه سرقت؛ همه نشست‌های کاربر باطل.
        await revokeAllSessions(db, session.user_id);
        clearRefreshCookie(reply, env);
      }
      throw unauthorized();
    }
    if (new Date(session.expires_at).getTime() < Date.now()) {
      await revokeSessionById(db, session.id);
      clearRefreshCookie(reply, env);
      throw unauthorized();
    }
    if (session.is_suspended || session.deleted_at) {
      await revokeAllSessions(db, session.user_id);
      clearRefreshCookie(reply, env);
      throw unauthorized();
    }

    // چرخش اتمیک: در درخواست هم‌زمان با یک توکن فقط یکی برنده می‌شود.
    if (!(await claimSessionForRotation(db, session.id))) throw unauthorized();
    const sessionTtlSeconds = await readSessionTtlSeconds();
    const refreshToken = await createSession(
      db,
      env,
      session.user_id,
      sessionMetaFromRequest(request),
      sessionTtlSeconds,
    );
    setRefreshCookie(reply, env, refreshToken, sessionTtlSeconds);
    const accessToken = app.jwt.sign(
      { sub: session.user_id, role: session.role, jti: randomUUID() },
      { header: { alg: "HS256", typ: ACCESS_TOKEN_TYP } },
    );
    return reply.send({ accessToken, expiresIn: env.ACCESS_TTL_SECONDS });
  });

  // خروج از نشست جاری: همان نشست سمت سرور باطل و کوکی پاک می‌شود.
  app.post("/v1/auth/logout", async (request, reply) => {
    const token = request.cookies?.[REFRESH_COOKIE_NAME];
    if (token) {
      await revokeSessionByTokenHash(db, hashRefreshToken(token));
    }
    clearRefreshCookie(reply, env);
    return reply.code(204).send();
  });

  // خروج از همه دستگاه‌ها: ابطال همه نشست‌های کاربر.
  app.post("/v1/auth/logout-all", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = currentUser(request);
    await revokeAllSessions(db, user.id);
    clearRefreshCookie(reply, env);
    return reply.code(204).send();
  });
}
