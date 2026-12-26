import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { RouteDeps } from "../app.js";
import { getOutboxStorageMetrics } from "../lib/outboxStorageCleanup.js";
import { notFound, unauthorized } from "../lib/problem.js";

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function extractBearer(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match?.[1]?.trim() ?? null;
}

/**
 * مسیرهای عملیاتی فاز ۹ (سند ۲۰ §۱۶٫۴):
 * - GET /metrics: خروجی Prometheus. اگر METRICS_TOKEN تنظیم شده باشد فقط با
 *   Bearer همان توکن؛ در production بدون توکن ۴۰۴ (بسته)؛ در توسعه/تست باز است
 *   تا اسکرپ محلی و k6/مونیتورینگ بدون راز کار کند.
 * - GET /v1/admin/ops/health: خلاصهٔ سلامت و صف‌ها برای پنل ادمین (ops.read).
 */
export async function registerOpsRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, env, metrics } = deps;

  app.get("/metrics", async (request, reply) => {
    const token = env.METRICS_TOKEN;
    if (token) {
      const provided = extractBearer(request.headers.authorization);
      if (!provided) throw unauthorized("توکن متریک‌ها ارسال نشده است.");
      if (!safeTokenEquals(provided, token)) throw unauthorized("توکن متریک‌ها معتبر نیست.");
    } else if (env.NODE_ENV === "production") {
      throw notFound("این مسیر وجود ندارد.");
    }
    // بررسی سلامت دیتابیس در لحظهٔ اسکرپ (تأخیر و وضعیت).
    const started = performance.now();
    let dbUp = 1;
    try {
      await db.query("SELECT 1");
    } catch {
      dbUp = 0;
    }
    const latency = performance.now() - started;
    metrics.setGauge("dana_db_up", dbUp);
    metrics.setGauge("dana_db_probe_latency_seconds", latency / 1000);
    reply.header("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    reply.header("Cache-Control", "no-store");
    return reply.send(metrics.render());
  });

  app.get(
    "/v1/admin/ops/health",
    { preHandler: [app.authenticate, app.requireAdmin("ops.read")] },
    async (_request, reply) => {
      const started = performance.now();
      let dbOk = true;
      let dbLatencyMs = 0;
      try {
        await db.query("SELECT 1");
        dbLatencyMs = Math.round((performance.now() - started) * 100) / 100;
      } catch {
        dbOk = false;
      }
      const safeCount = async (sql: string): Promise<number> => {
        try {
          const result = await db.query<{ count: number }>(sql);
          return Number(result.rows[0]?.count ?? 0);
        } catch {
          return -1;
        }
      };
      const [
        pendingPayments,
        activeSubscriptions,
        activeExams,
        archivedExams,
        pendingArchiveRequests,
        importJobsPending,
        importJobsFailed,
        inProgressAttempts,
        outboxPending,
        storageCleanup,
      ] = await Promise.all([
        safeCount(`SELECT count(*)::int AS count FROM payments WHERE status IN ('created', 'redirected', 'callback_received')`),
        safeCount(`SELECT count(*)::int AS count FROM subscriptions WHERE status = 'active'`),
        safeCount(`SELECT count(*)::int AS count FROM official_exams WHERE deleted_at IS NULL AND is_active = true`),
        safeCount(`SELECT count(*)::int AS count FROM official_exams WHERE deleted_at IS NOT NULL`),
        safeCount(`SELECT count(*)::int AS count FROM content_exam_archive_requests WHERE status = 'pending'`),
        safeCount(`SELECT count(*)::int AS count FROM content_import_jobs WHERE status IN ('queued', 'processing')`),
        safeCount(`SELECT count(*)::int AS count FROM content_import_jobs WHERE status = 'failed'`),
        safeCount(`SELECT count(*)::int AS count FROM official_exam_attempts WHERE status = 'in_progress'`),
        safeCount(`SELECT count(*)::int AS count FROM outbox WHERE processed_at IS NULL`),
        getOutboxStorageMetrics(db),
      ]);
      const memory = process.memoryUsage();
      return reply.send({
        status: dbOk ? "ok" : "degraded",
        time: new Date().toISOString(),
        db: { ok: dbOk, latencyMs: dbLatencyMs },
        process: {
          uptimeSeconds: Math.floor(process.uptime()),
          nodeVersion: process.version,
          rssBytes: memory.rss,
          heapUsedBytes: memory.heapUsed,
        },
        payments: { pending: pendingPayments, activeSubscriptions },
        archive: {
          activeExams,
          archivedExams,
          pendingArchiveRequests,
          inProgressAttempts,
        },
        imports: { pending: importJobsPending, failed: importJobsFailed },
        notifications: { outboxPending },
        storageCleanup,
        queues: {
          transport: "redis-bullmq",
          names: ["dana-materials", "dana-media", "dana-content"],
        },
      });
    },
  );
}
