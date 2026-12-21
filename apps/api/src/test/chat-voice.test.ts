import { describe, expect, it } from "vitest";
import { bearer, fakeDb, fakeTranscriber, makeTestApp, userRow } from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

/** فایل webm جعلی با امضای درست بایت‌های اول تا تشخیص فرمت سرور کار کند. */
function webmBuffer(): Buffer {
  return Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(28, 1)]);
}

function multipartAudio(filename: string, content: Buffer): { payload: Buffer; contentType: string } {
  const boundary = "----danaVoiceBoundary";
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`,
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    payload: Buffer.concat([head, content, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

const sttEnabled = (enabled: boolean) => (sql: string, params: unknown[]) =>
  sql.includes("FROM app_settings") && params[0] === "media_stt_enabled"
    ? { rows: [{ value: enabled, updated_by: null, updated_at: null }] }
    : undefined;

describe("رونویسی صدای چت", () => {
  it("صدا را رونویسی می‌کند و متن را برمی‌گرداند", async () => {
    const transcriber = fakeTranscriber("مشتق تابع یعنی نرخ تغییر آن.");
    const app = await makeTestApp({
      db: fakeDb(usersHandler, sttEnabled(true)),
      transcriber,
    });
    const form = multipartAudio("voice.webm", webmBuffer());
    const response = await app.inject({
      method: "POST",
      url: "/v1/chat/transcribe",
      headers: { ...bearer(app), "content-type": form.contentType },
      payload: form.payload,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().text).toBe("مشتق تابع یعنی نرخ تغییر آن.");
    expect(transcriber.calls).toBe(1);
    await app.close();
  });

  it("با خاموش بودن رونویسی سرور، صدا رد می‌شود و موتور صدا زده نمی‌شود", async () => {
    const transcriber = fakeTranscriber("چیزی");
    const app = await makeTestApp({
      db: fakeDb(usersHandler, sttEnabled(false)),
      transcriber,
    });
    const form = multipartAudio("voice.webm", webmBuffer());
    const response = await app.inject({
      method: "POST",
      url: "/v1/chat/transcribe",
      headers: { ...bearer(app), "content-type": form.contentType },
      payload: form.payload,
    });
    expect(response.statusCode).toBe(503);
    expect(transcriber.calls).toBe(0);
    await app.close();
  });

  it("خطای موتور رونویسی به پاسخ خوانا (۵۰۳ زیرساخت یا ۴۲۲ ورودی) تبدیل می‌شود", async () => {
    const { MediaProcessingError } = await import("../lib/audio.js");
    const failing = (retryable: boolean) => ({
      calls: 0,
      async transcribe(): Promise<string> {
        throw new MediaProcessingError("موتور رونویسی آماده نیست.", retryable);
      },
    });
    for (const [retryable, expected] of [
      [true, 503],
      [false, 422],
    ] as const) {
      const app = await makeTestApp({
        db: fakeDb(usersHandler, sttEnabled(true)),
        transcriber: failing(retryable),
      });
      const form = multipartAudio("voice.webm", webmBuffer());
      const response = await app.inject({
        method: "POST",
        url: "/v1/chat/transcribe",
        headers: { ...bearer(app), "content-type": form.contentType },
        payload: form.payload,
      });
      expect(response.statusCode).toBe(expected);
      expect(response.json().detail).toBe("موتور رونویسی آماده نیست.");
      await app.close();
    }
  });

  it("متای چت وضعیت فعال بودن رونویسی را بدون نیاز به ورود برمی‌گرداند", async () => {
    const app = await makeTestApp({ db: fakeDb(sttEnabled(false)) });
    const response = await app.inject({ method: "GET", url: "/v1/meta/chat" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ voiceInputEnabled: false });
    await app.close();
  });

  it("فایل نامعتبر صوتی با پیام فارسی رد می‌شود", async () => {
    const app = await makeTestApp({ db: fakeDb(usersHandler, sttEnabled(true)) });
    const form = multipartAudio("voice.webm", Buffer.from("این صدا نیست"));
    const response = await app.inject({
      method: "POST",
      url: "/v1/chat/transcribe",
      headers: { ...bearer(app), "content-type": form.contentType },
      payload: form.payload,
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });
});
