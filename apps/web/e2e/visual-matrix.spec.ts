import { expect, test } from "@playwright/test";
import { applyAuth, freshAuthState } from "./helpers";

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];

test.describe("QA visual matrix", () => {
  test.beforeEach(async ({ context, page, request }) => {
    const state = await freshAuthState(request);
    await applyAuth(context, page, state);
  });

  test("landing responsive matrix captures screenshots", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await expect(page.locator("h1").first()).toBeVisible();
      await page.screenshot({ path: `test-results/qa/landing-${viewport.width}.png` });
    }
  });

  test("app dashboard responsive matrix captures screenshots", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto("/a", { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await expect(page.locator("body")).toBeVisible();
      await page.screenshot({ path: `test-results/qa/dashboard-${viewport.width}.png` });
    }
  });

  test("light/dark and fa/en matrix at 390px", async ({ browser, request }) => {
    for (const locale of ["fa", "en"] as const) {
      for (const theme of ["dark", "light"] as const) {
        const state = await freshAuthState(request);
        const ctx = await browser.newContext({
          viewport: { width: 390, height: 844 },
          storageState: state,
          colorScheme: theme,
          locale: locale === "en" ? "en-US" : "fa-IR",
        });
        if (theme === "light") {
          await ctx.addInitScript(() => {
            try {
              localStorage.setItem("dana.theme", "light");
            } catch {}
          });
        }
        if (locale === "en") {
          await ctx.addCookies([
            { name: "dana.locale", value: "en", domain: "localhost", path: "/" },
          ]);
        }
        const page = await ctx.newPage();
        await page.goto("/a", { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
        const attrs = await page.evaluate(() => ({
          dir: document.documentElement.dir,
          lang: document.documentElement.lang,
          theme: document.documentElement.dataset.theme || "dark",
        }));
        expect(attrs.dir).toBe(locale === "en" ? "ltr" : "rtl");
        expect(attrs.lang).toBe(locale);
        expect(attrs.theme).toBe(theme);
        await page.screenshot({
          path: `test-results/qa/dashboard-390-${theme}-${locale}.png`,
        });
        await ctx.close();
      }
    }
  });

  test("reduced motion keeps key content visible", async ({ browser, request }) => {
    const state = await freshAuthState(request);
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
      storageState: state,
    });
    const page = await ctx.newPage();
    for (const route of ["/", "/a", "/a/flashcards", "/a/podcasts"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      await expect(page.locator("h1, h2").first(), route).toBeVisible();
      await page.screenshot({
        path: `test-results/qa/reduced-${route.replaceAll("/", "_") || "_"}.png`,
      });
    }
    await ctx.close();
  });
});
