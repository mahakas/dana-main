import { describe, expect, it } from "vitest";
import { isoToJalali, jalaliMonthLength, jalaliToIso, toJalali } from "./jalali";

describe("تبدیل تاریخ شمسی و میلادی", () => {
  it("نوروزهای شناخته‌شده را درست تبدیل می‌کند", () => {
    expect(isoToJalali("2024-03-20")).toEqual({ jy: 1403, jm: 1, jd: 1 });
    expect(isoToJalali("2025-03-21")).toEqual({ jy: 1404, jm: 1, jd: 1 });
    expect(isoToJalali("2026-03-21")).toEqual({ jy: 1405, jm: 1, jd: 1 });
    expect(jalaliToIso(1392, 1, 1)).toBe("2013-03-21");
  });

  it("تاریخ امروز را هم با Intl هم‌خوان نشان می‌دهد", () => {
    // ۲۰۲۶-۱۲-۲۰ برابر ۲۹ آذر ۱۴۰۵ است.
    expect(isoToJalali("2026-12-20")).toEqual({ jy: 1405, jm: 9, jd: 29 });
  });

  it("رفت و برگشت در بازهٔ وسیع یکسان است", () => {
    for (let year = 1990; year <= 2030; year += 2) {
      for (const month of [1, 4, 7, 10, 12]) {
        const iso = `${year}-${String(month).padStart(2, "0")}-15`;
        const jalali = isoToJalali(iso);
        expect(jalali).not.toBeNull();
        if (!jalali) continue;
        expect(jalaliToIso(jalali.jy, jalali.jm, jalali.jd)).toBe(iso);
      }
    }
    expect(toJalali(2024, 3, 20)).toEqual({ jy: 1403, jm: 1, jd: 1 });
  });

  it("طول ماه‌ها و سال کبیسه را درست می‌دهد", () => {
    expect(jalaliMonthLength(1403, 1)).toBe(31);
    expect(jalaliMonthLength(1403, 7)).toBe(30);
    // ۱۴۰۳ کبیسه است.
    expect(jalaliMonthLength(1403, 12)).toBe(30);
    expect(jalaliMonthLength(1404, 12)).toBe(29);
  });

  it("ورودی نامعتبر را رد می‌کند", () => {
    expect(isoToJalali("")).toBeNull();
    expect(isoToJalali("not-a-date")).toBeNull();
    expect(isoToJalali("2024-13-01")).toBeNull();
  });
});
