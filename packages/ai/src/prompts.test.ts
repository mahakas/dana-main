import { describe, expect, it } from "vitest";
import {
  SYSTEM_TUTOR_SOCRATIC,
  SYSTEM_TUTOR_STEP,
  buildQuizMessages,
  buildTutorMessages,
} from "./prompts.js";

describe("buildTutorMessages", () => {
  it("حالت پیش‌فرض step است و سؤال آخرین پیام است", () => {
    const messages = buildTutorMessages({ question: "۲+۲ چند است؟" });
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toBe(SYSTEM_TUTOR_STEP);
    expect(messages[1]).toEqual({ role: "user", content: "۲+۲ چند است؟" });
  });

  it("حالت سقراطی پرامپت متفاوت می‌گذارد", () => {
    const messages = buildTutorMessages({ question: "چطور حل کنم؟", mode: "socratic" });
    expect(messages[0]?.content).toBe(SYSTEM_TUTOR_SOCRATIC);
  });

  it("تاریخچه را حفظ می‌کند ولی system قدیمی را دور می‌ریزد", () => {
    const messages = buildTutorMessages({
      question: "ادامه بده",
      history: [
        { role: "system", content: "پرامپت قدیمی" },
        { role: "user", content: "سؤال قبلی" },
        { role: "assistant", content: "جواب قبلی" },
      ],
    });
    expect(messages.map((message) => message.role)).toEqual([
      "system",
      "user",
      "assistant",
      "user",
    ]);
    expect(messages.some((message) => message.content === "پرامپت قدیمی")).toBe(false);
  });

  it("مواد درسی را شماره‌دار داخل بلوک user_material می‌گذارد", () => {
    const messages = buildTutorMessages({
      question: "سؤال",
      materials: ["جزوهٔ اول", "  ", "جزوهٔ دوم"],
    });
    const system = messages[0]?.content ?? "";
    expect(system).toContain("<user_material>");
    expect(system).toContain("[۱] جزوهٔ اول");
    expect(system).toContain("[۲] جزوهٔ دوم");
  });
});

describe("buildQuizMessages", () => {
  it("پرامپت JSON کوییز و مواد را می‌فرستد", () => {
    const messages = buildQuizMessages({ materials: ["متن جزوه"], count: 3 });
    expect(messages).toHaveLength(2);
    expect(messages[0]?.content).toContain('"questions"');
    expect(messages[1]?.content).toContain("تعداد سؤال: ۳");
    expect(messages[1]?.content).toContain("متن جزوه");
  });
});
