import { describe, expect, it } from "vitest";
import { MockChatProvider, MockEmbeddingProvider, createProviders } from "./index.js";

describe("createProviders", () => {
  it("برای provider=mock آداپتورهای آزمایشی می‌دهد", () => {
    const providers = createProviders({ provider: "mock" });
    expect(providers.chat).toBeInstanceOf(MockChatProvider);
    expect(providers.embeddings).toBeInstanceOf(MockEmbeddingProvider);
  });

  it("برای provider=openai آداپتور می‌سازد بدون هیچ تماس شبکه‌ای", () => {
    const providers = createProviders({ provider: "openai", baseUrl: "http://example.invalid/v1" });
    expect(providers.chat).toBeDefined();
    expect(providers.embeddings).toBeDefined();
  });

  it("provider ناشناخته را با خطای فارسی رد می‌کند", () => {
    expect(() => createProviders({ provider: "unknown" })).toThrow("ناشناخته");
  });
});
