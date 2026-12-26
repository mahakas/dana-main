import { afterEach, describe, expect, it } from "vitest";
import { resetEmbeddingBreaker } from "../lib/embeddings.js";
import { processMaterialJob, rechunkMaterial } from "../lib/materialProcessing.js";
import type { StorageOps } from "../lib/storage.js";
import {
  MATERIAL_ID,
  USER_ID,
  bearer,
  fakeDb,
  fakeProviders,
  fakeQueue,
  makeTestApp,
  makeTestEnv,
  materialRow,
  userRow,
} from "./helpers.js";

afterEach(() => {
  resetEmbeddingBreaker();
});

function multipart(filename: string, content: string): { payload: Buffer; contentType: string } {
  const boundary = "----danaTestBoundary123";
  const payload = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--${boundary}--\r\n`,
    "utf8",
  );
  return { payload, contentType: `multipart/form-data; boundary=${boundary}` };
}

interface FakeStorage extends StorageOps {
  objects: Map<string, Buffer>;
  signedKeys: string[];
  headBytesOverride: number | null;
}

function fakeStorage(presignedConfigured = true): FakeStorage {
  const objects = new Map<string, Buffer>();
  const signedKeys: string[] = [];
  const storage: FakeStorage = {
    objects,
    signedKeys,
    headBytesOverride: null,
    presignedConfigured,
    async signPresignedPut(key) {
      signedKeys.push(key);
      return `https://storage.example/${key}?sig=test`;
    },
    async put(key, body) {
      objects.set(key, body);
    },
    async head(key) {
      if (storage.headBytesOverride !== null) return { bytes: storage.headBytesOverride };
      const body = objects.get(key);
      return body ? { bytes: body.byteLength } : null;
    },
    async read(key) {
      return objects.get(key) ?? null;
    },
    async delete(key) {
      objects.delete(key);
    },
    async deleteStrict(key) {
      return objects.delete(key) ? "deleted" : "not_found";
    },
  };
  return storage;
}

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

/** دیتابیس جعلی مسیر presigned/صف: ماده درج‌شده با وضعیت uploaded برمی‌گردد و کلیدش ثبت می‌شود. */
function presignedDb() {
  let insertedKey = "";
  const db = fakeDb(
    usersHandler,
    (sql, params) => {
      if (!sql.includes("INSERT INTO materials")) return undefined;
      insertedKey = String(params[3] ?? "");
      return { rows: [materialRow({ status: "uploaded", s3_key: insertedKey })] };
    },
    (sql) =>
      sql.includes("SELECT * FROM materials WHERE id = $1")
        ? { rows: [materialRow({ status: "uploaded", s3_key: insertedKey })] }
        : undefined,
    (sql) =>
      sql.includes("UPDATE materials SET status = 'failed'") ? { rows: [], rowCount: 1 } : undefined,
    (sql) => (sql.includes("INSERT INTO material_chunks") ? { rows: [], rowCount: 1 } : undefined),
  );
  return { db, insertedKey: () => insertedKey };
}

describe("آپلود presigned و صف پردازش مواد (فاز ۳)", () => {
  it("شروع presigned لینک امضاشده می‌دهد و complete صف را فعال می‌کند", async () => {
    const { db, insertedKey } = presignedDb();
    const queue = fakeQueue();
    const storage = fakeStorage();
    const app = await makeTestApp({ db, queue, storage });

    const init = await app.inject({
      method: "POST",
      url: "/v1/materials/uploads",
      headers: bearer(app),
      payload: { filename: "جزوه.txt", sizeBytes: 12 },
    });
    expect(init.statusCode).toBe(201);
    const initBody = init.json() as { mode: string; materialId: string; uploadUrl: string };
    expect(initBody.mode).toBe("presigned");
    expect(initBody.materialId).toBe(MATERIAL_ID);
    expect(initBody.uploadUrl).toContain("sig=test");
    expect(storage.signedKeys).toEqual([insertedKey()]);
    expect(insertedKey()).toContain(`${USER_ID}/`);

    // مرورگر فایل را مستقیم می‌فرستد؛ سرور فقط وجود و حجم واقعی را می‌سنجد.
    storage.objects.set(insertedKey(), Buffer.from("سلام دنیا این یک متن تستی است.", "utf8"));
    const complete = await app.inject({
      method: "POST",
      url: `/v1/materials/${MATERIAL_ID}/complete`,
      headers: bearer(app),
      payload: {},
    });
    expect(complete.statusCode).toBe(202);
    expect(queue.extracts).toEqual([MATERIAL_ID]);
    await app.close();
  });

  it("وقتی فضای ذخیره مستقیم تنظیم نشده، شروع آپلود multipart برمی‌گردد و چیزی ثبت نمی‌شود", async () => {
    const { db } = presignedDb();
    const app = await makeTestApp({ db, storage: fakeStorage(false) });
    const init = await app.inject({
      method: "POST",
      url: "/v1/materials/uploads",
      headers: bearer(app),
      payload: { filename: "a.txt", sizeBytes: 12 },
    });
    expect(init.statusCode).toBe(200);
    expect(init.json()).toEqual({ mode: "multipart" });
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO materials"))).toBe(false);
    await app.close();
  });

  it("complete بدون فایل واقعی ۴۲۲ فارسی می‌دهد و ماده failed می‌شود", async () => {
    const { db } = presignedDb();
    const queue = fakeQueue();
    const app = await makeTestApp({ db, queue, storage: fakeStorage() });
    const init = await app.inject({
      method: "POST",
      url: "/v1/materials/uploads",
      headers: bearer(app),
      payload: { filename: "a.txt", sizeBytes: 12 },
    });
    expect(init.statusCode).toBe(201);

    const complete = await app.inject({
      method: "POST",
      url: `/v1/materials/${MATERIAL_ID}/complete`,
      headers: bearer(app),
      payload: {},
    });
    expect(complete.statusCode).toBe(422);
    expect((complete.json() as { detail?: string }).detail).toContain("یافت نشد");
    expect(queue.extracts).toEqual([]);
    expect(db.queries.some((query) => query.sql.includes("SET status = 'failed'"))).toBe(true);
    await app.close();
  });

  it("آپلود multipart با صف روشن ماده را uploaded ثبت و job استخراج می‌سازد، بدون پردازش هم‌زمان", async () => {
    const { db } = presignedDb();
    const queue = fakeQueue();
    const storageDir = makeTestEnv().STORAGE_DIR;
    const app = await makeTestApp({ db, queue, env: makeTestEnv({ STORAGE_DIR: storageDir }) });
    const form = multipart("a.txt", "سلام دنیا این یک متن تستی است.");
    const response = await app.inject({
      method: "POST",
      url: "/v1/materials",
      headers: { ...bearer(app), "content-type": form.contentType },
      payload: form.payload,
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { status: string }).status).toBe("uploaded");
    expect(queue.extracts).toEqual([MATERIAL_ID]);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO material_chunks"))).toBe(false);
    await app.close();
  });

  it("job استخراج کارگر متن فایل را تکه‌بندی و ماده را ready می‌کند", async () => {
    const storage = fakeStorage(false);
    const key = `${USER_ID}/worker.txt`;
    storage.objects.set(key, Buffer.from("قضیه فیثاغورس و مثال‌های هندسه در این جزوه آمده است.", "utf8"));
    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT * FROM materials WHERE id = $1")
          ? { rows: [materialRow({ status: "uploaded", s3_key: key })] }
          : undefined,
      (sql) =>
        sql.includes("UPDATE materials SET status = 'extracting'")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("INSERT INTO material_chunks") ? { rows: [], rowCount: 1 } : undefined),
    );

    await processMaterialJob(
      { db, env: makeTestEnv(), providers: fakeProviders(), storage },
      { name: "extract", data: { materialId: MATERIAL_ID } },
    );

    const chunksInsert = db.queries.find((query) => query.sql.includes("INSERT INTO material_chunks"));
    const contents = chunksInsert?.params[6] as string[];
    expect(contents.join("\n")).toContain("فیثاغورس");
    const readyUpdate = db.queries.find((query) => query.sql.includes("status = 'ready'"));
    expect(readyUpdate).toBeDefined();
  });

  it("job پرکردن بردار، تکه‌های بدون embedding را با بردار ۱۰۲۴بعدی به‌روز می‌کند", async () => {
    resetEmbeddingBreaker();
    const vector = Array.from({ length: 1024 }, () => 0.01);
    const providers = fakeProviders({
      embeddings: { embed: async (texts) => texts.map(() => vector) },
    });
    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT id, content FROM material_chunks")
          ? {
              rows: [
                { id: "chunk-1", content: "تکه اول درباره کسرها" },
                { id: "chunk-2", content: "تکه دوم درباره عددها" },
              ],
            }
          : undefined,
      (sql) =>
        sql.includes("UPDATE material_chunks c") ? { rows: [], rowCount: 2 } : undefined,
      (sql) => (sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined),
    );

    await processMaterialJob(
      { db, env: makeTestEnv(), providers, storage: fakeStorage(false) },
      { name: "embed-backfill", data: { materialId: MATERIAL_ID, userId: USER_ID } },
    );

    const update = db.queries.find((query) => query.sql.includes("UPDATE material_chunks c"));
    expect(update).toBeDefined();
    const literals = update?.params[1] as Array<string | null>;
    expect(literals).toHaveLength(2);
    expect(literals[0]).toContain("0.01");
  });

  it("تکه‌بندی دوباره، ماده نویسه‌ای قدیمی را از روی تکه‌های فعلی توکنی می‌کند و صفحه را نگه می‌دارد", async () => {
    const sentence =
      "کسر یعنی قسمت مساوی از یک شکل کامل و در ریاضی با صورت و مخرج نشان داده می‌شود. ";
    const big = sentence.repeat(30);
    // تکه‌های قدیمی نویسه‌ای با همپوشانی ۱۵۰ نویسه‌ای (روش قبل از تکمیل فاز ۳).
    const legacy = [big.slice(0, 800), big.slice(650, 1450), big.slice(1300, 2100)];
    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT * FROM materials WHERE id = $1")
          ? { rows: [materialRow({ chunk_version: 1 })] }
          : undefined,
      (sql) =>
        sql.includes("SELECT content, page FROM material_chunks")
          ? { rows: legacy.map((content) => ({ content, page: 1 })) }
          : undefined,
      (sql) => (sql.includes("INSERT INTO material_chunks") ? { rows: [], rowCount: 1 } : undefined),
    );

    const updated = await rechunkMaterial(
      { db, env: makeTestEnv(), providers: fakeProviders(), storage: fakeStorage(false) },
      MATERIAL_ID,
    );

    expect(updated).toBeGreaterThan(0);
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO material_chunks"));
    expect(insert?.sql).toContain("chunk_version = 2");
    const contents = insert?.params[2] as string[];
    const pages = insert?.params[3] as Array<number | null>;
    expect(contents.length).toBe(updated);
    expect(pages.every((page) => page === 1)).toBe(true);
    expect(contents.join("\n")).toContain("کسر یعنی قسمت مساوی");
    expect(contents.every((content) => content.length > 0)).toBe(true);
  });

  it("تکه‌بندی دوباره روی ماده توکنی (نسخه ۲) هیچ کاری نمی‌کند", async () => {
    const db = fakeDb((sql) =>
      sql.includes("SELECT * FROM materials WHERE id = $1")
        ? { rows: [materialRow({ chunk_version: 2 })] }
        : undefined,
    );

    const updated = await rechunkMaterial(
      { db, env: makeTestEnv(), providers: fakeProviders(), storage: fakeStorage(false) },
      MATERIAL_ID,
    );

    expect(updated).toBe(0);
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO material_chunks"))).toBe(false);
  });
});
