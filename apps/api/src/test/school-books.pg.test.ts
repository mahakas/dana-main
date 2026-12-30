import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db.js";
import { makeTestApp, bearer } from "./helpers.js";

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

function randomPhone(): string {
  return `+989${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
}

describePg("School books — soft delete / archive / restore integration", () => {
  let db: Db;
  let pool: pg.Pool;
  let app: FastifyInstance;
  let ownerId: string;
  const createdBookIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    db = createDb(DATABASE_URL!);
    pool = new pg.Pool({ connectionString: DATABASE_URL!, max: 4 });
    const ver = await pool.query<{ server_version_num: string }>("SHOW server_version_num");
    expect(Number(ver.rows[0]?.server_version_num)).toBeGreaterThanOrEqual(160000);
    app = await makeTestApp({ db });
    await app.ready();

    ownerId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'ادمین تست', 'student')`,
      [ownerId, randomPhone()],
    );
    await pool.query(`INSERT INTO admin_members (user_id, role) VALUES ($1, 'owner')`, [ownerId]);
    createdUserIds.push(ownerId);
  });

  afterAll(async () => {
    if (createdBookIds.length) {
      await pool.query(`DELETE FROM school_book_chunks WHERE book_id = ANY($1::uuid[])`, [createdBookIds]);
      await pool.query(`DELETE FROM school_book_lessons WHERE book_id = ANY($1::uuid[])`, [createdBookIds]);
      await pool.query(`DELETE FROM school_book_chapters WHERE book_id = ANY($1::uuid[])`, [createdBookIds]);
      await pool.query(`DELETE FROM school_books WHERE id = ANY($1::uuid[])`, [createdBookIds]);
    }
    if (createdUserIds.length) {
      await pool.query(`DELETE FROM admin_members WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    await app.close();
    await db.close?.();
    await pool.end();
  });

  async function seedBook(): Promise<{ bookId: string; chapterId: string; lessonId: string }> {
    const bookId = randomUUID();
    const chapterId = randomUUID();
    const lessonId = randomUUID();
    await pool.query(
      `INSERT INTO school_books (id, slug, title, subject, kind, education_period, grade_level, edition, status, is_active)
       VALUES ($1, $2, 'کتاب تست', 'ریاضی', 'supplementary', 'upper_secondary', '10', '1', 'draft', true)`,
      [bookId, `test-${bookId.slice(0, 8)}`],
    );
    await pool.query(
      `INSERT INTO school_book_chapters (id, book_id, title, order_index) VALUES ($1, $2, 'فصل تست', 0)`,
      [chapterId, bookId],
    );
    await pool.query(
      `INSERT INTO school_book_lessons (id, book_id, chapter_id, title, order_index, content) VALUES ($1, $2, $3, 'درس تست', 0, 'محتوا')`,
      [lessonId, bookId, chapterId],
    );
    // یک رکورد یادگیری برای اطمینان از حفظ سوابق
    const learnerId = randomUUID();
    await pool.query(`INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'دانش‌آموز', 'student')`, [
      learnerId,
      randomPhone(),
    ]);
    createdUserIds.push(learnerId);
    await pool.query(
      `INSERT INTO learner_school_books (user_id, book_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [learnerId, bookId],
    );
    createdBookIds.push(bookId);
    return { bookId, chapterId, lessonId };
  }

  const adminHeaders = () => ({
    ...bearer(app, ownerId, "owner"),
    "x-admin-reason": "تست سخت‌سازی حذف",
  });

  it("DELETE lesson soft-deletes and hides from book detail", async () => {
    const { bookId, lessonId } = await seedBook();
    const res = await app.inject({
      method: "DELETE",
      url: `/v1/admin/school/lessons/${lessonId}`,
      headers: adminHeaders(),
      payload: { reason: "حذف درس تست" },
    });
    expect(res.statusCode).toBe(200);

    const row = await pool.query<{ archived_at: string | null; is_active: boolean }>(
      `SELECT archived_at, is_active FROM school_book_lessons WHERE id = $1`,
      [lessonId],
    );
    expect(row.rows[0]?.archived_at).not.toBeNull();
    expect(row.rows[0]?.is_active).toBe(false);

    const detail = await app.inject({
      method: "GET",
      url: `/v1/admin/school/books/${bookId}`,
      headers: adminHeaders(),
    });
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as { chapters: Array<{ lessons: Array<{ id: string }> }> };
    const lessonIds = body.chapters.flatMap((c) => c.lessons.map((l) => l.id));
    expect(lessonIds).not.toContain(lessonId);
  });

  it("DELETE chapter soft-deletes and hides from book detail", async () => {
    const { bookId, chapterId } = await seedBook();
    const res = await app.inject({
      method: "DELETE",
      url: `/v1/admin/school/chapters/${chapterId}`,
      headers: adminHeaders(),
      payload: { reason: "حذف فصل تست" },
    });
    expect(res.statusCode).toBe(200);

    const row = await pool.query<{ archived_at: string | null; is_active: boolean }>(
      `SELECT archived_at, is_active FROM school_book_chapters WHERE id = $1`,
      [chapterId],
    );
    expect(row.rows[0]?.archived_at).not.toBeNull();
    expect(row.rows[0]?.is_active).toBe(false);

    const detail = await app.inject({
      method: "GET",
      url: `/v1/admin/school/books/${bookId}`,
      headers: adminHeaders(),
    });
    const body = detail.json() as { chapters: Array<{ id: string }> };
    expect(body.chapters.map((c) => c.id)).not.toContain(chapterId);
  });

  it("DELETE book soft-deletes (archived) and preserves learner records; restore returns to draft", async () => {
    const { bookId } = await seedBook();

    const delRes = await app.inject({
      method: "DELETE",
      url: `/v1/admin/school/books/${bookId}`,
      headers: adminHeaders(),
      payload: { reason: "حذف کتاب تست" },
    });
    expect(delRes.statusCode).toBe(200);
    const delBody = delRes.json() as { status: string; deleted: boolean; soft: boolean };
    expect(delBody.status).toBe("archived");
    expect(delBody.deleted).toBe(true);
    expect(delBody.soft).toBe(true);

    const book = await pool.query<{ status: string; is_active: boolean; archived_at: string | null }>(
      `SELECT status, is_active, archived_at FROM school_books WHERE id = $1`,
      [bookId],
    );
    expect(book.rows[0]?.status).toBe("archived");
    expect(book.rows[0]?.is_active).toBe(false);
    expect(book.rows[0]?.archived_at).not.toBeNull();

    // سوابق یادگیری دست‌نخورده بماند
    const usage = await pool.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM learner_school_books WHERE book_id = $1`,
      [bookId],
    );
    expect(Number(usage.rows[0]?.total)).toBeGreaterThan(0);

    // بازگردانی به پیش‌نویس
    const restoreRes = await app.inject({
      method: "POST",
      url: `/v1/admin/school/books/${bookId}/restore`,
      headers: adminHeaders(),
      payload: { reason: "بازگردانی کتاب تست" },
    });
    expect(restoreRes.statusCode).toBe(200);
    const restored = await pool.query<{ status: string; archived_at: string | null }>(
      `SELECT status, archived_at FROM school_books WHERE id = $1`,
      [bookId],
    );
    expect(restored.rows[0]?.status).toBe("draft");
    expect(restored.rows[0]?.archived_at).toBeNull();
  });
});
