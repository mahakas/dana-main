import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Env } from "../env.js";
import { MediaProcessingError, runBinary } from "./audio.js";

/**
 * صداسازی متن فارسی پادکست (فاز ۶، سند ۰۸ §۷): هر بخش اسکریپت جداگانه
 * صداگذاری و در API چسبانده می‌شود. دو مسیر یکی: اگر TTS_BASE_URL تنظیم باشد
 * endpoint سازگار با OpenAI یعنی POST {base}/audio/speech با WAV؛ وگرنه
 * Piper محلی با دو صدای فارسی (env.PIPER_VOICE_A/B). پارامتر voice قرارداد
 * API (female|male) در مسیر محلی جای دو صدا را عوض می‌کند؛ صداهای محلی
 * فارسی موجود هر دو از یک خانواده‌اند و در سند فاز ۶ صادقانه ثبت شده است.
 */

export type PodcastSpeaker = "A" | "B";
export type PodcastVoiceVariant = "female" | "male";

export interface TtsProvider {
  synthesize(text: string, speaker: PodcastSpeaker, variant: PodcastVoiceVariant): Promise<Buffer>;
}

const TTS_TIMEOUT_MS = 180_000;

export function createTtsProvider(env: Env): TtsProvider {
  const baseUrl = env.TTS_BASE_URL.trim().replace(/\/$/, "");

  if (baseUrl.length > 0) {
    return {
      async synthesize(text, speaker) {
        let response: Response;
        try {
          response = await fetch(`${baseUrl}/audio/speech`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(env.TTS_API_KEY.trim().length > 0 ? { authorization: `Bearer ${env.TTS_API_KEY}` } : {}),
            },
            body: JSON.stringify({
              model: env.TTS_MODEL,
              input: text,
              voice: speaker === "A" ? env.TTS_VOICE_A : env.TTS_VOICE_B,
              response_format: "wav",
            }),
            signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
          });
        } catch {
          throw new MediaProcessingError("سرویس صداسازی در دسترس نیست؛ کمی بعد دوباره تلاش کنید.", true);
        }
        if (!response.ok) {
          throw new MediaProcessingError("سرویس صداسازی پاسخ ناموفق داد؛ کمی بعد دوباره تلاش کنید.", true);
        }
        return Buffer.from(await response.arrayBuffer());
      },
    };
  }

  const voiceFor = (speaker: PodcastSpeaker, variant: PodcastVoiceVariant): string => {
    const voiceA = env.PIPER_VOICE_A;
    const voiceB = env.PIPER_VOICE_B;
    const speakerIsA = speaker === "A";
    const defaultPairing = variant === "female";
    return speakerIsA === defaultPairing ? voiceA : voiceB;
  };

  // Piper هر صدا فقط یک زبان را خوب می‌خواند؛ متن انگلیسی با صدای انگلیسی خوانده می‌شود.
  const hasPersian = (text: string): boolean => /[\u0600-\u06FF]/.test(text);
  const voiceForText = (text: string, speaker: PodcastSpeaker, variant: PodcastVoiceVariant): string =>
    !hasPersian(text) && env.PIPER_VOICE_EN.trim().length > 0
      ? env.PIPER_VOICE_EN
      : voiceFor(speaker, variant);

  return {
    async synthesize(text, speaker, variant) {
      const dir = await mkdtemp(path.join(tmpdir(), "dana-tts-"));
      const output = path.join(dir, "segment.wav");
      try {
        await runBinary(env.PIPER_BIN, ["--model", voiceForText(text, speaker, variant), "--output_file", output], {
          timeoutMs: TTS_TIMEOUT_MS,
          input: Buffer.from(`${text}\n`, "utf8"),
        });
        return await readFile(output);
      } catch (error) {
        if (error instanceof MediaProcessingError && /تنظیم نشده/.test(error.message)) {
          throw new MediaProcessingError(
            "موتور صداسازی روی سرور تنظیم نشده است؛ کمی بعد دوباره تلاش کنید.",
            true,
          );
        }
        throw error;
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    },
  };
}
