"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Icon } from "@/components/ui/Icon";
import { loginWithEmail, registerWithEmail } from "@/lib/auth";
import { errorMessage } from "@/lib/format";
import { useHydrated } from "@/lib/use-hydrated";
import { useMessages } from "@/lib/locale-context";
import type { AuthResponse } from "@/lib/types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** فرم ورود و ثبت‌نام با ایمیل و رمز عبور؛ مشترک بین /login و /admin. */
export function EmailAuthForm({ onSuccess }: { onSuccess: (response: AuthResponse) => void }) {
  const m = useMessages();
  const hydrated = useHydrated();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit() {
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError(m.auth.invalidEmail);
      return;
    }
    if (mode === "register" && name.trim().length === 0) {
      setError(m.auth.nameRequired);
      return;
    }
    if (mode === "register" && password.length < 8) {
      setError(m.auth.passwordTooShort);
      return;
    }
    if (mode === "login" && password.length === 0) {
      setError(m.auth.passwordRequired);
      return;
    }
    setLoading(true);
    try {
      const response =
        mode === "login"
          ? await loginWithEmail(cleanEmail, password)
          : await registerWithEmail(name.trim(), cleanEmail, password);
      onSuccess(response);
    } catch (submitError) {
      setError(errorMessage(submitError, m.common.error));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      {mode === "register" ? (
        <Input
          label={m.auth.nameLabel}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={m.auth.namePlaceholder}
          autoComplete="name"
          maxLength={80}
          autoFocus
        />
      ) : null}
      <Input
        label={m.auth.emailFieldLabel}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder={m.auth.emailPlaceholder}
        inputMode="email"
        autoComplete="email"
        dir="ltr"
        className="text-start"
        error={error ?? undefined}
        autoFocus={mode === "login"}
      />
      <Input
        label={m.auth.passwordFieldLabel}
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder={m.auth.passwordPlaceholder}
        autoComplete={mode === "login" ? "current-password" : "new-password"}
        dir="ltr"
        className="text-start"
        maxLength={200}
      />
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="submit" fullWidth size="lg" loading={loading} disabled={!hydrated}>
        {loading
          ? mode === "login"
            ? m.auth.emailLoggingIn
            : m.auth.registering
          : mode === "login"
            ? m.auth.emailLoginButton
            : m.auth.registerButton}
      </Button>
      <div className="flex items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError(null);
          }}
          className="text-link transition-opacity hover:opacity-80"
        >
          {mode === "login" ? m.auth.goRegister : m.auth.goLogin}
        </button>
      </div>
      <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-text-muted">
        <Icon name="lock" size={12} className="text-aqua" />
        {m.auth.emailSecureNote}
      </p>
    </form>
  );
}
