import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { applyAuth, clearOtpCodes, DEFAULT_PHONE, type StorageState } from "./helpers";

const API_URL = process.env.E2E_API_URL ?? "http://localhost:3001/v1";
const APP_ORIGIN = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const TEST_PREFIX = "e2e-chat-";

interface ChatSession {
  state: StorageState;
  token: string;
}

/**
 * ورود تازه برای تست‌های چت: برخلاف freshAuthState، بعد از چرخش refresh توکن،
 * هم وضعیت مرورگر و هم accessToken در اختیار تست است تا گفتگوهای آزمایشی را پاک کند.
 */
async function freshChatSession(request: APIRequestContext): Promise<ChatSession> {
  clearOtpCodes();
  const otp = await request.post(`${API_URL}/auth/otp/request`, { data: { phone: DEFAULT_PHONE } });
  if (!otp.ok()) throw new Error(`OTP request failed: ${otp.status()}`);
  const payload = (await otp.json()) as { devCode?: string };
  const verify = await request.post(`${API_URL}/auth/otp/verify`, {
    data: { phone: DEFAULT_PHONE, code: payload.devCode ?? "123456" },
  });
  if (!verify.ok()) throw new Error(`OTP verify failed: ${verify.status()}`);
  const verified = (await verify.json()) as { user?: unknown };
  const refresh = await request.post(`${API_URL}/auth/refresh`);
  if (!refresh.ok()) throw new Error(`Refresh failed: ${refresh.status()}`);
  const { accessToken } = (await refresh.json()) as { accessToken: string };
  const raw = await request.storageState();
  return {
    token: accessToken,
    state: {
      cookies: raw.cookies,
      origins: [
        {
          origin: APP_ORIGIN,
          localStorage: verified.user
            ? [{ name: "dana.user", value: JSON.stringify(verified.user) }]
            : [],
        },
      ],
    },
  };
}

async function deleteTestThreads(
  request: APIRequestContext,
  token: string,
  createdIds: string[] = [],
): Promise<void> {
  const auth = { Authorization: `Bearer ${token}` };
  for (const id of createdIds) {
    await request.delete(`${API_URL}/chat/threads/${id}`, { headers: auth });
  }
  const list = await request.get(`${API_URL}/chat/threads?limit=50`, { headers: auth });
  if (!list.ok()) return;
  const items = ((await list.json()) as { items?: Array<{ id: string; title: string | null }> }).items ?? [];
  for (const thread of items) {
    if ((thread.title ?? "").startsWith(TEST_PREFIX)) {
      await request.delete(`${API_URL}/chat/threads/${thread.id}`, { headers: auth });
    }
  }
}

async function createNewThread(page: Page, createdIds: string[]): Promise<void> {
  await page.getByRole("button", { name: "گفتگوی جدید", exact: true }).click();
  await expect(page.getByRole("heading", { name: "سلام! من دانا هستم." })).toBeVisible();
  const active = page.locator("aside [data-thread-id][aria-current='true']");
  await expect(active).toHaveCount(1);
  const id = await active.getAttribute("data-thread-id");
  if (id) createdIds.push(id);
}

async function waitForChatReady(page: Page): Promise<void> {
  await page.goto("/a/chat", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await expect(page.getByRole("heading", { level: 1, name: "دانا · معلم هوشمند" })).toBeVisible();
  await expect(page.locator("aside").getByRole("heading", { name: /گفتگوها/ })).toBeVisible();
}

function rowForTitle(page: Page, title: string) {
  return page.locator("aside li.relative").filter({ hasText: title }).first();
}

test.describe("chat redesign scenarios", () => {
  let session: ChatSession;
  let pageErrors: string[];
  let createdThreadIds: string[];

  test.beforeEach(async ({ context, page, request }) => {
    session = await freshChatSession(request);
    createdThreadIds = [];
    await deleteTestThreads(request, session.token);
    await applyAuth(context, page, session.state);
    pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") pageErrors.push(message.text());
    });
  });

  test.afterEach(async ({ request }) => {
    await deleteTestThreads(request, session.token, createdThreadIds);
    expect(pageErrors).toEqual([]);
  });

  test("chat shell renders header, threads panel and composer", async ({ page }) => {
    await waitForChatReady(page);
    await expect(page.getByRole("log")).toBeVisible();
    await expect(page.getByRole("button", { name: "گفتگوی جدید", exact: true })).toBeVisible();
    await expect(page.locator('button[aria-label="پیوست عکس یا PDF"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "صفحه‌کلید فرمول" })).toBeVisible();
    await expect(page.getByRole("button", { name: "گام‌به‌گام" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "سؤالت را بنویس…" })).toBeVisible();
  });

  test("welcome, math keyboard, mode toggle and streamed structured answer", async ({ page, request }) => {
    await waitForChatReady(page);
    await createNewThread(page, createdThreadIds);

    const textbox = page.getByRole("textbox", { name: "سؤالت را بنویس…" });
    await page.getByRole("button", { name: "صفحه‌کلید فرمول" }).click();
    await expect(page.getByRole("tablist", { name: "صفحه‌کلید فرمول" })).toBeVisible();
    await page.getByRole("tab", { name: "کسر و توان" }).click();
    await page.getByRole("button", { name: "کسر", exact: true }).click();
    await expect(textbox).toHaveValue("$\\frac{}{}$");
    await page.getByRole("button", { name: "صفحه‌کلید فرمول" }).click();
    await expect(page.getByRole("tablist", { name: "صفحه‌کلید فرمول" })).toBeHidden();

    await textbox.fill("مشتق تابع $f(x)=x^2$ را توضیح بده");
    await page.getByRole("button", { name: "سقراطی", exact: true }).click();
    await expect(page.getByRole("button", { name: "سقراطی", exact: true })).toHaveAttribute("aria-pressed", "true");

    const sentPayloads: Array<{ content?: string; mode?: string }> = [];
    const streamedAnswer = [
      "### مسئله",
      "مشتق تابع $f(x)=x^2$ را حساب می‌کنیم.",
      "",
      "### حل گام‌به‌گام",
      "1. توان را پایین می‌آوریم.",
      "2. یکی از توان کم می‌کنیم.",
      "",
      "### جواب نهایی",
      "**$f'(x)=2x$**",
      "",
      "### نکته",
      "قاعدهٔ توان برای همهٔ چندجمله‌ای‌ها کار می‌کند.",
    ].join("\n");

    await page.route("**/chat/threads/*/messages", async (route) => {
      const method = route.request().method();
      const origin = route.request().headers()["origin"] ?? APP_ORIGIN;
      const cors = {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "authorization, content-type, accept, accept-language",
      };
      if (method === "OPTIONS") {
        await route.fulfill({ status: 204, headers: cors, body: "" });
        return;
      }
      sentPayloads.push((route.request().postDataJSON() ?? {}) as { content?: string; mode?: string });
      const chunks = [streamedAnswer.slice(0, 90), streamedAnswer.slice(90, 220), streamedAnswer.slice(220)];
      const body = [
        ...chunks.map((chunk) => `event: token\ndata: ${JSON.stringify({ token: chunk })}\n\n`),
        `event: usage\ndata: ${JSON.stringify({ used: 1, limit: 20 })}\n\n`,
        `event: done\ndata: ${JSON.stringify({
          messageId: "stub-assistant",
          sources: [{ index: 1, materialId: "mat-1", title: "ریاضی دهم - فصل مشتق", page: 42 }],
        })}\n\n`,
      ].join("");
      await route.fulfill({
        status: 200,
        headers: {
          ...cors,
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-store",
        },
        body,
      });
    });

    await page.getByRole("button", { name: "ارسال", exact: true }).click();

    const article = page.getByRole("article", { name: "دانا · معلم هوشمند" });
    await expect(article).toBeVisible();
    const userBubble = page.locator('[data-role="user"]');
    await expect(userBubble).toContainText("مشتق تابع");
    await expect(userBubble).toContainText("را توضیح بده");
    await expect(userBubble.locator(".katex").first()).toBeVisible();
    await expect(article.getByRole("heading", { name: "مسئله" })).toBeVisible();
    await expect(article.getByRole("heading", { name: "حل گام‌به‌گام" })).toBeVisible();
    await expect(article.getByRole("heading", { name: "جواب نهایی" })).toBeVisible();
    await expect(article.getByRole("heading", { name: "نکته" })).toBeVisible();
    await expect(article.locator(".katex").first()).toBeVisible();
    await expect(article.getByRole("region", { name: "منابع این پاسخ" })).toContainText("ریاضی دهم - فصل مشتق");
    await expect(article.getByRole("region", { name: "منابع این پاسخ" })).toContainText("صفحه");
    await expect(article.getByRole("button", { name: "کپی", exact: true })).toBeVisible();
    await expect(article.getByRole("button", { name: "بیشتر توضیح بده" })).toBeVisible();
    await expect(article.getByRole("button", { name: "یک مثال مشابه بده" })).toBeVisible();

    expect(sentPayloads.at(-1)).toMatchObject({
      content: "مشتق تابع $f(x)=x^2$ را توضیح بده",
      mode: "socratic",
    });

    const log = page.getByRole("log");
    await log.evaluate((element) => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event("scroll"));
    });
    const jumpButton = page.getByRole("button", { name: "آخرین پیام" });
    await expect(jumpButton).toBeVisible();
    await jumpButton.click();
    await expect(jumpButton).toBeHidden();
    await expect
      .poll(async () => log.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight))
      .toBeLessThan(120);
    expect(pageErrors).toEqual([]);
  });

  test("thread can be renamed, pinned, searched and deleted", async ({ page }) => {
    await waitForChatReady(page);
    const title = `${TEST_PREFIX}${Date.now()}`;
    await createNewThread(page, createdThreadIds);

    let row = page.locator("aside li.relative").filter({ has: page.locator("[data-thread-id][aria-current='true']") }).first();

    await row.getByRole("button", { name: "گزینه‌های گفتگو" }).click();
    await row.getByRole("menuitem", { name: "تغییر نام گفتگو" }).click();
    const renameInput = row.getByRole("textbox", { name: "تغییر نام گفتگو" });
    await renameInput.fill(title);
    await row.getByRole("button", { name: "ذخیره", exact: true }).click();
    await expect(page.locator("aside").getByText(title)).toBeVisible();

    row = rowForTitle(page, title);
    await row.getByRole("button", { name: "گزینه‌های گفتگو" }).click();
    await row.getByRole("menuitem", { name: "پین‌کردن گفتگو" }).click();
    await expect(page.locator("aside").getByText("پین‌شده‌ها")).toBeVisible();
    await expect(rowForTitle(page, title)).toBeVisible();

    const search = page.getByRole("textbox", { name: "جستجو در گفتگوها…" });
    await search.fill(`${TEST_PREFIX}${Date.now()}`.slice(0, 12));
    await expect(page.locator("aside").getByText("نتیجهٔ جستجو")).toBeVisible();
    await expect(page.locator("aside [data-thread-id]")).toHaveCount(1);
    await expect(page.locator("aside [data-thread-id]")).toContainText(title);

    await page.locator("aside").getByRole("button", { name: "پاک کردن جستجو" }).first().click();
    await expect(search).toHaveValue("");
    await expect(rowForTitle(page, title)).toBeVisible();

    await rowForTitle(page, title).getByRole("button", { name: "گزینه‌های گفتگو" }).click();
    await rowForTitle(page, title).getByRole("menuitem", { name: "حذف گفتگو" }).click();
    await expect(rowForTitle(page, title).getByText("این گفتگو حذف شود؟")).toBeVisible();
    await rowForTitle(page, title).getByRole("button", { name: "حذف", exact: true }).click();
    await expect(page.locator("aside").getByText(title)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test("mobile threads drawer opens with focus and closes on Escape", async ({ browser, request }) => {
    const mobileSession = await freshChatSession(request);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      storageState: mobileSession.state,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    try {
      await page.goto("/a/chat", { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      await expect(page.getByRole("button", { name: "نمایش گفتگوها" })).toBeVisible();
      await page.getByRole("button", { name: "نمایش گفتگوها" }).click();
      const dialog = page.getByRole("dialog", { name: "گفتگوها" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("heading", { name: /گفتگوها/ })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "بستن" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await deleteTestThreads(request, mobileSession.token);
    }
  });
});
