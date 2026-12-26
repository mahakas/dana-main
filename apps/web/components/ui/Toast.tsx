"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useMessages } from "@/lib/locale-context";
import { Icon } from "./Icon";

export type ToastTone = "info" | "success" | "error";

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toneStyles: Record<ToastTone, string> = {
  info: "border-border bg-surface text-text",
  success: "border-success/40 bg-surface text-text",
  error: "border-danger/40 bg-surface text-text",
};

const toneIcons: Record<ToastTone, "spark" | "check" | "alert"> = {
  info: "spark",
  success: "check",
  error: "alert",
};

const toneIconColors: Record<ToastTone, string> = {
  info: "text-link",
  success: "text-success",
  error: "text-danger",
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const m = useMessages();
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const remove = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: ToastTone = "info") => {
      nextId.current += 1;
      const id = nextId.current;
      setItems((current) => [...current.slice(-3), { id, message, tone }]);
      window.setTimeout(() => remove(id), 4500);
    },
    [remove],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              "pointer-events-auto flex w-full max-w-sm animate-msg-in items-center gap-2.5 rounded-md border px-4 py-3 text-sm shadow-md",
              toneStyles[item.tone],
            )}
          >
            <Icon
              name={toneIcons[item.tone]}
              size={18}
              className={cn("shrink-0", toneIconColors[item.tone])}
            />
            <span className="min-w-0 flex-1 leading-7">{item.message}</span>
            <button
              type="button"
              onClick={() => remove(item.id)}
              className="shrink-0 rounded p-1 text-text-muted transition-colors hover:bg-muted hover:text-text"
              aria-label={m.common.close}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return context;
}
