import { MockChatProvider, MockEmbeddingProvider, MockRerankProvider } from "./providers/mock.js";
import { OpenAIChatProvider, OpenAIEmbeddingProvider, TeiRerankProvider } from "./providers/openai.js";
import type { Providers } from "./types.js";

export * from "./types.js";
export * from "./prompts.js";
export * from "./guard.js";
export * from "./rag.js";
export * from "./quiz.js";
export * from "./examPrep.js";
export * from "./podcast.js";
export {
  MOCK_EMBEDDING_DIMENSIONS,
  MockChatProvider,
  MockEmbeddingProvider,
  MockRerankProvider,
  embedText,
} from "./providers/mock.js";
export { OpenAIChatProvider, OpenAIEmbeddingProvider, TeiRerankProvider } from "./providers/openai.js";
export type { OpenAIProviderConfig } from "./providers/openai.js";

/**
 * کارخانهٔ ارائه‌دهنده‌ها بر اساس env یا تنظیمات صریح.
 *
 * اولویت: مقدار آرگومان، بعد env، بعد پیش‌فرض.
 * - AI_PROVIDER: mock (پیش‌فرض) یا openai (سازگار با vLLM/Ollama)
 * - AI_BASE_URL, AI_API_KEY, AI_CHAT_MODEL, AI_EMBED_MODEL
 */
export function createProviders(
  config: {
    provider?: string;
    baseUrl?: string;
    apiKey?: string;
    chatModel?: string;
    embedModel?: string;
    /** نشانی جدا برای سرویس بردار (مثل TEI محلی)؛ نبودنش یعنی همان نشانی چت. */
    embedBaseUrl?: string;
    embedApiKey?: string;
    /** نشانی سرویس رتبه‌بندی دوبارهٔ TEI (مثلاً http://localhost:8082)؛ خالی یعنی بدون reranker. */
    rerankBaseUrl?: string;
    rerankApiKey?: string;
  } = {},
): Providers {
  const provider = (config.provider ?? process.env["AI_PROVIDER"] ?? "mock").trim().toLowerCase();
  const baseUrl = config.baseUrl ?? process.env["AI_BASE_URL"] ?? "http://localhost:8000/v1";
  const apiKey = config.apiKey ?? process.env["AI_API_KEY"] ?? "dummy";
  const chatModel = config.chatModel ?? process.env["AI_CHAT_MODEL"] ?? "chat-fast";
  const embedModel = config.embedModel ?? process.env["AI_EMBED_MODEL"] ?? "embedding";
  const embedBaseUrl = config.embedBaseUrl ?? process.env["EMBEDDING_BASE_URL"] ?? baseUrl;
  const embedApiKey = config.embedApiKey ?? process.env["EMBEDDING_API_KEY"] ?? apiKey;
  const rerankBaseUrl = (config.rerankBaseUrl ?? process.env["RERANK_BASE_URL"] ?? "").trim();
  const rerankApiKey = config.rerankApiKey ?? process.env["RERANK_API_KEY"] ?? undefined;

  if (provider === "mock") {
    return {
      chat: new MockChatProvider(),
      embeddings: new MockEmbeddingProvider(),
      reranker: new MockRerankProvider(),
    };
  }
  if (provider === "openai") {
    return {
      chat: new OpenAIChatProvider({ baseUrl, apiKey, model: chatModel }),
      embeddings: new OpenAIEmbeddingProvider({ baseUrl: embedBaseUrl, apiKey: embedApiKey, model: embedModel }),
      ...(rerankBaseUrl.length > 0
        ? { reranker: new TeiRerankProvider({ baseUrl: rerankBaseUrl, apiKey: rerankApiKey }) }
        : {}),
    };
  }
  throw new Error(
    `ارائه‌دهندهٔ هوش مصنوعی ناشناخته است: «${provider}». مقدارهای مجاز: mock یا openai.`,
  );
}
