"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { useMessages } from "@/lib/locale-context";
import type { ChatMode } from "@/lib/types";
import { Icon } from "@/components/ui/Icon";
import { MathKeyboard } from "./MathKeyboard";

export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  streaming?: boolean;
  disabled?: boolean;
  placeholder?: string;
  hint?: string;
  mode?: ChatMode;
  onModeChange?: (mode: ChatMode) => void;
  autoFocus?: boolean;
  /** پیوست مستقیم عکس/PDF در چت (فاز ۶): فایل به‌عنوان ماده آپلود و با پیام بعدی فرستاده می‌شود. */
  onAttachFile?: (file: File) => void;
  attachDisabled?: boolean;
  /** پیوست آماده‌ای وجود دارد؛ ارسال حتی با متن خالی ممکن است (سؤال پیش‌فرض پیوست). */
  hasAttachment?: boolean;
  /**
   * ضبط صدا و تبدیل به متن: بلاب صدای ضبط‌شده به این تابع داده می‌شود و متن
   * رونویسی‌شده برمی‌گردد. نبودنش یعنی دکمهٔ میکروفون نمایش داده نمی‌شود.
   */
  onTranscribe?: (blob: Blob) => Promise<string>;
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  streaming = false,
  disabled = false,
  placeholder,
  hint,
  mode,
  onModeChange,
  autoFocus = false,
  onAttachFile,
  attachDisabled = false,
  hasAttachment = false,
  onTranscribe,
}: ComposerProps) {
  const m = useMessages();
  const placeholderText = placeholder ?? m.chat.placeholder;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const [mathOpen, setMathOpen] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  // متنی که کاربر حین ضبط یا رونویسی تایپ کرده از دست نرود؛ closure زمان شروع ضبط کهنه است.
  const valueRef = useRef(value);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    if (!recording) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  useEffect(
    () => () => {
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function startRecording() {
    setVoiceError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError(m.chat.voiceUnsupported);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        if (blob.size < 1200) {
          setVoiceError(m.chat.voiceTooShort);
          return;
        }
        setTranscribing(true);
        void onTranscribe?.(blob)
          .then((text) => {
            const clean = text.trim();
            if (!clean) {
              setVoiceError(m.chat.voiceEmpty);
              return;
            }
            const current = valueRef.current;
            onChange(current.trim().length > 0 ? `${current.trimEnd()} ${clean}` : clean);
            requestAnimationFrame(() => textareaRef.current?.focus());
          })
          .catch((error: unknown) => {
            setVoiceError(error instanceof Error && error.message ? error.message : m.chat.voiceError);
          })
          .finally(() => setTranscribing(false));
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setVoiceError(m.chat.voicePermissionDenied);
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function formatElapsed(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${minutes}:${String(rest).padStart(2, "0")}`;
  }

  function insertMath(insert: string, cursorOffset: number) {
    const textarea = textareaRef.current;
    if (!textarea) {
      onChange(value + insert);
      return;
    }
    const start = textarea.selectionStart ?? value.length;
    const end = textarea.selectionEnd ?? start;
    const next = value.slice(0, start) + insert + value.slice(end);
    onChange(next);
    const caret = start + cursorOffset;
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(caret, caret);
    });
  }

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 176)}px`;
  }, [value]);

  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus();
  }, [autoFocus]);

  const hasContent = value.trim().length > 0 || hasAttachment;
  const canSend = hasContent && !disabled && !streaming && !attachDisabled;

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) onSend();
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      {mathOpen && !disabled ? (
        <div
          id="chat-math-keyboard"
          className="overflow-hidden rounded-[18px] border border-border/80 bg-surface/90 shadow-[0_18px_46px_-30px_rgb(var(--overlay)/0.45)] backdrop-blur"
        >
          <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold text-text-muted">
              <span
                aria-hidden
                className="grid h-5 w-5 place-items-center rounded-[7px] bg-primary-soft font-mono text-xs text-link"
              >
                ∑
              </span>
              {m.chat.mathKeyboard}
            </span>
            <button
              type="button"
              onClick={() => setMathOpen(false)}
              aria-label={m.common.close}
              title={m.common.close}
              className="grid h-7 w-7 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            >
              <Icon name="close" size={14} />
            </button>
          </div>
          <div className="p-1.5">
            <MathKeyboard onInsert={insertMath} />
          </div>
        </div>
      ) : null}

      {onAttachFile ? (
        <input
          ref={attachInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.pdf"
          className="sr-only"
          aria-label={m.chat.attachFile}
          disabled={disabled || streaming || attachDisabled}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onAttachFile(file);
          }}
        />
      ) : null}

      <div
        className={cn(
          "relative overflow-hidden rounded-[22px] border border-border bg-surface shadow-card transition-all focus-within:border-primary/45 focus-within:ring-4 focus-within:ring-primary/10",
          disabled && "opacity-60",
        )}
      >
        <div className="flex items-end gap-2 p-1.5 sm:gap-2 sm:p-2">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            disabled={disabled}
            placeholder={placeholderText}
            aria-label={placeholderText}
            className="block max-h-44 min-h-12 min-w-0 flex-1 resize-none rounded-[15px] bg-transparent px-3 py-2 text-sm leading-7 text-text outline-none sm:min-h-11 sm:py-1.5 placeholder:text-text-muted/70 disabled:cursor-not-allowed"
          />

          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label={m.chat.stop}
              title={m.chat.stop}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-danger/10 text-danger transition-all hover:bg-danger/15 active:scale-95 sm:h-10 sm:w-10"
            >
              <Icon name="stop" size={17} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSend}
              disabled={!canSend}
              aria-label={m.chat.send}
              title={m.chat.send}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-primary to-iris text-white shadow-glow transition-all hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none sm:h-10 sm:w-10"
            >
              <Icon name="send" size={17} className="rtl:-scale-x-100" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-2 py-1 sm:px-3 sm:py-1.5">
          <div
            className="flex items-center gap-0.5 rounded-full border border-border/70 bg-surface-2/50 p-0.5"
            role="group"
            aria-label={m.chat.composerTools}
          >
            {onAttachFile ? (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => attachInputRef.current?.click()}
                disabled={disabled || streaming || attachDisabled}
                aria-label={m.chat.attachFile}
                title={m.chat.attachFile}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface hover:text-text disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
              >
                <Icon name="upload" size={18} />
              </button>
            ) : null}
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setMathOpen((open) => !open)}
              disabled={disabled}
              aria-label={m.chat.mathKeyboard}
              title={m.chat.mathKeyboard}
              aria-expanded={mathOpen}
              aria-controls="chat-math-keyboard"
              className={cn(
                "grid h-12 w-12 shrink-0 place-items-center rounded-full text-base font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9",
                mathOpen
                  ? "bg-primary-soft text-link"
                  : "text-text-muted hover:bg-surface hover:text-text",
              )}
            >
              {"∑"}
            </button>
            {onTranscribe ? (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => (recording ? stopRecording() : void startRecording())}
                disabled={disabled || streaming || transcribing}
                aria-label={recording ? m.chat.voiceStop : m.chat.voiceRecord}
                title={recording ? m.chat.voiceStop : m.chat.voiceRecord}
                aria-pressed={recording}
                className={cn(
                  "grid h-12 w-12 shrink-0 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9",
                  recording
                    ? "animate-pulse bg-danger/10 text-danger"
                    : "text-text-muted hover:bg-surface hover:text-text",
                )}
              >
                {recording ? <Icon name="stop" size={16} /> : <Icon name="mic" size={18} />}
              </button>
            ) : null}
          </div>

          {recording ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-danger" role="status">
              <span className="h-2 w-2 animate-pulse rounded-full bg-danger" aria-hidden />
              {m.chat.voiceRecording} {formatElapsed(elapsed)}
            </span>
          ) : transcribing ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-text-muted" role="status">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
              {m.chat.voiceTranscribing}
            </span>
          ) : null}

          {mode && onModeChange ? (
            <div
              className="flex items-center gap-0.5 rounded-full border border-border/80 bg-surface-2/70 p-0.5"
              role="group"
              aria-label={m.chat.mode}
            >
              {(
                [
                  ["step", m.chat.modeStep],
                  ["socratic", m.chat.modeSocratic],
                ] as const
              ).map(([key, label]) => {
                const active = mode === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onModeChange(key)}
                    aria-pressed={active}
                    className={cn(
                      "inline-flex h-12 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-all active:scale-95 sm:h-8 sm:px-2",
                      active
                        ? "bg-surface text-link shadow-sm ring-1 ring-primary/25"
                        : "text-text-muted hover:text-text",
                    )}
                  >
                    <Icon name={key === "step" ? "layers" : "bulb"} size={12} />
                    <span className="whitespace-nowrap">{label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {voiceError ? (
        <p className="flex items-center justify-center gap-1.5 text-center text-[10.5px] leading-5 text-danger" role="alert">
          <Icon name="info" size={12} className="shrink-0" />
          {voiceError}
        </p>
      ) : null}

      {hint ? (
        <p className="hidden items-center justify-center gap-1.5 text-center text-[10.5px] leading-5 text-text-muted sm:flex">
          <Icon name="info" size={12} className="shrink-0" />
          {hint}
        </p>
      ) : null}
    </div>
  );
}
