import { expect, test } from "@playwright/test";
import { clearOtpCodes } from "./helpers";

/** سناریوی ۱: ورود با موبایل و OTP توسعه، سپس هدایت به داشبورد. */
test("OTP login reaches dashboard", async ({ page }) => {
  clearOtpCodes();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  const phone = page.locator('input[autocomplete="tel"]').first();
  await phone.waitFor();
  await phone.fill("09990009999");
  const responsePromise = page.waitForResponse(
    (r) => r.url().includes("/auth/otp/request") && r.request().method() === "POST",
  );
  await page.locator('button[type="submit"]').first().click();
  const response = await responsePromise;
  const data = (await response.json()) as { devCode?: string };
  const code = data.devCode ?? "123456";
  const otp = page.locator('input[autocomplete="one-time-code"]').first();
  await otp.waitFor();
  await otp.click();
  await otp.pressSequentially(code, { delay: 60 });
  await page.waitForURL("**/a", { timeout: 30_000 });
  await expect(page.locator("h1, h2").first()).toBeVisible();
});

test("a new tab reuses the signed-in session without asking for a code", async ({ context, page }) => {
  clearOtpCodes();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  const phone = page.locator('input[autocomplete="tel"]').first();
  await phone.waitFor();
  await phone.fill("09990009998");
  const responsePromise = page.waitForResponse(
    (r) => r.url().includes("/auth/otp/request") && r.request().method() === "POST",
  );
  await page.locator('button[type="submit"]').first().click();
  const data = (await (await responsePromise).json()) as { devCode?: string };
  const otp = page.locator('input[autocomplete="one-time-code"]').first();
  await otp.waitFor();
  await otp.click();
  await otp.pressSequentially(data.devCode ?? "123456", { delay: 40 });
  await page.waitForURL("**/a", { timeout: 30_000 });

  // تب دوم همان مرورگر: ورود باید از روی کوکی refresh خودکار باشد.
  const second = await context.newPage();
  await second.goto("/login?next=/a/chat", { waitUntil: "domcontentloaded" });
  await second.waitForURL("**/a/chat", { timeout: 30_000 });
  await expect(second.locator('input[autocomplete="tel"]')).toHaveCount(0);
  await expect(second.getByRole("heading").first()).toBeVisible();

  // رفرش همان تب هم نشست را از دست نمی‌دهد.
  await second.reload({ waitUntil: "domcontentloaded" });
  await second.waitForURL("**/a/chat", { timeout: 30_000 });
  await expect(second.locator('input[autocomplete="tel"]')).toHaveCount(0);
  await second.close();
});

test("public pages render", async ({ page }) => {
  for (const path of ["/", "/install", "/offline"]) {
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    expect(response?.status(), path).toBeLessThan(400);
    await expect(page.locator("h1").first()).toBeVisible();
  }
});
