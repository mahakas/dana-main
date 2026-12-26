import { describe, expect, it } from "vitest";
import { classifySection } from "./chat-sections";

describe("classifySection", () => {
  it("تیترهای واقعی فارسی مدل را دسته‌بندی می‌کند", () => {
    expect(classifySection("جواب نهایی")).toBe("answer");
    expect(classifySection("پاسخ نهایی")).toBe("answer");
    expect(classifySection("نکته یا تمرین مشابه")).toBe("tip");
    expect(classifySection("نکته مهم")).toBe("tip");
    expect(classifySection("مثال")).toBe("example");
    expect(classifySection("مثال دوم")).toBe("example");
    expect(classifySection("حل گام‌به‌گام")).toBe("steps");
    expect(classifySection("مراحل حل")).toBe("steps");
    expect(classifySection("مسئله")).toBe("problem");
    expect(classifySection("صورت سؤال")).toBe("problem");
  });

  it("تیترهای انگلیسی را هم می‌شناسد", () => {
    expect(classifySection("Final answer")).toBe("answer");
    expect(classifySection("Tip")).toBe("tip");
    expect(classifySection("Example 2")).toBe("example");
    expect(classifySection("Step-by-step solution")).toBe("steps");
    expect(classifySection("Problem")).toBe("problem");
  });

  it("تیتر عمومی یا خالی را generic برمی‌گرداند", () => {
    expect(classifySection("توضیح مفهوم")).toBe("generic");
    expect(classifySection("")).toBe("generic");
    expect(classifySection("**")).toBe("generic");
  });
});
