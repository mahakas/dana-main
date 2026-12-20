import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "../db.js";
import type { Env } from "../env.js";

/**
 * نشست سمت سرور برای refresh چرخشی (سند ۱۱ و RFC 9700 §4.14):
 * توکن تصادفی ۲۵۶ بیتی فقط به‌صورت هش SHA-256 در جدول sessions می‌ماند؛
 * خام آن هرگز ذخیره نمی‌شود. کوکی httpOnly با مسیر باریک /v1/auth است.
 */
export const REFRESH_COOKIE_NAME = "dana_refresh";
const REFRESH_COOKIE_PATH = "/v1/auth";

export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function cookieBase(env: Env) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: REFRESH_COOKIE_PATH,
    secure: env.NODE_ENV === "production",
  };
}

export function setRefreshCookie(
  reply: FastifyReply,
  env: Env,
  token: string,
  ttlSeconds: number = env.REFRESH_TTL_SECONDS,
): void {
  reply.setCookie(REFRESH_COOKIE_NAME, token, { ...cookieBase(env), maxAge: ttlSeconds });
}

export function clearRefreshCookie(reply: FastifyReply, env: Env): void {
  reply.clearCookie(REFRESH_COOKIE_NAME, cookieBase(env));
}

export interface SessionMeta {
  userAgent: string | null;
  ip: string | null;
}

export function sessionMetaFromRequest(request: FastifyRequest): SessionMeta {
  const ua = request.headers["user-agent"];
  return {
    userAgent: typeof ua === "string" ? ua.slice(0, 500) : null,
    ip: request.ip ?? null,
  };
}

/** ساخت نشست تازه و برگرداندن توکن خام (فقط همین‌جا دیده می‌شود). */
export async function createSession(
  db: Db,
  env: Env,
  userId: string,
  meta: SessionMeta,
  ttlSeconds: number = env.REFRESH_TTL_SECONDS,
): Promise<string> {
  const token = generateRefreshToken();
  await db.query(
    `INSERT INTO sessions (user_id, refresh_hash, user_agent, ip, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [userId, hashRefreshToken(token), meta.userAgent, meta.ip, ttlSeconds],
  );
  return token;
}

export async function revokeSessionById(db: Db, sessionId: string): Promise<void> {
  await db.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1`, [sessionId]);
}

/**
 * مصرف اتمیک نشست برای چرخش refresh: فقط یک درخواست هم‌زمان برنده می‌شود و
 * درخواست بازنده (مثلاً دو تب با یک توکن) دیگر نمی‌تواند نشست تازه بسازد.
 */
export async function claimSessionForRotation(db: Db, sessionId: string): Promise<boolean> {
  const result = await db.query<{ id: string }>(
    `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id`,
    [sessionId],
  );
  return result.rows.length > 0;
}

/** ابطال همه نشست‌های فعال کاربر (خروج از همه دستگاه‌ها یا تشخیص سرقت توکن). */
export async function revokeAllSessions(db: Db, userId: string): Promise<void> {
  await db.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
}

export async function revokeSessionByTokenHash(db: Db, tokenHash: string): Promise<void> {
  await db.query(`UPDATE sessions SET revoked_at = now() WHERE refresh_hash = $1 AND revoked_at IS NULL`, [tokenHash]);
}
