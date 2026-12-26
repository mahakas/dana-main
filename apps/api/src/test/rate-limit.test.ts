import { describe, expect, it } from "vitest";
import { createMemoryAiRateLimiter } from "../lib/rate-limit.js";

describe("سقف نرخ مسیرهای AI", () => {
  it("پس از رسیدن به سقف در پنجره، درخواست بعدی را رد می‌کند و پس از پنجره آزاد می‌کند", async () => {
    let now = 1_000_000;
    const limiter = createMemoryAiRateLimiter(3, 60_000, () => now);
    for (let i = 0; i < 3; i += 1) {
      expect((await limiter.hit("1.2.3.4")).allowed).toBe(true);
    }
    const blocked = await limiter.hit("1.2.3.4");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    // IP دیگر مستقل است.
    expect((await limiter.hit("5.6.7.8")).allowed).toBe(true);
    now += 60_001;
    expect((await limiter.hit("1.2.3.4")).allowed).toBe(true);
  });
});
