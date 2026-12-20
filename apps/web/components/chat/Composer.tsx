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
}: ComposerProps) {
  const m = useMessages();
  const placeholderText = placeholder ?? m.chat.placeholder;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const [mathOpen, setMathOpen] = useState(false);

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
            className="block max-h-44 min-h-11 min-w-0 flex-1 resize-none rounded-[15px] bg-transparent px-3 py-1.5 text-sm leading-7 text-text outline-none placeholder:text-text-muted/70 disabled:cursor-not-allowed"
          />

          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label={m.chat.stop}
              title={m.chat.stop}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-danger/10 text-danger transition-all hover:bg-danger/15 active:scale-95"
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
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-primary to-iris text-white shadow-glow transition-all hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
            >
              <Icon name="send" size={17} className="rtl:-scale-x-100" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-2.5 py-1.5 sm:px-3">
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
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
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
                "grid h-9 w-9 shrink-0 place-items-center rounded-full text-base font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                mathOpen
                  ? "bg-primary-soft text-link"
                  : "text-text-muted hover:bg-surface hover:text-text",
              )}
            >
              {"∑"}
            </button>
          </div>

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
                      "inline-flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-all active:scale-95",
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

      {hint ? (
        <p className="flex items-center justify-center gap-1.5 text-center text-[10.5px] leading-5 text-text-muted">
          <Icon name="info" size={12} className="shrink-0" />
          {hint}
        </p>
      ) : null}
    </div>
  );
}
