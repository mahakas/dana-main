"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { OtpInput } from "@/components/ui/OtpInput";
import { Icon } from "@/components/ui/Icon";
import { requestOtp, verifyOtp } from "@/lib/auth";
import { errorMessage, normalizeDigits } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useMessages, useLocale } from "@/lib/locale-context";
import { useHydrated } from "@/lib/use-hydrated";
import type { AuthResponse } from "@/lib/types";

const PHONE_PATTERN = /^09\d{9}$/;
const CODE_PATTERN = /^\d{6}$/;

/** فرم دو مرحله‌ای ورود با موبایل و کد یک‌بارمصرف؛ مشترک بین /login و /admin. */
export function PhoneOtpForm({
  onSuccess,
  onStepChange,
}: {
  onSuccess: (response: AuthResponse) => void;
  onStepChange?: (step: "phone" | "code") => void;
}) {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    onStepChange?.(step);
  }, [step, onStepChange]);

  useEffect(() => {
    if (step !== "code" || seconds <= 0) return;
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [step, seconds]);

  async function handleRequest() {
    setError(null);
    if (!PHONE_PATTERN.test(phone)) {
      setError(m.auth.invalidPhone);
      return;
    }
    setLoading(true);
    try {
      await requestOtp(phone);
      setStep("code");
      setCode("");
      setSeconds(60);
    } catch (requestError) {
      setError(errorMessage(requestError, m.common.error));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(candidate?: string) {
    const value = candidate ?? code;
    setError(null);
    if (!CODE_PATTERN.test(value)) {
      setError(m.auth.invalidCode);
      return;
    }
    setLoading(true);
    try {
      const response = await verifyOtp(phone, value);
      onSuccess(response);
    } catch (verifyError) {
      setError(errorMessage(verifyError, m.common.error));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {step === "phone" ? (
        <motion.div
          key="phone"
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -14 }}
          transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
        >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void handleRequest();
        }}
      >
        <Input
          label={m.auth.phoneLabel}
          value={phone}
          onChange={(event) =>
            setPhone(normalizeDigits(event.target.value).slice(0, 11))
          }
          placeholder={m.auth.phonePlaceholder}
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          className="text-start"
          error={error ?? undefined}
          autoFocus
        />
        <Button type="submit" fullWidth size="lg" loading={loading} disabled={!hydrated}>
          {loading ? m.auth.requesting : m.auth.requestOtp}
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-text-muted">
          <Icon name="lock" size={12} className="text-aqua" />
          {m.auth.secureNote}
        </p>
      </form>
        </motion.div>
      ) : (
        <motion.div
          key="code"
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -14 }}
          transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
        >
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void handleVerify();
      }}
    >
      <p className="text-sm text-text-muted">
        {fill(m.auth.otpSent, { phone })}
      </p>
      <div>
        <span className="mb-2 block text-sm font-semibold text-text">
          {m.auth.otpLabel}
        </span>
        <OtpInput
          value={code}
          onChange={setCode}
          onComplete={(value) => void handleVerify(value)}
          disabled={loading}
          invalid={Boolean(error)}
          autoFocus
        />
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="submit" fullWidth size="lg" loading={loading} disabled={!hydrated}>
        {loading ? m.auth.verifying : m.auth.verify}
      </Button>
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void handleRequest()}
          disabled={loading || seconds > 0}
        >
          {seconds > 0
            ? fill(m.auth.resendIn, { seconds: seconds.toLocaleString(locale === "en" ? "en-US" : "fa-IR") })
            : m.auth.resend}
        </Button>
        <button
          type="button"
          onClick={() => {
            setStep("phone");
            setCode("");
            setError(null);
          }}
          className="text-xs text-link transition-opacity hover:opacity-80"
        >
          {m.auth.changePhone}
        </button>
      </div>
    </form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
