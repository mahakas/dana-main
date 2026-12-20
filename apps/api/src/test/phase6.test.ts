import { mkdir, mkdtemp } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MATERIAL_ID,
  ORAL_EXAM_ID,
  OTHER_USER_ID,
  PODCAST_ID,
  THREAD_ID,
  USER_ID,
  WHITEBOARD_ID,
  bearer,
  fakeAudioTools,
  fakeDb,
  fakeMediaQueue,
  fakeProviders,
  fakeTranscriber,
  fakeTts,
  makeTestApp,
  makeTestEnv,
  threadRow,
  userRow,
  type FakeHandler,
} from "./helpers.js";

/**
 * تست‌های فاز ۶ (رسانه): پادکست، پاسخ صوتی شفاهی با رونویسی سرور، تخته سفید
 * و پیوست مستقیم ماده در چت. موتورهای صدا و صف با نسخه‌های ساختگی تزریق
 * می‌شوند؛ ذخیره فایل روی دیسک موقت واقعی است تا رفت‌وبرگرد بایت‌ها سنجیده شود.
 */

const usersHandler: FakeHandler = (sql, params) =>
  sql.includes("FROM users WHERE id = $1")
    ? { rows: [userRow(params[0] === OTHER_USER_ID ? { id: OTHER_USER_ID } : {})] }
    : undefined;

const settingHandler =
  (key: string, value: boolean): FakeHandler =>
  (sql, params) =>
    sql.includes("FROM app_settings") && params[0] === key
      ? { rows: [{ value, updated_by: null, updated_at: "2026-01-01T00:00:00.000Z" }] }
      : undefined;

const usageInsertHandler: FakeHandler = (sql) =>
  sql.includes("INSERT INTO ai_usage") ? { rows: [], rowCount: 1 } : undefined;

async function tempStorage(): Promise<string> {
  const base = "/tmp/opencode";
  await mkdir(base, { recursive: true });
  return mkdtemp(path.join(base, "dana-phase6-test-"));
}

function multipartAudio(filename: string, content: Buffer): { payload: Buffer; contentType: string } {
  const boundary = "----danaPhase6Boundary";
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="audio"; filename="${filename}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`,
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    payload: Buffer.concat([head, content, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function wavBuffer(): Buffer {
  return Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(64, 7)]);
}

function podcastRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: PODCAST_ID,
    user_id: USER_ID,
    topic_id: null,
    material_ids: [MATERIAL_ID],
    title: "جزوه ریاضی",
    voice: "female",
    script: null,
    audio_key: null,
    duration_sec: null,
    status: "queued",
    error: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const podcastScriptJson = JSON.stringify({
  title: "عددهای صحیح",
  segments: [
    { speaker: "A", text: "سلام! امروز عددهای صحیح را یاد می‌گیریم." },
    { speaker: "B", text: "یعنی منفی‌ها هم جزوشان هستند؟" },
    { speaker: "A", text: "دقیقا؛ مثبت و منفی و صفر." },
  ],
});

const podcastProviders = () =>
  fakeProviders({
    chat: {
      chat: async function* (): AsyncGenerator<string> {
        yield podcastScriptJson;
      },
    },
  });

describe("پادکست", () => {
  it("در صف رسانه ثبت می‌شود و 202 queued برمی‌گرداند", async () => {
    const storageDir = await tempStorage();
    const mediaQueue = fakeMediaQueue();
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY")
          ? { rows: [{ id: MATERIAL_ID, title: "جزوه ریاضی", status: "ready" }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO podcasts") ? { rows: [podcastRow()] } : undefined),
    );
    const app = await makeTestApp({
      db,
      env: makeTestEnv({ STORAGE_DIR: storageDir }),
      mediaQueue,
      providers: podcastProviders(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/podcasts",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(202);
    expect(response.json().status).toBe("queued");
    expect(mediaQueue.podcasts).toEqual([PODCAST_ID]);
    await app.close();
  });

  it("با صف خاموش همان‌جا ساخته می‌شود؛ MP3 مال خودش پخش و مال دیگری 404 است", async () => {
    const storageDir = await tempStorage();
    const readyRow = podcastRow({
      status: "ready",
      title: "عددهای صحیح",
      script: JSON.stringify({
        segments: [
          { speaker: "A", text: "سلام!" },
          { speaker: "B", text: "یعنی چه؟" },
        ],
      }),
      audio_key: `podcasts/${USER_ID}/${PODCAST_ID}.mp3`,
      duration_sec: 42,
    });
    const tts = fakeTts();
    const db = fakeDb(
      usersHandler,
      settingHandler("media_processing_queue_enabled", false),
      usageInsertHandler,
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY")
          ? { rows: [{ id: MATERIAL_ID, title: "جزوه ریاضی", status: "ready" }] }
          : undefined,
      (sql) => (sql.includes("INSERT INTO podcasts") ? { rows: [podcastRow()] } : undefined),
      (sql, params) =>
        sql.includes("SELECT * FROM podcasts WHERE id = $1 AND user_id")
          ? { rows: params[1] === USER_ID ? [readyRow] : [] }
          : undefined,
      (sql) => (sql.includes("SELECT * FROM podcasts WHERE id = $1") ? { rows: [podcastRow()] } : undefined),
      (sql) => (sql.includes("UPDATE podcasts SET status = 'generating'") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("FROM material_chunks") ? { rows: [{ content: "عدد صحیح یعنی مثبت و منفی و صفر." }] } : undefined,
      (sql) =>
        sql.includes("SELECT title FROM materials WHERE id = $1")
          ? { rows: [{ title: "جزوه ریاضی" }] }
          : undefined,
      (sql) => (sql.includes("status = 'ready'") ? { rows: [readyRow] } : undefined),
      (sql) => (sql.includes("status = 'failed'") ? { rows: [] } : undefined),
    );
    const app = await makeTestApp({
      db,
      env: makeTestEnv({ STORAGE_DIR: storageDir }),
      providers: podcastProviders(),
      tts,
      audioTools: fakeAudioTools(),
    });
    const created = await app.inject({
      method: "POST",
      url: "/v1/podcasts",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID] },
    });
    expect(created.statusCode).toBe(202);
    const body = created.json();
    expect(body.status).toBe("ready");
    expect(body.durationSec).toBe(42);
    expect(body.hasAudio).toBe(true);
    expect(tts.texts.length).toBeGreaterThanOrEqual(3);

    const audio = await app.inject({
      method: "GET",
      url: `/v1/podcasts/${PODCAST_ID}/audio`,
      headers: bearer(app),
    });
    expect(audio.statusCode).toBe(200);
    expect(audio.payload).toBe("ID3-fake-mp3");

    const otherUserAudio = await app.inject({
      method: "GET",
      url: `/v1/podcasts/${PODCAST_ID}/audio`,
      headers: bearer(app, OTHER_USER_ID),
    });
    expect(otherUserAudio.statusCode).toBe(404);
    await app.close();
  });

  it("با خاموش‌بودن تنظیم پادکست، ساخت تازه بسته می‌شود", async () => {
    const db = fakeDb(usersHandler, settingHandler("podcasts_enabled", false));
    const app = await makeTestApp({ db, providers: podcastProviders() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/podcasts",
      headers: bearer(app),
      payload: { materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(503);
    await app.close();
  });
});

function oralRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ORAL_EXAM_ID,
    user_id: USER_ID,
    topic_id: null,
    question: "عدد صحیح چیست؟",
    rubric: "تعریف درست: ۵۰ نمره؛ مثال: ۵۰ نمره",
    status: "awaiting_answer",
    audio_key: null,
    error: null,
    transcript: null,
    score: null,
    feedback: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("پاسخ صوتی شفاهی", () => {
  it("با صف خاموش رونویسی و نمره‌دهی سرور همان‌جا انجام می‌شود", async () => {
    const storageDir = await tempStorage();
    let capturedKey = "";
    let stage: "awaiting" | "graded" = "awaiting";
    const gradedRow = oralRow({
      status: "graded",
      transcript: "عدد صحیح یعنی همه عددهای مثبت و منفی و صفر.",
      score: 90,
      feedback: { score: 90, strengths: ["تعریف درست"], gaps: [], suggestedAnswer: "عدد صحیح یعنی مثبت و منفی و صفر.", feedback: "آفرین!" },
      audio_key: "oral/x.wav",
    });
    const db = fakeDb(
      usersHandler,
      settingHandler("media_processing_queue_enabled", false),
      usageInsertHandler,
      (sql, params) =>
        sql.includes("SELECT * FROM oral_exams WHERE id = $1 AND user_id")
          ? { rows: params[1] === USER_ID ? [stage === "graded" ? gradedRow : oralRow()] : [] }
          : undefined,
      (sql, params) => {
        if (sql.includes("UPDATE oral_exams SET audio_key")) {
          capturedKey = params[1] as string;
          return { rows: [] };
        }
        return undefined;
      },
      (sql) =>
        sql.includes("SELECT * FROM oral_exams WHERE id = $1") && !sql.includes("user_id")
          ? { rows: [oralRow({ status: "transcribing", audio_key: capturedKey })] }
          : undefined,
      (sql) => (sql.includes("SET status = 'transcribing'") ? { rows: [] } : undefined),
      (sql) => (sql.includes("SET status = 'grading'") ? { rows: [] } : undefined),
      (sql) => {
        if (sql.includes("status = 'graded'")) {
          stage = "graded";
          return { rows: [gradedRow] };
        }
        return undefined;
      },
      (sql) => (sql.includes("status = 'failed'") ? { rows: [] } : undefined),
    );
    const transcriber = fakeTranscriber("عدد صحیح یعنی همه عددهای مثبت و منفی و صفر.");
    const app = await makeTestApp({
      db,
      env: makeTestEnv({ STORAGE_DIR: storageDir }),
      transcriber,
      audioTools: fakeAudioTools(),
      providers: fakeProviders({
        chat: {
          chat: async function* (): AsyncGenerator<string> {
            yield JSON.stringify({
              score: 90,
              strengths: ["تعریف درست"],
              gaps: [],
              suggestedAnswer: "عدد صحیح یعنی مثبت و منفی و صفر.",
              feedback: "آفرین!",
            });
          },
        },
      }),
    });
    const form = multipartAudio("answer.wav", wavBuffer());
    const response = await app.inject({
      method: "POST",
      url: `/v1/oral-exams/${ORAL_EXAM_ID}/audio`,
      headers: { ...bearer(app), "content-type": form.contentType },
      payload: form.payload,
    });
    expect(response.statusCode).toBe(202);
    const body = response.json();
    expect(body.status).toBe("graded");
    expect(body.score).toBe(90);
    expect(body.transcript).toContain("عدد صحیح");
    expect(body.hasAudio).toBe(true);
    expect(transcriber.calls).toBe(1);
    expect(capturedKey).toContain(`oral/${USER_ID}/${ORAL_EXAM_ID}-`);
    await app.close();
  });

  it("با رونویسی سرور خاموش، فایل صوتی رد و مسیر تایپ‌شده باز می‌ماند", async () => {
    const db = fakeDb(
      usersHandler,
      settingHandler("media_stt_enabled", false),
      (sql) =>
        sql.includes("SELECT * FROM oral_exams WHERE id = $1 AND user_id") ? { rows: [oralRow()] } : undefined,
    );
    const app = await makeTestApp({ db });
    const form = multipartAudio("answer.wav", wavBuffer());
    const response = await app.inject({
      method: "POST",
      url: `/v1/oral-exams/${ORAL_EXAM_ID}/audio`,
      headers: { ...bearer(app), "content-type": form.contentType },
      payload: form.payload,
    });
    expect(response.statusCode).toBe(503);
    expect(db.queries.some((query) => query.sql.includes("SET audio_key"))).toBe(false);
    await app.close();
  });

  it("فایل بی‌امضای صوتی رد می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM oral_exams WHERE id = $1 AND user_id") ? { rows: [oralRow()] } : undefined,
    );
    const app = await makeTestApp({ db });
    const form = multipartAudio("answer.bin", Buffer.from("این فایل صوتی نیست و بایت‌هایش هم شبیه هیچ فرمتی نیست"));
    const response = await app.inject({
      method: "POST",
      url: `/v1/oral-exams/${ORAL_EXAM_ID}/audio`,
      headers: { ...bearer(app), "content-type": form.contentType },
      payload: form.payload,
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });
});

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function boardRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: WHITEBOARD_ID,
    user_id: USER_ID,
    title: "تخته ریاضی",
    scene: { version: 1, width: 1200, height: 700, strokes: [], texts: [] },
    png_key: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("تخته سفید", () => {
  it("صحنه و PNG ذخیره و PNG همان بایت‌ها برگردانده می‌شود", async () => {
    const storageDir = await tempStorage();
    const pngBytes = Buffer.concat([PNG_MAGIC, Buffer.alloc(32, 3)]);
    const pngDataUrl = `data:image/png;base64,${pngBytes.toString("base64")}`;
    const db = fakeDb(
      usersHandler,
      (sql, params) =>
        sql.includes("INSERT INTO whiteboards")
          ? {
              rows: [
                boardRow({
                  title: params[1] as string,
                  scene: JSON.parse(params[2] as string) as unknown,
                  png_key: params[3] as string,
                }),
              ],
            }
          : undefined,
      (sql, params) =>
        sql.includes("SELECT * FROM whiteboards WHERE id = $1 AND user_id") && params[1] === USER_ID
          ? {
              rows: [
                boardRow({
                  png_key: `boards/${USER_ID}/board.png`,
                }),
              ],
            }
          : undefined,
    );
    // فایل PNG را از مسیر ذخیره واقعی می‌خوانیم؛ اول با یک ذخیره مستقیم بساز.
    const app = await makeTestApp({ db, env: makeTestEnv({ STORAGE_DIR: storageDir }) });
    const created = await app.inject({
      method: "POST",
      url: "/v1/whiteboards",
      headers: bearer(app),
      payload: {
        title: "تخته ریاضی",
        scene: {
          version: 1,
          width: 1200,
          height: 700,
          strokes: [{ tool: "pen", color: "#111111", width: 3, points: [[10, 20], [30, 40]], startMs: 0 }],
          texts: [{ text: "عدد صحیح", x: 50, y: 60 }],
        },
        pngDataUrl,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().hasPng).toBe(true);

    // هندلر SELECT کلید ثابت می‌دهد؛ همان فایل را در فضای ذخیره موقت می‌سازیم.
    const { mkdir: mk, writeFile } = await import("node:fs/promises");
    await mk(path.join(storageDir, "boards", USER_ID), { recursive: true });
    await writeFile(path.join(storageDir, "boards", USER_ID, "board.png"), pngBytes);

    const png = await app.inject({
      method: "GET",
      url: `/v1/whiteboards/${WHITEBOARD_ID}/png`,
      headers: bearer(app),
    });
    expect(png.statusCode).toBe(200);
    expect(png.rawPayload.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)).toBe(true);
    await app.close();
  });

  it("PNG بی‌امضا رد و با تنظیم خاموش نوشتن بسته می‌شود", async () => {
    const storageDir = await tempStorage();
    const db = fakeDb(usersHandler);
    const app = await makeTestApp({ db, env: makeTestEnv({ STORAGE_DIR: storageDir }) });
    const bad = await app.inject({
      method: "POST",
      url: "/v1/whiteboards",
      headers: bearer(app),
      payload: {
        scene: { version: 1, width: 100, height: 100, strokes: [], texts: [] },
        pngDataUrl: `data:image/png;base64,${Buffer.from("not-a-png").toString("base64")}`,
      },
    });
    expect(bad.statusCode).toBe(422);
    await app.close();

    const db2 = fakeDb(usersHandler, settingHandler("whiteboard_enabled", false));
    const app2 = await makeTestApp({ db: db2, env: makeTestEnv({ STORAGE_DIR: storageDir }) });
    const blocked = await app2.inject({
      method: "POST",
      url: "/v1/whiteboards",
      headers: bearer(app2),
      payload: { scene: { version: 1, width: 100, height: 100, strokes: [], texts: [] } },
    });
    expect(blocked.statusCode).toBe(503);
    await app2.close();
  });
});

describe("پیوست مستقیم در چت", () => {
  it("شناسه ماده با پیام ذخیره و گفتگو به آن ماده بسته می‌شود", async () => {
    const assistantId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM subscriptions")
          ? { rows: [{ subscription_limit: null, free_limit: "20", used_today: 0 }] }
          : undefined,
      usageInsertHandler,
      (sql) => (sql.includes("FROM chat_threads WHERE id = $1") ? { rows: [threadRow()] } : undefined),
      (sql) => (sql.includes("role IN ('user', 'assistant')") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("FROM materials WHERE id = ANY")
          ? { rows: [{ id: MATERIAL_ID, title: "جزوه ریاضی" }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, attachments)") &&
        sql.includes("'user'")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) => (sql.includes("role = 'system'") ? { rows: [] } : undefined),
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, attachments)") &&
        sql.includes("'system'")
          ? { rows: [], rowCount: 1 }
          : undefined,
      (sql) =>
        sql.includes("FROM material_chunks")
          ? { rows: [{ id: "chunk-1", content: "عدد صحیح یعنی مثبت و منفی و صفر؛ مثل منفی سه.", title: "جزوه ریاضی" }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO chat_messages (thread_id, role, content, model")
          ? { rows: [{ id: assistantId }] }
          : undefined,
      (sql) => (sql.includes("UPDATE chat_threads SET updated_at") ? { rows: [], rowCount: 1 } : undefined),
    );
    const app = await makeTestApp({
      db,
      providers: fakeProviders({
        chat: {
          chat: async function* (): AsyncGenerator<string> {
            yield "منفی سه یک عدد صحیح است.";
          },
        },
      }),
    });
    const response = await app.inject({
      method: "POST",
      url: `/v1/chat/threads/${THREAD_ID}/messages`,
      headers: bearer(app),
      payload: { content: "منفی سه چیست؟", mode: "step", materialIds: [MATERIAL_ID] },
    });
    expect(response.statusCode).toBe(200);
    const savedUser = db.queries.find(
      (query) =>
        query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, attachments)") &&
        query.sql.includes("'user'"),
    );
    expect(savedUser).toBeDefined();
    const attachments = JSON.parse(savedUser!.params[2] as string) as {
      materialIds: string[];
      materials: { id: string; title: string }[];
    };
    expect(attachments.materialIds).toEqual([MATERIAL_ID]);
    expect(attachments.materials[0]?.title).toBe("جزوه ریاضی");
    const marker = db.queries.find(
      (query) =>
        query.sql.includes("INSERT INTO chat_messages (thread_id, role, content, attachments)") &&
        query.sql.includes("'system'"),
    );
    expect(marker).toBeDefined();
    await app.close();
  });
});
