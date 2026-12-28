"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmailAuthForm } from "@/components/auth/EmailAuthForm";
import { PhoneOtpForm } from "@/components/auth/PhoneOtpForm";
import { getAuthMethods } from "@/lib/auth";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import type { AuthResponse } from "@/lib/types";

type AuthMethod = "sms" | "email";

/** انتخاب روش ورود بر اساس تنظیمات ادمین: پیامکی، ایمیل و رمز، یا هر دو. */
export function AuthMethodSwitch({
  onSuccess,
  onStepChange,
  onMethodChange,
}: {
  onSuccess: (response: AuthResponse) => void;
  onStepChange?: (step: "phone" | "code") => void;
  onMethodChange?: (method: AuthMethod) => void;
}) {
  const m = useMessages();
  const [methods, setMethods] = useState<{ sms: boolean; email: boolean } | null>(null);
  const [method, setMethod] = useState<AuthMethod>("sms");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getAuthMethods()
      .then((result) => {
        if (cancelled) return;
        setMethods(result);
        const next: AuthMethod = result.sms ? "sms" : result.email ? "email" : "sms";
        setMethod(next);
        onMethodChange?.(next);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setError(errorMessage(loadError, m.common.error));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  if (error) {
    return (
      <Alert
        tone="error"
        action={
          <Button size="sm" variant="ghost" onClick={() => setAttempt((value) => value + 1)}>
            {m.common.retry}
          </Button>
        }
      >
        {error}
      </Alert>
    );
  }

  if (!methods) {
    return (
      <div className="flex justify-center py-6" role="status">
        <span
          aria-hidden
          className="h-6 w-6 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
        />
      </div>
    );
  }

  if (!methods.sms && !methods.email) {
    return <Alert tone="warning">{m.auth.noMethodEnabled}</Alert>;
  }

  const switchMethod = (next: AuthMethod) => {
    setMethod(next);
    onMethodChange?.(next);
  };

  return (
    <div className="flex flex-col gap-4">
      {methods.sms && methods.email ? (
        <div className="grid grid-cols-2 gap-1 rounded-[12px] border border-border bg-surface-2/50 p-1">
          {(["sms", "email"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={method === item}
              onClick={() => switchMethod(item)}
              className={
                method === item
                  ? "rounded-[9px] bg-surface px-3 py-2 text-xs font-bold text-text shadow-sm"
                  : "rounded-[9px] px-3 py-2 text-xs font-semibold text-text-muted transition-colors hover:text-text"
              }
            >
              {item === "sms" ? m.auth.methodSms : m.auth.methodEmail}
            </button>
          ))}
        </div>
      ) : null}
      {method === "sms" && methods.sms ? (
        <PhoneOtpForm onSuccess={onSuccess} onStepChange={onStepChange} />
      ) : (
        <EmailAuthForm onSuccess={onSuccess} />
      )}
    </div>
  );
}
