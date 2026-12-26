import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchEnabledLocales } from "./locale-server";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchEnabledLocales", () => {
  it("رگرسیون: با خطای شبکه فقط فارسی (پیش‌فرض امن) برمی‌گردد", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await expect(fetchEnabledLocales()).resolves.toEqual(["fa"]);
  });

  it("رگرسیون: با پاسخ غیرموفق API فقط فارسی برمی‌گردد", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("error", { status: 503 })));
    await expect(fetchEnabledLocales()).resolves.toEqual(["fa"]);
  });

  it("زبان‌های فعال API را فیلتر می‌کند و اگر فارسی نبود آن را اول اضافه می‌کند", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ locales: ["en", "fa", "de"] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(fetchEnabledLocales()).resolves.toEqual(["en", "fa"]);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ locales: ["en"] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(fetchEnabledLocales()).resolves.toEqual(["fa", "en"]);
  });
});
