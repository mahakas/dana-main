import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_URL, APP_ORIGIN, DEFAULT_PHONE, freshAuthState, applyAuth, clearOtpCodes } from "./helpers";

/**
 * E2E مرورگر شبیه‌ساز کنکور (DANA-KONKUR-18).
 *
 * چرخهٔ کامل بدون Mock:
 *  ۱. ادمین با API یک Blueprint واقعی از آزمون رسمی موجود می‌سازد و منتشر می‌کند.
 *  ۲. پنل ادمین در مرورگر: ردیف منتشرشده، آمار تجمیعی.
 *  ۳. دانش‌آموز: فهرست، شروع، پاسخ، ذخیرهٔ خودکار، تحویل، کارنامه.
 *  ۴. مسیر منفی: Blueprint پیش‌نویس در فهرست دانش‌آموز نیست.
 *
 * همهٔ ردیف‌های ساخته‌شده پیشوند `konkur-e2e-` دارند و در `afterAll` پاک می‌شوند.
 */

const PREFIX = "konkur-e2e-";
const ADMIN_PHONE = process.env.E2E_ADMIN_PHONE ?? "09999000000";
const OFFICIAL_EXAM_ID = process.env.E2E_KONKUR_EXAM_ID ?? "77777777-7777-4777-8777-000000000001";
const SUBJECT_SLUG = process.env.E2E_KONKUR_SUBJECT ?? "math";
const REASON = "تست پذیرش سرتاسری کنکور";

const created: { blueprintIds: string[] } = { blueprintIds: [] };

function sql(statement: string): void {
  // در CI، `psql` و DATABASE_URL هست؛ روی هاست توسعه فقط کانتینر دیتابیس در دسترس است.
  const db = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (db) {
    try {
      execSync(`psql ${JSON.stringify(db)} -v ON_ERROR_STOP=1 -c ${JSON.stringify(statement)}`, {
        stdio: "ignore",
      });
      return;
    } catch {
      // اگر psql نبود یا اتصال برقرار نشد، مسیر کانتینر امتحان می‌شود.
    }
  }
  const root = process.env.E2E_REPO_ROOT ?? "/data/workspace/dana";
  execSync(
    `docker compose exec -T postgres psql -U dana -d dana -v ON_ERROR_STOP=1 -c ${JSON.stringify(statement)}`,
    { stdio: "ignore", cwd: root },
  );
}

let cachedAdminToken: string | null = null;
let cachedStudentToken: string | null = null;

async function getToken(request: APIRequestContext, phone: string): Promise<string> {
  clearOtpCodes();
  const otp = await request.post(`${API_URL}/auth/otp/request`, { data: { phone } });
  if (!otp.ok()) throw new Error(`OTP request failed for ${phone}: ${otp.status()}`);
  const payload = (await otp.json()) as { devCode?: string };
  const verify = await request.post(`${API_URL}/auth/otp/verify`, {
    data: { phone, code: payload.devCode ?? "123456" },
  });
  if (!verify.ok()) throw new Error(`OTP verify failed for ${phone}: ${verify.status()}`);
  const body = (await verify.json()) as { accessToken?: string };
  if (!body.accessToken) throw new Error(`no accessToken for ${phone}`);
  return body.accessToken;
}

async function adminToken(request: APIRequestContext): Promise<string> {
  if (!cachedAdminToken) cachedAdminToken = await getToken(request, ADMIN_PHONE);
  return cachedAdminToken;
}

async function studentToken(request: APIRequestContext): Promise<string> {
  if (!cachedStudentToken) cachedStudentToken = await getToken(request, DEFAULT_PHONE);
  return cachedStudentToken;
}

function adminHeaders(token: string) {
  return {
    authorization: `Bearer ${token}`,
    "x-admin-reason": encodeURIComponent(REASON),
  };
}

async function createBlueprint(
  request: APIRequestContext,
  slug: string,
  title: string,
  totalQuestions = 2,
): Promise<{ id: string; slug: string }> {
  const token = await adminToken(request);
  const res = await request.post(`${API_URL}/admin/konkur/blueprints`, {
    headers: adminHeaders(token),
    data: {
      slug,
      titleFa: title,
      titleEn: `E2E ${title}`,
      examGroup: "riazi",
      durationMin: 20,
      totalQuestions,
      sections: [
        { key: "general", titleFa: "عمومی", questionCount: totalQuestions, minutes: 20 },
      ],
      items: [
        {
          subjectId: SUBJECT_SLUG,
          officialExamId: OFFICIAL_EXAM_ID,
          questionCount: totalQuestions,
          difficulty: "mixed",
          position: 0,
        },
      ],
    },
  });
  if (res.status() !== 201) {
    throw new Error(`create blueprint failed: ${res.status()} ${await res.text()}`);
  }
  const body = (await res.json()) as { blueprint: { id: string; slug: string } };
  created.blueprintIds.push(body.blueprint.id);
  return body.blueprint;
}

async function publishBlueprint(request: APIRequestContext, id: string): Promise<void> {
  const token = await adminToken(request);
  const res = await request.post(`${API_URL}/admin/konkur/blueprints/${id}/publish`, {
    headers: adminHeaders(token),
  });
  if (res.status() !== 200) {
    throw new Error(`publish failed: ${res.status()} ${await res.text()}`);
  }
}

test.describe("konkur end-to-end", () => {
  test.afterAll(() => {
    if (created.blueprintIds.length === 0) return;
    const ids = created.blueprintIds.map((id) => `'${id}'`).join(",");
    try { sql(`DELETE FROM konkur_answer_sheet_items WHERE attempt_id IN (SELECT id FROM konkur_attempts WHERE blueprint_id IN (${ids}))`); } catch { /* optional */ }
    try { sql(`DELETE FROM konkur_attempts WHERE blueprint_id IN (${ids})`); } catch { /* optional */ }
    try { sql(`DELETE FROM konkur_blueprint_items WHERE blueprint_id IN (${ids})`); } catch { /* optional */ }
    try { sql(`DELETE FROM konkur_blueprints WHERE id IN (${ids})`); } catch { /* optional */ }
    try { sql(`DELETE FROM audit_logs WHERE entity_id IN (${ids})`); } catch { /* optional */ }
  });

  test("پنل ادمین: ساخت، انتشار و مشاهدهٔ ردیف در جدول", async ({ context, page, request }) => {
    const slug = `${PREFIX}${randomUUID().slice(0, 8)}`;
    const blueprint = await createBlueprint(request, slug, "آزمون E2E ادمین");
    await publishBlueprint(request, blueprint.id);

    // ورود ادمین از طریق مرورگر
    const adminState = await freshAuthState(request, ADMIN_PHONE);
    await applyAuth(context, page, adminState);

    await page.goto("/admin?tab=konkur", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});

    // ردیف این Blueprint در جدول دیده می‌شود
    const row = page.locator("tbody tr").filter({ hasText: slug }).first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row).toContainText("منتشرشده");

    // آمار تجمیعی بارگذاری شده
    await expect(page.locator("#konkur-totals")).toBeVisible();

    await page.screenshot({ path: "test-results/konkur-admin-panel.png", fullPage: true });
  });

  test("دانش‌آموز: فهرست، شروع، پاسخ، ذخیره، تحویل و کارنامه", async ({ context, page, request }) => {
    const slug = `${PREFIX}${randomUUID().slice(0, 8)}`;
    const blueprint = await createBlueprint(request, slug, "آزمون E2E دانش‌آموز");
    await publishBlueprint(request, blueprint.id);

    const studentState = await freshAuthState(request, DEFAULT_PHONE);
    await applyAuth(context, page, studentState);

    await page.goto("/a/konkur", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});

    // کارت آزمون تازه در فهرست
    const card = page.locator("li").filter({ hasText: "آزمون E2E دانش‌آموز" }).first();
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card.getByRole("button", { name: "شروع آزمون" }).click();

    // اتاق آزمون
    await expect(page.locator("[aria-label='اتاق آزمون کنکور']")).toBeVisible({ timeout: 15_000 });

    // پاسخ سؤال اول
    await page.locator("fieldset input[type='radio']").first().check();
    await expect(page.getByText("ذخیره شد")).toBeVisible({ timeout: 10_000 });

    // سؤال دوم
    await page.getByRole("button", { name: "سؤال بعد" }).click();
    await page.locator("fieldset input[type='radio']").nth(1).check();
    await expect(page.getByText("ذخیره شد")).toBeVisible({ timeout: 10_000 });

    await page.screenshot({ path: "test-results/konkur-student-playing.png", fullPage: true });

    // تحویل با تأیید دیالوگ
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "تحویل آزمون" }).click();

    // کارنامه
    await expect(page.locator("[aria-label='کارنامهٔ آزمون']")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("نمره", { exact: true })).toBeVisible();

    await page.screenshot({ path: "test-results/konkur-student-result.png", fullPage: true });

    // بازگشت به فهرست
    await page.getByRole("button", { name: "برگشت به فهرست آزمون‌ها" }).first().click();
    await expect(page.getByText("آزمون‌های آماده")).toBeVisible({ timeout: 10_000 });
  });

  test("منفی: Blueprint پیش‌نویس در فهرست دانش‌آموز نیست و شروعش ۴۰۴ می‌دهد", async ({ context, page, request }) => {
    const slug = `${PREFIX}${randomUUID().slice(0, 8)}`;
    const blueprint = await createBlueprint(request, slug, "آزمون E2E پیش‌نویس");
    // منتشر نمی‌کنیم؛ پیش‌نویس می‌ماند.

    const studentState = await freshAuthState(request, DEFAULT_PHONE);
    await applyAuth(context, page, studentState);

    // تلاش برای شروع آزمون پیش‌نویس از مسیر API
    const token = await studentToken(request);
    const res = await request.post(`${API_URL}/konkur/attempts`, {
      headers: { authorization: `Bearer ${token}` },
      data: { blueprintId: blueprint.id },
    });
    expect([404, 409]).toContain(res.status());

    // در فهرست UI هم دیده نمی‌شود
    await page.goto("/a/konkur", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    await expect(page.getByText("آزمون E2E پیش‌نویس")).toHaveCount(0);
  });
});