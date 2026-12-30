import { describe, expect, it } from "vitest";
import { readSettingValue } from "../lib/settings.js";
import {
  THREAD_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  makeTestApp,
  threadRow,
  userRow,
} from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (role: string) => (sql: string) =>
  sql.includes("FROM admin_members") ? { rows: [{ role }] } : undefined;

describe("تنظیم‌های زمان‌اجرای ادمین", () => {
  it("خواندن تنظیم بدون ردیف DB پیش‌فرض رجیستری را برمی‌گرداند و با خطای DB نمی‌خوابد", async () => {
    const empty = fakeDb(() => ({ rows: [] }));
    await expect(readSettingValue(empty, "maintenance_mode")).resolves.toBe(false);
    await expect(readSettingValue(empty, "ai_chat_enabled")).resolves.toBe(true);
    await expect(readSettingValue(empty, "chat_max_tokens")).resolves.toBe(1500);

    const broken = fakeDb(() => undefined);
    await expect(readSettingValue(broken, "ai_chat_enabled")).resolves.toBe(true);
  });

  it("فهرست تنظیم‌ها پیش‌فرض همه کلیدهای رجیستری را برمی‌گرداند", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"), () =>
      ({ rows: [] }),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/settings",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const items = response.json() as { key: string; value: boolean }[];
    expect(items.map((item) => item.key)).toEqual([
      "maintenance_mode",
      "auth_sms_enabled",
      "auth_email_enabled",
      "ai_chat_enabled",
      "ai_prompt_injection_block_enabled",
      "ai_response_cache_enabled",
      "ai_response_cache_ttl_minutes",
      "ai_quiz_enabled",
      "english_enabled",
      "chat_max_tokens",
      "quiz_max_tokens",
      "otp_ttl_seconds",
      "otp_max_attempts",
      "otp_phone_codes_per_10min",
      "otp_ip_limit_per_hour",
      "session_ttl_days",
      "chat_pinning_enabled",
      "materials_upload_enabled",
      "materials_upload_progress_enabled",
      "rag_embeddings_enabled",
      "materials_presigned_upload_enabled",
      "materials_processing_queue_enabled",
      "rag_chunk_max_tokens",
      "rag_chunk_overlap_tokens",
      "chat_sources_enabled",
      "materials_text_edit_enabled",
      "materials_scanned_pdf_ocr_enabled",
      "materials_scanned_pdf_max_pages",
      "rag_hybrid_search_enabled",
      "rag_query_rewrite_enabled",
      "rag_rerank_enabled",
      "exam_prep_enabled",
      "exam_prep_max_tokens",
      "flashcards_enabled",
      "quiz_essay_grading_enabled",
      "quiz_essay_grading_max_tokens",
      "flashcard_first_interval_days",
      "flashcard_scheduler",
      "flashcard_desired_retention",
      "flashcard_second_interval_days",
      "mastery_learning_threshold",
      "mastery_mastered_threshold",
      "exam_prep_sharing_enabled",
      "mock_exam_enabled",
      "mock_exam_max_tokens",
      "mock_exam_default_duration_min",
      "oral_exam_enabled",
      "oral_exam_max_tokens",
      "podcasts_enabled",
      "podcast_max_tokens",
      "media_stt_enabled",
      "media_processing_queue_enabled",
      "media_upload_progress_enabled",
      "media_audio_max_mb",
      "media_audio_max_seconds",
      "media_audio_retention_days",
      "podcast_retention_days",
      "whiteboard_enabled",
      "payments_enabled",
      "card_to_card_enabled",
      "wallet_topup_enabled",
      "payment_pending_expiry_minutes",
      "reconciliation_enabled",
      "invoice_vat_percent",
      "parent_enabled",
      "teacher_enabled",
      "gamification_enabled",
      "family_subscription_transfer_enabled",
      "family_link_code_ttl_minutes",
      "family_link_code_max_attempts",
      "daily_challenge_enabled",
      "daily_challenge_xp",
      "daily_challenge_max_tokens",
      "study_time_enabled",
      "study_heartbeat_max_seconds",
      "teacher_lessons_enabled",
      "teacher_lesson_max_tokens",
      "teacher_lesson_quiz_questions",
      "parent_weekly_digest_enabled",
      "parent_weekly_digest_email_enabled",
      "parent_weekly_digest_interval_days",
      "parent_safety_alerts_enabled",
      "parent_consent_email_enabled",
      "android_assetlinks_fingerprints",
      "iap_enabled",
      "iap_require_developer_payload",
      "iap_product_map",
      "exam_archive_enabled",
      "exam_archive_max_attempts_per_day",
      "content_import_progress_enabled",
      "content_import_max_mb",
      "school_import_max_mb",
      "school_storage_quota_mb",
      "notebook_enabled",
      "notebook_max_notes",
      "notebook_export_enabled",
      "mistakes_enabled",
      "mistakes_practice_max_questions",
      "mistakes_resolve_streak",
      "counsel_enabled",
      "counsel_demo_data_enabled",
      "counsel_max_recommendations",
      "video_library_enabled",
      "video_library_search_limit",
      "diagnostic_assessment_enabled",
      "diagnostic_max_tokens",
      "quiz_staged_feedback_enabled",
      "quiz_staged_feedback_max_tokens",
      "writing_practice_enabled",
      "writing_max_tokens",
      "daily_review_enabled",
      "concept_map_enabled",
      "concept_map_max_tokens",
      "mock_exam_adaptive_enabled",
      "teacher_writing_review_enabled",
      "offline_pack_enabled",
      "study_reminders_enabled",
      "video_ai_enabled",
      "video_ai_max_cost_per_job_rial",
      "video_ai_daily_budget_rial",
      "video_ai_max_daily_jobs_per_user",
      "video_ai_max_concurrent_jobs",
      "video_ai_provider_allowlist",
      "video_ai_model_allowlist",
    ]);
    expect(items.find((item) => item.key === "chat_max_tokens")?.value).toBe(1500);
    expect(items.find((item) => item.key === "quiz_max_tokens")?.value).toBe(2000);
    expect(items.find((item) => item.key === "otp_ttl_seconds")?.value).toBe(300);
    expect(items.find((item) => item.key === "otp_max_attempts")?.value).toBe(5);
    expect(items.find((item) => item.key === "session_ttl_days")?.value).toBe(30);
    expect(items.find((item) => item.key === "maintenance_mode")?.value).toBe(false);
    expect(items.find((item) => item.key === "ai_chat_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "ai_prompt_injection_block_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "chat_pinning_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "materials_upload_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "materials_upload_progress_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "rag_hybrid_search_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "rag_query_rewrite_enabled")?.value).toBe(false);
    expect(items.find((item) => item.key === "rag_rerank_enabled")?.value).toBe(false);
    expect(items.find((item) => item.key === "exam_prep_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "exam_prep_max_tokens")?.value).toBe(2500);
    expect(items.find((item) => item.key === "flashcards_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "flashcard_first_interval_days")?.value).toBe(1);
    expect(items.find((item) => item.key === "flashcard_second_interval_days")?.value).toBe(6);
    expect(items.find((item) => item.key === "flashcard_scheduler")?.value).toBe("fsrs");
    expect(items.find((item) => item.key === "flashcard_desired_retention")?.value).toBe(90);
    expect(items.find((item) => item.key === "english_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "exam_prep_sharing_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "mock_exam_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "mock_exam_max_tokens")?.value).toBe(4000);
    expect(items.find((item) => item.key === "mock_exam_default_duration_min")?.value).toBe(30);
    expect(items.find((item) => item.key === "oral_exam_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "podcasts_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "podcast_max_tokens")?.value).toBe(1500);
    expect(items.find((item) => item.key === "media_stt_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "media_processing_queue_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "media_upload_progress_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "media_audio_max_mb")?.value).toBe(20);
    expect(items.find((item) => item.key === "media_audio_max_seconds")?.value).toBe(600);
    expect(items.find((item) => item.key === "media_audio_retention_days")?.value).toBe(30);
    expect(items.find((item) => item.key === "podcast_retention_days")?.value).toBe(90);
    expect(items.find((item) => item.key === "whiteboard_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "oral_exam_max_tokens")?.value).toBe(1000);
    expect(items.find((item) => item.key === "auth_sms_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "auth_email_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "payments_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "card_to_card_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "wallet_topup_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "payment_pending_expiry_minutes")?.value).toBe(15);
    expect(items.find((item) => item.key === "reconciliation_enabled")?.value).toBe(true);
    expect(items.find((item) => item.key === "invoice_vat_percent")?.value).toBe(10);
    const typedItems = items as { key: string; labelEn?: string; descriptionEn?: string }[];
    expect(typedItems.find((item) => item.key === "maintenance_mode")?.labelEn).toBe("Maintenance mode");
    expect(typedItems.find((item) => item.key === "english_enabled")?.labelEn).toBe("English interface");
    expect(typedItems.find((item) => item.key === "english_enabled")?.descriptionEn).toContain("language switcher");
    await app.close();
  });

  it("owner تنظیم را تغییر می‌دهد، مقدار برمی‌گردد و audit ثبت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql) =>
        sql.includes("INSERT INTO app_settings")
          ? {
              rows: [
                {
                  key: "maintenance_mode",
                  value: true,
                  updated_by: USER_ID,
                  updated_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/admin/settings/maintenance_mode",
      headers: { ...bearer(app), "x-admin-reason": "شروع تعمیر برنامه‌ریزی‌شده" },
      payload: { value: true },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { key: string; value: boolean };
    expect(body).toMatchObject({ key: "maintenance_mode", value: true });
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.settings.update");
    expect(String(audit?.params[4])).toContain("شروع تعمیر برنامه‌ریزی‌شده");
    await app.close();
  });

  it("owner سقف توکن چت را در بازه مجاز تغییر می‌دهد و audit ثبت می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler("owner"),
      (sql, params) =>
        sql.includes("INSERT INTO app_settings")
          ? {
              rows: [
                {
                  key: params[0],
                  value: JSON.parse(String(params[1])),
                  updated_by: USER_ID,
                  updated_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/admin/settings/chat_max_tokens",
      headers: { ...bearer(app), "x-admin-reason": "کاهش سقف توکن برای کنترل هزینه" },
      payload: { value: 2000 },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ key: "chat_max_tokens", type: "number", value: 2000 });
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(String(audit?.params[4])).toContain("2000");
    await app.close();
  });

  it("مقدار خارج از بازه یا با نوع اشتباه برای تنظیم عددی با ۴۲۲ رد می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db });
    for (const payload of [{ value: 100 }, { value: 9000 }, { value: true }, { value: 1500.5 }]) {
      const response = await app.inject({
        method: "PATCH",
        url: "/v1/admin/settings/chat_max_tokens",
        headers: { ...bearer(app), "x-admin-reason": "تلاش برای مقدار نامعتبر" },
        payload,
      });
      expect(response.statusCode).toBe(422);
    }
    await app.close();
  });

  it("نقش analyst اجازه تغییر تنظیم ندارد", async () => {
    const db = fakeDb(usersHandler, adminHandler("analyst"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/admin/settings/maintenance_mode",
      headers: { ...bearer(app), "x-admin-reason": "تلاش برای تغییر تنظیم" },
      payload: { value: true },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("کلید خارج از رجیستری رد می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/admin/settings/not_a_setting",
      headers: { ...bearer(app), "x-admin-reason": "تلاش برای تنظیم نامعتبر" },
      payload: { value: true },
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("meta/locales پیش‌فرض fa و en را برمی‌گرداند و با english_enabled=false فقط fa", async () => {
    const onDb = fakeDb(() => ({ rows: [] }));
    const onApp = await makeTestApp({ db: onDb });
    const onRes = await onApp.inject({ method: "GET", url: "/v1/meta/locales" });
    expect(onRes.statusCode).toBe(200);
    expect(onRes.json()).toEqual({ defaultLocale: "fa", locales: ["fa", "en"] });
    await onApp.close();

    const offDb = fakeDb((sql) =>
      sql.includes("FROM app_settings")
        ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
        : undefined,
    );
    const offApp = await makeTestApp({ db: offDb });
    const offRes = await offApp.inject({ method: "GET", url: "/v1/meta/locales" });
    expect(offRes.statusCode).toBe(200);
    expect(offRes.json()).toEqual({ defaultLocale: "fa", locales: ["fa"] });
    await offApp.close();
  });

  it("meta/materials-upload پیش‌فرض نمایش پیشرفت آپلود را برمی‌گرداند و با خاموش‌کردن ادمین false می‌شود", async () => {
    const onDb = fakeDb(() => ({ rows: [] }));
    const onApp = await makeTestApp({ db: onDb });
    const onRes = await onApp.inject({ method: "GET", url: "/v1/meta/materials-upload" });
    expect(onRes.statusCode).toBe(200);
    expect(onRes.json()).toEqual({ progressEnabled: true, mediaProgressEnabled: true, presignedEnabled: false });
    await onApp.close();

    const offDb = fakeDb((sql) =>
      sql.includes("FROM app_settings")
        ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
        : undefined,
    );
    const offApp = await makeTestApp({ db: offDb });
    const offRes = await offApp.inject({ method: "GET", url: "/v1/meta/materials-upload" });
    expect(offRes.statusCode).toBe(200);
    expect(offRes.json()).toEqual({ progressEnabled: false, mediaProgressEnabled: false, presignedEnabled: false });
    await offApp.close();
  });

  it("با خاموش‌بودن ai_chat، مدل فراخوانی نمی‌شود و خطای فارسی مدیریت برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM subscriptions")
          ? { rows: [{ subscription_limit: null, free_limit: "20", used_today: 0 }] }
          : undefined,
      (sql) =>
        sql.includes("FROM app_settings")
          ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
          : undefined,
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content) VALUES")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("FROM material_chunks") ? { rows: [] } : undefined),
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    let calls = 0;
    const providers = fakeProviders({
      chat: {
        chat: async function* (): AsyncGenerator<string> {
          calls += 1;
          yield "نباید تولید شود";
        },
      },
    });
    const app = await makeTestApp({ db, providers });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "سلام", mode: "step" },
    });
    expect(response.statusCode).toBe(200);
    expect(calls).toBe(0);
    expect(response.payload).toContain("event: error");
    expect(response.payload).toContain("توسط مدیریت غیرفعال است");
    expect(response.payload).not.toContain("event: done");
    await app.close();
  });
});
