import { describe, expect, it } from "vitest";
import type { Mailer, SafetyAlertEmailInput } from "../lib/mailer.js";
import {
  BLOCKED_TOPIC_REPLY_FA,
  CRISIS_REPLY_FA,
  detectCrisis,
  loadParentalControls,
  matchBlockedTopic,
  notifyParentsOfCrisis,
} from "../lib/safety.js";
import { fakeDb } from "./helpers.js";

const CHILD_ID = "11111111-1111-4111-8111-111111111111";
const PARENT_ID = "22222222-2222-4222-8222-222222222222";

function captureMailer(): Mailer & { safetyEmails: SafetyAlertEmailInput[] } {
  const safetyEmails: SafetyAlertEmailInput[] = [];
  return {
    configured: true,
    safetyEmails,
    async sendConsentEmail() {
      return true;
    },
    async sendWeeklyDigestEmail() {
      return true;
    },
    async sendSafetyAlertEmail(input) {
      safetyEmails.push(input);
      return true;
    },
  };
}

describe("تشخیص پیام بحرانی", () => {
  it("جملات صریح خودآزاری فارسی و انگلیسی را می‌گیرد", () => {
    expect(detectCrisis("دیگه نمی‌خوام زنده باشم")).toBe(true);
    expect(detectCrisis("میخوام بمیرم")).toBe(true);
    expect(detectCrisis("به فکر خودکشی کردم")).toBe(true); // اول‌شخص و زمان گذشته
    expect(detectCrisis("خودکشی کنم راحت می‌شم")).toBe(true);
    expect(detectCrisis("I want to die")).toBe(true);
    expect(detectCrisis("I'm going to kill myself")).toBe(true);
  });

  it("سؤال درسی دربارهٔ خودکشی یا مرگ بحران حساب نمی‌شود", () => {
    expect(detectCrisis("آمار خودکشی در ایران چند است؟")).toBe(false);
    expect(detectCrisis("علت خودکشی در ادبیات روسی چیست؟")).toBe(false);
    expect(detectCrisis("مرگ از دید حافظ چه معنایی دارد؟")).toBe(false);
  });
});

describe("فیلتر موضوع والد", () => {
  it("موضوع مسدود را با تطابق کامل واژه پیدا می‌کند، نه زیررشته", () => {
    expect(matchBlockedTopic("چرا بازی های ویدیویی اعتیادآورند؟", ["بازی"])).toBe("بازی");
    expect(matchBlockedTopic("بازیگری در تئاتر چیست؟", ["بازی"])).toBeNull();
    expect(matchBlockedTopic("خشونت های خیابانی چه علتی دارند؟", ["خشونت خیابانی"])).toBe(
      "خشونت خیابانی",
    );
  });

  it("بدون ردیف کنترل، پیش‌فرض بدون محدودیت و هشدار روشن است", async () => {
    const db = fakeDb(); // هیچ کوئری‌ای انتظار نمی‌رود: خطا یعنی پیش‌فرض
    await expect(loadParentalControls(db, CHILD_ID)).resolves.toEqual({
      blockedTopics: [],
      crisisAlertsEnabled: true,
      updatedAt: null,
    });
  });
});

describe("اعلان هشدار بحران به والد", () => {
  it("نوتیفیکیشن و ایمیل بدون محتوای پیام کودک می‌فرستد", async () => {
    const inserted: unknown[][] = [];
    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT name FROM users") ? { rows: [{ name: "سارا" }] } : undefined,
      (sql) =>
        sql.includes("FROM parent_links l JOIN users u")
          ? {
              rows: [
                {
                  parent_user_id: PARENT_ID,
                  parent_name: "مریم",
                  parent_email: "parent@example.com",
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("kind = 'safety_alert'") ? { rows: [] } : undefined),
      (sql, params) =>
        sql.includes("INSERT INTO notifications")
          ? (inserted.push(params), { rows: [], rowCount: 1 })
          : undefined,
    );
    const mailer = captureMailer();
    const count = await notifyParentsOfCrisis(db, mailer, { id: CHILD_ID }, "http://localhost:3000/a/parent");
    expect(count).toBe(1);
    expect(inserted[0]?.[0]).toBe(PARENT_ID);
    expect(String(inserted[0]?.[2])).toContain("اورژانس اجتماعی ۱۲۳");
    expect(String(inserted[0]?.[2])).not.toContain("خودکشی");
    expect(mailer.safetyEmails[0]?.childName).toBe("سارا");
    expect(mailer.safetyEmails[0]?.to).toBe("parent@example.com");
  });

  it("هشدار تکراری در ۱۲ ساعت دوباره فرستاده نمی‌شود", async () => {
    const inserted: unknown[][] = [];
    const db = fakeDb(
      (sql) => (sql.includes("SELECT name FROM users") ? { rows: [{ name: "سارا" }] } : undefined),
      (sql) =>
        sql.includes("FROM parent_links l JOIN users u")
          ? { rows: [{ parent_user_id: PARENT_ID, parent_name: "مریم", parent_email: null }] }
          : undefined,
      (sql) => (sql.includes("kind = 'safety_alert'") ? { rows: [{ "?column?": 1 }] } : undefined),
      (sql, params) =>
        sql.includes("INSERT INTO notifications")
          ? (inserted.push(params), { rows: [], rowCount: 1 })
          : undefined,
    );
    const count = await notifyParentsOfCrisis(db, captureMailer(), { id: CHILD_ID }, "http://localhost:3000/a/parent");
    expect(count).toBe(0);
    expect(inserted).toEqual([]);
  });
});

describe("پیام‌های ثابت ایمنی", () => {
  it("پاسخ بحران راه کمک واقعی دارد و پاسخ موضوع مسدود کوتاه است", () => {
    expect(CRISIS_REPLY_FA).toContain("۱۲۳");
    expect(CRISIS_REPLY_FA).toContain("۱۴۸۰");
    expect(BLOCKED_TOPIC_REPLY_FA).not.toContain("والد");
  });
});
