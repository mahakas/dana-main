import { describe, expect, it } from "vitest";
import {
  FLASHCARD_ID,
  OTHER_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeTestApp,
  userRow,
} from "./helpers.js";

const NOTE_ID = "1b1b1b1b-1b1b-4b1b-8b1b-1b1b1b1b1b1b";
const FOLDER_ID = "2c2c2c2c-2c2c-4c2c-8c2c-2c2c2c2c2c2c";
const ATTACHMENT_ID = "3d3d3d3d-3d3d-4d3d-8d3d-3d3d3d3d3d3d";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const settingsHandler = (value: boolean | number) => (sql: string) =>
  sql.includes("FROM app_settings") ? { rows: [{ value, updated_by: null, updated_at: null }] } : undefined;

/** پاسخ خالی برای کوئری‌های جانبی جزئیات یادداشت (پیوست، پیوند، نسخه‌ها) و بررسی عضویت ادمین. */
const detailEmptyHandler = (sql: string) => {
  if (sql.includes("FROM notebook_attachments")) return { rows: [] };
  if (sql.includes("FROM notebook_note_links")) return { rows: [] };
  if (sql.includes("FROM notebook_note_revisions")) return { rows: [] };
  if (sql.includes("FROM admin_members")) return { rows: [] };
  return undefined;
};

function noteRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: NOTE_ID,
    user_id: USER_ID,
    folder_id: null,
    title: "نکتهٔ مشتق",
    body: "مشتق مجموع، مجموع مشتق‌ها است.",
    body_format: "markdown",
    tags: ["ریاضی"],
    is_pinned: false,
    source: "manual",
    source_ref: null,
    deleted_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function folderRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: FOLDER_ID,
    user_id: USER_ID,
    name: "ریاضی",
    parent_id: null,
    color: "#1f6feb",
    position: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("دفترچهٔ شخصی — جداسازی داده و کنترل مدیر", () => {
  it("یادداشت کاربر دیگر با ۴۰۴ پاسخ می‌گیرد و متنش لو نمی‌رود", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      // کوئری مالکیت همیشه خالی است: یادداشت متعلق به همین کاربر نیست.
      (sql) => (sql.includes("FROM notebook_notes WHERE id = $1 AND user_id = $2") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: `/v1/notebook/notes/${NOTE_ID}`,
      headers: bearer(app, OTHER_USER_ID),
    });
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain("مشتق");
    await app.close();
  });

  it("فهرست یادداشت‌ها همیشه با شناسهٔ کاربر از توکن محدود می‌شود", async () => {
    let listParams: unknown[] = [];
    const db = fakeDb(
      usersHandler,
      (sql, params) => {
        if (sql.includes("FROM notebook_notes") && sql.includes("ORDER BY is_pinned")) {
          listParams = params;
          return { rows: [noteRow()] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/notebook/notes?limit=10",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect(listParams[0]).toBe(USER_ID);
    const body = response.json() as { items: Array<{ title: string }> };
    expect(body.items[0]?.title).toContain("مشتق");
    await app.close();
  });

  it("نویسه‌های جایگزین جست‌وجو escape می‌شوند تا کاربر الگوی دلخواه نسازد", async () => {
    let listParams: unknown[] = [];
    const db = fakeDb(
      usersHandler,
      (sql, params) => {
        if (sql.includes("FROM notebook_notes") && sql.includes("ORDER BY is_pinned")) {
          listParams = params;
          return { rows: [] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: `/v1/notebook/notes?q=${encodeURIComponent("100%_x")}`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect(listParams).toContain("%100\\%\\_x%");
    await app.close();
  });

  it("ساخت یادداشت با برچسب‌های تکراری، برچسب یکتا ذخیره می‌کند", async () => {
    let insertParams: unknown[] = [];
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      (sql) => (sql.includes("count(*)::text AS total FROM notebook_notes") ? { rows: [{ total: "3" }] } : undefined),
      (sql, params) => {
        if (sql.includes("INSERT INTO notebook_notes")) {
          insertParams = params;
          return { rows: [noteRow({ tags: ["ریاضی", "مثلثات"] })] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/notebook/notes",
      headers: bearer(app),
      payload: { title: "نکته", tags: ["ریاضی", " ریاضی ", "مثلثات"] },
    });
    expect(response.statusCode).toBe(201);
    expect(insertParams[5]).toEqual(["ریاضی", "مثلثات"]);
    await app.close();
  });

  it("یادداشت بدون عنوان و بدون متن رد می‌شود", async () => {
    const db = fakeDb(usersHandler, settingsHandler(true));
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/notebook/notes",
      headers: bearer(app),
      payload: { title: "   ", body: "" },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });

  it("با خاموش‌بودن کلید مدیر، ساخت یادداشت ۵۰۳ می‌دهد ولی خواندن ادامه دارد", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler(false),
      detailEmptyHandler,
      (sql) => (sql.includes("FROM notebook_notes WHERE id = $1 AND user_id = $2") ? { rows: [noteRow()] } : undefined),
    );
    const app = await makeTestApp({ db });
    const create = await app.inject({
      method: "POST",
      url: "/v1/notebook/notes",
      headers: bearer(app),
      payload: { title: "تازه" },
    });
    expect(create.statusCode).toBe(503);
    const read = await app.inject({
      method: "GET",
      url: `/v1/notebook/notes/${NOTE_ID}`,
      headers: bearer(app),
    });
    expect(read.statusCode).toBe(200);
    await app.close();
  });

  it("رسیدن به سقف یادداشت، ۴۰۹ با پیام روشن می‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql, params) => {
        if (sql.includes("FROM app_settings")) {
          return { rows: [{ value: params?.[0] === "notebook_max_notes" ? 50 : true, updated_by: null, updated_at: null }] };
        }
        if (sql.includes("count(*)::text AS total FROM notebook_notes")) return { rows: [{ total: "50" }] };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/notebook/notes",
      headers: bearer(app),
      payload: { title: "یکی بیشتر" },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ detail: expect.stringContaining("سقف") });
    await app.close();
  });

  it("پیوست نوع ماده فقط به مادهٔ خود کاربر وصل می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      (sql) => (sql.includes("FROM notebook_notes WHERE id = $1 AND user_id = $2") ? { rows: [noteRow()] } : undefined),
      (sql) => (sql.includes("FROM materials WHERE id = $1 AND user_id = $2") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/notebook/notes/${NOTE_ID}/attachments`,
      headers: bearer(app),
      payload: { kind: "material", label: "جزوه", materialId: "77777777-7777-4777-8777-777777777777" },
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("پیوست متن روی یادداشت خود کاربر ساخته می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      (sql) => (sql.includes("FROM notebook_notes WHERE id = $1 AND user_id = $2") ? { rows: [noteRow()] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO notebook_attachments")
          ? {
              rows: [
                {
                  id: ATTACHMENT_ID,
                  kind: "text",
                  label: "خلاصه",
                  content: "قضیهٔ فیثاغورس",
                  material_id: null,
                  created_at: "2026-01-02T00:00:00.000Z",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/notebook/notes/${NOTE_ID}/attachments`,
      headers: bearer(app),
      payload: { kind: "text", label: "خلاصه", content: "قضیهٔ فیثاغورس" },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ label: "خلاصه" });
    await app.close();
  });

  it("حذف یادداشت نرم است و ردیف را پاک نمی‌کند", async () => {
    let deleteSql = "";
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      (sql) => {
        if (sql.includes("UPDATE notebook_notes SET deleted_at")) {
          deleteSql = sql;
          return { rows: [{ id: NOTE_ID }] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: `/v1/notebook/notes/${NOTE_ID}`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(204);
    expect(deleteSql).toContain("deleted_at = now()");
    expect(deleteSql).not.toContain("DELETE FROM notebook_notes");
    await app.close();
  });

  it("دانش‌آموز عادی به آمار ادمین دسترسی ندارد", async () => {
    const db = fakeDb(usersHandler, detailEmptyHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/notebook/stats",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("خروجی Markdown فقط یادداشت‌های خود کاربر را جمع می‌کند", async () => {
    let exportParams: unknown[] = [];
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      (sql, params) => {
        if (sql.includes("FROM app_settings") && params?.[0] === "notebook_export_enabled") {
          return { rows: [{ value: true }] };
        }
        if (sql.includes("FROM notebook_notes WHERE user_id = $1 AND deleted_at IS NULL ORDER BY updated_at"))
          {
            exportParams = params;
            return { rows: [noteRow()] };
          }
        if (sql.includes("FROM notebook_folders")) return { rows: [folderRow()] };
        if (sql.includes("INSERT INTO audit_logs")) return { rows: [] };
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/notebook/export",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    expect(exportParams[0]).toBe(USER_ID);
    expect(response.body).toContain("مشتق مجموع");
    expect(response.headers["content-type"]).toContain("text/markdown");
    await app.close();
  });

  it("پیوند تکراری یادداشت به فلش‌کارت، ردیف تازه نمی‌سازد", async () => {
    let linkSql = "";
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      (sql) => (sql.includes("FROM notebook_notes WHERE id = $1 AND user_id = $2") ? { rows: [noteRow()] } : undefined),
      (sql) => {
        if (sql.includes("INSERT INTO notebook_note_links")) {
          linkSql = sql;
          return { rows: [{ id: "4e4e4e4e-4e4e-4e4e-8e4e-4e4e4e4e4e4e" }] };
        }
        return undefined;
      },
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/notebook/notes/${NOTE_ID}/links`,
      headers: bearer(app),
      payload: { target: "flashcard", targetId: FLASHCARD_ID },
    });
    expect(response.statusCode).toBe(201);
    expect(linkSql).toContain("ON CONFLICT (note_id, target, target_id) DO UPDATE");
    await app.close();
  });

  it("پوشهٔ والد نامعتبر برای پوشهٔ جدید پذیرفته نمی‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      settingsHandler(true),
      (sql) => (sql.includes("FROM notebook_folders WHERE id = $1 AND user_id = $2") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/notebook/folders",
      headers: bearer(app),
      payload: { name: "زیرپوشه", parentId: FOLDER_ID },
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("آمار ادمین فقط تجمیع می‌دهد و هیچ ستون متنی برنمی‌گرداند", async () => {
    let statsSql = "";
    const adminHandler = (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM admin_members")) return { rows: [{ role: "owner" }] };
      if (sql.includes("AS trashed_notes")) {
        statsSql = sql;
        return {
          rows: [
            {
              notes: "12",
              folders: "4",
              attachments: "3",
              active_users: "5",
              trashed_notes: "1",
              revisions: "9",
              links: "2",
              notes_7d: "6",
              notes_30d: "10",
              edited_7d: "4",
              active_users_7d: "3",
              active_users_30d: "5",
            },
          ],
        };
      }
      return undefined;
    };
    const db = fakeDb(usersHandler, adminHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/notebook/stats",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, number>;
    expect(body).toMatchObject({
      notes: 12,
      folders: 4,
      attachments: 3,
      activeUsers: 5,
      trashedNotes: 1,
      revisions: 9,
      links: 2,
      notes7d: 6,
      notes30d: 10,
      edited7d: 4,
      activeUsers7d: 3,
      activeUsers30d: 5,
    });
    expect(Object.keys(body).sort()).toEqual(
      [
        "activeUsers",
        "activeUsers30d",
        "activeUsers7d",
        "attachments",
        "edited7d",
        "folders",
        "links",
        "notes",
        "notes30d",
        "notes7d",
        "revisions",
        "trashedNotes",
      ].sort(),
    );
    // هیچ ستون متنی یادداشت در کوئری آمار خوانده نمی‌شود.
    expect(statsSql).not.toMatch(/\bbody\b/);
    expect(statsSql).not.toMatch(/\btitle\b/);
    await app.close();
  });
});
