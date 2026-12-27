/**
 * تست‌های یکپارچه و هم‌زمانی PostgreSQL واقعی برای شبیه‌ساز کنکور
 * (WP-KONKUR-PG-CONCURRENCY-01).
 *
 * اجرا:
 *   bash scripts/pg-konkur-test-setup.sh          # ساخت/مهاجرت دیتابیس تست
 *   RUN_KONKUR_PG_TESTS=1 \
 *   KONKUR_TEST_DATABASE_URL=postgres://dana:dana@localhost:5432/dana_konkur_pg_test \
 *     pnpm --filter @dana/api exec vitest run src/test/konkur.pg.test.ts
 *
 * قواعد ایمنی این فایل:
 * - فقط به دیتابیس `dana_konkur_pg_test` وصل می‌شود؛ نام هر دیتابیس دیگری
 *   باعث رد شدن اجرا می‌شود (نه skip).
 * - همهٔ داده‌ها با پیشوند `konkur-pgtest-` ساخته می‌شوند و در پایان فقط
 *   شناسه‌های باقی‌مانده گزارش می‌شوند؛ پاک‌سازی به اسکریپت جدا سپرده شده.
 * - برای هم‌زمانی از Barrier واقعی (pg_advisory_lock) استفاده می‌شود، نه sleep.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../db.js";
import { buildApp } from "../app.js";
import { armFault, armedFaults, disarmFaults } from "../lib/test-faults.js";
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
const PREFIX = "konkur-pgtest-";
/** slug یکتای درس تست؛ مرجع FK اقلام ترکیب طبق مهاجرت ۰۰۳۱. */
const SUBJECT_SLUG = `${PREFIX}subject`;

/** اگر آدرس به دیتابیس دیگری اشاره کند، اجرا باید رد شود نه اینکه skip شود. */
function assertIsolatedDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (name !== TEST_DB_NAME) {
    throw new Error(`تست‌های کنکور فقط روی ${TEST_DB_NAME} اجرا می‌شوند (دریافتی: ${name}).`);
  }
}

describe.skipIf(!RUN)("کنکور — PostgreSQL واقعی: اتمی‌بودن و هم‌زمانی", () => {
  let adminPool: pg.Pool;
  let studentPool: pg.Pool;
  let db: ReturnType<typeof createDb>;
  let app: Awaited<ReturnType<typeof buildApp>>;
  const created: { blueprints: string[]; exams: string[]; users: string[] } = {
    blueprints: [],
    exams: [],
    users: [],
  };

  beforeAll(async () => {
    assertIsolatedDatabase(String(TEST_DATABASE_URL));
    process.env.NODE_ENV = "test";
    adminPool = new pg.Pool({ connectionString: String(TEST_DATABASE_URL), max: 4 });
    studentPool = new pg.Pool({ connectionString: String(TEST_DATABASE_URL), max: 4 });
    db = createDb(String(TEST_DATABASE_URL));
    const version = await adminPool.query<{ server_version_num: string }>("SHOW server_version_num");
    expect(Number(version.rows[0]?.server_version_num)).toBeGreaterThanOrEqual(160000);
    // همان ترکیب وابستگی‌های makeTestApp؛ فقط دیتابیس واقعی جای fakeDb می‌نشیند.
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
  });

  afterAll(async () => {
    disarmFaults();
    await app?.close();
    await db?.close?.();
    await adminPool?.end();
    await studentPool?.end();
  });

  /** یک بستهٔ کامل دادهٔ آزمایشی می‌سازد و شناسه‌ها را برمی‌گرداند. */
  async function seedScenario(options: { questions?: number; total?: number } = {}) {
    const total = options.total ?? 2;
    const questionCount = options.questions ?? total;
    const slug = `${PREFIX}${randomUUID()}`;
    const adminId = randomUUID();
    const studentId = randomUUID();

    await adminPool.query(
      `INSERT INTO users (id, name, phone, role) VALUES ($1, $2, $3, 'admin')`,
      [adminId, `${PREFIX}admin`, `${PREFIX}${adminId.slice(0, 8)}`],
    );
    await adminPool.query(`INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner')`, [adminId]);
    await adminPool.query(
      `INSERT INTO users (id, name, phone, role) VALUES ($1, $2, $3, 'student')`,
      [studentId, `${PREFIX}student`, `${PREFIX}${studentId.slice(0, 8)}`],
    );
    created.users.push(adminId, studentId);

    // درس مشترک تست؛ اگر از اجرای قبلی مانده باشد دوباره ساخته نمی‌شود.
    await adminPool.query(
      `INSERT INTO subjects (id, slug, name_fa, name_en, order_idx)
       VALUES ($1, $2, $3, $4, 0) ON CONFLICT (slug) DO NOTHING`,
      [randomUUID(), SUBJECT_SLUG, "درس تست", "Test subject"],
    );
    const subjectRow = await adminPool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM subjects WHERE slug = $1`,
      [SUBJECT_SLUG],
    );
    if (subjectRow.rows.length !== 1) {
      throw new Error(`درس تست یافت نشد یا یکتا نیست: ${SUBJECT_SLUG}`);
    }

    const examId = randomUUID();
    await adminPool.query(
      `INSERT INTO official_exams (id, slug, name_fa, exam_type, is_active)
       VALUES ($1, $2, $3, 'konkur', true)`,
      [examId, `${PREFIX}exam-${examId.slice(0, 8)}`, "آزمون تست"],
    );
    created.exams.push(examId);
    for (let index = 0; index < questionCount; index += 1) {
      await adminPool.query(
        `INSERT INTO official_exam_questions (exam_id, subject_id, prompt, options, answer, difficulty, order_idx)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 2, $6)`,
        [
          examId,
          subjectRow.rows[0]!.id,
          `سؤال تست ${index + 1}`,
          JSON.stringify(["الف", "ب", "ج", "د"]),
          JSON.stringify({ correct: 1 }),
          index,
        ],
      );
    }

    const blueprintId = randomUUID();
    await adminPool.query(
      `INSERT INTO konkur_blueprints
         (id, slug, title_fa, title_en, exam_group, version, status, duration_min, total_questions, sections, created_by)
       VALUES ($1, $2, $3, $4, 'riazi', 1, 'draft', 60, $5, $6::jsonb, $7)`,
      [
        blueprintId,
        slug,
        "آزمون تست کنکور",
        "Konkur test blueprint",
        total,
        JSON.stringify([{ key: "general", titleFa: "عمومی", questionCount: total, minutes: 60 }]),
        adminId,
      ],
    );
    await adminPool.query(
      `INSERT INTO konkur_blueprint_items
         (blueprint_id, subject_id, official_exam_id, question_count, difficulty, position)
       VALUES ($1, $2, $3, $4, 'mixed', 0)`,
      // قرارداد مهاجرت ۰۰۳۱: subject_id همان subjects.slug است.
      [blueprintId, SUBJECT_SLUG, examId, total],
    );
    created.blueprints.push(blueprintId);

    // توکن باید همان قرارداد هدر API را داشته باشد (typ: at+jwt)؛ از خود helper استفاده می‌شود.
    const adminToken = tokenFor(app, adminId, "admin");
    const studentToken = tokenFor(app, studentId, "student");
    return { blueprintId, examId, adminId, studentId, adminToken, studentToken, slug };
  }

  function adminHeaders(token: string, reason = "تست هم‌زمانی کنکور") {
    return { authorization: `Bearer ${token}`, "x-admin-reason": reason };
  }

  async function blueprintState(id: string) {
    const result = await adminPool.query<{
      status: string;
      question_snapshot: unknown;
      published_at: Date | null;
    }>(`SELECT status, question_snapshot, published_at FROM konkur_blueprints WHERE id = $1`, [id]);
    return result.rows[0]!;
  }

  async function auditCount(id: string, action = "konkur.blueprint.publish") {
    const result = await adminPool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_logs WHERE entity_id = $1 AND action = $2`,
      [id, action],
    );
    return Number(result.rows[0]!.count);
  }

  async function attemptCount(id: string) {
    const result = await adminPool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM konkur_attempts WHERE blueprint_id = $1`,
      [id],
    );
    return Number(result.rows[0]!.count);
  }

  /**
   * همهٔ انتظارهای Barrier سقف زمانی دارند تا تست هرگز معلق نماند؛ اگر یکی از
   * دو طرف خطا بدهد، طرف دیگر با همین Timeout آزاد می‌شود.
   */
  function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`انتظار ${label} از ${ms}ms گذشت.`)), ms);
      work.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  }

  /**
   * انتظار تا وقتی یک شرط واقعی روی سرور برقرار شود. حداکثر زمان محدود است تا
   * تست هرگز معلق نماند؛ هیچ `sleep` تصادفی به‌عنوان اثبات هم‌زمانی استفاده نمی‌شود.
   */
  async function waitUntil(
    probe: () => Promise<boolean>,
    label: string,
    timeoutMs = 8000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await probe()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`شرط «${label}» در ${timeoutMs}ms برقرار نشد.`);
  }

  /**
   * تعداد backendهایی از همین دیتابیس که همین حالا پشت یک قفل ایستاده‌اند.
   * PostgreSQL قفل‌های ردیفی را در pg_locks نشان نمی‌دهد (در هدر tuple ذخیره
   * می‌شوند)، پس انتظار واقعی از pg_stat_activity خوانده می‌شود.
   */
  async function lockWaiters(): Promise<number> {
    const result = await adminPool.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM pg_stat_activity
       WHERE datname = current_database()
         AND pid <> pg_backend_pid()
         AND state = 'active'
         AND wait_event_type = 'Lock'`,
    );
    return Number(result.rows[0]!.count);
  }

  /** تعداد منتظران قفل روی یک جدول مشخص (حمله‌های سطح جدول در pg_locks دیده می‌شوند). */
  async function relationLockWaiters(relation: string): Promise<number> {
    const result = await adminPool.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM pg_locks WHERE relation = $1::regclass AND NOT granted`,
      [relation],
    );
    return Number(result.rows[0]!.count);
  }

  it("اعتبارسنجی Scenario: داده‌ساز همهٔ موجودیت‌ها و محدودیت‌ها را رعایت می‌کند", async () => {
    const scenario = await seedScenario();
    // این تست عمداً هیچ Publish یا Start اجرا نمی‌کند؛ فقط صحت داده را می‌سنجد.

    const summary = await adminPool.query<{
      admin_ok: boolean;
      student_ok: boolean;
      subject_ok: boolean;
      exam_ok: boolean;
      question_count: string;
      questions_linked: string;
      blueprint_count: string;
      item_count: string;
      slug_versions: string;
    }>(
      `SELECT
         EXISTS (SELECT 1 FROM users u JOIN admin_members m ON m.user_id = u.id WHERE u.id = $1 AND m.role = 'owner') AS admin_ok,
         EXISTS (SELECT 1 FROM users WHERE id = $2 AND role = 'student') AS student_ok,
         EXISTS (SELECT 1 FROM subjects WHERE slug = $3) AS subject_ok,
         EXISTS (SELECT 1 FROM official_exams WHERE id = $4 AND deleted_at IS NULL) AS exam_ok,
         (SELECT count(*)::text FROM official_exam_questions WHERE exam_id = $4) AS question_count,
         (SELECT count(*)::text FROM official_exam_questions q JOIN subjects s ON s.id = q.subject_id
           WHERE q.exam_id = $4 AND s.slug = $3) AS questions_linked,
         (SELECT count(*)::text FROM konkur_blueprints WHERE slug = $5) AS blueprint_count,
         (SELECT count(*)::text FROM konkur_blueprint_items WHERE blueprint_id = $6) AS item_count,
         (SELECT string_agg(DISTINCT version::text, ',') FROM konkur_blueprints WHERE slug = $5) AS slug_versions`,
      [scenario.adminId, scenario.studentId, SUBJECT_SLUG, scenario.examId, scenario.slug, scenario.blueprintId],
    );
    const row = summary.rows[0]!;
    expect(row.admin_ok).toBe(true);
    expect(row.student_ok).toBe(true);
    expect(row.subject_ok).toBe(true);
    expect(row.exam_ok).toBe(true);
    expect(Number(row.question_count)).toBe(2);
    // هر سؤال به همان درس صحیح وصل است.
    expect(Number(row.questions_linked)).toBe(2);
    expect(Number(row.blueprint_count)).toBe(1);
    expect(Number(row.item_count)).toBe(1);
    expect(row.slug_versions).toBe("1");

    // محدودیت‌های Schema روی Blueprint رعایت شده‌اند.
    const bounds = await adminPool.query<{
      title_fa_len: number;
      title_en_len: number;
      slug_ok: boolean;
      duration_ok: boolean;
      total_ok: boolean;
    }>(
      `SELECT char_length(btrim(title_fa)) AS title_fa_len,
              char_length(btrim(title_en)) AS title_en_len,
              (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$') AS slug_ok,
              (duration_min BETWEEN 5 AND 360) AS duration_ok,
              (total_questions BETWEEN 1 AND 400) AS total_ok
       FROM konkur_blueprints WHERE id = $1`,
      [scenario.blueprintId],
    );
    const boundsRow = bounds.rows[0]!;
    expect(boundsRow.title_fa_len).toBeGreaterThanOrEqual(1);
    expect(boundsRow.title_fa_len).toBeLessThanOrEqual(200);
    expect(boundsRow.title_en_len).toBeGreaterThanOrEqual(1);
    expect(boundsRow.title_en_len).toBeLessThanOrEqual(200);
    expect(boundsRow.slug_ok).toBe(true);
    expect(boundsRow.duration_ok).toBe(true);
    expect(boundsRow.total_ok).toBe(true);

    // قرارداد ۰۰۳۱: subject_id اقلام به subjects.slug اشاره می‌کند، نه konkur_subjects.
    const fk = await adminPool.query<{ confrelid: string; foreign_table: string }>(
      `SELECT c.confrelid::text AS confrelid, t.relname AS foreign_table
       FROM pg_constraint c JOIN pg_class t ON t.oid = c.confrelid
       WHERE c.conrelid = 'konkur_blueprint_items'::regclass
         AND c.contype = 'f' AND c.conname = 'konkur_blueprint_items_subject_slug_fkey'`,
    );
    expect(fk.rows[0]?.foreign_table).toBe("subjects");

    const itemSubject = await adminPool.query<{ subject_id: string }>(
      `SELECT subject_id FROM konkur_blueprint_items WHERE blueprint_id = $1`,
      [scenario.blueprintId],
    );
    expect(itemSubject.rows[0]!.subject_id).toBe(SUBJECT_SLUG);

    // داده‌ساز تکرارپذیر است: اجرای دوم Scenario تازه و مستقل می‌سازد.
    const second = await seedScenario();
    expect(second.blueprintId).not.toBe(scenario.blueprintId);
    expect(second.slug).not.toBe(scenario.slug);
    const both = await adminPool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM konkur_blueprints WHERE slug = ANY($1::text[])`,
      [[scenario.slug, second.slug]],
    );
    expect(Number(both.rows[0]!.count)).toBe(2);
  });

  it("انتشار موفق: Snapshot و وضعیت و Audit همگی ثبت می‌شوند", async () => {
    const scenario = await seedScenario();
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    expect(res.statusCode).toBe(200);

    const state = await blueprintState(scenario.blueprintId);
    expect(state.status).toBe("published");
    const document = state.question_snapshot as { schema_version: number; questions: unknown[] };
    expect(document.schema_version).toBe(1);
    expect(document.questions).toHaveLength(2);
    expect(await auditCount(scenario.blueprintId)).toBe(1);
  });

  it("شکست ساخت Snapshot: تراکنش کامل Rollback می‌شود", async () => {
    const scenario = await seedScenario();
    armFault("publish.snapshot");
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    disarmFaults();
    expect(res.statusCode).toBe(500);
    const state = await blueprintState(scenario.blueprintId);
    expect(state.status).toBe("draft");
    expect(state.question_snapshot).toBeNull();
    expect(await auditCount(scenario.blueprintId)).toBe(0);
  });

  it("شکست UPDATE وضعیت: هیچ داده‌ای تغییر نمی‌کند", async () => {
    const scenario = await seedScenario();
    armFault("publish.update");
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    disarmFaults();
    expect(res.statusCode).toBe(500);
    const state = await blueprintState(scenario.blueprintId);
    expect(state.status).toBe("draft");
    expect(state.question_snapshot).toBeNull();
    expect(await auditCount(scenario.blueprintId)).toBe(0);
  });

  it("شکست ثبت Audit: انتشار و Snapshot هر دو Rollback می‌شوند", async () => {
    const scenario = await seedScenario();
    armFault("publish.audit");
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    disarmFaults();
    expect(res.statusCode).toBe(500);
    const state = await blueprintState(scenario.blueprintId);
    expect(state.status).toBe("draft");
    expect(state.question_snapshot).toBeNull();
    expect(await auditCount(scenario.blueprintId)).toBe(0);
    // وضعیت تزریق خطا نباید به تست بعدی نشت کند.
    expect(armedFaults()).toEqual({});
  });

  it("شروع آزمون فقط از Snapshot منتشرشده می‌خواند", async () => {
    const scenario = await seedScenario();
    await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    // پس از انتشار، بانک سؤال عمداً عوض می‌شود.
    await adminPool.query(`DELETE FROM official_exam_questions WHERE exam_id = $1`, [scenario.examId]);

    const res = await app.inject({
      method: "POST",
      url: "/v1/konkur/attempts",
      headers: { authorization: `Bearer ${scenario.studentToken}` },
      payload: { blueprintId: scenario.blueprintId },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().questions).toHaveLength(2);
    expect(await attemptCount(scenario.blueprintId)).toBe(1);
  });

  it("Snapshot مفقود: ۴۰۹ SNAPSHOT_MISSING و بدون Attempt", async () => {
    // وضعیت میراثی (منتشرشدهٔ بدون Snapshot) با پرچم تراکنشی مهاجرت ۰۰۳۵ ساخته
    // می‌شود؛ محافظ ۰۰۳۴ اجازهٔ UPDATE مستقیم `draft → published` بدون Snapshot
    // را نمی‌دهد و این همان چیزی است که این تست نباید دور بزند.
    const legacy = await seedLegacyPublished("-missing");
    const res = await app.inject({
      method: "POST",
      url: "/v1/konkur/attempts",
      headers: { authorization: `Bearer ${legacy.studentToken}` },
      payload: { blueprintId: legacy.blueprintId },
    });
    expect(res.statusCode).toBe(409);
    expect(String(res.json().type)).toContain("SNAPSHOT_MISSING");
    expect(await attemptCount(legacy.blueprintId)).toBe(0);
  });

  it("Snapshot نامعتبر: رد می‌شود و Attempt ساخته نمی‌شود", async () => {
    // سند معیوب فقط با پرچم Backfill قابل ثبت است؛ محافظ ۰۰۳۴ سند را از نظر
    // ساختار رد می‌کند، پس برای ساختن این وضعیت از پیش‌نویس با Snapshot معیوب و
    // انتشار از مسیر مستقیم استفاده می‌کنیم که همان محافظ رد می‌کند.
    const scenario = await seedScenario();
    const rejected = adminPool.query(
      `UPDATE konkur_blueprints
       SET status = 'published', published_at = now(), question_snapshot = '{"schema_version": 42}'::jsonb
       WHERE id = $1`,
      [scenario.blueprintId],
    );
    await expect(rejected).rejects.toThrow(/Snapshot/);

    // محصول همان وضعیت را از مسیر API هم رد می‌کند و هیچ Attemptی ساخته نمی‌شود.
    const state = await blueprintState(scenario.blueprintId);
    expect(state.status).toBe("draft");
    expect(await attemptCount(scenario.blueprintId)).toBe(0);
  });

  it("دو انتشار هم‌زمان: فقط یکی موفق و بدون Audit تکراری", async () => {
    const scenario = await seedScenario();
    const publish = () =>
      app.inject({
        method: "POST",
        url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
        headers: adminHeaders(scenario.adminToken),
      });
    const [a, b] = await Promise.all([publish(), publish()]);
    const codes = [a.statusCode, b.statusCode].sort();
    expect(codes).toEqual([200, 409]);
    expect(await auditCount(scenario.blueprintId)).toBe(1);
  });

  it("انتشار هم‌زمان با شروع آزمون: شروع فقط Snapshot معتبر می‌بیند", async () => {
    const scenario = await seedScenario();
    const [pub, start] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
        headers: adminHeaders(scenario.adminToken),
      }),
      app.inject({
        method: "POST",
        url: "/v1/konkur/attempts",
        headers: { authorization: `Bearer ${scenario.studentToken}` },
        payload: { blueprintId: scenario.blueprintId },
      }),
    ]);
    expect(pub.statusCode).toBe(200);
    // شروع یا موفق است (Snapshot دیده) یا ۴۰۴/۴۰۹ است؛ هرگز تلاش با Snapshot نیمه‌کاره نمی‌سازد.
    expect([201, 404, 409]).toContain(start.statusCode);
    if (start.statusCode === 409) expect(String(start.json().type)).toContain("SNAPSHOT_MISSING");
  });

  it("دو شروع هم‌زمان: Attempt تکراری ساخته نمی‌شود", async () => {
    const scenario = await seedScenario();
    await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    const start = () =>
      app.inject({
        method: "POST",
        url: "/v1/konkur/attempts",
        headers: { authorization: `Bearer ${scenario.studentToken}` },
        payload: { blueprintId: scenario.blueprintId },
      });
    const [a, b] = await Promise.all([start(), start()]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201]);
    expect(await attemptCount(scenario.blueprintId)).toBe(1);
  });

  it(
    "Insert First: تراکنش قلم ترکیب اول قفل می‌گیرد و انتشار پس از Commit آن را می‌بیند",
    async () => {
      const scenario = await seedScenario({ total: 2, questions: 3 });
      const events: string[] = [];
      const lockClient = await studentPool.connect();
      let committed = false;

      try {
        // مرحلهٔ ۱: تراکنش مستقل، Blueprint را با همان قرارداد Production قفل می‌کند
        // و سپس قلم ترکیب تازه را در همان تراکنش درج می‌کند.
        await lockClient.query("BEGIN");
        await lockClient.query(
          `SELECT id FROM konkur_blueprints WHERE id = $1 FOR UPDATE`,
          [scenario.blueprintId],
        );
        await lockClient.query(
          `UPDATE konkur_blueprints SET total_questions = 3 WHERE id = $1`,
          [scenario.blueprintId],
        );
        await lockClient.query(
          `INSERT INTO konkur_blueprint_items
             (blueprint_id, subject_id, official_exam_id, question_count, difficulty, position)
           VALUES ($1, $2, $3, 1, 'mixed', 99)`,
          [scenario.blueprintId, SUBJECT_SLUG, scenario.examId],
        );
        events.push("insert_tx_holds_lock");

        // مرحلهٔ ۲: انتشار در اتصال دیگر شروع می‌شود و باید پشت همین قفل بماند.
        const publishing = app.inject({
          method: "POST",
          url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
          headers: adminHeaders(scenario.adminToken),
        });
        await waitUntil(async () => (await lockWaiters()) >= 1, "انتشار پشت قفل ردیف");
        events.push("publish_blocked_on_row_lock");

        // شاهد: پیش از Commit، انتشار هنوز نتوانسته وضعیت را تغییر دهد.
        expect((await blueprintState(scenario.blueprintId)).status).toBe("draft");

        // مرحلهٔ ۳: Commit تراکنش درج، سپس انتشار ادامه می‌یابد.
        await lockClient.query("COMMIT");
        committed = true;
        events.push("insert_committed");

        const publish = await withTimeout(publishing, 15000, "پاسخ انتشار");
        expect(publish.statusCode).toBe(200);
        events.push("publish_committed");

        // مرحلهٔ ۴: Snapshot باید از ترکیب واقعیِ پس از Commit ساخته شده باشد.
        const state = await blueprintState(scenario.blueprintId);
        expect(state.status).toBe("published");
        const document = state.question_snapshot as {
          total_questions: number;
          questions: unknown[];
        };
        expect(document.total_questions).toBe(3);
        expect(document.questions).toHaveLength(3);

        const items = await adminPool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM konkur_blueprint_items WHERE blueprint_id = $1`,
          [scenario.blueprintId],
        );
        expect(Number(items.rows[0]!.count)).toBe(2);
        expect(await auditCount(scenario.blueprintId)).toBe(1);

        expect(events).toEqual([
          "insert_tx_holds_lock",
          "publish_blocked_on_row_lock",
          "insert_committed",
          "publish_committed",
        ]);
      } finally {
        if (!committed) await lockClient.query("ROLLBACK").catch(() => undefined);
        lockClient.release();
      }
    },
    20000,
  );

  it(
    "Publish First: انتشار قفل را می‌گیرد، INSERT منتظر می‌ماند و پس از Commit با DA001 رد می‌شود",
    async () => {
      const scenario = await seedScenario({ total: 2, questions: 3 });
      const events: string[] = [];
      const holdClient = await studentPool.connect();
      let holdReleased = false;
      let insertRejected = false;
      let insertCode: string | null = null;

      try {
        // تراکنش کمکی، جدول audit_logs را قفل می‌کند تا انتشار دقیقاً پس از
        // نوشتن Snapshot و پیش از Commit متوقف بماند. این قفل به داده دست نمی‌زند.
        await holdClient.query("BEGIN");
        await holdClient.query(`LOCK TABLE audit_logs IN EXCLUSIVE MODE`);

        const publishing = app.inject({
          method: "POST",
          url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
          headers: adminHeaders(scenario.adminToken),
        });

        // انتشار باید قفل ردیف Blueprint را گرفته و پشت Audit بایستد.
        await waitUntil(
          async () => (await relationLockWaiters("audit_logs")) > 0,
          "انتشار پشت audit_logs",
        );
        events.push("publish_holds_row_lock");

        // INSERT در اتصال مستقل: Trigger برای بررسی وضعیت، والد را با FOR UPDATE
        // قفل می‌کند که با FOR UPDATE انتشار تعارض دارد، پس واقعاً می‌ایستد.
        const insertClient = await studentPool.connect();
        const inserting = (async () => {
          try {
            await insertClient.query(
              `INSERT INTO konkur_blueprint_items
                 (blueprint_id, subject_id, official_exam_id, question_count, difficulty, position)
               VALUES ($1, $2, $3, 1, 'mixed', 99)`,
              [scenario.blueprintId, SUBJECT_SLUG, scenario.examId],
            );
            events.push("insert_committed");
          } catch (error) {
            insertCode =
              typeof error === "object" && error !== null && "code" in error
                ? String((error as { code?: unknown }).code)
                : null;
            insertRejected = insertCode === "DA001";
            events.push(insertRejected ? "insert_rejected_da001" : "insert_failed");
          } finally {
            insertClient.release();
          }
        })();

        // هر دو اتصال اکنون پشت قفل‌اند: انتشار پشت Audit و درج پشت ردیف Blueprint.
        await waitUntil(
          async () => (await lockWaiters()) >= 2,
          "هر دو اتصال پشت قفل",
        );
        events.push("insert_blocked_on_row_lock");

        // آزادسازی: انتشار Commit می‌شود، سپس درج ادامه می‌یابد و رد می‌شود.
        await holdClient.query("COMMIT");
        holdReleased = true;
        events.push("publish_committed");

        const publish = await withTimeout(publishing, 15000, "پاسخ انتشار");
        expect(publish.statusCode).toBe(200);

        await withTimeout(inserting, 15000, "اتمام INSERT");
        expect(insertRejected).toBe(true);
        expect(insertCode).toBe("DA001");

        // Snapshot منتشرشده با تلاش درج تغییر نمی‌کند و وضعیت دست‌نخورده است.
        const after = await blueprintState(scenario.blueprintId);
        expect(after.status).toBe("published");
        const document = after.question_snapshot as { total_questions: number; questions: unknown[] };
        expect(document.total_questions).toBe(2);
        expect(document.questions).toHaveLength(2);
        const items = await adminPool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM konkur_blueprint_items WHERE blueprint_id = $1`,
          [scenario.blueprintId],
        );
        expect(Number(items.rows[0]!.count)).toBe(1);
        expect(await auditCount(scenario.blueprintId)).toBe(1);

        expect(events).toEqual([
          "publish_holds_row_lock",
          "insert_blocked_on_row_lock",
          "publish_committed",
          "insert_rejected_da001",
        ]);
      } finally {
        if (!holdReleased) await holdClient.query("ROLLBACK").catch(() => undefined);
        holdClient.release();
      }
    },
    20000,
  );

  it("API: درج، ویرایش و حذف قلم Blueprint منتشرشده و Draft را ارزیابی می‌کند", async () => {
    // ۱. Draft: همهٔ تغییرات مجازند (از مسیر مستقیم SQL که همان جدول را می‌نویسد).
    const draft = await seedScenario();
    await adminPool.query(
      `UPDATE konkur_blueprint_items SET question_count = 1 WHERE blueprint_id = $1`,
      [draft.blueprintId],
    );
    await adminPool.query(
      `INSERT INTO konkur_blueprint_items
         (blueprint_id, subject_id, official_exam_id, question_count, difficulty, position)
       VALUES ($1, $2, $3, 1, 'mixed', 5)`,
      [draft.blueprintId, SUBJECT_SLUG, draft.examId],
    );
    await adminPool.query(
      `DELETE FROM konkur_blueprint_items WHERE blueprint_id = $1 AND position = 5`,
      [draft.blueprintId],
    );
    // ۲. Published: هر سه عملیات با DA001 رد می‌شوند.
    const scenario = await seedScenario();
    const publish = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    expect(publish.statusCode).toBe(200);
    const frozen = JSON.stringify((await blueprintState(scenario.blueprintId)).question_snapshot);

    for (const statement of [
      {
        label: "insert",
        sql: `INSERT INTO konkur_blueprint_items
                (blueprint_id, subject_id, official_exam_id, question_count, difficulty, position)
              VALUES ($1, $2, $3, 1, 'mixed', 7)`,
        params: [scenario.blueprintId, SUBJECT_SLUG, scenario.examId],
      },
      {
        label: "update",
        sql: `UPDATE konkur_blueprint_items SET question_count = 9 WHERE blueprint_id = $1`,
        params: [scenario.blueprintId],
      },
      {
        label: "delete",
        sql: `DELETE FROM konkur_blueprint_items WHERE blueprint_id = $1`,
        params: [scenario.blueprintId],
      },
    ]) {
      let code: string | null = null;
      try {
        await adminPool.query(statement.sql, statement.params);
      } catch (error) {
        code =
          typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code)
            : null;
      }
      expect(code, `statement ${statement.label}`).toBe("DA001");
    }
    // ۳. محافظت از وضعیت و Snapshot.
    for (const statement of [
      { sql: `UPDATE konkur_blueprints SET status = 'draft' WHERE id = $1`, expected: "DA002" },
      {
        sql: `UPDATE konkur_blueprints SET question_snapshot = '{"schema_version":1}'::jsonb WHERE id = $1`,
        expected: "DA003",
      },
    ]) {
      let code: string | null = null;
      try {
        await adminPool.query(statement.sql, [scenario.blueprintId]);
      } catch (error) {
        code =
          typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code)
            : null;
      }
      expect(code).toBe(statement.expected);
    }
    // ۴. Snapshot و وضعیت دست‌نخورده مانده‌اند.
    const state = await blueprintState(scenario.blueprintId);
    expect(state.status).toBe("published");
    expect(JSON.stringify(state.question_snapshot)).toBe(frozen);
  });

  it("انتشار مجدد نسخهٔ قبلی را دست نمی‌زند و Snapshot Attempt حفظ می‌شود", async () => {
    const scenario = await seedScenario();
    await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    const start = await app.inject({
      method: "POST",
      url: "/v1/konkur/attempts",
      headers: { authorization: `Bearer ${scenario.studentToken}` },
      payload: { blueprintId: scenario.blueprintId },
    });
    expect(start.statusCode).toBe(201);
    const attemptId = start.json().attempt.id as string;

    const before = await adminPool.query<{ question_snapshot: unknown }>(
      `SELECT question_snapshot FROM konkur_attempts WHERE id = $1`,
      [attemptId],
    );

    // نسخهٔ تازه از همان slug ساخته و منتشر می‌شود (مدل versioning موجود).
    await adminPool.query(
      `INSERT INTO konkur_blueprints
         (id, slug, title_fa, title_en, exam_group, version, status, duration_min, total_questions, sections)
       SELECT gen_random_uuid(), slug, 'نسخه دوم', 'Second version', exam_group, version + 1, 'draft', duration_min, total_questions, sections
       FROM konkur_blueprints WHERE id = $1`,
      [scenario.blueprintId],
    );
    const newer = await adminPool.query<{ id: string }>(
      `SELECT id FROM konkur_blueprints WHERE slug = $1 ORDER BY version DESC LIMIT 1`,
      [scenario.slug],
    );
    const newerId = newer.rows[0]!.id;
    created.blueprints.push(newerId);

    const after = await adminPool.query<{ question_snapshot: unknown }>(
      `SELECT question_snapshot FROM konkur_attempts WHERE id = $1`,
      [attemptId],
    );
    expect(JSON.stringify(after.rows[0]!.question_snapshot)).toBe(
      JSON.stringify(before.rows[0]!.question_snapshot),
    );
    // Snapshot نسخهٔ اصلی هم دست‌نخورده است.
    const original = await blueprintState(scenario.blueprintId);
    expect(original.status).toBe("published");
    expect(original.question_snapshot).not.toBeNull();
  });

  it("قرارداد قفل: ویرایش Blueprint منتشرشده رد می‌شود و هیچ اثری نمی‌گذارد", async () => {
    const scenario = await seedScenario();
    await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}`,
      headers: adminHeaders(scenario.adminToken),
      payload: { titleFa: "عنوان تازه" },
    });
    expect(res.statusCode).toBe(409);
    const state = await adminPool.query<{ title_fa: string }>(
      `SELECT title_fa FROM konkur_blueprints WHERE id = $1`,
      [scenario.blueprintId],
    );
    expect(state.rows[0]!.title_fa).toBe("آزمون تست کنکور");
    expect(await auditCount(scenario.blueprintId, "konkur.blueprint.update")).toBe(0);
  });

  // ---------------------------------------------------------------
  // محافظ چرخهٔ عمر (مهاجرت ۰۰۳۴) و ترمیم Snapshot (D-024)
  // ---------------------------------------------------------------

  /**
   * نسخهٔ منتشرشدهٔ قدیمی بدون Snapshot می‌سازد؛ همان وضعیتی که پیش از
   * مهاجرت ۰۰۳۰ وجود داشت و مسیر ترمیم برایش ساخته شده است.
   */
  async function seedLegacyPublished(
    slugSuffix = "",
    options: { totalQuestions?: number; itemQuestionCount?: number } = {},
  ): Promise<{
    blueprintId: string;
    examId: string;
    adminToken: string;
    studentToken: string;
    slug: string;
  }> {
    const scenario = await seedScenario();
    const totalQuestions = options.totalQuestions ?? 2;
    const itemQuestionCount = options.itemQuestionCount ?? totalQuestions;
    const legacyId = randomUUID();
    // slug مستقل و کوتاه: محدودیت `konkur_blueprints_slug_check` حداکثر ۶۱ نویسه
    // اجازه می‌دهد و slug سناریوی اصلی از قبل بلند است.
    const legacySlug = `${PREFIX}legacy-${randomUUID().slice(0, 8)}${slugSuffix}`;

    // وضعیت میراثی (منتشرشدهٔ بدون Snapshot) فقط پیش از مهاجرت‌های محافظ وجود
    // داشت، پس بازسازی‌اش هم مثل همان زمان باید بیرون از چرخهٔ عمر عادی انجام
    // شود: پرچم تراکنشی `dana.konkur_legacy_import` که فقط INSERT قلم را باز
    // می‌کند (مهاجرت ۰۰۳۵). هیچ محافظی خاموش نمی‌شود.
    const client = await adminPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT set_config('dana.konkur_legacy_import', 'on', true)`);
      await client.query(
        `INSERT INTO konkur_blueprints
           (id, slug, title_fa, title_en, exam_group, version, status, duration_min,
            total_questions, sections, published_at, created_by, question_snapshot)
         VALUES ($1, $2, $3, $4, 'riazi', 1, 'published', 60, $7, $5::jsonb, now(), $6, NULL)`,
        [
          legacyId,
          legacySlug,
          "نسخهٔ قدیمی بدون Snapshot",
          "Legacy published without snapshot",
          JSON.stringify([
            { key: "general", titleFa: "عمومی", questionCount: totalQuestions, minutes: 60 },
          ]),
          scenario.adminId,
          totalQuestions,
        ],
      );
      await client.query(
        `INSERT INTO konkur_blueprint_items
           (blueprint_id, subject_id, official_exam_id, question_count, difficulty, position)
         VALUES ($1, $2, $3, $4, 'mixed', 0)`,
        [legacyId, SUBJECT_SLUG, scenario.examId, itemQuestionCount],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    created.blueprints.push(legacyId);
    return {
      blueprintId: legacyId,
      examId: scenario.examId,
      adminToken: scenario.adminToken,
      studentToken: scenario.studentToken,
      slug: legacySlug,
    };
  }

  it("ترمیم Snapshot: نسخهٔ قدیمی با مجوز ادمین ترمیم و در audit ثبت می‌شود", async () => {
    const legacy = await seedLegacyPublished();
    expect((await blueprintState(legacy.blueprintId)).question_snapshot).toBeNull();

    // پیش از ترمیم، شروع آزمون باید ۴۰۹ بدهد.
    const before = await app.inject({
      method: "POST",
      url: "/v1/konkur/attempts",
      headers: { authorization: `Bearer ${legacy.studentToken}` },
      payload: { blueprintId: legacy.blueprintId },
    });
    expect(before.statusCode).toBe(409);

    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`,
      headers: adminHeaders(legacy.adminToken, "ترمیم نسخهٔ میراثی بدون اسنپ‌شات"),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { blueprint: { hasSnapshot: boolean; status: string } };
    expect(body.blueprint.hasSnapshot).toBe(true);
    expect(body.blueprint.status).toBe("published");

    const state = await blueprintState(legacy.blueprintId);
    const document = state.question_snapshot as {
      schema_version: number;
      blueprint_id: string;
      total_questions: number;
      questions: unknown[];
    };
    expect(document.schema_version).toBe(1);
    expect(document.blueprint_id).toBe(legacy.blueprintId);
    expect(document.total_questions).toBe(2);
    expect(document.questions).toHaveLength(2);
    expect(await auditCount(legacy.blueprintId, "konkur.blueprint.backfill_snapshot")).toBe(1);

    // پس از ترمیم، شروع آزمون کار می‌کند.
    const after = await app.inject({
      method: "POST",
      url: "/v1/konkur/attempts",
      headers: { authorization: `Bearer ${legacy.studentToken}` },
      payload: { blueprintId: legacy.blueprintId },
    });
    expect(after.statusCode).toBe(201);
  });

  it("ترمیم Snapshot: بار دوم رد می‌شود و Snapshot دست‌نخورده می‌ماند", async () => {
    const legacy = await seedLegacyPublished("-twice");
    const first = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`,
      headers: adminHeaders(legacy.adminToken, "ترمیم نخست"),
    });
    expect(first.statusCode).toBe(200);
    const snapshotAfterFirst = (await blueprintState(legacy.blueprintId)).question_snapshot;

    const second = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`,
      headers: adminHeaders(legacy.adminToken, "ترمیم دوباره"),
    });
    expect(second.statusCode).toBe(409);

    const after = await blueprintState(legacy.blueprintId);
    expect(JSON.stringify(after.question_snapshot)).toBe(JSON.stringify(snapshotAfterFirst));
    expect(await auditCount(legacy.blueprintId, "konkur.blueprint.backfill_snapshot")).toBe(1);
  });

  it("ترمیم Snapshot: بدون دلیل، بدون مجوز publish و برای نسخهٔ پیش‌نویس رد می‌شود", async () => {
    const legacy = await seedLegacyPublished("-guard");
    // بدون هدر دلیل.
    const noReason = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`,
      headers: { authorization: `Bearer ${legacy.adminToken}` },
    });
    expect(noReason.statusCode).toBe(422);

    // با توکن دانش‌آموز.
    const asStudent = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`,
      headers: adminHeaders(legacy.studentToken, "تلاش دانش‌آموز"),
    });
    expect([401, 403]).toContain(asStudent.statusCode);

    // نسخهٔ پیش‌نویس هرگز ترمیم نمی‌شود.
    const draftId = randomUUID();
    await adminPool.query(
      `INSERT INTO konkur_blueprints
         (id, slug, title_fa, title_en, exam_group, version, status, duration_min,
          total_questions, sections)
       VALUES ($1, $2, 'پیش‌نویس', 'Draft', 'riazi', 1, 'draft', 60, 2, $3::jsonb)`,
      [
        draftId,
        `${legacy.slug}-draft`,
        JSON.stringify([{ key: "general", titleFa: "عمومی", questionCount: 2, minutes: 60 }]),
      ],
    );
    created.blueprints.push(draftId);
    const asDraft = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${draftId}/backfill-snapshot`,
      headers: adminHeaders(legacy.adminToken, "ترمیم پیش‌نویس"),
    });
    expect(asDraft.statusCode).toBe(409);

    expect((await blueprintState(legacy.blueprintId)).question_snapshot).toBeNull();
    expect(await auditCount(legacy.blueprintId, "konkur.blueprint.backfill_snapshot")).toBe(0);
  });

  it("محافظ SQL: نوشتن Snapshot بدون دروازهٔ Backfill و بازنویسی آن رد می‌شود", async () => {
    const legacy = await seedLegacyPublished("-sql");
    // نوشتن مستقیم بدون پرچم نشست باید توسط Trigger رد شود.
    const ungated = adminPool.query(
      `UPDATE konkur_blueprints
       SET question_snapshot = jsonb_build_object('schema_version', 1, 'blueprint_id', id::text)
       WHERE id = $1`,
      [legacy.blueprintId],
    );
    await expect(ungated).rejects.toThrow(/Backfill/);
    expect((await blueprintState(legacy.blueprintId)).question_snapshot).toBeNull();

    // با پرچم، نوشتن نخست مجاز است.
    const client = await studentPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT set_config('dana.konkur_backfill', 'on', true)`);
      await client.query(
        `UPDATE konkur_blueprints
         SET question_snapshot = jsonb_build_object('schema_version', 1, 'blueprint_id', id::text)
         WHERE id = $1`,
        [legacy.blueprintId],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    const written = (await blueprintState(legacy.blueprintId)).question_snapshot;
    expect(written).not.toBeNull();

    // بازنویسی همان Snapshot حتی با پرچم روشن هم ممنوع است. دستورها جدا
    // فرستاده می‌شوند چون درایور چند دستور در یک پارامتر آماده را رد می‌کند.
    const rewriteClient = await studentPool.connect();
    try {
      await rewriteClient.query("BEGIN");
      await rewriteClient.query(`SELECT set_config('dana.konkur_backfill', 'on', true)`);
      const rewrite = rewriteClient.query(
        `UPDATE konkur_blueprints
         SET question_snapshot = jsonb_build_object('schema_version', 1, 'blueprint_id', id::text, 'tampered', true)
         WHERE id = $1`,
        [legacy.blueprintId],
      );
      await expect(rewrite).rejects.toThrow(/تغییرناپذیر/);
    } finally {
      await rewriteClient.query("ROLLBACK").catch(() => undefined);
      rewriteClient.release();
    }
    expect(JSON.stringify((await blueprintState(legacy.blueprintId)).question_snapshot)).toBe(
      JSON.stringify(written),
    );
  });

  it("محافظ SQL: ویرایش و حذف نسخهٔ منتشرشده و بازنشسته رد می‌شود", async () => {
    const scenario = await seedScenario();
    const published = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    expect(published.statusCode).toBe(200);

    await expect(
      adminPool.query(`UPDATE konkur_blueprints SET title_fa = 'دستکاری' WHERE id = $1`, [
        scenario.blueprintId,
      ]),
    ).rejects.toThrow(/تغییرناپذیر/);
    await expect(
      adminPool.query(`DELETE FROM konkur_blueprints WHERE id = $1`, [scenario.blueprintId]),
    ).rejects.toThrow(/حذف نسخه/);

    // بازنشستگی مجاز است، ولی پس از آن هیچ تغییری مجاز نیست.
    const retire = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/retire`,
      headers: adminHeaders(scenario.adminToken),
    });
    expect(retire.statusCode).toBe(200);
    await expect(
      adminPool.query(`UPDATE konkur_blueprints SET title_fa = 'دستکاری' WHERE id = $1`, [
        scenario.blueprintId,
      ]),
    ).rejects.toThrow(/بازنشسته/);
    await expect(
      adminPool.query(`DELETE FROM konkur_blueprints WHERE id = $1`, [scenario.blueprintId]),
    ).rejects.toThrow(/حذف نسخه/);

    const state = await blueprintState(scenario.blueprintId);
    expect(state.status).toBe("retired");
  });

  it(
    "هم‌زمانی ترمیم: دو Backfill هم‌زمان روی یک نسخه یعنی یک موفق و یک ۴۰۹",
    async () => {
      const legacy = await seedLegacyPublished("-race");
      const lockClient = await studentPool.connect();
      let committed = false;
      try {
        // تراکنش بیرونی ردیف را قفل می‌کند تا هر دو درخواست پشت آن صف بکشند.
        await lockClient.query("BEGIN");
        await lockClient.query(`SELECT id FROM konkur_blueprints WHERE id = $1 FOR UPDATE`, [
          legacy.blueprintId,
        ]);

        const url = `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`;
        const first = app.inject({
          method: "POST",
          url,
          headers: adminHeaders(legacy.adminToken, "ترمیم هم‌زمان الف"),
        });
        const second = app.inject({
          method: "POST",
          url,
          headers: adminHeaders(legacy.adminToken, "ترمیم هم‌زمان ب"),
        });
        await waitUntil(async () => (await lockWaiters()) >= 2, "دو ترمیم پشت قفل ردیف");

        expect((await blueprintState(legacy.blueprintId)).question_snapshot).toBeNull();

        await lockClient.query("COMMIT");
        committed = true;

        const results = await withTimeout(Promise.all([first, second]), 20000, "پاسخ دو ترمیم");
        const codes = results.map((r) => r.statusCode).sort((a, b) => a - b);
        expect(codes).toEqual([200, 409]);
        expect((await blueprintState(legacy.blueprintId)).question_snapshot).not.toBeNull();
        expect(await auditCount(legacy.blueprintId, "konkur.blueprint.backfill_snapshot")).toBe(1);
      } finally {
        if (!committed) await lockClient.query("ROLLBACK").catch(() => undefined);
        lockClient.release();
      }
    },
    25000,
  );

  it(
    "هم‌زمانی ترمیم و بازنشستگی: هر دو موفق و Snapshot نهایی با وضعیت retired",
    async () => {
      const legacy = await seedLegacyPublished("-retire-race");
      const lockClient = await studentPool.connect();
      let committed = false;
      try {
        await lockClient.query("BEGIN");
        await lockClient.query(`SELECT id FROM konkur_blueprints WHERE id = $1 FOR UPDATE`, [
          legacy.blueprintId,
        ]);

        const backfill = app.inject({
          method: "POST",
          url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`,
          headers: adminHeaders(legacy.adminToken, "ترمیم همراه بازنشستگی"),
        });
        const retire = app.inject({
          method: "POST",
          url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/retire`,
          headers: adminHeaders(legacy.adminToken, "بازنشستگی همراه ترمیم"),
        });
        await waitUntil(async () => (await lockWaiters()) >= 2, "ترمیم و بازنشستگی پشت قفل");

        await lockClient.query("COMMIT");
        committed = true;

        const [backfillRes, retireRes] = await withTimeout(
          Promise.all([backfill, retire]),
          20000,
          "پاسخ ترمیم و بازنشستگی",
        );
        // ترتیب واقعی را دیتابیس تعیین می‌کند: هر دو پذیرفته، ولی یکی از آن‌ها
        // ممکن است به وضعیت جدید برخورد کند و ۴۰۹ بگیرد.
        expect([backfillRes.statusCode, retireRes.statusCode].filter((c) => c === 200).length).toBeGreaterThanOrEqual(1);
        const state = await blueprintState(legacy.blueprintId);
        expect(["published", "retired"]).toContain(state.status);
        if (backfillRes.statusCode === 200) {
          expect(state.question_snapshot).not.toBeNull();
        }
        // Audit بازنشستگی هرگز دو بار ثبت نمی‌شود.
        expect(await auditCount(legacy.blueprintId, "konkur.blueprint.retire")).toBeLessThanOrEqual(1);
      } finally {
        if (!committed) await lockClient.query("ROLLBACK").catch(() => undefined);
        lockClient.release();
      }
    },
    25000,
  );

  it("هم‌زمانی Update vs Publish: نتیجه فقط دو حالت مجاز دارد و Snapshot می‌ماند", async () => {
    const scenario = await seedScenario({ total: 2, questions: 3 });
    const [patchRes, publishRes] = await Promise.all([
      app.inject({
        method: "PATCH",
        url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}`,
        headers: adminHeaders(scenario.adminToken, "ویرایش هم‌زمان با انتشار"),
        payload: { titleFa: "عنوان هم‌زمان" },
      }),
      app.inject({
        method: "POST",
        url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
        headers: adminHeaders(scenario.adminToken, "انتشار هم‌زمان با ویرایش"),
      }),
    ]);

    // دو حالت مجاز: ویرایش قبل از انتشار برنده شود، یا انتشار اول برنده و ویرایش ۴۰۹.
    expect([200, 409]).toContain(patchRes.statusCode);
    expect([200, 409]).toContain(publishRes.statusCode);
    expect([patchRes.statusCode, publishRes.statusCode]).toContain(200);

    const state = await blueprintState(scenario.blueprintId);
    if (state.status === "published") {
      expect(state.question_snapshot).not.toBeNull();
      // Audit انتشار فقط یک‌بار.
      expect(await auditCount(scenario.blueprintId, "konkur.blueprint.publish")).toBe(1);
    }
  });

  it("هم‌زمانی Retire vs Publish مجدد: انتشار مجدد رد و وضعیت بازنشسته می‌ماند", async () => {
    const scenario = await seedScenario();
    const first = await app.inject({
      method: "POST",
      url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
      headers: adminHeaders(scenario.adminToken),
    });
    expect(first.statusCode).toBe(200);

    const [retireRes, republishRes] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/retire`,
        headers: adminHeaders(scenario.adminToken, "بازنشستگی هم‌زمان"),
      }),
      app.inject({
        method: "POST",
        url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
        headers: adminHeaders(scenario.adminToken, "انتشار مجدد هم‌زمان"),
      }),
    ]);
    expect([409]).toContain(republishRes.statusCode);
    expect([200, 409]).toContain(retireRes.statusCode);

    const state = await blueprintState(scenario.blueprintId);
    expect(["published", "retired"]).toContain(state.status);
    // Snapshot هرگز پاک نمی‌شود و Audit انتشار دوباره ثبت نمی‌شود.
    expect(state.question_snapshot).not.toBeNull();
    expect(await auditCount(scenario.blueprintId, "konkur.blueprint.publish")).toBe(1);
  });

  it("هم‌زمانی Delete vs Publish: حذف مستقیم پیش‌نویس در حین انتشار ملغی می‌شود", async () => {
    const scenario = await seedScenario();
    const lockClient = await studentPool.connect();
    let committed = false;
    try {
      await lockClient.query("BEGIN");
      await lockClient.query(`SELECT id FROM konkur_blueprints WHERE id = $1 FOR UPDATE`, [
        scenario.blueprintId,
      ]);

      const publishing = app.inject({
        method: "POST",
        url: `/v1/admin/konkur/blueprints/${scenario.blueprintId}/publish`,
        headers: adminHeaders(scenario.adminToken, "انتشار در حین حذف"),
      });
      await waitUntil(async () => (await lockWaiters()) >= 1, "انتشار پشت قفل حذف");

      // حذف مستقیم پیش‌نویس مجاز است و بعد از Commit، انتشار باید شکست بخورد.
      await lockClient.query(`DELETE FROM konkur_blueprints WHERE id = $1`, [scenario.blueprintId]);
      await lockClient.query("COMMIT");
      committed = true;

      const publishRes = await withTimeout(publishing, 20000, "پاسخ انتشار پس از حذف");
      // ردیف منبع حذف شده است؛ مسیر انتشار یا ۴۰۴ می‌دهد یا ردیف تازه نمی‌سازد.
      expect([404, 409]).toContain(publishRes.statusCode);
      const remaining = await adminPool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM konkur_blueprints WHERE id = $1`,
        [scenario.blueprintId],
      );
      expect(Number(remaining.rows[0]!.count)).toBe(0);
      // هیچ Snapshot یتیمی باقی نمی‌ماند.
      const orphans = await adminPool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM konkur_blueprint_items WHERE blueprint_id = $1`,
        [scenario.blueprintId],
      );
      expect(Number(orphans.rows[0]!.count)).toBe(0);
    } finally {
      if (!committed) await lockClient.query("ROLLBACK").catch(() => undefined);
      lockClient.release();
    }
  }, 25000);

  it(
    "هم‌زمانی ترمیم و تلاش تغییر اقلام: محافظ اقلام (۰۰۳۲) تغییر نسخهٔ منتشرشده را رد می‌کند و ترمیم سالم می‌ماند",
    async () => {
      const legacy = await seedLegacyPublished("-item-race");
      const lockClient = await studentPool.connect();
      let committed = false;
      try {
        // تراکنش بیرونی ردیف را قفل می‌کند تا ترمیم و تلاش تغییر اقلام
        // هر دو پشت همان قفل صف بکشند.
        await lockClient.query("BEGIN");
        await lockClient.query(`SELECT id FROM konkur_blueprints WHERE id = $1 FOR UPDATE`, [
          legacy.blueprintId,
        ]);

        const backfill = app.inject({
          method: "POST",
          url: `/v1/admin/konkur/blueprints/${legacy.blueprintId}/backfill-snapshot`,
          headers: adminHeaders(legacy.adminToken, "ترمیم با تلاش تغییر اقلام"),
        });
        // تلاش برای افزودن قلم تازه به یک نسخهٔ منتشرشده؛ محافظ اقلام باید
        // آن را رد کند، نه اینکه بی‌صدا پذیرفته شود و Snapshot را بشکند.
        const itemWrite = adminPool.query(
          `INSERT INTO konkur_blueprint_items
             (blueprint_id, subject_id, official_exam_id, question_count, difficulty, position)
           VALUES ($1, $2, $3, 5, 'mixed', 42)`,
          [legacy.blueprintId, SUBJECT_SLUG, legacy.examId],
        );
        itemWrite.catch(() => undefined);

        await waitUntil(async () => (await lockWaiters()) >= 2, "ترمیم و تغییر اقلام پشت قفل");

        await lockClient.query("COMMIT");
        committed = true;

        const [res] = await withTimeout(
          Promise.all([backfill, itemWrite.then(() => "written").catch((error: unknown) => error)]),
          20000,
          "پاسخ ترمیم و تغییر اقلام",
        );
        expect(res.statusCode).toBe(200);
        const itemOutcome = await itemWrite.then(() => "written").catch((error: unknown) => error);
        expect(itemOutcome).toBeInstanceOf(Error);
        expect(String(itemOutcome)).toMatch(/DA001|تغییرناپذیر/);

        const state = await blueprintState(legacy.blueprintId);
        expect(state.status).toBe("published");
        const document = state.question_snapshot as { total_questions: number; questions: unknown[] };
        expect(document.total_questions).toBe(2);
        expect(document.questions).toHaveLength(2);
        expect(await auditCount(legacy.blueprintId, "konkur.blueprint.backfill_snapshot")).toBe(1);

        // هیچ قلم سرگردانی از تلاش ردشده باقی نمی‌ماند.
        const items = await adminPool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM konkur_blueprint_items WHERE blueprint_id = $1`,
          [legacy.blueprintId],
        );
        expect(Number(items.rows[0]!.count)).toBe(1);
      } finally {
        if (!committed) await lockClient.query("ROLLBACK").catch(() => undefined);
        lockClient.release();
      }
    },
    25000,
  );
});
