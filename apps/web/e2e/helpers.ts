import { execSync } from "node:child_process";
import path from "node:path";
import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";

export const API_URL = process.env.E2E_API_URL ?? "http://localhost:3001/v1";
export const APP_ORIGIN = process.env.E2E_BASE_URL ?? "http://localhost:3000";
export const DEFAULT_PHONE = process.env.E2E_PHONE ?? "09990009999";
/** ریشهٔ مخزن از محل همین فایل (apps/web/e2e → سه پله بالاتر). */
const REPO_ROOT = process.env.E2E_REPO_ROOT ?? path.resolve(__dirname, "../../..");

export interface StorageState {
  cookies: Awaited<ReturnType<APIRequestContext["storageState"]>>["cookies"];
  origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
}

/**
 * پاک‌کردن کدهای OTP محلی پیش از هر ورود تستی تا سقف نرخ ۳ کد در ۱۰ دقیقه
 * اجرای چند تست پشت‌سرهم را مسدود نکند. فقط برای پایگاه دادهٔ توسعه/تست است.
 */
export function clearOtpCodes(): void {
  const db = process.env.DATABASE_URL ?? "postgres://dana:dana@localhost:5432/dana";
  try {
    execSync(`psql "${db}" -c "DELETE FROM otp_codes;"`, { stdio: "ignore" });
    return;
  } catch {
    // psql روی هاست نصب نیست؛ از همان کانتینر دیتابیس استفاده می‌شود.
  }
  try {
    execSync(
      `docker compose exec -T postgres psql -U dana -d dana -c "DELETE FROM otp_codes;"`,
      { stdio: "ignore", cwd: REPO_ROOT },
    );
  } catch {
    // اگر هیچ‌کدام در دسترس نبود، تست‌ها تا سقف نرخ معمول ادامه می‌دهند.
  }
}

/**
 * ورود تازه از طریق API توسعه. چون refresh token چرخشی است، هر تست/context
 * باید نشست مخصوص خودش را بگیرد؛ فایل وضعیت مشترک بین تست‌ها معتبر نمی‌ماند.
 */
export async function freshAuthState(
  request: APIRequestContext,
  phone: string = DEFAULT_PHONE,
): Promise<StorageState> {
  clearOtpCodes();
  const otp = await request.post(`${API_URL}/auth/otp/request`, { data: { phone } });
  if (!otp.ok()) throw new Error(`OTP request failed: ${otp.status()}`);
  const payload = (await otp.json()) as { devCode?: string };
  const code = payload.devCode ?? process.env.E2E_DEV_CODE ?? "123456";
  const verify = await request.post(`${API_URL}/auth/otp/verify`, { data: { phone, code } });
  if (!verify.ok()) throw new Error(`OTP verify failed: ${verify.status()}`);
  const verified = (await verify.json()) as { user?: unknown };
  const raw = await request.storageState();
  return {
    cookies: raw.cookies,
    origins: [
      {
        origin: APP_ORIGIN,
        localStorage: verified.user
          ? [{ name: "dana.user", value: JSON.stringify(verified.user) }]
          : [],
      },
    ],
  };
}

/** اعمال نشست تازه روی context/page موجود (fixtureهای پیش‌فرض Playwright). */
export async function applyAuth(
  context: BrowserContext,
  page: Page,
  state: StorageState,
): Promise<void> {
  await context.addCookies(state.cookies);
  const user = state.origins[0]?.localStorage[0]?.value;
  if (user) {
    await page.addInitScript((value: string) => {
      try {
        localStorage.setItem("dana.user", value);
      } catch {
        // انتقال سرویس‌ورکر یا دسترسی محدود؛ تست ادامه می‌دهد.
      }
    }, user);
  }
}
