import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../types.js";
import { MockChatProvider, MockEmbeddingProvider, embedText } from "./mock.js";

async function collect(stream: AsyncIterable<string>): Promise<string[]> {
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

const messages: ChatMessage[] = [{ role: "user", content: "معادله ۲x+۳=۷ را حل کن" }];

describe("MockChatProvider", () => {
  it("پاسخ فارسی را در چند تکه stream می‌کند", async () => {
    const chunks = await collect(new MockChatProvider().chat(messages));
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeGreaterThan(0);
    expect(chunks.join("")).toContain("معادله ۲x+۳=۷");
  });

  it("دترمینیستیک است: دو اجرا خروجی یکسان می‌دهد", async () => {
    const first = await collect(new MockChatProvider().chat(messages));
    const second = await collect(new MockChatProvider().chat(messages));
    expect(first).toEqual(second);
  });
});

describe("MockEmbeddingProvider", () => {
  it("برای متن یکسان بردار یکسان و برای متن متفاوت بردار متفاوت می‌دهد", async () => {
    const provider = new MockEmbeddingProvider();
    const [sameA, sameB, different] = await provider.embed(["ریاضی دوم", "ریاضی دوم", "فیزیک دهم"]);
    expect(sameA).toEqual(sameB);
    expect(sameA).not.toEqual(different);
  });

  it("بردار خروجی واحد (نرمال‌شده) است", () => {
    const vector = embedText("معلم هوشمند فارسی");
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 6);
  });
});
