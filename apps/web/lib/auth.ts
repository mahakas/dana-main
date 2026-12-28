import { apiFetch, refreshSessionOutcome, type SessionRefreshOutcome } from "./api";
import { clearSession, readToken, readUser, saveSession } from "./session";
import type { AuthResponse, User } from "./types";

export { clearSession, readToken, readUser };

export function isLoggedIn(): boolean {
  return Boolean(readToken());
}

export function currentUser(): User | null {
  return readUser();
}

/** درخواست کد یک‌بارمصرف برای شماره موبایل. */
export async function requestOtp(phone: string): Promise<{ expiresIn: number }> {
  return apiFetch<{ expiresIn: number }>("/auth/otp/request", {
    method: "POST",
    auth: false,
    body: { phone },
  });
}

/** تأیید کد؛ توکن و پروفایل در نشست مرورگر ذخیره می‌شود. */
export async function verifyOtp(phone: string, code: string): Promise<AuthResponse> {
  const response = await apiFetch<AuthResponse>("/auth/otp/verify", {
    method: "POST",
    auth: false,
    body: { phone, code },
  });
  saveSession(response.accessToken, response.user);
  return response;
}

/** روش‌های ورود فعال (پیامکی/ایمیل) که ادمین از پنل تنظیم می‌کند. */
export async function getAuthMethods(): Promise<{ sms: boolean; email: boolean }> {
  return apiFetch<{ sms: boolean; email: boolean }>("/auth/methods", { auth: false });
}

/** ورود با ایمیل و رمز عبور؛ نشست مرورگر ذخیره می‌شود. */
export async function loginWithEmail(email: string, password: string): Promise<AuthResponse> {
  const response = await apiFetch<AuthResponse>("/auth/email/login", {
    method: "POST",
    auth: false,
    body: { email, password },
  });
  saveSession(response.accessToken, response.user);
  return response;
}

/** ثبت‌نام با ایمیل و رمز عبور و ورود خودکار. */
export async function registerWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<AuthResponse> {
  const response = await apiFetch<AuthResponse>("/auth/email/register", {
    method: "POST",
    auth: false,
    body: { name, email, password },
  });
  saveSession(response.accessToken, response.user);
  return response;
}

/** خروج از حساب؛ حتی اگر سرور در دسترس نباشد نشست محلی پاک می‌شود. */
export async function logout(): Promise<void> {
  try {
    await apiFetch<void>("/auth/logout", { method: "POST" });
  } catch {
    // نشست محلی در هر حالت پاک می‌شود.
  } finally {
    clearSession();
  }
}

/** تمدید نشست با کوکی refresh (مثلاً پس از رفرش یا بازشدن تب تازه). */
export async function refreshSession(): Promise<SessionRefreshOutcome> {
  return refreshSessionOutcome();
}

/** خروج از همه دستگاه‌ها؛ همه نشست‌های سرور باطل می‌شود. */
export async function logoutAll(): Promise<void> {
  try {
    await apiFetch<void>("/auth/logout-all", { method: "POST" });
  } catch {
    // نشست محلی در هر حالت پاک می‌شود.
  } finally {
    clearSession();
  }
}

/** حذف حساب و همه داده‌های کاربر؛ نشست محلی فقط پس از موفقیت پاک می‌شود. */
export async function deleteAccount(): Promise<void> {
  await apiFetch<void>("/me", { method: "DELETE", body: { confirm: true } });
  clearSession();
}
