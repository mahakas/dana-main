import { beforeEach, describe, expect, it } from "vitest";
import {
  aiCacheKey,
  aiResponseCacheSize,
  clearAiResponseCache,
  getCachedResponse,
  setCachedResponse,
} from "../lib/aiCache.js";

describe("کش پاسخ مدل", () => {
  beforeEach(() => {
    clearAiResponseCache();
  });

  it("مقدار ذخیره‌شده تا پایان TTL برمی‌گردد و بعد پاک می‌شود", () => {
    const key = aiCacheKey({ prompt: "سلام", user: "u1" });
    setCachedResponse(key, { answer: 42 }, 60, 1_000);
    expect(getCachedResponse(key, 30_000)).toEqual({ answer: 42 });
    expect(getCachedResponse(key, 61_001)).toBeNull();
    expect(aiResponseCacheSize()).toBe(0);
  });

  it("TTL صفر چیزی ذخیره نمی‌کند", () => {
    setCachedResponse("k", "v", 0);
    expect(getCachedResponse("k")).toBeNull();
  });

  it("کلید برای ورودی یکسان یکسان و برای ورودی متفاوت متفاوت است", () => {
    expect(aiCacheKey({ a: 1, b: "x" })).toBe(aiCacheKey({ a: 1, b: "x" }));
    expect(aiCacheKey({ a: 1, b: "x" })).not.toBe(aiCacheKey({ a: 1, b: "y" }));
  });

  it("با پر شدن سقف، قدیمی‌ترین ورودی حذف می‌شود", () => {
    for (let index = 0; index < 501; index += 1) {
      setCachedResponse(`key-${index}`, index, 60);
    }
    expect(aiResponseCacheSize()).toBe(500);
    expect(getCachedResponse("key-0")).toBeNull();
    expect(getCachedResponse("key-500")).toBe(500);
  });
});
