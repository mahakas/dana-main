import pg from "pg";
import { problem } from "./problem.js";

/**
 * کلاینت مدیریت دروازهٔ LiteLLM برای پنل ادمین.
 *
 * چرا از سمت سرور؟ کلید اصلی دروازه راز است و هرگز نباید به مرورگر برود.
 * پنل وب فقط با API خودمان حرف می‌زند و این لایه درخواست را با کلید اصلی
 * به LiteLLM می‌فرستد.
 */
export interface LiteLlmClient {
  get<T>(path: string, options?: { timeoutMs?: number }): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
}

export class LiteLlmError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** بدنهٔ پاسخ بالادست، برای پاسخ‌هایی مثل 503 سلامت که خودشان اطلاعات مفید دارند. */
    readonly payload?: unknown,
  ) {
    super(message);
    this.name = "LiteLlmError";
  }
}

export interface LiteLlmConfig {
  baseUrl: string;
  masterKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** متن خطای بالادست را کوتاه و بی‌خطر می‌کند (هیچ کلیدی نباید در پاسخ یا لاگ بماند). */
function safeDetail(value: unknown): string {
  const raw =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && "message" in value
        ? String((value as { message?: unknown }).message ?? "")
        : "";
  return raw
    .replace(/sk-[A-Za-z0-9_-]+/g, "sk-…")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

function upstreamDetail(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const record = data as Record<string, unknown>;
  const error = record.error;
  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string") return safeDetail(message);
  }
  if (typeof error === "string") return safeDetail(error);
  const detail = record.detail;
  if (typeof detail === "string") return safeDetail(detail);
  if (detail && typeof detail === "object") {
    const nested = (detail as Record<string, unknown>).error;
    if (typeof nested === "string") return safeDetail(nested);
    if (nested && typeof nested === "object") {
      const message = (nested as Record<string, unknown>).message;
      if (typeof message === "string") return safeDetail(message);
    }
  }
  return "";
}

export function createLiteLlm(config: LiteLlmConfig): LiteLlmClient {
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;

  async function request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    timeoutMs?: number,
  ): Promise<T> {
    if (config.masterKey.trim().length === 0) {
      throw new LiteLlmError(401, "LITELLM_MASTER_KEY تنظیم نشده است.");
    }
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${config.masterKey}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs ?? config.timeoutMs ?? 15_000),
      });
    } catch {
      throw new LiteLlmError(0, "دروازهٔ AI در دسترس نیست.");
    }
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) throw new LiteLlmError(response.status, upstreamDetail(data), data);
    return data as T;
  }

  return {
    get: (path, options) => request("GET", path, undefined, options?.timeoutMs),
    post: (path, body) => request("POST", path, body),
  };
}

/** خطای دروازه را به پاسخ Problem امن برای ادمین تبدیل می‌کند. */
export function gatewayProblem(error: unknown): never {
  if (error instanceof LiteLlmError) {
    if (error.status === 0) {
      throw problem({
        status: 502,
        title: "دروازهٔ AI در دسترس نیست",
        detail: "LiteLLM بالا نیست یا نشانی LITELLM_BASE_URL اشتباه است.",
      });
    }
    if (error.status === 401 || error.status === 403) {
      throw problem({
        status: 502,
        title: "دسترسی دروازه نامعتبر است",
        detail: "کلید مدیریت دروازه معتبر نیست؛ LITELLM_MASTER_KEY را بررسی کنید.",
      });
    }
    if (error.status === 404) {
      throw problem({ status: 404, title: "یافت نشد", detail: "مدل یا کلید در دروازه پیدا نشد." });
    }
    if (error.status === 429) {
      throw problem({
        status: 429,
        title: "سقف درخواست",
        detail: "سقف درخواست دروازه پر شده است؛ کمی بعد دوباره تلاش کنید.",
      });
    }
    if (error.status === 400 || error.status === 422) {
      throw problem({
        status: 422,
        title: "درخواست نامعتبر",
        detail: error.message.length > 0 ? error.message : "دروازه این درخواست را نپذیرفت.",
      });
    }
    throw problem({
      status: 502,
      title: "خطای دروازهٔ AI",
      detail: "درخواست به LiteLLM ناموفق بود؛ لاگ دروازه را ببینید.",
    });
  }
  throw error;
}

export interface AiUsageRow {
  /** روز مصرف به وقت سرور (YYYY-MM-DD) برای نمودار روزانه. */
  day: string;
  panel: string;
  model: string;
  /** شناسهٔ کاربری که LiteLLM برای درخواست دیده؛ خالی یعنی تعیین نشده. */
  user: string;
  requests: number;
  tokensIn: number;
  tokensOut: number;
  tokens: number;
}

export interface AiUsageReader {
  usage(days: number): Promise<AiUsageRow[]>;
  close?(): Promise<void>;
}

/**
 * مصرف را از جدول‌های خود LiteLLM می‌خواند (نه از API عمومی که متن پیام‌ها
 * را هم برمی‌گرداند). جمع‌ها در دیتابیس انجام می‌شود تا فقط چند ردیف عبور کند.
 */
export function createAiUsage(databaseUrl: string): AiUsageReader {
  if (databaseUrl.trim().length === 0) {
    return {
      usage: async () => {
        throw problem({
          status: 503,
          title: "گزارش مصرف تنظیم نشده",
          detail: "برای گزارش مصرف، LITELLM_DATABASE_URL را در env بگذارید.",
        });
      },
    };
  }
  let pool: pg.Pool | null = null;
  const getPool = (): pg.Pool => {
    pool ??= new pg.Pool({ connectionString: databaseUrl, max: 2 });
    return pool;
  };
  return {
    async usage(days) {
      const result = await getPool().query(
        `SELECT
           to_char(date_trunc('day', s."startTime"), 'YYYY-MM-DD') AS day,
           CASE WHEN s.api_key = 'litellm_proxy_master_key' THEN 'master'
                ELSE COALESCE(NULLIF(v.key_alias, ''), 'key-' || left(s.api_key, 8)) END AS panel,
           COALESCE(NULLIF(s.model_group, ''), split_part(s.model, '/', 2)) AS model,
           COALESCE(NULLIF(s."user", ''), '') AS user_ref,
           count(*)::bigint AS requests,
           COALESCE(sum(s.prompt_tokens), 0)::bigint AS tokens_in,
           COALESCE(sum(s.completion_tokens), 0)::bigint AS tokens_out,
           COALESCE(sum(s.total_tokens), 0)::bigint AS tokens
         FROM "LiteLLM_SpendLogs" s
         LEFT JOIN "LiteLLM_VerificationToken" v ON v.token = s.api_key
         WHERE s."startTime" >= now() - make_interval(days => $1::int)
         GROUP BY 1, 2, 3, 4
         ORDER BY 1 DESC, tokens DESC`,
        [days],
      );
      return result.rows.map((row: Record<string, unknown>) => ({
        day: String(row.day ?? ""),
        panel: String(row.panel ?? ""),
        model: String(row.model ?? ""),
        user: String(row.user_ref ?? ""),
        requests: Number(row.requests ?? 0),
        tokensIn: Number(row.tokens_in ?? 0),
        tokensOut: Number(row.tokens_out ?? 0),
        tokens: Number(row.tokens ?? 0),
      }));
    },
    async close() {
      await pool?.end();
    },
  };
}
