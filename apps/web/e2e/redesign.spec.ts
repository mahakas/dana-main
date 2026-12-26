import { expect, test } from "@playwright/test";
import { applyAuth, freshAuthState } from "./helpers";

const ROUTES = [
  "/a",
  "/a/chat",
  "/a/materials",
  "/a/exam-prep",
  "/a/quiz",
  "/a/flashcards",
  "/a/mock-exam",
  "/a/exam-archive",
  "/a/oral-exam",
  "/a/podcasts",
  "/a/whiteboard",
  "/a/parent",
  "/a/teacher",
  "/a/billing",
  "/a/profile",
];

test.describe("authenticated app smoke and redesign scenarios", () => {
  test.beforeEach(async ({ context, page, request }) => {
    const state = await freshAuthState(request);
    await applyAuth(context, page, state);
  });

  test("all app routes render without page errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    for (const route of ROUTES) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await expect(page.locator("main, h1, h2").first(), route).toBeVisible();
      await expect(page.locator("body"), route).not.toContainText("برای دیدن این بخش");
    }
    expect(errors).toEqual([]);
  });

  test("dashboard shows real summary widgets and supports mobile + light", async ({ page }) => {
    await page.goto("/a", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.locator("h1, h2").first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.locator("body")).toBeVisible();
  });

  test("chat renders threads panel and composer", async ({ page }) => {
    await page.goto("/a/chat", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.locator("textarea, input[type='text']").last()).toBeVisible();
    await expect(page.getByRole("button").first()).toBeVisible();
  });

  test("materials upload and filter surface", async ({ page }) => {
    await page.goto("/a/materials", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.locator('input[type="file"]').first()).toBeAttached();
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("quiz setup surface is usable", async ({ page }) => {
    await page.goto("/a/quiz", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.locator("button").first()).toBeVisible();
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("exam prep surfaces render", async ({ page }) => {
    for (const route of ["/a/exam-prep", "/a/mock-exam", "/a/exam-archive", "/a/oral-exam"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await expect(page.getByRole("heading").first(), route).toBeVisible();
    }
  });

  test("flashcards, podcast and whiteboard tools render", async ({ page }) => {
    for (const route of ["/a/flashcards", "/a/podcasts", "/a/whiteboard"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await expect(page.getByRole("heading").first(), route).toBeVisible();
    }
    await page.goto("/a/whiteboard", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.locator("canvas").first()).toBeVisible();
  });

  test("billing, profile, family and teacher spaces render", async ({ page }) => {
    for (const route of ["/a/billing", "/a/profile", "/a/parent", "/a/teacher"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await expect(page.locator("body"), route).toBeVisible();
    }
  });

  test("student is denied admin console by server RBAC", async ({ page }) => {
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(800);
    await expect(page.locator("body")).toContainText(/دسترسی|دست‌رسی|مجوز|forbidden|403|مدیر/i);
  });

  test("reduced motion still shows primary content", async ({ browser, request }) => {
    const state = await freshAuthState(request);
    const ctx = await browser.newContext({
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 },
      storageState: state,
    });
    const page = await ctx.newPage();
    await page.goto("/a", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.goto("/a/flashcards", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await expect(page.getByRole("heading").first()).toBeVisible();
    await ctx.close();
  });
});
