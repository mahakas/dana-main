"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { useLocale, useMessages } from "@/lib/locale-context";

const RATES = [1, 1.25, 1.5, 0.75, 2] as const;
const BAR_COUNT = 42;

/** موجک بصری فقط برای نوار جست‌وجوی واقعی است؛ از روی شناسه پادکست ساخته می‌شود و ادعای تحلیل صدا ندارد. */
function waveFromId(id: string): number[] {
  let seed = 7;
  for (let index = 0; index < id.length; index += 1) seed = (seed * 31 + id.charCodeAt(index)) % 9973;
  return Array.from({ length: BAR_COUNT }, (_, index) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const base = 0.28 + ((seed >>> 8) % 100) / 100 * 0.6;
    return Math.round(base * Math.sin(((index + 1) / BAR_COUNT) * Math.PI) * 0.6 + base * 0.6) ;
  });
}

function formatClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "0:00";
  const whole = Math.floor(totalSeconds);
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function PodcastPlayer({
  id,
  url,
  title,
  durationSec,
  onEnded,
}: {
  id: string;
  url: string;
  title: string;
  durationSec: number | null;
  onEnded?: () => void;
}) {
  const m = useMessages();
  const locale = useLocale();
  const audioRef = useRef<HTMLAudioElement>(null);
  const lastSavedRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationSec ?? 0);
  const [rateIndex, setRateIndex] = useState(0);
  const [resumeAt, setResumeAt] = useState(0);
  const [wave] = useState(() => waveFromId(id));
  const storageKey = `dana:podcast:${id}:pos`;
  const rate = RATES[rateIndex] ?? 1;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setPlaying(false);
    setCurrent(0);
    setResumeAt(0);
    try {
      const saved = Number(window.localStorage.getItem(storageKey) ?? "0");
      if (Number.isFinite(saved) && saved > 5) {
        const limit = (durationSec ?? saved + 6) - 5;
        if (saved < limit && limit > 0) {
          audio.currentTime = saved;
          setCurrent(saved);
          setResumeAt(saved);
        } else {
          window.localStorage.removeItem(storageKey);
        }
      }
    } catch {
      // دسترسی به حافظه محلی در حالت خصوصی ممکن نیست؛ پخش از ابتدا ادامه می‌یابد.
    }
  }, [id, url, durationSec, storageKey]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.playbackRate = rate;
  }, [rate, url]);

  function savePosition(value: number) {
    try {
      window.localStorage.setItem(storageKey, String(Math.floor(value)));
    } catch {
      // بی‌صدا نادیده گرفته می‌شود.
    }
  }

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => setPlaying(false));
    } else {
      audio.pause();
    }
  }

  function seekToRatio(ratio: number) {
    const audio = audioRef.current;
    const total = audio?.duration && Number.isFinite(audio.duration) ? audio.duration : duration;
    if (!audio || !total) return;
    const next = Math.max(0, Math.min(total - 0.2, ratio * total));
    audio.currentTime = next;
    setCurrent(next);
    setResumeAt(0);
  }

  function skip(delta: number) {
    const audio = audioRef.current;
    if (!audio) return;
    const total = audio.duration && Number.isFinite(audio.duration) ? audio.duration : duration;
    audio.currentTime = Math.max(0, Math.min(Math.max(0, total - 0.2), audio.currentTime + delta));
    setResumeAt(0);
  }

  const total = duration > 0 ? duration : (durationSec ?? 0);
  const progress = total > 0 ? Math.min(1, current / total) : 0;
  const bars = useMemo(() => wave, [wave]);

  return (
    <div
      role="group"
      aria-label={`${m.podcasts.playerAria}: ${title}`}
      className="relative overflow-hidden rounded-[16px] border border-primary/20 bg-gradient-to-br from-surface via-surface to-primary-soft/50 p-3.5 sm:p-4"
    >
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={(event) => {
          setPlaying(false);
          savePosition(event.currentTarget.currentTime);
        }}
        onEnded={(event) => {
          setPlaying(false);
          try {
            window.localStorage.removeItem(storageKey);
          } catch {
            // نادیده
          }
          setCurrent(0);
          onEnded?.();
        }}
        onLoadedMetadata={(event) => {
          const audio = event.currentTarget;
          if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
          const saved = resumeAt;
          if (saved > 0) {
            const limit = (Number.isFinite(audio.duration) ? audio.duration : saved + 6) - 3;
            if (saved < limit) audio.currentTime = saved;
            else {
              setResumeAt(0);
              setCurrent(0);
            }
          }
        }}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setCurrent(audio.currentTime);
          if (Math.abs(audio.currentTime - lastSavedRef.current) >= 2) {
            lastSavedRef.current = audio.currentTime;
            savePosition(audio.currentTime);
          }
        }}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? m.podcasts.pause : m.podcasts.play}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-iris text-white shadow-glow transition-transform active:scale-95"
        >
          <Icon name={playing ? "pause" : "play"} size={20} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
            <span className="inline-flex items-center gap-1.5 truncate font-semibold text-text">
              <span
                aria-hidden
                className={cn("h-1.5 w-1.5 shrink-0 rounded-full bg-aqua", playing && "animate-pulse")}
              />
              {playing ? m.podcasts.playingNow : title}
            </span>
            <span className="shrink-0 tabular-nums" dir="ltr">
              {formatClock(current)} / {formatClock(total)}
            </span>
          </div>

          <div
            role="slider"
            tabIndex={0}
            aria-label={m.podcasts.seekAria}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, Math.round(total))}
            aria-valuenow={Math.round(current)}
            aria-valuetext={`${formatClock(current)} / ${formatClock(total)}`}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              // در راست‌به‌چپ مختصات بصری آینه است؛ موقعیت منطقی نسبت به شروع متن محاسبه می‌شود.
              const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
              const x = event.clientX - rect.left;
              const ratio = rtl ? 1 - x / rect.width : x / rect.width;
              seekToRatio(ratio);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                skip(getComputedStyle(event.currentTarget).direction === "rtl" ? 5 : -5);
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                skip(getComputedStyle(event.currentTarget).direction === "rtl" ? -5 : 5);
              } else if (event.key === "Home") {
                event.preventDefault();
                seekToRatio(0);
              } else if (event.key === "End") {
                event.preventDefault();
                seekToRatio(0.999);
              }
            }}
            className="mt-2 flex h-9 cursor-pointer items-center gap-[2px] rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:gap-1"
          >
            {bars.map((height, index) => {
              const reached = index / bars.length <= progress;
              return (
                <span
                  key={index}
                  aria-hidden
                  className={cn(
                    "flex-1 rounded-full transition-colors duration-200",
                    reached ? "bg-gradient-to-t from-primary to-aqua" : "bg-border-strong/50",
                  )}
                  style={{ height: `${Math.max(14, height * 100)}%` }}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => skip(-15)}
          aria-label={m.podcasts.skipBack}
          title={m.podcasts.skipBack}
          className="grid h-9 w-9 place-items-center rounded-full border border-border bg-surface text-text-muted transition-colors hover:border-primary/40 hover:text-text"
        >
          <Icon name="rewind" size={16} />
        </button>
        <button
          type="button"
          onClick={() => skip(15)}
          aria-label={m.podcasts.skipForward}
          title={m.podcasts.skipForward}
          className="grid h-9 w-9 place-items-center rounded-full border border-border bg-surface text-text-muted transition-colors hover:border-primary/40 hover:text-text"
        >
          <Icon name="forward" size={16} />
        </button>
        <span className="flex-1" />
        {resumeAt > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-aqua-soft px-2.5 py-1 text-[10px] font-semibold text-aqua">
            <Icon name="clock" size={11} />
            {m.podcasts.resumeNote.replace("{time}", formatClock(resumeAt))}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => setRateIndex((index) => (index + 1) % RATES.length)}
          aria-label={m.podcasts.speed}
          title={m.podcasts.speed}
          className="inline-flex h-9 min-w-[54px] items-center justify-center gap-1 rounded-full border border-border bg-surface px-3 text-xs font-bold tabular-nums text-text transition-colors hover:border-primary/40"
          dir="ltr"
        >
          {rate}x
        </button>
      </div>
      <span className="sr-only">{locale === "fa" ? "پخش صدا با کنترل کامل" : "Audio playback with full controls"}</span>
    </div>
  );
}
