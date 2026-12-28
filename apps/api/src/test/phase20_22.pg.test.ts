/**
 * تست‌های یکپارچه PostgreSQL واقعی برای سه قابلیت DANA-COUNSEL-20،
 * DANA-VIDEO-LIB-21 و DANA-VIDEO-AI-22.
 *
 * اجرا:
 *   DATABASE_URL=... bash scripts/migrate.sh
 *   cd apps/api
 *   RUN_KONKUR_PG_TESTS=1 KONKUR_TEST_DATABASE_URL=postgres://.../dana_konkur_pg_test \
 *     npx vitest run src/test/phase20_22.pg.test.ts --reporter=verbose
 *
 * فقط روی دیتابیس اختصاصی dana_konkur_pg_test اجرا می‌شود. هیچ دادهٔ رسمی
 * واقعی ساخته نمی‌شود؛ دادهٔ تست پیشوند `phase2022-` و برچسب DEMO دارد.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../db.js";
import { buildApp } from "../app.js";
import { MockPaymentProvider } from "../lib/payments/mock.js";
import {
  fakeAudioTools,
  fakeContentQueue,
  fakeMediaQueue,
  fakeProviders,
  fakeQueue,
  fakeTranscriber,
  fakeTts,
  makeTestEnv,
  tokenFor,
} from "./helpers.js";

const TEST_DB_NAME = "dana_konkur_pg_test";
const TEST_DATABASE_URL = process.env.KONKUR_TEST_DATABASE_URL;
const RUN = process.env.RUN_KONKUR_PG_TESTS === "1" && Boolean(TEST_DATABASE_URL);
const PREFIX = "phase2022-";
const REASON = "تست پذیرش یکپارچه فاز ۲۰ تا ۲۲";

function assertIsolatedDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (name !== TEST_DB_NAME) {
    throw new Error(`تست‌های این فاز فقط روی ${TEST_DB_NAME} اجرا می‌شوند (دریافتی: ${name}).`);
  }
}

describe.skipIf(!RUN)("فازهای ۲۰ تا ۲۲ — PostgreSQL واقعی", () => {
  let pool: pg.Pool;
  let db: ReturnType<typeof createDb>;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let adminId: string;
  let studentId: string;
  let otherStudentId: string;
  let adminToken: string;
  let studentToken: string;
  let otherStudentToken: string;

  function adminHeaders(reason = REASON): Record<string, string> {
    return { authorization: `Bearer ${adminToken}`, "x-admin-reason": encodeURIComponent(reason) };
  }

  function auth(token: string): Record<string, string> {
    return { authorization: `Bearer ${token}` };
  }

  async function setSetting(key: string, value: unknown): Promise<void> {
    await pool.query(
      `INSERT INTO app_settings (key, value, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [key, JSON.stringify(value), adminId],
    );
  }

  async function restoreVideoAiDefaults(): Promise<void> {
    await setSetting("video_ai_enabled", true);
    await setSetting("video_ai_max_cost_per_job_rial", 20_000_000);
    await setSetting("video_ai_daily_budget_rial", 100_000_000);
    await setSetting("video_ai_max_daily_jobs_per_user", 5);
    await setSetting("video_ai_max_concurrent_jobs", 2);
    await setSetting("video_ai_provider_allowlist", "local");
    await setSetting("video_ai_model_allowlist", "template-v1");
  }

  async function seedSource(): Promise<{ bookId: string; lessonId: string }> {
    const bookId = randomUUID();
    const chapterId = randomUUID();
    const lessonId = randomUUID();
    const suffix = bookId.slice(0, 8);
    await pool.query(
      `INSERT INTO school_books (id, slug, title, subject, kind, grade_level, status, source_label, license_note)
       VALUES ($1, $2, $3, 'ریاضی', 'official', '10', 'published', 'تست', 'آزمایشی')`,
      [bookId, `${PREFIX}book-${suffix}`, `${PREFIX}کتاب ریاضی ${suffix}`],
    );
    await pool.query(
      `INSERT INTO school_book_chapters (id, book_id, title, order_index) VALUES ($1, $2, 'فصل یک', 0)`,
      [chapterId, bookId],
    );
    await pool.query(
      `INSERT INTO school_book_lessons (id, book_id, chapter_id, title, order_index, content)
       VALUES ($1, $2, $3, 'درس یک', 0, $4)`,
      [
        lessonId,
        bookId,
        chapterId,
        "مجموعه‌ها و احتمال. احتمال رویداد مستقل برابر حاصل‌ضرب احتمال‌هاست. برای تمرین، مثال‌های کتاب را حل کن.",
      ],
    );
    return { bookId, lessonId };
  }

  beforeAll(async () => {
    assertIsolatedDatabase(String(TEST_DATABASE_URL));
    process.env.NODE_ENV = "test";
    pool = new pg.Pool({ connectionString: String(TEST_DATABASE_URL), max: 6 });
    db = createDb(String(TEST_DATABASE_URL));
    app = await buildApp({
      env: makeTestEnv({ DATABASE_URL: String(TEST_DATABASE_URL), NODE_ENV: "test" }),
      db,
      providers: fakeProviders(),
      payment: new MockPaymentProvider("http://localhost:3001"),
      queue: fakeQueue(),
      mediaQueue: fakeMediaQueue(),
      contentQueue: fakeContentQueue(),
      transcriber: fakeTranscriber(),
      tts: fakeTts(),
      audioTools: fakeAudioTools(),
    });
    await app.ready();

    adminId = randomUUID();
    studentId = randomUUID();
    otherStudentId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, name, phone, role) VALUES ($1, $2, $3, 'admin'), ($4, $5, $6, 'student'), ($7, $8, $9, 'student')`,
      [
        adminId,
        `${PREFIX}admin`,
        `${PREFIX}adm-${adminId.slice(0, 8)}`,
        studentId,
        `${PREFIX}student`,
        `${PREFIX}stu-${studentId.slice(0, 8)}`,
        otherStudentId,
        `${PREFIX}student2`,
        `${PREFIX}stu2-${otherStudentId.slice(0, 8)}`,
      ],
    );
    await pool.query(`INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner')`, [adminId]);
    adminToken = tokenFor(app, adminId, "admin");
    studentToken = tokenFor(app, studentId, "student");
    otherStudentToken = tokenFor(app, otherStudentId, "student");
    await restoreVideoAiDefaults();
  });

  afterAll(async () => {
    await restoreVideoAiDefaults().catch(() => undefined);
    await setSetting("counsel_demo_data_enabled", false).catch(() => undefined);
    await app?.close();
    await db?.close?.();
    await pool?.end();
  });

  // ================= DANA-COUNSEL-20 =================

  describe("DANA-COUNSEL-20 مشاوره و انتخاب رشته", () => {
    it("گیت رضایت، منبع DEMO، خروجی provisional، تاریخچه، جداسازی مالکیت و اعتراض", async () => {
      await setSetting("counsel_enabled", true);
      await setSetting("counsel_demo_data_enabled", false);

      const noAuth = await app.inject({ method: "GET", url: "/v1/counsel/profile" });
      expect(noAuth.statusCode).toBe(401);
      const studentForbiddenAdmin = await app.inject({
        method: "GET",
        url: "/v1/admin/counsel/sources",
        headers: auth(studentToken),
      });
      expect(studentForbiddenAdmin.statusCode).toBe(403);

      const demoBlocked = await app.inject({
        method: "POST",
        url: "/v1/admin/counsel/sources",
        headers: adminHeaders(),
        payload: {
          code: `${PREFIX}demo-${randomUUID().slice(0, 8)}`,
          title: "منبع نمونه",
          publisher: "آزمایشی",
          sourceUrl: "https://example.invalid/demo",
          sourceKind: "demo",
          effectiveFrom: "2026-01-01",
        },
      });
      expect(demoBlocked.statusCode).toBe(403);

      await setSetting("counsel_demo_data_enabled", true);
      const code = `${PREFIX}demo-${randomUUID().slice(0, 8)}`;
      const createdSource = await app.inject({
        method: "POST",
        url: "/v1/admin/counsel/sources",
        headers: adminHeaders(),
        payload: {
          code,
          title: "دفترچهٔ نمونهٔ مشاوره",
          publisher: "آزمایشگاه تست",
          sourceUrl: "https://example.invalid/demo-source",
          sourceKind: "demo",
          effectiveFrom: "2026-01-01",
          effectiveTo: "2030-12-31",
        },
      });
      expect(createdSource.statusCode).toBe(201);
      const sourceId = (createdSource.json() as { source: { id: string; status: string } }).source.id;
      expect((createdSource.json() as { source: { status: string } }).source.status).toBe("draft");

      const missingReason = await app.inject({
        method: "POST",
        url: `/v1/admin/counsel/sources/${sourceId}/approve`,
        headers: auth(adminToken),
        payload: { verificationNote: "بررسی آزمایشی" },
      });
      expect(missingReason.statusCode).toBe(422);

      const approved = await app.inject({
        method: "POST",
        url: `/v1/admin/counsel/sources/${sourceId}/approve`,
        headers: adminHeaders(),
        payload: { verificationNote: "منبع نمونه برای تست تأیید شد" },
      });
      expect(approved.statusCode).toBe(200);
      expect((approved.json() as { source: { status: string; label: string } }).source).toMatchObject({
        status: "approved",
        label: "DEMO",
      });

      const sourceRetireBlocked = await pool.query(
        `UPDATE counsel_sources SET title = 'دست‌کاری' WHERE id = $1`,
        [sourceId],
      ).catch((error: unknown) => error);
      expect((sourceRetireBlocked as { code?: string }).code).toBe("DC001");

      const slug = `${PREFIX}program-${randomUUID().slice(0, 8)}`;
      const programRes = await app.inject({
        method: "POST",
        url: "/v1/admin/counsel/programs",
        headers: adminHeaders(),
        payload: {
          sourceId,
          slug,
          titleFa: "مهندسی کامپیوتر نمونه",
          titleEn: "Demo Computer Engineering",
          degreeLevel: "bachelor",
          studyField: "کامپیوتر",
          university: "دانشگاه نمونه",
          city: "تهران",
          province: "تهران",
          capacity: 40,
          cutoffRankMin: 100,
          cutoffRankMax: 800,
          prerequisites: ["ریاضی"],
        },
      });
      expect(programRes.statusCode).toBe(201);
      const programId = (programRes.json() as { program: { id: string } }).program.id;

      // پیش‌نویس در کاتالوگ عمومی نیست.
      const beforePublish = await app.inject({
        method: "GET",
        url: "/v1/counsel/programs",
        headers: auth(studentToken),
      });
      const beforeItems = (beforePublish.json() as { items: Array<{ id: string }> }).items;
      expect(beforeItems.some((item) => item.id === programId)).toBe(false);

      const published = await app.inject({
        method: "POST",
        url: `/v1/admin/counsel/programs/${programId}/publish`,
        headers: adminHeaders(),
      });
      expect(published.statusCode).toBe(200);

      // ویرایش برنامهٔ منتشرشده مسدود است.
      const editPublished = await app.inject({
        method: "PATCH",
        url: `/v1/admin/counsel/programs/${programId}`,
        headers: adminHeaders(),
        payload: { city: "شیراز" },
      });
      expect(editPublished.statusCode).toBe(409);

      const catalog = await app.inject({
        method: "GET",
        url: "/v1/counsel/programs?field=کامپیوتر&city=تهران",
        headers: auth(studentToken),
      });
      expect(catalog.statusCode).toBe(200);
      const catalogBody = catalog.json() as { items: Array<{ id: string; source: { label: string }; provisional: boolean }> };
      const listedProgram = catalogBody.items.find((item) => item.id === programId);
      expect(listedProgram).toBeDefined();
      expect(listedProgram?.source.label).toBe("DEMO");
      expect(listedProgram?.provisional).toBe(true);

      const noConsent = await app.inject({
        method: "POST",
        url: "/v1/counsel/recommendations",
        headers: auth(studentToken),
      });
      expect(noConsent.statusCode).toBe(409);

      const refusedConsent = await app.inject({
        method: "PUT",
        url: "/v1/counsel/profile",
        headers: auth(studentToken),
        payload: { consent: false, interests: ["کامپیوتر"] },
      });
      expect(refusedConsent.statusCode).toBe(422);

      const profilePayload = {
        consent: true,
        interests: ["کامپیوتر", "ریاضی"],
        preferredFields: ["کامپیوتر"],
        preferredCities: ["تهران"],
        selfReported: { rankEstimate: 500, examPercent: 80 },
        priorities: { field: 5, city: 4, cost: 3 },
        constraints: { province: "تهران", allowedDegreeLevels: ["bachelor"] },
      };
      const savedProfile = await app.inject({
        method: "PUT",
        url: "/v1/counsel/profile",
        headers: auth(studentToken),
        payload: profilePayload,
      });
      expect(savedProfile.statusCode).toBe(200);
      expect((savedProfile.json() as { profile: { consent: boolean } }).profile.consent).toBe(true);
      await app.inject({
        method: "PUT",
        url: "/v1/counsel/profile",
        headers: auth(studentToken),
        payload: { ...profilePayload, preferredCities: ["تهران", "اصفهان"] },
      });
      const history = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM counsel_profile_history WHERE user_id = $1`,
        [studentId],
      );
      expect(Number(history.rows[0]!.count)).toBeGreaterThanOrEqual(2);

      const recRes = await app.inject({
        method: "POST",
        url: "/v1/counsel/recommendations",
        headers: auth(studentToken),
      });
      expect(recRes.statusCode).toBe(201);
      const rec = (recRes.json() as {
        recommendation: {
          id: string;
          dataQuality: string;
          provisional: boolean;
          label: string;
          disclaimerFa: string;
          options: Array<{
            programId: string;
            reasons: string[];
            strengths: string[];
            weaknesses: string[];
            tradeoffs: string[];
            uncertainty: string;
            source: { label: string; code: string };
            validUntil: string | null;
          }>;
        };
      }).recommendation;
      expect(rec.dataQuality).toBe("demo");
      expect(rec.provisional).toBe(true);
      expect(rec.label).toBe("DEMO_PROVISIONAL");
      expect(rec.disclaimerFa).toContain("تضمین");
      expect(rec.options[0]?.programId).toBe(programId);
      expect(rec.options[0]?.reasons.length).toBeGreaterThan(0);
      expect(rec.options[0]?.strengths.length).toBeGreaterThan(0);
      expect(rec.options[0]?.weaknesses.length).toBeGreaterThan(0);
      expect(rec.options[0]?.tradeoffs.length).toBeGreaterThan(0);
      expect(rec.options[0]?.uncertainty).toContain("تضمین");
      expect(rec.options[0]?.source.label).toBe("DEMO");
      expect(rec.options[0]?.validUntil).toBe("2030-12-31");

      const otherRead = await app.inject({
        method: "GET",
        url: `/v1/counsel/recommendations/${rec.id}`,
        headers: auth(otherStudentToken),
      });
      expect(otherRead.statusCode).toBe(404);

      const disputeRes = await app.inject({
        method: "POST",
        url: "/v1/counsel/disputes",
        headers: auth(studentToken),
        payload: { programId, kind: "data_error", message: "ظرفیت ثبت‌شده با دفترچهٔ نمونه هم‌خوان نیست." },
      });
      expect(disputeRes.statusCode).toBe(201);
      const disputeId = (disputeRes.json() as { dispute: { id: string } }).dispute.id;
      const resolved = await app.inject({
        method: "POST",
        url: `/v1/admin/counsel/disputes/${disputeId}/resolve`,
        headers: adminHeaders(),
        payload: { status: "resolved", resolution: "بررسی شد و یادداشت اصلاح افزوده شد." },
      });
      expect(resolved.statusCode).toBe(200);
      const audits = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM audit_logs WHERE entity_id IN ($1, $2) AND action LIKE 'counsel.%'`,
        [sourceId, programId],
      );
      expect(Number(audits.rows[0]!.count)).toBeGreaterThanOrEqual(4);

      const retired = await app.inject({
        method: "POST",
        url: `/v1/admin/counsel/programs/${programId}/retire`,
        headers: adminHeaders(),
      });
      expect(retired.statusCode).toBe(200);
      const afterRetire = await app.inject({
        method: "GET",
        url: "/v1/counsel/programs",
        headers: auth(studentToken),
      });
      expect(
        (afterRetire.json() as { items: Array<{ id: string }> }).items.some((item) => item.id === programId),
      ).toBe(false);

      const triggerBlocked = await pool.query(
        `UPDATE counsel_programs SET title_fa = 'تغییر' WHERE id = $1`,
        [programId],
      ).catch((error: unknown) => error);
      expect((triggerBlocked as { code?: string }).code).toBe("DC002");

      const stats = await app.inject({
        method: "GET",
        url: "/v1/admin/counsel/stats",
        headers: auth(adminToken),
      });
      expect(stats.statusCode).toBe(200);
      expect((stats.json() as { demoSources: number; provisionalRecommendations: number }).demoSources).toBeGreaterThanOrEqual(1);
      expect((stats.json() as { provisionalRecommendations: number }).provisionalRecommendations).toBeGreaterThanOrEqual(1);
    });

    it("منبع رسمی تأییدشده خروجی verified و غیر-provisional می‌دهد و feature flag مسیر دانش‌آموز را می‌بندد", async () => {
      await setSetting("counsel_enabled", true);
      // همهٔ برنامه‌های DEMO قبلی بازنشسته شده‌اند؛ منبع رسمی با دادهٔ تست می‌سازیم.
      const code = `${PREFIX}official-${randomUUID().slice(0, 8)}`;
      const source = await app.inject({
        method: "POST",
        url: "/v1/admin/counsel/sources",
        headers: adminHeaders(),
        payload: {
          code,
          title: "منبع رسمی آزمایشی (نه داده واقعی)",
          publisher: "آزمایشگاه تست",
          sourceUrl: "https://example.invalid/official-test",
          sourceKind: "official",
          effectiveFrom: "2026-01-01",
          effectiveTo: "2030-12-31",
        },
      });
      expect(source.statusCode).toBe(201);
      const sourceId = (source.json() as { source: { id: string } }).source.id;
      const approve = await app.inject({
        method: "POST",
        url: `/v1/admin/counsel/sources/${sourceId}/approve`,
        headers: adminHeaders(),
        payload: { verificationNote: "راستی‌آزمایی آزمایشی در محیط تست" },
      });
      expect(approve.statusCode).toBe(200);
      const slug = `${PREFIX}official-program-${randomUUID().slice(0, 8)}`;
      const program = await app.inject({
        method: "POST",
        url: "/v1/admin/counsel/programs",
        headers: adminHeaders(),
        payload: {
          sourceId,
          slug,
          titleFa: "پزشکی آزمایشی",
          titleEn: "Test Medicine",
          degreeLevel: "bachelor",
          studyField: "پزشکی",
          university: "دانشگاه آزمایشی",
          city: "تهران",
          province: "تهران",
          cutoffRankMin: 1,
          cutoffRankMax: 300,
        },
      });
      expect(program.statusCode).toBe(201);
      const programId = (program.json() as { program: { id: string } }).program.id;
      const publish = await app.inject({
        method: "POST",
        url: `/v1/admin/counsel/programs/${programId}/publish`,
        headers: adminHeaders(),
      });
      expect(publish.statusCode).toBe(200);

      const profile = await app.inject({
        method: "PUT",
        url: "/v1/counsel/profile",
        headers: auth(studentToken),
        payload: {
          consent: true,
          interests: ["پزشکی"],
          preferredFields: ["پزشکی"],
          preferredCities: ["تهران"],
          selfReported: { rankEstimate: 120 },
          priorities: { field: 5, city: 5 },
          constraints: { province: "تهران" },
        },
      });
      expect(profile.statusCode).toBe(200);
      const rec = await app.inject({
        method: "POST",
        url: "/v1/counsel/recommendations",
        headers: auth(studentToken),
      });
      expect(rec.statusCode).toBe(201);
      const body = rec.json() as {
        recommendation: { dataQuality: string; provisional: boolean; options: Array<{ source: { label: string } }> };
      };
      expect(body.recommendation.dataQuality).toBe("verified");
      expect(body.recommendation.provisional).toBe(false);
      expect(body.recommendation.options[0]?.source.label).toBe("OFFICIAL");

      await setSetting("counsel_enabled", false);
      const disabled = await app.inject({
        method: "GET",
        url: "/v1/counsel/programs",
        headers: auth(studentToken),
      });
      expect(disabled.statusCode).toBe(503);
      const adminStillOpen = await app.inject({
        method: "GET",
        url: "/v1/admin/counsel/sources",
        headers: auth(adminToken),
      });
      expect(adminStillOpen.statusCode).toBe(200);
      await setSetting("counsel_enabled", true);
    });
  });

  // ================= DANA-VIDEO-LIB-21 =================

  describe("DANA-VIDEO-LIB-21 کتابخانهٔ ویدئو", () => {
    it("دروازهٔ حقوق/کیفیت، جست‌وجوی زیرنویس با timestamp، ادامهٔ تماشا بدون mastery، انقضا و برداشت", async () => {
      await setSetting("video_library_enabled", true);
      const slug = `${PREFIX}video-${randomUUID().slice(0, 8)}`;
      const created = await app.inject({
        method: "POST",
        url: "/v1/admin/videos/items",
        headers: adminHeaders(),
        payload: {
          slug,
          titleFa: "مشتق و آهنگ تغییر",
          titleEn: "Derivative and rate of change",
          description: "ویدئوی تست آزمایشی برای مشتق",
          provider: "embed",
          sourceUrl: "https://example.invalid/video-source",
          embedUrl: "https://example.invalid/embed/1",
          durationSeconds: 120,
          language: "fa",
          subjectSlug: "math",
          gradeLevel: "12",
          curriculumNode: "book:test:chapter:1:lesson:1",
          topic: "مشتق",
          level: "intro",
          ageMin: 15,
          ageMax: 19,
          rightsType: "licensed",
          rightsLicense: "CC-BY-TEST",
          rightsHolder: "آزمایشگاه تست",
          rightsEvidenceUrl: "https://example.invalid/license",
          rightsExpiresAt: "2030-01-01T00:00:00.000Z",
          attributionText: "منبع آزمایشی با مجوز تست",
        },
      });
      expect(created.statusCode).toBe(201);
      const videoId = (created.json() as { video: { id: string; status: string; rightsStatus: string } }).video.id;
      expect(created.json().video.status).toBe("draft");

      const transcript = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/transcript`,
        headers: adminHeaders(),
        payload: {
          segments: [
            { startSeconds: 0, endSeconds: 20, text: "مشتق نرخ تغییر لحظه‌ای یک تابع است." },
            { startSeconds: 20, endSeconds: 55, text: "برای مشتق‌گیری از قاعدهٔ توان استفاده می‌کنیم." },
            { startSeconds: 55, endSeconds: 100, text: "شیب خط مماس برابر مشتق در آن نقطه است." },
          ],
        },
      });
      expect(transcript.statusCode).toBe(200);

      const publishWithoutRights = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/publish`,
        headers: adminHeaders(),
      });
      expect(publishWithoutRights.statusCode).toBe(409);

      const verify = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/verify-rights`,
        headers: adminHeaders(),
        payload: {
          rightsStatus: "verified",
          rightsLicense: "CC-BY-4.0-TEST",
          rightsHolder: "آزمایشگاه تست",
          rightsEvidenceUrl: "https://example.invalid/evidence",
          rightsExpiresAt: "2030-01-01T00:00:00.000Z",
        },
      });
      expect(verify.statusCode).toBe(200);
      const publishWithoutModeration = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/publish`,
        headers: adminHeaders(),
      });
      expect(publishWithoutModeration.statusCode).toBe(409);

      const moderate = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/moderate`,
        headers: adminHeaders(),
        payload: { qualityStatus: "approved", ageMin: 15, ageMax: 19 },
      });
      expect(moderate.statusCode).toBe(200);

      // بدون داده‌های الزامی یا بدون دلیل، ادمین رد می‌شود.
      const noReason = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/publish`,
        headers: auth(adminToken),
      });
      expect(noReason.statusCode).toBe(422);

      const published = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/publish`,
        headers: adminHeaders(),
      });
      expect(published.statusCode).toBe(200);
      expect((published.json() as { video: { status: string } }).video.status).toBe("published");

      // دانش‌آموز: جزئیات کامل + زیرنویس + پیشرفت.
      const detail = await app.inject({
        method: "GET",
        url: `/v1/videos/${videoId}`,
        headers: auth(studentToken),
      });
      expect(detail.statusCode).toBe(200);
      const detailBody = detail.json() as {
        video: {
          rightsLicense: string;
          rightsHolder: string;
          ageMin: number;
          ageMax: number;
          language: string;
          durationSeconds: number;
          isAiGenerated: boolean;
          curriculum: { curriculumNode: string };
        };
        transcript: Array<{ startSeconds: number; endSeconds: number }>;
        progress: { countsTowardMastery: boolean };
      };
      expect(detailBody.video.rightsLicense).toBe("CC-BY-4.0-TEST");
      expect(detailBody.video.ageMin).toBe(15);
      expect(detailBody.video.language).toBe("fa");
      expect(detailBody.video.durationSeconds).toBe(120);
      expect(detailBody.video.isAiGenerated).toBe(false);
      expect(detailBody.transcript).toHaveLength(3);
      expect(detailBody.progress.countsTowardMastery).toBe(false);

      const search = await app.inject({
        method: "GET",
        url: `/v1/videos/search/transcript?q=${encodeURIComponent("خط مماس")}&videoId=${videoId}`,
        headers: auth(studentToken),
      });
      expect(search.statusCode).toBe(200);
      const searchBody = search.json() as {
        items: Array<{ startSeconds: number; endSeconds: number; text: string; video: { id: string } }>;
      };
      expect(searchBody.items).toHaveLength(1);
      expect(searchBody.items[0]?.startSeconds).toBe(55);
      expect(searchBody.items[0]?.video.id).toBe(videoId);

      const masteryBefore = await pool.query<{ count: string }>(
        `SELECT (SELECT count(*) FROM school_mastery WHERE user_id = $1)::text AS m,
                (SELECT count(*) FROM learning_evidence_events WHERE user_id = $1)::text AS e`,
        [studentId],
      );
      const progress = await app.inject({
        method: "POST",
        url: `/v1/videos/${videoId}/progress`,
        headers: auth(studentToken),
        payload: { positionSeconds: 42, watchedSeconds: 42 },
      });
      expect(progress.statusCode).toBe(200);
      expect((progress.json() as { progress: { countsTowardMastery: boolean } }).progress.countsTowardMastery).toBe(false);
      const masteryAfter = await pool.query<{ count: string }>(
        `SELECT (SELECT count(*) FROM school_mastery WHERE user_id = $1)::text AS m,
                (SELECT count(*) FROM learning_evidence_events WHERE user_id = $1)::text AS e`,
        [studentId],
      );
      expect(masteryAfter.rows[0]).toEqual(masteryBefore.rows[0]);

      const list = await app.inject({
        method: "GET",
        url: `/v1/videos?q=${encodeURIComponent("مشتق")}`,
        headers: auth(studentToken),
      });
      const listBody = list.json() as {
        items: Array<{ id: string; matchedTranscriptCount: number; progress: { positionSeconds: number } }>;
      };
      const listed = listBody.items.find((item) => item.id === videoId);
      expect(listed).toBeDefined();
      expect(listed?.matchedTranscriptCount).toBeGreaterThanOrEqual(2);
      expect(listed?.progress.positionSeconds).toBe(42);

      const continueWatching = await app.inject({
        method: "GET",
        url: "/v1/videos/progress",
        headers: auth(studentToken),
      });
      const continueItems = (continueWatching.json() as { items: Array<{ id: string }> }).items;
      expect(continueItems.some((item) => item.id === videoId)).toBe(true);
      expect(continueItems[0]?.id).toBe(videoId);

      const otherDetail = await app.inject({
        method: "GET",
        url: `/v1/videos/${videoId}`,
        headers: auth(otherStudentToken),
      });
      expect((otherDetail.json() as { progress: { positionSeconds: number } }).progress.positionSeconds).toBe(0);

      // تغییرناپذیری ویدئوی منتشرشده در DB.
      const immutable = await pool.query(
        `UPDATE video_items SET title_fa = 'تغییر' WHERE id = $1`,
        [videoId],
      ).catch((error: unknown) => error);
      expect((immutable as { code?: string }).code).toBe("DV002");

      // برداشت با revoked: از فهرست عمومی خارج می‌شود و ترمینال است.
      const withdrawn = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/withdraw`,
        headers: adminHeaders(),
        payload: { rightsStatus: "revoked", takeDown: true },
      });
      expect(withdrawn.statusCode).toBe(200);
      expect((withdrawn.json() as { video: { status: string; rightsStatus: string } }).video).toMatchObject({
        status: "withdrawn",
        rightsStatus: "revoked",
      });
      const hidden = await app.inject({
        method: "GET",
        url: `/v1/videos/${videoId}`,
        headers: auth(studentToken),
      });
      expect(hidden.statusCode).toBe(404);
      const searchAfter = await app.inject({
        method: "GET",
        url: `/v1/videos/search/transcript?q=${encodeURIComponent("خط مماس")}&videoId=${videoId}`,
        headers: auth(studentToken),
      });
      expect((searchAfter.json() as { items: unknown[] }).items).toHaveLength(0);
      const republish = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${videoId}/unpublish`,
        headers: adminHeaders(),
      });
      expect(republish.statusCode).toBe(409);
    });

    it("انقضای حقوق، ویدئو را خودکار از فهرست عمومی خارج می‌کند و feature flag مسیر دانش‌آموز را می‌بندد", async () => {
      await setSetting("video_library_enabled", true);
      const expiresAt = new Date(Date.now() + 1200).toISOString();
      const created = await app.inject({
        method: "POST",
        url: "/v1/admin/videos/items",
        headers: adminHeaders(),
        payload: {
          slug: `${PREFIX}expiring-${randomUUID().slice(0, 8)}`,
          titleFa: "ویدئوی با حقوق کوتاه‌مدت",
          titleEn: "Short-lived rights video",
          provider: "embed",
          sourceUrl: "https://example.invalid/short",
          durationSeconds: 60,
          rightsLicense: "TEMP-TEST",
          rightsHolder: "آزمایشگاه تست",
          rightsEvidenceUrl: "https://example.invalid/temp",
        },
      });
      expect(created.statusCode).toBe(201);
      const id = (created.json() as { video: { id: string } }).video.id;
      const verify = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${id}/verify-rights`,
        headers: adminHeaders(),
        payload: {
          rightsStatus: "verified",
          rightsLicense: "TEMP-TEST",
          rightsHolder: "آزمایشگاه تست",
          rightsEvidenceUrl: "https://example.invalid/temp-evidence",
          rightsExpiresAt: expiresAt,
        },
      });
      expect(verify.statusCode).toBe(200);
      const pastVerify = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${id}/verify-rights`,
        headers: adminHeaders(),
        payload: { rightsStatus: "verified", rightsExpiresAt: "2020-01-01T00:00:00.000Z" },
      });
      expect(pastVerify.statusCode).toBe(422);
      const moderate = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${id}/moderate`,
        headers: adminHeaders(),
        payload: { qualityStatus: "approved" },
      });
      expect(moderate.statusCode).toBe(200);
      const published = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${id}/publish`,
        headers: adminHeaders(),
      });
      expect(published.statusCode).toBe(200);

      const initial = await app.inject({
        method: "GET",
        url: `/v1/videos/${id}`,
        headers: auth(studentToken),
      });
      expect(initial.statusCode).toBe(200);

      // انتظار واقعی تا انقضای حقوق (بدون sleep تصادفی؛ polling با سقف).
      const deadline = Date.now() + 5000;
      let statusAfterExpiry = 200;
      while (Date.now() < deadline) {
        const probe = await app.inject({
          method: "GET",
          url: `/v1/videos/${id}`,
          headers: auth(studentToken),
        });
        statusAfterExpiry = probe.statusCode;
        if (statusAfterExpiry === 404) break;
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
      }
      expect(statusAfterExpiry).toBe(404);

      const stats = await app.inject({
        method: "GET",
        url: "/v1/admin/videos/stats",
        headers: auth(adminToken),
      });
      expect(stats.statusCode).toBe(200);
      expect((stats.json() as { publishedWithValidRights: number }).publishedWithValidRights).toBeGreaterThanOrEqual(0);

      await setSetting("video_library_enabled", false);
      const disabled = await app.inject({
        method: "GET",
        url: "/v1/videos",
        headers: auth(studentToken),
      });
      expect(disabled.statusCode).toBe(503);
      const adminOpen = await app.inject({
        method: "GET",
        url: "/v1/admin/videos/items",
        headers: auth(adminToken),
      });
      expect(adminOpen.statusCode).toBe(200);
      await setSetting("video_library_enabled", true);
    });
  });

  // ================= DANA-VIDEO-AI-22 =================

  describe("DANA-VIDEO-AI-22 خط تولید ویدئوی هوش مصنوعی", () => {
    it("منبع تأییدشده، allowlist، idempotency، سقف‌ها، پردازش، بازبینی انسانی، انتشار، لغو و kill switch", async () => {
      await restoreVideoAiDefaults();
      await setSetting("video_library_enabled", true);
      const { bookId, lessonId } = await seedSource();

      // منبع تأییدنشده رد می‌شود: کتاب را موقتاً draft می‌کنیم (book lesson قابل آرشیو/تغییر است).
      await pool.query(`UPDATE school_books SET status = 'draft' WHERE id = $1`, [bookId]);
      const badSource = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: {
          title: "ویدئوی تست منبع نامعتبر",
          sourceKind: "book_lesson",
          sourceId: lessonId,
          targetDurationSec: 60,
        },
      });
      expect(badSource.statusCode).toBe(422);
      await pool.query(`UPDATE school_books SET status = 'published' WHERE id = $1`, [bookId]);

      const badProvider = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: {
          title: "ویدئوی تست ارائه‌دهنده",
          sourceKind: "book_lesson",
          sourceId: lessonId,
          targetDurationSec: 60,
          provider: "unknown-provider",
        },
      });
      expect(badProvider.statusCode).toBe(422);

      const badModel = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: {
          title: "ویدئوی تست مدل",
          sourceKind: "book_lesson",
          sourceId: lessonId,
          targetDurationSec: 60,
          model: "unknown-model",
        },
      });
      expect(badModel.statusCode).toBe(422);

      // سقف هزینهٔ هر کار.
      await setSetting("video_ai_max_cost_per_job_rial", 1000);
      const overJobCap = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: {
          title: "ویدئوی تست سقف کار",
          sourceKind: "book_lesson",
          sourceId: lessonId,
          targetDurationSec: 60,
        },
      });
      expect(overJobCap.statusCode).toBe(409);
      await restoreVideoAiDefaults();

      // سقف بودجهٔ روزانه.
      await setSetting("video_ai_daily_budget_rial", 1000);
      const overDailyBudget = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: {
          title: "ویدئوی تست بودجه روزانه",
          sourceKind: "book_lesson",
          sourceId: lessonId,
          targetDurationSec: 60,
        },
      });
      expect(overDailyBudget.statusCode).toBe(409);
      await restoreVideoAiDefaults();

      // ساخت واقعی با idempotency.
      const idempotencyKey = `${PREFIX}idem-${randomUUID()}`;
      const payload = {
        title: "احتمال رویدادهای مستقل",
        brief: "آموزش کوتاه احتمال برای پایهٔ دهم",
        language: "fa",
        targetDurationSec: 60,
        sourceKind: "book_lesson",
        sourceId: lessonId,
        provider: "local",
        model: "template-v1",
        idempotencyKey,
      };
      const first = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload,
      });
      expect(first.statusCode).toBe(201);
      const firstBody = first.json() as {
        job: {
          id: string;
          status: string;
          estimatedCostRial: number;
          budgetCapRial: number;
          actualCostRial: number;
          provider: string;
          model: string;
          promptVersion: string;
          sourceTitle: string;
        };
        idempotent: boolean;
      };
      expect(firstBody.idempotent).toBe(false);
      expect(firstBody.job.status).toBe("queued");
      expect(firstBody.job.estimatedCostRial).toBe(1_200_000);
      expect(firstBody.job.budgetCapRial).toBe(1_200_000);
      expect(firstBody.job.actualCostRial).toBe(0);
      expect(firstBody.job.promptVersion).toBe("video-ai-script-v1");

      const replay = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload,
      });
      expect(replay.statusCode).toBe(200);
      expect((replay.json() as { idempotent: boolean; job: { id: string } }).idempotent).toBe(true);
      expect((replay.json() as { job: { id: string } }).job.id).toBe(firstBody.job.id);
      const jobCount = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM ai_video_jobs WHERE idempotency_key = $1`,
        [idempotencyKey],
      );
      expect(Number(jobCount.rows[0]!.count)).toBe(1);

      // سقف کار روزانهٔ کاربر: با یک کار موجود، سقف ۱ باید ساخت کار بدون کلید تکراری را رد کند.
      await setSetting("video_ai_max_daily_jobs_per_user", 1);
      const overDailyJobs = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: { ...payload, title: "کار دوم روزانه", idempotencyKey: `${PREFIX}second-${randomUUID()}` },
      });
      expect(overDailyJobs.statusCode).toBe(429);
      await restoreVideoAiDefaults();

      // سقف هم‌زمانی: با یک کار فعال و سقف ۱.
      await setSetting("video_ai_max_concurrent_jobs", 1);
      const overConcurrent = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: { ...payload, title: "کار هم‌زمان دوم", idempotencyKey: `${PREFIX}conc-${randomUUID()}` },
      });
      expect(overConcurrent.statusCode).toBe(429);
      await restoreVideoAiDefaults();

      // پیش از پردازش، انتشار مستقیم مسدود است.
      const prematurePublish = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/publish`,
        headers: adminHeaders(),
      });
      expect(prematurePublish.statusCode).toBe(409);

      // پردازش: اسکریپت/استوری‌بورد/پیش‌نمایش/بررسی خودکار.
      const processed = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/process`,
        headers: adminHeaders(),
      });
      expect(processed.statusCode).toBe(200);
      const processedBody = processed.json() as {
        job: {
          status: string;
          checksPassed: boolean;
          script: string;
          storyboard: Array<{ startSec: number; endSec: number; narration: string }>;
          assets: Array<{ kind: string }>;
          previewMarkup: string;
          actualCostRial: number;
          budgetCapRial: number;
          attemptCount: number;
          checks: { passed: boolean; sourceAttached: boolean; aiDisclosureIncluded: boolean };
        };
        alreadyProcessed: boolean;
      };
      expect(processedBody.alreadyProcessed).toBe(false);
      expect(processedBody.job.status).toBe("in_review");
      expect(processedBody.job.checksPassed).toBe(true);
      expect(processedBody.job.checks).toMatchObject({
        passed: true,
        sourceAttached: true,
        aiDisclosureIncluded: true,
      });
      expect(processedBody.job.script).toContain("هوش مصنوعی");
      expect(processedBody.job.script).toContain("کتاب");
      expect(processedBody.job.storyboard.length).toBeGreaterThanOrEqual(2);
      expect(processedBody.job.storyboard[processedBody.job.storyboard.length - 1]?.endSec).toBe(60);
      expect(processedBody.job.previewMarkup).toContain("dana-ai-watermark");
      expect(processedBody.job.assets.some((asset) => asset.kind === "watermark")).toBe(true);
      expect(processedBody.job.actualCostRial).toBe(firstBody.job.estimatedCostRial);
      expect(processedBody.job.actualCostRial).toBeLessThanOrEqual(processedBody.job.budgetCapRial);
      expect(processedBody.job.attemptCount).toBe(1);

      const processedAgain = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/process`,
        headers: adminHeaders(),
      });
      expect(processedAgain.statusCode).toBe(200);
      expect((processedAgain.json() as { alreadyProcessed: boolean }).alreadyProcessed).toBe(true);
      expect((processedAgain.json() as { job: { actualCostRial: number } }).job.actualCostRial).toBe(
        firstBody.job.estimatedCostRial,
      );

      // انتشار پیش از تأیید انسانی مسدود است.
      const publishBeforeReview = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/publish`,
        headers: adminHeaders(),
      });
      expect(publishBeforeReview.statusCode).toBe(409);

      // گارد DB: پرش مستقیم به published بدون طیکردن تأیید انسانی رد می‌شود.
      const directPublish = await pool.query(
        `UPDATE ai_video_jobs SET status = 'published' WHERE id = $1`,
        [firstBody.job.id],
      ).catch((error: unknown) => error);
      expect((directPublish as { code?: string }).code).toBe("AV001");

      // لغو کار دیگر (جدا از کار اصلی).
      const cancelPayload = {
        ...payload,
        title: "کار قابل لغو",
        idempotencyKey: `${PREFIX}cancel-${randomUUID()}`,
      };
      const cancelRes = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: cancelPayload,
      });
      expect(cancelRes.statusCode).toBe(201);
      const cancelId = (cancelRes.json() as { job: { id: string } }).job.id;
      const cancelled = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${cancelId}/cancel`,
        headers: adminHeaders("لغو آزمایشی کار"),
      });
      expect(cancelled.statusCode).toBe(200);
      expect((cancelled.json() as { job: { status: string; cancelReason: string } }).job).toMatchObject({
        status: "cancelled",
        cancelReason: "لغو آزمایشی کار",
      });
      const processCancelled = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${cancelId}/process`,
        headers: adminHeaders(),
      });
      expect(processCancelled.statusCode).toBe(409);
      const directDelete = await pool.query(`DELETE FROM ai_video_jobs WHERE id = $1`, [cancelId]).catch(
        (error: unknown) => error,
      );
      expect((directDelete as { code?: string }).code).toBe("AV001");

      // تأیید انسانی کار اصلی.
      const approved = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/review`,
        headers: adminHeaders(),
        payload: { decision: "approve", notes: "بازبینی انسانی: محتوا و منبع تأیید شد." },
      });
      expect(approved.statusCode).toBe(200);
      const approvedJob = (approved.json() as { job: { status: string; reviewedBy: string; reviewNotes: string } }).job;
      expect(approvedJob.status).toBe("approved");
      expect(approvedJob.reviewedBy).toBe(adminId);
      expect(approvedJob.reviewNotes).toContain("بازبینی انسانی");

      // لغو کار تأییدشده مجاز نیست.
      const cancelApproved = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/cancel`,
        headers: adminHeaders(),
      });
      expect(cancelApproved.statusCode).toBe(409);

      // انتشار: ویدئوی AI با برچسب و حق تأییدشده در کتابخانه ساخته می‌شود.
      const publish = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/publish`,
        headers: adminHeaders(),
      });
      expect(publish.statusCode).toBe(200);
      const publishBody = publish.json() as {
        job: { status: string; publishedVideoId: string };
        videoId: string;
        aiLabel: string;
        idempotent: boolean;
      };
      expect(publishBody.job.status).toBe("published");
      expect(publishBody.videoId).toBe(publishBody.job.publishedVideoId);
      expect(publishBody.aiLabel).toBe("AI_GENERATED");
      expect(publishBody.idempotent).toBe(false);

      const videoRow = await pool.query<{
        status: string;
        is_ai_generated: boolean;
        rights_status: string;
        rights_type: string;
        reviewed_by: string;
        ai_job_id: string;
      }>(`SELECT status, is_ai_generated, rights_status, rights_type, reviewed_by, ai_job_id FROM video_items WHERE id = $1`, [
        publishBody.videoId,
      ]);
      expect(videoRow.rows[0]).toMatchObject({
        status: "published",
        is_ai_generated: true,
        rights_status: "verified",
        rights_type: "ai_generated",
        reviewed_by: adminId,
        ai_job_id: firstBody.job.id,
      });
      const transcriptCount = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM video_transcript_segments WHERE video_id = $1`,
        [publishBody.videoId],
      );
      expect(Number(transcriptCount.rows[0]!.count)).toBeGreaterThanOrEqual(2);

      const studentVideo = await app.inject({
        method: "GET",
        url: `/v1/videos/${publishBody.videoId}`,
        headers: auth(studentToken),
      });
      expect(studentVideo.statusCode).toBe(200);
      const studentVideoBody = studentVideo.json() as {
        video: { isAiGenerated: boolean; aiLabel: string; rightsType: string; attributionText: string };
      };
      expect(studentVideoBody.video.isAiGenerated).toBe(true);
      expect(studentVideoBody.video.aiLabel).toBe("AI_GENERATED");
      expect(studentVideoBody.video.rightsType).toBe("ai_generated");
      expect(studentVideoBody.video.attributionText).toContain("هوش مصنوعی");

      const publishReplay = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${firstBody.job.id}/publish`,
        headers: adminHeaders(),
      });
      expect(publishReplay.statusCode).toBe(200);
      expect((publishReplay.json() as { idempotent: boolean }).idempotent).toBe(true);

      // برداشت ویدئوی AI منتشرشده از کتابخانه (takedown).
      const takedown = await app.inject({
        method: "POST",
        url: `/v1/admin/videos/items/${publishBody.videoId}/withdraw`,
        headers: adminHeaders("برداشت آزمایشی ویدئوی AI"),
      });
      expect(takedown.statusCode).toBe(200);
      const hidden = await app.inject({
        method: "GET",
        url: `/v1/videos/${publishBody.videoId}`,
        headers: auth(studentToken),
      });
      expect(hidden.statusCode).toBe(404);

      // ثبت رویدادها و Audit.
      const events = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM ai_video_job_events WHERE job_id = $1`,
        [firstBody.job.id],
      );
      expect(Number(events.rows[0]!.count)).toBeGreaterThanOrEqual(3);
      const audits = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM audit_logs WHERE entity_id IN ($1, $2) AND action LIKE 'video_ai.%'`,
        [firstBody.job.id, cancelId],
      );
      expect(Number(audits.rows[0]!.count)).toBeGreaterThanOrEqual(4);

      // رد انسانی روی کار دیگر.
      const rejectRes = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: {
          ...payload,
          title: "کار برای رد انسانی",
          idempotencyKey: `${PREFIX}reject-${randomUUID()}`,
        },
      });
      expect(rejectRes.statusCode).toBe(201);
      const rejectId = (rejectRes.json() as { job: { id: string } }).job.id;
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/v1/admin/video-ai/jobs/${rejectId}/process`,
            headers: adminHeaders(),
          })
        ).statusCode,
      ).toBe(200);
      const rejected = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${rejectId}/review`,
        headers: adminHeaders(),
        payload: { decision: "reject", notes: "کیفیت روایت کافی نیست." },
      });
      expect(rejected.statusCode).toBe(200);
      expect((rejected.json() as { job: { status: string } }).job.status).toBe("rejected");
      const publishRejected = await app.inject({
        method: "POST",
        url: `/v1/admin/video-ai/jobs/${rejectId}/publish`,
        headers: adminHeaders(),
      });
      expect(publishRejected.statusCode).toBe(409);

      // kill switch: ساخت و پردازش بسته، مسیر خواندن ادمین باز.
      await setSetting("video_ai_enabled", false);
      const disabledCreate = await app.inject({
        method: "POST",
        url: "/v1/admin/video-ai/jobs",
        headers: adminHeaders(),
        payload: { ...payload, title: "کار در حالت قطع", idempotencyKey: `${PREFIX}off-${randomUUID()}` },
      });
      expect(disabledCreate.statusCode).toBe(503);
      const stats = await app.inject({
        method: "GET",
        url: "/v1/admin/video-ai/stats",
        headers: auth(adminToken),
      });
      expect(stats.statusCode).toBe(200);
      const statsBody = stats.json() as { published: number; cancelled: number; actualCostRial: number };
      expect(statsBody.published).toBeGreaterThanOrEqual(1);
      expect(statsBody.cancelled).toBeGreaterThanOrEqual(1);
      expect(statsBody.actualCostRial).toBeGreaterThan(0);
      await restoreVideoAiDefaults();
    });
  });
});
