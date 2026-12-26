import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Env } from "../env.js";

/**
 * ابزارهای صدای فاز ۶ روی FFmpeg (سند ۰۸ §۷): تبدیل هر ورودی صوتی به WAV ‏۱۶k
 * برای Whisper، خواندن مدت واقعی فایل با ffprobe، و چسباندن قطعه‌های TTS
 * پادکست با مکث ۳۰۰ میلی‌ثانیه به MP3 ‏64kbps مونو (سند ۰۸ §۷).
 * نبودن باینری یا خطای موتور «قابل تلاش دوباره» است؛ فایل نامعتبر برگشت‌ناپذیر.
 */

export class MediaProcessingError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "MediaProcessingError";
    this.retryable = retryable;
  }
}

/** پسوند فایل صوتی از روی امضای بایت‌های اول (magic)؛ نام فایل کاربر قابل اعتماد نیست. */
export function audioExtensionFromMagic(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WAVE") {
    return "wav";
  }
  if (buffer.subarray(0, 4).toString("ascii") === "OggS") return "ogg";
  if (buffer.subarray(0, 3).toString("ascii") === "ID3") return "mp3";
  if (buffer[0] === 0xff && (buffer[1]! & 0xe0) === 0xe0) return "mp3";
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "webm";
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") return "m4a";
  return null;
}

export interface AudioTools {
  /** مدت واقعی فایل صوتی به ثانیه؛ فایل خوانا نبود یعنی خطای برگشت‌ناپذیر فارسی. */
  probeDurationSec(buffer: Buffer, extension: string): Promise<number>;
  /** تبدیل هر فرمتی به WAV ‏PCM ‏۱۶ کیلوهرتز مونو (ورودی Whisper محلی). */
  convertToWav16k(buffer: Buffer, extension: string): Promise<Buffer>;
  /** چسباندن قطعه‌های WAV پادکست با مکث ۳۰۰ms بین گویندگان به MP3 ‏64kbps مونو. */
  assemblePodcastMp3(wavSegments: Buffer[]): Promise<{ buffer: Buffer; durationSec: number }>;
}

interface SpawnOutcome {
  stdout: Buffer;
  stderr: string;
}

/** اجرای یک باینری با مهلت زمانی؛ نبودنش یا خروج خطا به خطای رسانه‌ای فارسی تبدیل می‌شود. */
export function runBinary(
  binary: string,
  args: string[],
  options: { timeoutMs: number; input?: Buffer },
): Promise<SpawnOutcome> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ["pipe", "pipe", "pipe"] });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new MediaProcessingError("پردازش صدا بیش از حد طول کشید؛ کمی بعد دوباره تلاش کنید.", true));
    }, options.timeoutMs);
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (error.code === "ENOENT") {
        reject(new MediaProcessingError("موتور پردازش صدا روی سرور تنظیم نشده است.", true));
      } else {
        reject(new MediaProcessingError("پردازش صدا ناموفق بود.", true));
      }
    });
    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.on("close", (code) => {
      clearTimeout(timer);
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      if (code === 0) {
        resolve({ stdout: Buffer.concat(stdoutChunks), stderr });
      } else {
        reject(
          new MediaProcessingError(
            `ابزار پردازش صدا با خطا خارج شد${stderr.trim().length > 0 ? `: ${stderr.trim().slice(-300)}` : "."}`,
            false,
          ),
        );
      }
    });
    if (options.input) child.stdin.end(options.input);
    else child.stdin.end();
  });
}

async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const SILENCE_SECONDS = 0.3;

export function createAudioTools(env: Env): AudioTools {
  const ffmpeg = env.FFMPEG_BIN;
  const ffprobe = env.FFPROBE_BIN;

  const probeFileDurationSec = async (filePath: string): Promise<number> => {
    const { stdout } = await runBinary(
      ffprobe,
      ["-v", "error", "-show_entries", "format=duration", "-of", "json", filePath],
      { timeoutMs: 60_000 },
    );
    const parsed = JSON.parse(stdout.toString("utf8")) as { format?: { duration?: string } };
    const duration = Number(parsed.format?.duration);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new MediaProcessingError("مدت فایل صوتی خوانا نیست؛ فایل سالم‌تری ارسال کنید.", false);
    }
    return duration;
  };

  return {
    async probeDurationSec(buffer, extension) {
      return withTempDir("dana-audio-probe-", async (dir) => {
        const file = path.join(dir, `input.${extension}`);
        await writeFile(file, buffer);
        return probeFileDurationSec(file);
      });
    },

    async convertToWav16k(buffer, extension) {
      return withTempDir("dana-audio-convert-", async (dir) => {
        const input = path.join(dir, `input.${extension}`);
        const output = path.join(dir, "audio16.wav");
        await writeFile(input, buffer);
        await runBinary(
          ffmpeg,
          ["-y", "-v", "error", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-acodec", "pcm_s16le", output],
          { timeoutMs: 300_000 },
        );
        return readFile(output);
      });
    },

    async assemblePodcastMp3(wavSegments) {
      if (wavSegments.length === 0) {
        throw new MediaProcessingError("هیچ قطعه صدایی برای پادکست ساخته نشد.", false);
      }
      return withTempDir("dana-podcast-", async (dir) => {
        const inputs: string[] = [];
        for (const [index, segment] of wavSegments.entries()) {
          const file = path.join(dir, `seg-${index}.wav`);
          await writeFile(file, segment);
          inputs.push(file);
        }
        const silence = path.join(dir, "silence.wav");
        await runBinary(
          ffmpeg,
          ["-y", "-v", "error", "-f", "lavfi", "-i", `anullsrc=r=22050:cl=mono`, "-t", String(SILENCE_SECONDS), silence],
          { timeoutMs: 60_000 },
        );
        // ورودی‌ها یکی‌درمیان قطعه و سکوت‌اند تا بین هر دو گوینده مکث باشد و آخرین قطعه سکوت نمی‌خواهد.
        const args: string[] = ["-y", "-v", "error"];
        let chain = "";
        let inputIndex = 0;
        wavSegments.forEach((_segment, index) => {
          args.push("-i", inputs[index]!);
          chain += `[${inputIndex}:a]`;
          inputIndex += 1;
          if (index < wavSegments.length - 1) {
            args.push("-i", silence);
            chain += `[${inputIndex}:a]`;
            inputIndex += 1;
          }
        });
        const output = path.join(dir, "podcast.mp3");
        args.push(
          "-filter_complex",
          `${chain}concat=n=${inputIndex}:v=0:a=1[a]`,
          "-map",
          "[a]",
          "-codec:a",
          "libmp3lame",
          "-b:a",
          "64k",
          "-ac",
          "1",
          output,
        );
        await runBinary(ffmpeg, args, { timeoutMs: 300_000 });
        const buffer = await readFile(output);
        const durationSec = Math.round(await probeFileDurationSec(output));
        return { buffer, durationSec };
      });
    },
  };
}
