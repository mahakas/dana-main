import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Env } from "../env.js";
import { MediaProcessingError, type AudioTools } from "./audio.js";

/**
 * تبدیل گفتار به متن سمت سرور (فاز ۶، سند ۰۸ §۷): Whisper با زبان فارسی.
 *
 * دو مسیر یکی: اگر STT_BASE_URL تنظیم باشد endpoint سازگار با OpenAI یعنی
 * POST {base}/audio/transcriptions (سند رسمی OpenAI)؛ وگرنه اسکریپت محلی
 * transcribe.py با پایتون دارای faster-whisper اجرا می‌شود (الگوی WeasyPrint
 * فاز ۵). در هر دو مسیر متن رونویسی همان چیزی است که نمره‌دهی شفاهی می‌خواند
 * و اینجا هیچ متنی لاگ نمی‌شود.
 */

export interface Transcriber {
  transcribe(buffer: Buffer, extension: string): Promise<string>;
}

const TRANSCRIBE_TIMEOUT_MS = 600_000;

function runWhisperScript(
  pythonBin: string,
  scriptPath: string,
  wavPath: string,
  modelName: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin, [scriptPath, wavPath], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WHISPER_MODEL: modelName },
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new MediaProcessingError("رونویسی صدا بیش از حد طول کشید؛ کمی بعد دوباره تلاش کنید.", true));
    }, TRANSCRIBE_TIMEOUT_MS);
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (error.code === "ENOENT") {
        reject(
          new MediaProcessingError(
            "موتور رونویسی گفتار روی سرور تنظیم نشده است؛ پاسخ را تایپ کنید یا بعداً دوباره تلاش کنید.",
            true,
          ),
        );
      } else {
        reject(new MediaProcessingError("رونویسی گفتار ناموفق بود؛ کمی بعد دوباره تلاش کنید.", true));
      }
    });
    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
        // نبود مدل/پکیج روی سرور خطای زیرساخت است (قابل تلاش دوباره پس از تنظیم)،
        // بقیه خروجی‌های اسکریپت خطای پردازش همان فایل‌اند.
        const infra = /No module named|faster_whisper|WhisperModel|model.*not found|download/i.test(stderr);
        reject(
          new MediaProcessingError(
            infra
              ? "موتور رونویسی گفتار روی سرور آماده نیست؛ پاسخ را تایپ کنید یا بعداً دوباره تلاش کنید."
              : "رونویسی این فایل صوتی ممکن نشد؛ واضح‌تر صحبت کنید یا پاسخ را تایپ کنید.",
            infra,
          ),
        );
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(stdoutChunks).toString("utf8")) as { text?: unknown };
        resolve(typeof parsed.text === "string" ? parsed.text : "");
      } catch {
        reject(new MediaProcessingError("خروجی رونویسی گفتار خوانا نبود؛ کمی بعد دوباره تلاش کنید.", true));
      }
    });
  });
}

export function createTranscriber(env: Env, audioTools: AudioTools): Transcriber {
  const baseUrl = env.STT_BASE_URL.trim().replace(/\/$/, "");

  if (baseUrl.length > 0) {
    return {
      async transcribe(buffer, extension) {
        const form = new FormData();
        form.append(
          "file",
          new Blob([new Uint8Array(buffer)], { type: "application/octet-stream" }),
          `answer.${extension}`,
        );
        form.append("model", env.STT_MODEL);
        form.append("language", "fa");
        form.append("response_format", "json");
        let response: Response;
        try {
          response = await fetch(`${baseUrl}/audio/transcriptions`, {
            method: "POST",
            headers: env.STT_API_KEY.trim().length > 0 ? { authorization: `Bearer ${env.STT_API_KEY}` } : undefined,
            body: form,
            signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
          });
        } catch {
          throw new MediaProcessingError("سرویس رونویسی گفتار در دسترس نیست؛ کمی بعد دوباره تلاش کنید.", true);
        }
        if (!response.ok) {
          throw new MediaProcessingError("سرویس رونویسی گفتار پاسخ ناموفق داد؛ کمی بعد دوباره تلاش کنید.", true);
        }
        const data = (await response.json().catch(() => null)) as { text?: unknown } | null;
        return typeof data?.text === "string" ? data.text : "";
      },
    };
  }

  const scriptPath = fileURLToPath(new URL("./transcribe.py", import.meta.url));
  return {
    async transcribe(buffer, extension) {
      const wav = await audioTools.convertToWav16k(buffer, extension);
      const dir = await mkdtemp(path.join(tmpdir(), "dana-stt-"));
      try {
        const wavPath = path.join(dir, "audio16.wav");
        await writeFile(wavPath, wav);
        return await runWhisperScript(env.WHISPER_PYTHON, scriptPath, wavPath, env.WHISPER_MODEL);
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    },
  };
}
