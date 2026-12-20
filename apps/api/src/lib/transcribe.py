"""رونویسی گفتار فارسی با faster-whisper روی همان سرور (فاز ۶، سند ۰۸ §۷).

ورودی: مسیر فایل WAV ‏۱۶ کیلوهرتز مونو (تبدیل با FFmpeg در سمت TS انجام می‌شود
تا وابستگی PyAV لازم نباشد). مدل از متغیر محیط WHISPER_MODEL می‌آید
(پیش‌فرض بزرگ‌تری که سند ۰۸ می‌گوید؛ روی سرور کوچک مدل سبک‌تر تنظیم می‌شود).
خروجی: یک خط JSON در stdout با کلیدهای text, language, duration.
نبود پکیج یا مدل یعنی خروج غیرصفر و خطای خوانا در سمت TS.
"""

import json
import os
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel


def load_wav16k_mono(path):
    with wave.open(path, "rb") as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        frames = handle.readframes(handle.getnframes())
    if width != 2:
        raise ValueError("فایل WAV باید PCM شانزده‌بیتی باشد.")
    audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)
    if rate != 16000:
        # تبدیل بلندتر از این یعنی ورودی مسیر تبدیل FFmpeg را رد نکرده است.
        raise ValueError("نرخ نمونه WAV باید ۱۶۰۰۰ باشد.")
    return audio


def main():
    if len(sys.argv) != 2:
        print("مسیر فایل صوتی لازم است.", file=sys.stderr)
        return 2
    model_name = os.environ.get("WHISPER_MODEL", "large-v3")
    audio = load_wav16k_mono(sys.argv[1])
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, info = model.transcribe(audio, language="fa", beam_size=5, vad_filter=True)
    text = "".join(segment.text for segment in segments).strip()
    json.dump(
        {"text": text, "language": info.language, "duration": info.duration},
        sys.stdout,
        ensure_ascii=False,
    )
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
