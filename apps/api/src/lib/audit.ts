import type { Db } from "../db.js";

export interface AuditInput {
  actorId: string | null;
  action: string;
  entity?: string;
  entityId?: string;
  /** شامل reason اجباری هدر X-Admin-Reason */
  diff?: unknown;
  ip?: string;
}

/** درج رکورد تغییرناپذیر audit؛ فقط INSERT. */
export async function writeAudit(db: Db, input: AuditInput): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (actor_id, action, entity, entity_id, diff, ip)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      input.actorId,
      input.action,
      input.entity ?? null,
      input.entityId ?? null,
      JSON.stringify(input.diff ?? {}),
      input.ip ?? null,
    ],
  );
}

/**
 * IP مشتری فقط از `request.ip` فست‌آی می‌آید که خودش TRUST_PROXY را رعایت می‌کند.
 * هدر خام X-Forwarded-For هرگز مستقیم خوانده نمی‌شود تا کلاینت نتواند IP ثبت‌شده
 * در audit را جعل کند (وقتی TRUST_PROXY=false، مقدار همان IP اتصال است).
 */
export function clientIp(_headers: Record<string, string | string[] | undefined>, fallback?: string): string | undefined {
  return fallback;
}
