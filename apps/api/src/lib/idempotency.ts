import type { FastifyRequest } from "fastify";

/** هدر Idempotency-Key برای POSTهای مالی. */
export function idempotencyKey(request: FastifyRequest): string | null {
  const header = request.headers["idempotency-key"];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || value.trim().length === 0) return null;
  return value.trim().slice(0, 100);
}
