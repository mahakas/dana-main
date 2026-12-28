import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  MATERIAL_ID,
  OTHER_USER_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeDocxBuffer,
  makePdfBuffer,
  makeScannedPdfBuffer,
  makeTestApp,
  makeTestEnv,
  materialRow,
  userRow,
} from "./helpers.js";

// OCR در تست مسیر واقعی صدا زده نمی‌شود؛ متن خواندن تصویر ساختگی است تا تست سریع و قطعی بماند.
vi.mock("tesseract.js", () => ({
  createWorker: async () => ({
    recognize: async () => ({ data: { text: "متن خوانده‌شده از تصویر تستی" } }),
    terminate: async () => undefined,
  }),
}));

function multipart(
  filename: string,
  content: string | Buffer,
  mime = "text/plain",
): { payload: Buffer; contentType: string } {
  const boundary = "----danaTestBoundary123";
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: ${mime}\r\n\r\n`,
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  const payload = Buffer.concat([head, Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8"), tail]);
  return { payload, contentType: `multipart/form-data; boundary=${boundary}` };
}

async function tempStorage(): Promise<string> {
  const base = "/tmp/opencode";
  await mkdir(base, { recursive: true });
  return mkdtemp(path.join(base, "dana-api-test-"));
}

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

function uploadDb(extra: Parameters<typeof fakeDb>[number][] = []) {
  let insertedKey = "";
  return fakeDb(
    usersHandler,
    // این تست‌ها حالت هم‌زمان (صف خاموش) را تمرین می‌دهند تا استخراج و تکه‌بندی
    // در همان درخواست دیده شود؛ مسیر صف در تست‌های جداگانه پوشش دارد.
    (sql, params) =>
      sql.includes("FROM app_settings") && params[0] === "materials_processing_queue_enabled"
        ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
        : undefined,
    (sql, params) => {
      if (!sql.includes("INSERT INTO materials")) return undefined;
      insertedKey = String(params[3] ?? "");
      return { rows: [materialRow({ s3_key: insertedKey })] };
    },
    (sql) =>
      sql.includes("SELECT * FROM materials WHERE id = $1")
        ? { rows: [materialRow({ status: "uploaded", s3_key: insertedKey })] }
        : undefined,
    (sql) =>
      sql.includes("UPDATE materials SET status = 'extracting'") ||
      sql.includes("UPDATE materials SET status = 'failed'")
        ? { rows: [], rowCount: 1 }
        : undefined,
    (sql) => (sql.includes("INSERT INTO material_chunks") ? { rows: [], rowCount: 1 } : undefined),
    ...extra,
  );
}

async function postMaterial(
  db: ReturnType<typeof uploadDb>,
  storageDir: string,
  form: ReturnType<typeof multipart>,
) {
  const app = await makeTestApp({ db, env: makeTestEnv({ STORAGE_DIR: storageDir }) });
  const response = await app.inject({
    method: "POST",
    url: "/v1/materials",
    headers: { ...bearer(app), "content-type": form.contentType },
    payload: form.payload,
  });
  return { app, response };
}

describe("مواد درسی", () => {
  it("آپلود txt ذخیره، chunk و ثبت می‌شود", async () => {
    const storageDir = await tempStorage();
    const db = uploadDb();
    const { app, response } = await postMaterial(
      db,
      storageDir,
      multipart("a.txt", "سلام دنیا این یک متن تستی است."),
    );
    expect(response.statusCode).toBe(201);
    const body = response.json() as { id: string; title: string };
    expect(body.id).toBe(MATERIAL_ID);
    expect(body.title).toBe("جزوه ریاضی");
    const files = await readdir(path.join(storageDir, USER_ID));
    expect(files).toHaveLength(1);
    await rm(storageDir, { recursive: true, force: true });
    await app.close();
  });

  it("آپلود markdown و PDF و Word و تصویر با متن استخراج‌شده ذخیره می‌شوند", async () => {
    const cases: Array<{
      label: string;
      form: ReturnType<typeof multipart>;
      kind: string;
      chunkMustContain: string;
    }> = [
      {
        label: "markdown",
        form: multipart("a.markdown", "# جلسه اول\n\nقضیه فیثاغورس و مثال‌ها", "text/markdown"),
        kind: "text",
        chunkMustContain: "قضیه فیثاغورس",
      },
      {
        label: "pdf",
        form: multipart("a.pdf", makePdfBuffer("Hello DanaEXAM 123"), "application/pdf"),
        kind: "pdf",
        chunkMustContain: "Hello DanaEXAM 123",
      },
      {
        label: "docx",
        form: multipart(
          "a.docx",
          makeDocxBuffer(["مشتق تابع یعنی سرعت تغییر"]),
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
        kind: "docx",
        chunkMustContain: "مشتق تابع یعنی سرعت تغییر",
      },
      {
        label: "image",
        form: multipart(
          "a.png",
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]),
          "image/png",
        ),
        kind: "image",
        chunkMustContain: "متن خوانده‌شده از تصویر تستی",
      },
    ];

    for (const testCase of cases) {
      const storageDir = await tempStorage();
      const db = uploadDb();
      const { app, response } = await postMaterial(db, storageDir, testCase.form);
      expect(response.statusCode, testCase.label).toBe(201);
      const insert = db.queries.find((query) => query.sql.includes("INSERT INTO materials"));
      expect(insert?.params[2], testCase.label).toBe(testCase.kind);
      const chunksInsert = db.queries.find((query) => query.sql.includes("INSERT INTO material_chunks"));
      const chunks = chunksInsert?.params[6] as string[];
      expect(chunks.join("\n"), testCase.label).toContain(testCase.chunkMustContain);
      await rm(storageDir, { recursive: true, force: true });
      await app.close();
    }
  });

  it("PDF خراب و فایل با محتوای ناهمخوان رد می‌شوند و چیزی در DB ثبت نمی‌شود", async () => {
    for (const form of [
      multipart("a.pdf", "%PDF-1.4", "application/pdf"),
      multipart("a.docx", "این فایل Word نیست، متن ساده است.", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ]) {
      const storageDir = await tempStorage();
      const db = uploadDb();
      const { app, response } = await postMaterial(db, storageDir, form);
      expect(response.statusCode).toBe(422);
      expect(db.queries.some((query) => query.sql.includes("DELETE FROM materials WHERE id = $1"))).toBe(true);
      await rm(storageDir, { recursive: true, force: true });
      await app.close();
    }
  });

  it("فایل متنی فقط فاصله رد می‌شود (ماده آماده بی‌متن ساخته نمی‌شود)", async () => {
    const storageDir = await tempStorage();
    const db = uploadDb();
    const { app, response } = await postMaterial(db, storageDir, multipart("a.txt", "   \n   "));
    expect(response.statusCode).toBe(422);
    expect(db.queries.some((query) => query.sql.includes("DELETE FROM materials WHERE id = $1"))).toBe(true);
    await rm(storageDir, { recursive: true, force: true });
    await app.close();
  });

  it("با خاموش‌بودن آپلود از پنل ادمین، آپلود ۴۰۳ می‌دهد", async () => {
    const storageDir = await tempStorage();
    const db = uploadDb([
      (sql) =>
        sql.includes("FROM app_settings")
          ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
          : undefined,
    ]);
    const { app, response } = await postMaterial(
      db,
      storageDir,
      multipart("a.txt", "سلام دنیا این یک متن تستی است."),
    );
    expect(response.statusCode).toBe(403);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO materials"))).toBe(false);
    await rm(storageDir, { recursive: true, force: true });
    await app.close();
  });

  it("فهرست مواد با صفحه‌بندی برمی‌گردد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("FROM materials") ? { rows: [materialRow()] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({ method: "GET", url: "/v1/materials", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: { id: string; sizeBytes: number }[]; nextCursor: string | null };
    expect(body.items[0]?.id).toBe(MATERIAL_ID);
    expect(body.items[0]?.sizeBytes).toBe(12);
    expect(body.nextCursor).toBeNull();
    await app.close();
  });

  it("حذف ماده کاربر دیگر ۴۰۴ می‌دهد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("DELETE FROM materials") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "DELETE",
      url: `/v1/materials/${MATERIAL_ID}`,
      headers: bearer(app, OTHER_USER_ID),
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("آپلود PDF اسکن‌شده با OCR خوانده و با شماره صفحه ثبت می‌شود", async () => {
    const storageDir = await tempStorage();
    const db = uploadDb();
    const { app, response } = await postMaterial(
      db,
      storageDir,
      multipart("scan.pdf", makeScannedPdfBuffer(), "application/pdf"),
    );
    expect(response.statusCode).toBe(201);
    const chunksInsert = db.queries.find((query) => query.sql.includes("INSERT INTO material_chunks"));
    const contents = chunksInsert?.params[6] as string[];
    const pages = chunksInsert?.params[7] as Array<number | null>;
    expect(contents.join("\n")).toContain("متن خوانده‌شده از تصویر تستی");
    expect(pages).toContain(1);
    expect(chunksInsert?.params[4]).toBe(1);
    await rm(storageDir, { recursive: true, force: true });
    await app.close();
    // رندر PDF با pdf-parse/canvas در اجرای کامل موازی می‌تواند از timeout پیش‌فرض
    // ۵ ثانیه بگذرد؛ OCR در همین تست mock است و این سقف فقط برای نوسان CPU است.
  }, 20_000);

  function editDb(extra: Parameters<typeof fakeDb>[number][] = []) {
    return fakeDb(
      usersHandler,
      (sql, params) =>
        sql.includes("SELECT * FROM materials WHERE id = $1")
          ? { rows: params[1] === USER_ID ? [materialRow()] : [] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO material_chunks") ? { rows: [], rowCount: 1 } : undefined),
      (sql) => (sql.includes("UPDATE materials SET title = $2 WHERE") ? { rows: [], rowCount: 1 } : undefined),
      (sql) =>
        sql.includes("SELECT content FROM material_chunks")
          ? { rows: [{ content: "متن تازه ویرایش‌شده" }] }
          : undefined,
      ...extra,
    );
  }

  it("ویرایش متن استخراجی تکه‌های قبلی را در یک دستور جایگزین می‌کند", async () => {
    const db = editDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/materials/${MATERIAL_ID}`,
      headers: bearer(app),
      payload: { text: "متن تازه ویرایش‌شده درباره تابع و مشتق" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { text: string };
    expect(body.text).toContain("متن تازه ویرایش‌شده");
    const replaceQuery = db.queries.find((query) => query.sql.includes("DELETE FROM material_chunks"));
    expect(replaceQuery).toBeDefined();
    const contents = replaceQuery?.params[4] as string[];
    expect(contents.join("\n")).toContain("متن تازه ویرایش‌شده");
    await app.close();
  });

  it("ویرایش عنوان به‌تنهایی متن را دست نمی‌زند", async () => {
    const db = editDb();
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/materials/${MATERIAL_ID}`,
      headers: bearer(app),
      payload: { title: "عنوان تازه جزوه" },
    });
    expect(response.statusCode).toBe(200);
    expect(db.queries.some((query) => query.sql.includes("UPDATE materials SET title = $2 WHERE"))).toBe(true);
    expect(db.queries.some((query) => query.sql.includes("DELETE FROM material_chunks"))).toBe(false);
    await app.close();
  });

  it("با خاموش‌بودن ویرایش متن از پنل ادمین، ذخیره ۴۰۳ می‌دهد", async () => {
    const db = editDb([
      (sql, params) =>
        sql.includes("FROM app_settings") && params[0] === "materials_text_edit_enabled"
          ? { rows: [{ value: false, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
          : undefined,
    ]);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/materials/${MATERIAL_ID}`,
      headers: bearer(app),
      payload: { text: "متن تازه" },
    });
    expect(response.statusCode).toBe(403);
    expect(db.queries.some((query) => query.sql.includes("DELETE FROM material_chunks"))).toBe(false);
    await app.close();
  });

  it("ویرایش ماده کاربر دیگر ۴۰۴ می‌دهد", async () => {
    // شرط مالکیت در WHERE است؛ برای کاربر دیگر ردیفی برنمی‌گردد (الگوی بقیه تست‌های مالکیت).
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("SELECT * FROM materials WHERE id = $1") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/materials/${MATERIAL_ID}`,
      headers: bearer(app, OTHER_USER_ID),
      payload: { text: "متن تازه" },
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });
});
