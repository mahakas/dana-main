import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatPercent,
  formatTime,
  normalizeAlphanumericCode,
  normalizeBirthYear,
  uploadPercent,
} from "./format";

describe("uploadPercent", () => {
  it("از loaded/total درصد ۰ تا ۱۰۰ می‌سازد و گرد می‌کند", () => {
    expect(uploadPercent(0, 200 * 1024, true)).toBe(0);
    expect(uploadPercent(50 * 1024, 200 * 1024, true)).toBe(25);
    expect(uploadPercent(200 * 1024, 200 * 1024, true)).toBe(100);
    expect(uploadPercent(300 * 1024, 200 * 1024, true)).toBe(100);
    expect(uploadPercent(-1, 200 * 1024, true)).toBe(0);
  });

  it("وقتی اندازه کل معلوم نیست یا صفر است درصد نمی‌سازد", () => {
    expect(uploadPercent(1024, 0, true)).toBeNull();
    expect(uploadPercent(1024, 2048, false)).toBeNull();
  });
});

describe("نمایش مقدار آپلودشده", () => {
  it("حجم‌های کوچک را کیلوبایت و بزرگ‌ها را مگابایت نشان می‌دهد", () => {
    expect(formatBytes(512 * 1024, "fa")).toContain("کیلوبایت");
    expect(formatBytes(512 * 1024, "en")).toContain("KB");
    expect(formatBytes(2 * 1024 * 1024, "fa")).toContain("مگابایت");
    expect(formatBytes(2 * 1024 * 1024, "en")).toContain("MB");
  });

  it("درصد را فارسی/انگلیسی درست نشان می‌دهد", () => {
    expect(formatPercent(42, 0, "fa")).toContain("۴۲");
    expect(formatPercent(42, 0, "en")).toBe("42%");
  });

  it("رگرسیون: کد الفبایی کلاس حروف را حفظ می‌کند و رقم فارسی را لاتین می‌کند", () => {
    expect(normalizeAlphanumericCode("bsly3j")).toBe("BSLY3J");
    expect(normalizeAlphanumericCode("bsly۳j")).toBe("BSLY3J");
    expect(normalizeAlphanumericCode(" ab-c234 ")).toBe("ABC234");
  });

  it("ساعت پیام را با locale نشان می‌دهد و ورودی نامعتبر را با خط تیره برمی‌گرداند", () => {
    const iso = "2026-12-17T08:30:00.000Z";
    expect(formatTime(iso, "en")).toMatch(/\d{1,2}:\d{2}/);
    expect(formatTime(iso, "fa")).toMatch(/[۰-۹]/);
    expect(formatTime(null, "fa")).toBe("—");
    expect(formatTime("not-a-date", "en")).toBe("—");
  });

  it("سال تولد شمسی با ارقام فارسی را به میلادی تبدیل می‌کند", () => {
    expect(normalizeBirthYear("۱۳۹۲")).toBe(2013);
    expect(normalizeBirthYear("1392")).toBe(2013);
    expect(normalizeBirthYear("2013")).toBe(2013);
    expect(normalizeBirthYear("")).toBeNull();
    expect(normalizeBirthYear("abc")).toBeNull();
  });
});
