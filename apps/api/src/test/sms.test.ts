import { describe, expect, it } from "vitest";
import { loadEnv } from "../env.js";
import { createSmsSender } from "../lib/sms.js";

describe("ارسال پیامک OTP", () => {
  it("console در توسعه ارسال واقعی نیست و بی‌صدا موفق می‌شود", async () => {
    const sender = createSmsSender(loadEnv({ NODE_ENV: "test" }));
    expect(sender.isReal).toBe(false);
    await expect(sender.send("09120000000", "کد")).resolves.toBeUndefined();
  });

  it("kavenegar پارامترها را به API می‌فرستد و کلید در متن خطا نمی‌آید", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body ?? "") });
      return new Response(JSON.stringify({ return: { status: 200 } }), { status: 200 });
    }) as typeof fetch;
    const sender = createSmsSender(
      loadEnv({
        NODE_ENV: "test",
        SMS_PROVIDER: "kavenegar",
        KAVENEGAR_API_KEY: "secret-key",
        KAVENEGAR_SENDER: "10004346",
      }),
      fakeFetch,
    );
    expect(sender.isReal).toBe(true);
    await sender.send("09120000000", "کد ورود شما به دانا: 123456");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("/secret-key/sms/send.json");
    const params = new URLSearchParams(calls[0]?.body);
    expect(params.get("receptor")).toBe("09120000000");
    expect(params.get("sender")).toBe("10004346");
    expect(params.get("message")).toContain("123456");
  });

  it("خطای شبکه بدون افشای کلید گزارش می‌شود", async () => {
    const failingFetch = (async () => {
      throw new Error("connect ECONNREFUSED api.kavenegar.com/v1/secret-key");
    }) as typeof fetch;
    const sender = createSmsSender(
      loadEnv({ NODE_ENV: "test", SMS_PROVIDER: "kavenegar", KAVENEGAR_API_KEY: "secret-key" }),
      failingFetch,
    );
    await expect(sender.send("09120000000", "کد")).rejects.toThrow("ارتباط با سرویس پیامک");
    await expect(sender.send("09120000000", "کد")).rejects.not.toThrow("secret-key");
  });
});
