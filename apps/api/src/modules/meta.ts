import type { FastifyInstance } from "fastify";
import type { RouteDeps } from "../app.js";
import { readSettingValue } from "../lib/settings.js";
import { listPlans } from "./billing.js";

/** مسیرهای عمومی کاتالوگ مطابق specs/openapi.yaml. */
export async function registerMetaRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const health = async (_request: unknown, reply: { code: (status: number) => { send: (body: unknown) => unknown }; send: (body: unknown) => unknown }) => {
    try {
      await deps.db.query("SELECT 1");
      return reply.send({ status: "ok", db: "ok" });
    } catch {
      return reply
        .code(503)
        .send({ status: "error", db: "unavailable", detail: "دیتابیس در دسترس نیست" });
    }
  };
  app.get("/v1/health", health);
  app.get("/health", health);

  app.get("/v1/meta/plans", async (_request, reply) => {
    const { items } = await listPlans(deps.db);
    return reply.send(items);
  });

  app.get("/v1/meta/locales", async (_request, reply) => {
    const englishEnabled = await readSettingValue(deps.db, "english_enabled");
    return reply.send({
      defaultLocale: "fa",
      locales: englishEnabled ? ["fa", "en"] : ["fa"],
    });
  });

  app.get("/v1/meta/materials-upload", async (_request, reply) => {
    const progressEnabled = await readSettingValue(deps.db, "materials_upload_progress_enabled");
    const mediaProgressEnabled = await readSettingValue(deps.db, "media_upload_progress_enabled");
    const presignedEnabled =
      (await readSettingValue(deps.db, "materials_presigned_upload_enabled")) &&
      deps.storage.presignedConfigured;
    return reply.send({ progressEnabled, mediaProgressEnabled, presignedEnabled });
  });

  app.get("/v1/meta/chat", async (_request, reply) => {
    const voiceInputEnabled = await readSettingValue(deps.db, "media_stt_enabled");
    return reply.send({ voiceInputEnabled });
  });

  // وضعیت قابلیت‌های فاز ۷ برای وب (بدون نیاز به ورود) تا صفحه‌ها و کارت
  // گیمیفیکیشن پروفایل بدانند چه چیزی را نشان بدهند؛ اعمال واقعی سمت سرور است.
  app.get("/v1/meta/parent-teacher", async (_request, reply) => {
    const [
      parentEnabled,
      teacherEnabled,
      gamificationEnabled,
      subscriptionTransferEnabled,
      dailyChallengeEnabled,
      studyTimeEnabled,
      teacherLessonsEnabled,
      weeklyDigestEnabled,
    ] = await Promise.all([
      readSettingValue(deps.db, "parent_enabled"),
      readSettingValue(deps.db, "teacher_enabled"),
      readSettingValue(deps.db, "gamification_enabled"),
      readSettingValue(deps.db, "family_subscription_transfer_enabled"),
      readSettingValue(deps.db, "daily_challenge_enabled"),
      readSettingValue(deps.db, "study_time_enabled"),
      readSettingValue(deps.db, "teacher_lessons_enabled"),
      readSettingValue(deps.db, "parent_weekly_digest_enabled"),
    ]);
    return reply.send({
      parentEnabled,
      teacherEnabled,
      gamificationEnabled,
      subscriptionTransferEnabled,
      dailyChallengeEnabled,
      studyTimeEnabled,
      teacherLessonsEnabled,
      weeklyDigestEnabled,
    });
  });

  // Digital Asset Links برای TWA (سند ۰۶): اثر انگشت‌های عمومی از تنظیم
  // قابل کنترل ادمین می‌آیند و کلید خصوصی کی‌استور هرگز در سرور نیست.
  app.get("/v1/meta/assetlinks", async (_request, reply) => {
    const raw = await readSettingValue(deps.db, "android_assetlinks_fingerprints");
    const fingerprints = Array.from(
      new Set(
        raw
          .split(/[\s,]+/)
          .map((value) => value.trim().toUpperCase())
          .filter((value) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value)),
      ),
    );
    const body =
      fingerprints.length === 0
        ? []
        : [
            {
              relation: ["delegate_permission/common.handle_all_urls"],
              target: {
                namespace: "android_app",
                package_name: deps.env.ANDROID_PACKAGE_NAME,
                sha256_cert_fingerprints: fingerprints,
              },
            },
          ];
    reply.header("Cache-Control", "public, max-age=300");
    return reply.send(body);
  });

  app.get("/v1/meta/exam-archive", async (_request, reply) => {
    const [enabled, progressEnabled, maxImportMb] = await Promise.all([
      readSettingValue(deps.db, "exam_archive_enabled"),
      readSettingValue(deps.db, "content_import_progress_enabled"),
      readSettingValue(deps.db, "content_import_max_mb"),
    ]);
    return reply.send({ enabled, importProgressEnabled: progressEnabled, importMaxMb: maxImportMb });
  });

  app.get("/v1/meta/subjects", async (_request, reply) => {
    const result = await deps.db.query<{ id: string; name_fa: string }>(
      `SELECT * FROM subjects ORDER BY order_idx ASC`,
    );
    return reply.send(result.rows.map((row) => ({ id: row.id, title: row.name_fa, grades: [] })));
  });
}
