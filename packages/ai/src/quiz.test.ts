import { describe, expect, it } from "vitest";
import { parseQuizJson } from "./quiz.js";

const validQuiz = {
  questions: [
    { prompt: "۲+۲ چند است؟", choices: ["۳", "۴", "۵"], correctIndex: 1, explanation: "۲+۲=۴" },
    { prompt: "پایتخت ایران؟", choices: ["تهران", "شیراز"], correctIndex: 0 },
  ],
};

describe("parseQuizJson", () => {
  it("JSON خالص را می‌پارس می‌کند", () => {
    const quiz = parseQuizJson(JSON.stringify(validQuiz));
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0]?.choices).toEqual(["۳", "۴", "۵"]);
    expect(quiz.questions[0]?.correctIndex).toBe(1);
    expect(quiz.questions[0]?.explanation).toBe("۲+۲=۴");
  });

  it("JSON داخل بلوک ```json را هم می‌پارس می‌کند", () => {
    const raw = "```json\n" + JSON.stringify(validQuiz) + "\n```";
    expect(parseQuizJson(raw).questions).toHaveLength(2);
  });

  it("متن اضافه اطراف JSON را نادیده می‌گیرد", () => {
    const raw = `حتماً! کوییز شما:\n${JSON.stringify(validQuiz)}\nموفق باشی.`;
    expect(parseQuizJson(raw).questions).toHaveLength(2);
  });

  it("برای JSON نامعتبر خطای فارسی می‌دهد", () => {
    expect(() => parseQuizJson("{not json")).toThrow("JSON معتبر نیست");
  });

  it("برای ساختار ناقص خطای فیلد فارسی می‌دهد", () => {
    expect(() => parseQuizJson(JSON.stringify({ questions: [{ prompt: "سؤال" }] }))).toThrow(
      "گزینه‌های سؤال لازم است",
    );
  });

  it("correctIndex خارج از گزینه‌ها را رد می‌کند", () => {
    const raw = JSON.stringify({
      questions: [{ prompt: "سؤال", choices: ["الف", "ب"], correctIndex: 5 }],
    });
    expect(() => parseQuizJson(raw)).toThrow("ایندکس پاسخ درست");
  });

  it("خروجی خالی را رد می‌کند", () => {
    expect(() => parseQuizJson("   ")).toThrow("خالی");
  });
});
