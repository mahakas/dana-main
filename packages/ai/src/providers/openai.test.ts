import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIChatProvider, OpenAIEmbeddingProvider, TeiRerankProvider } from "./openai.js";

function asciiBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function sseResponse(payload: string, options: { ok?: boolean; status?: number; splitAt?: number } = {}) {
  const bytes = asciiBytes(payload);
  const splitAt = options.splitAt ?? bytes.byteLength;
  const parts = [bytes.subarray(0, splitAt), bytes.subarray(splitAt)];
  let index = 0;
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    body: {
      getReader() {
        return {
          async read() {
            const value = parts[index];
            index += 1;
            return value === undefined ? { done: true } : { done: false, value };
          },
        };
      },
    },
    text: async () => payload,
    json: async () => JSON.parse(payload),
  };
}

describe("ارائه‌دهنده چت سازگار با OpenAI", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("تکه‌های SSE را می‌خواند، سقف توکن و usage واقعی را می‌فرستد/می‌گیرد", async () => {
    const payload = [
      'data: {"choices":[{"delta":{"content":"hel"}}]}',
      'data: {"choices":[{"delta":{"content":"lo"}}]}',
      'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":2,"total_tokens":12}}',
      "data: [DONE]",
      "",
    ].join("\n");
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      async (_url: unknown, init?: { body?: string }) => {
        capturedBody = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
        return sseResponse(payload, { splitAt: 17 });
      },
    );
    const provider = new OpenAIChatProvider({ baseUrl: "http://ai.test/v1/", apiKey: "dummy", model: "m1" });
    const usages: Array<{ promptTokens: number; completionTokens: number }> = [];
    const chunks: string[] = [];
    for await (const chunk of provider.chat([{ role: "user", content: "hi" }], {
      temperature: 0.4,
      maxTokens: 321,
      onUsage: (usage) => usages.push(usage),
    })) {
      chunks.push(chunk);
    }
    expect(chunks.join("")).toBe("hello");
    expect(usages).toEqual([{ promptTokens: 10, completionTokens: 2 }]);
    expect(capturedBody?.["max_tokens"]).toBe(321);
    expect(capturedBody?.["stream_options"]).toEqual({ include_usage: true });
    expect(capturedBody?.["temperature"]).toBe(0.4);
  });

  it("خطای HTTP بالادست را به خطای عمومی فارسی تبدیل می‌کند و جزئیات نمی‌دهد", async () => {
    vi.stubGlobal("fetch", async () => sseResponse("upstream secret detail", { ok: false, status: 500 }));
    const provider = new OpenAIChatProvider({ baseUrl: "http://ai.test/v1", model: "m1" });
    const consume = async () => {
      for await (const chunk of provider.chat([{ role: "user", content: "hi" }])) {
        void chunk;
      }
    };
    await expect(consume()).rejects.toThrow("ناموفق بود (HTTP 500)");
  });

  it("JSON نامعتبر در خط SSE را رد می‌کند", async () => {
    vi.stubGlobal("fetch", async () => sseResponse("data: {not-json}\n\ndata: [DONE]\n"));
    const provider = new OpenAIChatProvider({ baseUrl: "http://ai.test/v1", model: "m1" });
    const consume = async () => {
      for await (const chunk of provider.chat([{ role: "user", content: "hi" }])) {
        void chunk;
      }
    };
    await expect(consume()).rejects.toThrow("قابل خواندن نبود");
  });
});

describe("مهلت زمانی ارائه‌دهندهٔ مدل", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("رگرسیون: فراخوانی چت آویزان با مهلت قطع می‌شود و جزئیات بالادست نشت نمی‌کند", async () => {
    vi.stubGlobal(
      "fetch",
      (_url: unknown, init?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("upstream timeout secret"), { name: "AbortError" }));
          });
        }),
    );
    const provider = new OpenAIChatProvider({
      baseUrl: "http://ai.test/v1",
      model: "m1",
      timeoutMs: 15,
    });
    const consume = async () => {
      for await (const chunk of provider.chat([{ role: "user", content: "سلام" }])) {
        void chunk;
      }
    };
    let message = "";
    try {
      await consume();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("اتصال به سرور هوش مصنوعی ممکن نشد.");
    expect(message).not.toContain("upstream timeout secret");
  });

  it("رگرسیون: جریان SSE بی‌پایان پس از مهلت قطع می‌شود", async () => {
    vi.stubGlobal("fetch", async (_url: unknown, init?: { signal?: AbortSignal }) => ({
      ok: true,
      status: 200,
      body: {
        getReader() {
          return {
            read() {
              return new Promise((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => {
                  reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
                });
              });
            },
            cancel: async () => undefined,
          };
        },
      },
    }));
    const provider = new OpenAIChatProvider({
      baseUrl: "http://ai.test/v1",
      model: "m1",
      timeoutMs: 15,
    });
    const consume = async () => {
      for await (const chunk of provider.chat([{ role: "user", content: "سلام" }])) {
        void chunk;
      }
    };
    await expect(consume()).rejects.toThrow("مهلت پاسخ سرور هوش مصنوعی تمام شد.");
  });

  it("رگرسیون: embedding آویزان با مهلت قطع می‌شود", async () => {
    vi.stubGlobal(
      "fetch",
      (_url: unknown, init?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        }),
    );
    const provider = new OpenAIEmbeddingProvider({
      baseUrl: "http://ai.test/v1",
      model: "embed",
      embedTimeoutMs: 15,
    });
    await expect(provider.embed(["متن"])).rejects.toThrow("اتصال به سرور هوش مصنوعی ممکن نشد.");
  });
});

describe("ارائه‌دهنده رتبه‌بندی دوباره TEI", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("پاسخ مرتب TEI را به امتیاز هم‌ردیف ورودی برمی‌گرداند و raw_scores=false می‌فرستد", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      async (url: unknown, init?: { body?: string }) => {
        capturedUrl = String(url);
        capturedBody = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
        return sseResponse(JSON.stringify([{ index: 1, score: 0.9 }, { index: 0, score: 0.1 }]));
      },
    );
    const provider = new TeiRerankProvider({ baseUrl: "http://rerank.test/" });
    const scores = await provider.rerank("کسر چیست؟", ["متن اول", "متن دوم"]);

    expect(scores).toEqual([0.1, 0.9]);
    expect(capturedUrl).toBe("http://rerank.test/rerank");
    expect(capturedBody).toEqual({
      query: "کسر چیست؟",
      texts: ["متن اول", "متن دوم"],
      raw_scores: false,
    });
  });

  it("طول ناهمخوان پاسخ را رد می‌کند", async () => {
    vi.stubGlobal(
      "fetch",
      async () => sseResponse(JSON.stringify([{ index: 0, score: 0.5 }])),
    );
    const provider = new TeiRerankProvider({ baseUrl: "http://rerank.test" });
    await expect(provider.rerank("سؤال", ["الف", "ب"])).rejects.toThrow("معتبر نبود");
  });
});
