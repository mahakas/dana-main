import { LOCALE_COOKIE } from "./i18n";
import { messages as fa } from "./messages/fa";
import { clearSession, readToken, readUser, saveAccessToken } from "./session";
import { publishSessionEvent } from "./session-channel";
import type { Material, Problem } from "./types";

export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/v1"
).replace(/\/+$/, "");

/** خطای API با پیام فارسی آماده نمایش. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem | null;

  constructor(status: number, problem: Problem | null, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }
}

async function parseProblem(response: Response): Promise<Problem | null> {
  try {
    const data = (await response.json()) as unknown;
    if (data && typeof data === "object" && "title" in data && "status" in data) {
      return data as Problem;
    }
    return null;
  } catch {
    return null;
  }
}

/** پیام‌های جایگزین انگلیسی؛ هم‌ارزش کلیدهای errors در messages/en.ts (بدون واردکردن کل دیکشنری به باندل). */
const EN_ERRORS = {
  unauthorized: "Session expired; log in again.",
  forbidden: "You do not have access to this section.",
  notFound: "Item not found.",
  validation: "Invalid input.",
  tooManyRequests: "Too many requests; wait a moment.",
  server: "Server error; try again shortly.",
  network: "Could not reach the server. Check your internet or the API address.",
  unknown: "Unknown error.",
  fileTooLarge: "File is larger than the limit.",
} as const;

/** زبان انتخاب‌شده کاربر از کوکی؛ سرور خطا را با همین زبان برمی‌گرداند. */
function readRequestLocale(): "fa" | "en" {
  if (typeof document === "undefined") return "fa";
  const pattern = new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=(en|fa)(?:;|$)`);
  return pattern.exec(document.cookie)?.[1] === "en" ? "en" : "fa";
}

function currentErrors() {
  return readRequestLocale() === "en" ? EN_ERRORS : fa.errors;
}

/** تبدیل خطای RFC 7807 / وضعیت HTTP به پیام قابل فهم به زبان کاربر. */
export function problemToMessage(problem: Problem | null, status: number): string {
  if (problem?.detail) return problem.detail;
  const dict = currentErrors();
  switch (status) {
    case 400:
    case 422:
      return problem?.errors?.[0]?.message ?? problem?.title ?? dict.validation;
    case 401:
      return dict.unauthorized;
    case 403:
      return dict.forbidden;
    case 404:
      return problem?.title ?? dict.notFound;
    case 413:
      return dict.fileTooLarge;
    case 429:
      return dict.tooManyRequests;
    default:
      if (status >= 500) return dict.server;
      return problem?.title ?? dict.unknown;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/**
 * هدرهای HTTP فقط ISO-8859-1 می‌پذیرند؛ متن غیرلاتین (مثل دلیل فارسی ادمین)
 * با encodeURIComponent کد می‌شود تا سرور بتواند decode کند.
 */
export function encodeHeaderValue(value: string): string {
  return /^[\x20-\x7e]*$/.test(value) ? value : encodeURIComponent(value);
}

export interface ApiOptions extends Omit<RequestInit, "body"> {
  /** بدنه JSON */
  body?: unknown;
  /** بدنه multipart */
  form?: FormData;
  /** ارسال توکن (پیش‌فرض: بله) */
  auth?: boolean;
}

export type SessionRefreshOutcome = "ok" | "expired" | "offline";

/**
 * تمدید یک‌پروازه نشست با کوکی refresh.
 * - قفل Web Locks بین تب‌ها: چون refresh چرخشی است، دو تب هم‌زمان نباید یک
 *   توکن قدیمی را بفرستند؛ تب دوم بعد از تب اول با کوکی تازه اجرا می‌شود.
 * - اگر مرورگر Web Locks نداشت، یک‌بار پس از مکث کوتاه تلاش می‌شود تا کوکی
 *   چرخیده‌شده توسط تب دیگر برداشته شود.
 * - خطای شبکه «انقضا» حساب نمی‌شود تا کاربر آفلاین از حساب خارج نشود.
 */
let refreshInFlight: Promise<SessionRefreshOutcome> | null = null;

const REFRESH_LOCK_NAME = "dana.session.refresh";
const REFRESH_RETRY_DELAY_MS = 180;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function requestRefresh(): Promise<SessionRefreshOutcome> {
  try {
    const response = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "accept-language": readRequestLocale() },
    });
    if (response.status === 401) return "expired";
    if (!response.ok) return "offline";
    const data = (await response.json()) as { accessToken?: unknown };
    if (typeof data.accessToken !== "string" || !data.accessToken) return "offline";
    saveAccessToken(data.accessToken);
    return "ok";
  } catch {
    return "offline";
  }
}

async function performRefresh(): Promise<SessionRefreshOutcome> {
  let outcome = await requestRefresh();
  if (outcome === "expired") {
    await delay(REFRESH_RETRY_DELAY_MS);
    outcome = await requestRefresh();
  }
  if (outcome === "expired") {
    const hadSession = Boolean(readToken() || readUser());
    clearSession({ broadcast: false });
    if (hadSession) {
      publishSessionEvent("expired");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("dana:session-expired"));
      }
    }
  }
  return outcome;
}

async function withRefreshLock(work: () => Promise<SessionRefreshOutcome>): Promise<SessionRefreshOutcome> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks || typeof locks.request !== "function") return work();
  let started = false;
  try {
    return await locks.request(REFRESH_LOCK_NAME, async () => {
      started = true;
      return work();
    });
  } catch (error) {
    if (started) throw error;
    return work();
  }
}

/** نتیجهٔ دقیق تمدید نشست؛ برای تشخیص «منقضی» از «آفلاین». */
export function refreshSessionOutcome(): Promise<SessionRefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;
  const flight = withRefreshLock(performRefresh);
  refreshInFlight = flight;
  void flight.finally(() => {
    if (refreshInFlight === flight) refreshInFlight = null;
  });
  return flight;
}

/** تمدید نشست به‌صورت بولی؛ سازگار با فراخوانی‌های قبلی. */
export async function refreshAccessToken(): Promise<boolean> {
  return (await refreshSessionOutcome()) === "ok";
}

/** پس از ۴۰۱ یک‌بار با توکن تازه تلاش دوباره؛ مسیرهای خود ورود/تمدید استثنا هستند. */
function shouldRetryAfterRefresh(path: string, auth: boolean): boolean {
  if (!auth) return false;
  if (path === "/auth/refresh") return false;
  if (path.startsWith("/auth/otp/")) return false;
  return true;
}

/** فراخوانی API با توکن، بدنه JSON/form و خطای فارسی. */
export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { body: jsonBody, form, auth = true, headers: rawHeaders, credentials, ...rest } = options;

  let body: BodyInit | undefined;
  if (form) {
    body = form;
  } else if (jsonBody !== undefined) {
    body = JSON.stringify(jsonBody);
  }

  async function send(): Promise<Response> {
    let headers: Headers;
    try {
      headers = new Headers(rawHeaders);
    } catch {
      throw new ApiError(0, null, currentErrors().unknown);
    }
    headers.set("accept", "application/json");
    if (!headers.has("accept-language")) headers.set("accept-language", readRequestLocale());
    if (jsonBody !== undefined) headers.set("content-type", "application/json");

    const token = readToken();
    if (auth && token) headers.set("authorization", `Bearer ${token}`);

    try {
      return await fetch(`${API_URL}${path}`, { ...rest, credentials: credentials ?? "include", headers, body });
    } catch (error) {
      if (isAbortError(error)) throw error;
      throw new ApiError(0, null, currentErrors().network);
    }
  }

  let response = await send();
  if (response.status === 401 && shouldRetryAfterRefresh(path, auth)) {
    if (await refreshAccessToken()) {
      response = await send();
    }
  }

  if (!response.ok) {
    const problem = await parseProblem(response);
    throw new ApiError(response.status, problem, problemToMessage(problem, response.status));
  }

  if (response.status === 204) return undefined as unknown as T;

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
}

export interface UploadProgress {
  loaded: number;
  total: number;
  lengthComputable: boolean;
}

export type UploadProgressHandler = (progress: UploadProgress) => void;

/**
 * آپلود multipart با رویداد پیشرفت.
 *
 * fetch رویداد پیشرفت آپلود ندارد؛ استاندارد قابل‌اتکا در همه مرورگرها
 * `XMLHttpRequest.upload` است (MDN: XMLHttpRequestUpload). شنونده پیشرفت
 * باید پیش از `open`/`send` وصل شود. هدر Content-Type ست نمی‌شود تا مرورگر
 * مرز multipart را خودش بگذارد. تمدید نشست پس از ۴۰۱ مثل apiFetch یک‌بار تلاش می‌شود.
 */
export async function apiUploadForm<T>(
  path: string,
  form: FormData,
  options: {
    onProgress?: UploadProgressHandler;
    auth?: boolean;
    /** هدرهای اضافه مانند X-Admin-Reason (مقدار فارسی باید با encodeHeaderValue کد شود). */
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const { onProgress, auth = true, headers: extraHeaders } = options;

  async function attempt(): Promise<{ status: number; text: string }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      if (onProgress) {
        xhr.upload.addEventListener("progress", (event) => {
          onProgress({
            loaded: event.loaded,
            total: event.total,
            lengthComputable: event.lengthComputable,
          });
        });
      }
      xhr.onerror = () => reject(new ApiError(0, null, currentErrors().network));
      xhr.onabort = () => reject(new DOMException("Upload aborted", "AbortError"));
      xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
      xhr.open("POST", `${API_URL}${path}`);
      xhr.withCredentials = true;
      xhr.setRequestHeader("accept", "application/json");
      xhr.setRequestHeader("accept-language", readRequestLocale());
      if (extraHeaders) {
        for (const [key, value] of Object.entries(extraHeaders)) {
          xhr.setRequestHeader(key, value);
        }
      }
      const token = readToken();
      if (auth && token) xhr.setRequestHeader("authorization", `Bearer ${token}`);
      xhr.send(form);
    });
  }

  let result = await attempt();
  if (result.status === 401 && shouldRetryAfterRefresh(path, auth)) {
    if (await refreshAccessToken()) {
      result = await attempt();
    }
  }

  if (result.status < 200 || result.status >= 300) {
    let problem: Problem | null = null;
    try {
      const data = JSON.parse(result.text) as unknown;
      if (data && typeof data === "object" && "title" in data && "status" in data) {
        problem = data as Problem;
      }
    } catch {
      // بدنه غیر JSON است؛ پیام از روی وضعیت HTTP ساخته می‌شود.
    }
    throw new ApiError(result.status, problem, problemToMessage(problem, result.status));
  }

  if (result.status === 204) return undefined as unknown as T;
  try {
    return JSON.parse(result.text) as T;
  } catch {
    return result.text as unknown as T;
  }
}

/**
 * آپلود مستقیم فایل به فضای ذخیره با لینک امضاشده (presigned PUT، سند ۰۵ §۶).
 *
 * همان قرارداد پیشرفت apiUploadForm است چون هر دو XMLHttpRequest هستند:
 * درصد از event.loaded/total می‌آید و شنونده پیش از send وصل می‌شود. لینک
 * خودش امضاست، پس هدر احراز هویت و کوکی فرستاده نمی‌شود و Content-Type را
 * مرورگر از روی خود فایل می‌گذارد (سرور آن را امضا نکرده است).
 */
export async function apiPutPresigned(
  uploadUrl: string,
  file: File,
  options: { onProgress?: UploadProgressHandler } = {},
): Promise<void> {
  const { onProgress } = options;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    if (onProgress) {
      xhr.upload.addEventListener("progress", (event) => {
        onProgress({
          loaded: event.loaded,
          total: event.total,
          lengthComputable: event.lengthComputable,
        });
      });
    }
    xhr.onerror = () => reject(new ApiError(0, null, currentErrors().network));
    xhr.onabort = () => reject(new DOMException("Upload aborted", "AbortError"));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      let problem: Problem | null = null;
      try {
        const data = JSON.parse(xhr.responseText) as unknown;
        if (data && typeof data === "object" && "title" in data && "status" in data) {
          problem = data as Problem;
        }
      } catch {
        // پاسخ فضای ذخیره JSON نیست؛ پیام از روی وضعیت HTTP ساخته می‌شود.
      }
      reject(new ApiError(xhr.status, problem, problemToMessage(problem, xhr.status)));
    };
    xhr.open("PUT", uploadUrl);
    xhr.send(file);
  });
}

/**
 * دریافت بایت‌های یک فایل از API با احراز هویت (صدای پادکست، تصویر تخته).
 * همان قرارداد ۴۰۱/تمدید نشست apiFetch را دارد؛ نتیجه Blob آماده پخش/نمایش است.
 */
export async function apiFetchBlob(path: string): Promise<Blob> {
  async function send(): Promise<Response> {
    const headers = new Headers();
    headers.set("accept-language", readRequestLocale());
    const token = readToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
    try {
      return await fetch(`${API_URL}${path}`, { credentials: "include", headers });
    } catch {
      throw new ApiError(0, null, currentErrors().network);
    }
  }

  let response = await send();
  if (response.status === 401 && shouldRetryAfterRefresh(path, true)) {
    if (await refreshAccessToken()) {
      response = await send();
    }
  }
  if (!response.ok) {
    const problem = await parseProblem(response);
    throw new ApiError(response.status, problem, problemToMessage(problem, response.status));
  }
  return response.blob();
}

/**
 * مسیر مشترک آپلود ماده درسی (اسکیل آپلود یکپارچه): اول از سرور راه آپلود
 * پرسیده می‌شود (presigned مستقیم یا multipart) و هر دو راه با همان قرارداد
 * پیشرفت پیش می‌روند. صفحه مواد و پیوست چت هر دو همین مسیر را مصرف می‌کنند.
 * onProgress ندادن یعنی فقط پیام کلی؛ خود آپلود و قفل‌های سروری سر جایشان‌اند.
 */
export async function uploadMaterialFile(
  file: File,
  options: { title?: string; onProgress?: UploadProgressHandler } = {},
): Promise<Material> {
  const { title, onProgress } = options;
  const init = await apiFetch<{ mode: string; materialId?: string; uploadUrl?: string }>("/materials/uploads", {
    method: "POST",
    body: {
      filename: file.name,
      sizeBytes: file.size,
      ...(title && title.trim() ? { title: title.trim() } : {}),
    },
  });
  if (init.mode === "presigned" && init.materialId && init.uploadUrl) {
    await apiPutPresigned(init.uploadUrl, file, onProgress ? { onProgress } : {});
    return apiFetch<Material>(`/materials/${init.materialId}/complete`, { method: "POST", body: {} });
  }
  const form = new FormData();
  form.append("file", file);
  if (title && title.trim()) form.append("title", title.trim());
  return onProgress
    ? apiUploadForm<Material>("/materials", form, { onProgress })
    : apiFetch<Material>("/materials", { method: "POST", form });
}

/**
 * باز کردن جریان SSE (پاسخ چت). بدنه پاسخ با lib/sse.ts خوانده می‌شود.
 */
export async function apiStream(
  path: string,
  jsonBody: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  async function send(): Promise<Response> {
    const headers = new Headers({
      "content-type": "application/json",
      accept: "text/event-stream",
      "accept-language": readRequestLocale(),
    });
    const token = readToken();
    if (token) headers.set("authorization", `Bearer ${token}`);

    try {
      return await fetch(`${API_URL}${path}`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify(jsonBody),
        signal,
      });
    } catch (error) {
      if (isAbortError(error)) throw error;
      throw new ApiError(0, null, currentErrors().network);
    }
  }

  let response = await send();
  if (response.status === 401 && (await refreshAccessToken())) {
    response = await send();
  }

  if (!response.ok) {
    const problem = await parseProblem(response);
    throw new ApiError(response.status, problem, problemToMessage(problem, response.status));
  }

  return response;
}
