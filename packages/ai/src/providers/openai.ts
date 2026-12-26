import { z } from "zod";
import type { ChatMessage, ChatProvider, EmbeddingProvider, RerankProvider } from "../types.js";

export interface OpenAIProviderConfig {
  /** مثلاً http://localhost:8000/v1 برای vLLM یا Ollama. */
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** سقف زمان کل یک فراخوانی چت (پیش‌فرض ۱۲۰ ثانیه)؛ قابل تنظیم برای تست. */
  timeoutMs?: number;
  /** سقف زمان هر دستهٔ embedding (پیش‌فرض ۳۰ ثانیه)؛ قابل تنظیم برای تست. */
  embedTimeoutMs?: number;
}

const CHAT_TIMEOUT_MS = 120_000;
const EMBED_TIMEOUT_MS = 30_000;

const chatChunkSchema = z.object({
  choices: z
    .array(
      z.object({
        delta: z.object({ content: z.string().optional() }).optional(),
      }),
    )
    .optional(),
  // با stream_options.include_usage تکه پایانی usage واقعی دارد و choices خالی است.
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
    })
    .nullish(),
});

const embeddingResponseSchema = z.object({
  data: z.array(
    z.object({
      embedding: z.array(z.number()),
      index: z.number().int().optional(),
    }),
  ),
});

/** پاسخ TEI برای /rerank: فهرست مرتب‌شدهٔ {index, score}؛ score با raw_scores=false سیگموید ۰ تا ۱ است. */
const rerankResponseSchema = z.array(
  z.object({
    index: z.number().int().nonnegative(),
    score: z.number().finite(),
  }),
);

const RERANK_TIMEOUT_MS = 15_000;

interface SseEvent {
  done: boolean;
  content?: string;
  usage?: { promptTokens: number; completionTokens: number };
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (trimmed.length === 0) {
    throw new Error("آدرس سرور هوش مصنوعی (AI_BASE_URL) تنظیم نشده است.");
  }
  return trimmed.replace(/\/+$/, "");
}

async function postJson(
  url: string,
  apiKey: string | undefined,
  body: unknown,
  opts?: { signal?: AbortSignal },
): Promise<DanaFetchResponse> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey !== undefined && apiKey.length > 0) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }
  try {
    return await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: opts?.signal,
    });
  } catch {
    // جزئیات خطای اتصال (میزبان/نشانه‌ها) به بیرون درز نمی‌کند؛ پیام عمومی کافی است.
    throw new Error("اتصال به سرور هوش مصنوعی ممکن نشد.");
  }
}

/** وجود فیلد error در پاسخ بالادست؛ متن آن هرگز خوانده/منتشر نمی‌شود. */
function hasErrorField(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const error: unknown = (value as Record<string, unknown>)["error"];
  return error !== undefined && error !== null;
}

function parseSseLine(line: string): SseEvent | undefined {
  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.startsWith(":") || !trimmed.startsWith("data:")) {
    return undefined;
  }
  const data = trimmed.slice("data:".length).trim();
  if (data === "[DONE]") return { done: true };

  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    throw new Error("جریان پاسخ هوش مصنوعی قابل خواندن نبود (JSON نامعتبر در SSE).");
  }

  if (hasErrorField(parsed)) {
    throw new Error("سرور هوش مصنوعی خطا داد.");
  }

  const parsedChunk = chatChunkSchema.safeParse(parsed);
  if (!parsedChunk.success) return { done: false };
  const usage = parsedChunk.data.usage;
  const content = parsedChunk.data.choices?.[0]?.delta?.content;
  const event: SseEvent = { done: false };
  if (content !== undefined) event.content = content;
  if (usage?.prompt_tokens !== undefined && usage.completion_tokens !== undefined) {
    event.usage = { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens };
  }
  return event;
}

/**
 * ارائه‌دهندهٔ چت سازگار با OpenAI (vLLM، Ollama و مشابه) بدون SDK.
 * پاسخ stream را به صورت SSE می‌خواند و فقط متن تکه‌ها را برمی‌گرداند.
 */
export class OpenAIChatProvider implements ChatProvider {
  private readonly config: OpenAIProviderConfig;

  constructor(config: OpenAIProviderConfig) {
    normalizeBaseUrl(config.baseUrl); // اعتبارسنجی زودهنگام
    this.config = config;
  }

  async *chat(
    messages: ChatMessage[],
    opts?: { temperature?: number; maxTokens?: number; onUsage?: (usage: { promptTokens: number; completionTokens: number }) => void },
  ) {
    const url = `${normalizeBaseUrl(this.config.baseUrl)}/chat/completions`;
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages,
      stream: true,
      // سند رسمی OpenAI: usage واقعی فقط با این گزینه و در تکه پایانی برمی‌گردد.
      stream_options: { include_usage: true },
    };
    if (opts?.temperature !== undefined) {
      body["temperature"] = opts.temperature;
    }
    if (opts?.maxTokens !== undefined) {
      body["max_tokens"] = opts.maxTokens;
    }

    // مهلت کلی از اتصال تا پایان جریان؛ ارائه‌دهندهٔ آویزان یا stream بی‌پایان
    // نباید سوکت و درخواست HTTP را نامحدود نگه دارد (OWASP LLM10).
    const signal = AbortSignal.timeout(this.config.timeoutMs ?? CHAT_TIMEOUT_MS);
    const response = await postJson(url, this.config.apiKey, body, { signal });
    if (!response.ok) {
      throw new Error(`درخواست چت به سرور هوش مصنوعی ناموفق بود (HTTP ${response.status}).`);
    }
    if (response.body === null) {
      throw new Error("سرور هوش مصنوعی بدنهٔ پاسخ را برنگرداند.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let finished = false;

    try {
      while (!finished) {
        const { done, value } = await reader.read().catch((error: unknown) => {
          if (error instanceof Error && error.name === "AbortError") {
            throw new Error("مهلت پاسخ سرور هوش مصنوعی تمام شد.");
          }
          throw error;
        });
        if (done) break;
        if (value === undefined) continue;
        buffer += decoder.decode(value, { stream: true });

        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex >= 0) {
          const line = buffer.slice(0, newlineIndex).replace(/\r$/, "");
          buffer = buffer.slice(newlineIndex + 1);
          const event = parseSseLine(line);
          if (event?.done === true) {
            finished = true;
            break;
          }
          if (event?.usage !== undefined) {
            opts?.onUsage?.(event.usage);
          }
          if (event?.content !== undefined) {
            yield event.content;
          }
          newlineIndex = buffer.indexOf("\n");
        }
      }

      // خط آخر بدون \n پایانی
      if (!finished) {
        const event = parseSseLine(buffer);
        if (event?.usage !== undefined) {
          opts?.onUsage?.(event.usage);
        }
        if (event?.content !== undefined) {
          yield event.content;
        }
      }
    } finally {
      // با قطع مصرف‌کننده (توقف/خطا) جریان بالادست هم بسته می‌شود تا تولید یتیم نماند.
      try {
        await (reader as { cancel?: () => Promise<unknown> }).cancel?.();
      } catch {
        // بستن جریان خطای قابل گزارش نیست.
      }
    }
  }
}

/** ارائه‌دهندهٔ embedding سازگار با OpenAI: POST /embeddings. */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  private readonly config: OpenAIProviderConfig;

  constructor(config: OpenAIProviderConfig) {
    normalizeBaseUrl(config.baseUrl); // اعتبارسنجی زودهنگام
    this.config = config;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const url = `${normalizeBaseUrl(this.config.baseUrl)}/embeddings`;
    // سرویس‌های بردار محلی (مثل TEI) سقف اندازه دسته دارند؛ ورودی‌های زیاد
    // در دسته‌های حداکثر ۳۲تایی فرستاده می‌شوند تا درخواست بزرگ رد نشود.
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += 32) {
      const batch = texts.slice(start, start + 32);
      const response = await postJson(
        url,
        this.config.apiKey,
        {
          model: this.config.model,
          input: batch,
        },
        { signal: AbortSignal.timeout(this.config.embedTimeoutMs ?? EMBED_TIMEOUT_MS) },
      );
      if (!response.ok) {
        throw new Error(`درخواست embedding به سرور هوش مصنوعی ناموفق بود (HTTP ${response.status}).`);
      }

      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new Error("پاسخ embedding سرور هوش مصنوعی JSON معتبر نبود.");
      }
      const parsed = embeddingResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error("ساختار پاسخ embedding سرور هوش مصنوعی معتبر نبود.");
      }
      const items = [...parsed.data.data].sort(
        (left, right) => (left.index ?? 0) - (right.index ?? 0),
      );
      if (items.length !== batch.length) {
        throw new Error("تعداد بردارهای بازگشتی با تعداد متن‌های ورودی هم‌خوانی ندارد.");
      }
      vectors.push(...items.map((item) => item.embedding));
    }
    return vectors;
  }
}

/**
 * ارائه‌دهندهٔ رتبه‌بندی دوباره با TEI (سرویس جدا روی همان تصویر embedding):
 * POST /rerank با بدنهٔ {query, texts, raw_scores:false} پاسخ مرتب‌شده می‌دهد؛
 * اینجا امتیازها به ترتیب ورودی برگردانده می‌شوند تا فراخواننده خودش بچیند.
 * مهلت ۱۵ ثانیه دارد تا سرویس آویزان، چت را نگه ندارد.
 */
export interface TeiRerankProviderConfig {
  baseUrl: string;
  apiKey?: string;
}

export class TeiRerankProvider implements RerankProvider {
  private readonly config: TeiRerankProviderConfig;

  constructor(config: TeiRerankProviderConfig) {
    normalizeBaseUrl(config.baseUrl); // اعتبارسنجی زودهنگام
    this.config = config;
  }

  async rerank(query: string, texts: string[]): Promise<number[]> {
    if (texts.length === 0) return [];
    const url = `${normalizeBaseUrl(this.config.baseUrl)}/rerank`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RERANK_TIMEOUT_MS);
    try {
      const response = await postJson(
        url,
        this.config.apiKey,
        { query, texts, raw_scores: false },
        { signal: controller.signal },
      );
      if (!response.ok) {
        throw new Error(`درخواست رتبه‌بندی دوباره ناموفق بود (HTTP ${response.status}).`);
      }

      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new Error("پاسخ رتبه‌بندی دوباره JSON معتبر نبود.");
      }
      const parsed = rerankResponseSchema.safeParse(raw);
      if (!parsed.success || parsed.data.length !== texts.length) {
        throw new Error("ساختار پاسخ رتبه‌بندی دوباره معتبر نبود.");
      }

      const scores = new Array<number>(texts.length).fill(Number.NaN);
      for (const item of parsed.data) {
        if (item.index >= texts.length || Number.isFinite(scores[item.index])) {
          throw new Error("ساختار پاسخ رتبه‌بندی دوباره معتبر نبود.");
        }
        scores[item.index] = item.score;
      }
      if (scores.some((score) => !Number.isFinite(score))) {
        throw new Error("ساختار پاسخ رتبه‌بندی دوباره معتبر نبود.");
      }
      return scores;
    } finally {
      clearTimeout(timer);
    }
  }
}
