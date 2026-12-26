import { describe, expect, it } from "vitest";
import {
  parseEssayGradeJson,
  parseExamPlanJson,
  parseFlashcardsJson,
  parseOralGradeJson,
  parseOralQuestionJson,
} from "./examPrep.js";
import { parseQuizJson } from "./quiz.js";

const TOPICS_8 = Array.from({ length: 8 }, (_, index) => ({
  title: `موضوع ${index + 1}`,
  summary: "خلاصه",
  weight: 3,
  estMinutes: 30,
}));

describe("parseExamPlanJson", () => {
  it("برنامه ۸ موضوعی معتبر را می‌خواند و تکرارها را ادغام می‌کند", () => {
    const raw = JSON.stringify({ topics: [...TOPICS_8, TOPICS_8[0]] });
    const parsed = parseExamPlanJson(raw);
    expect(parsed.topics).toHaveLength(8);
    expect(parsed.topics[0]?.title).toBe("موضوع 1");
    expect(parsed.topics[0]?.weight).toBe(3);
  });

  it("کمتر از ۸ موضوع را رد می‌کند تا تلاش اصلاحی اجرا شود", () => {
    expect(() => parseExamPlanJson(JSON.stringify({ topics: TOPICS_8.slice(0, 5) }))).toThrow("۸ تا ۲۰");
  });

  it("وزن و زمان نامتناسب را در بازه مجاز می‌نشاند", () => {
    const raw = JSON.stringify({
      topics: TOPICS_8.map((topic, index) =>
        index === 0 ? { ...topic, weight: 99, estMinutes: 2 } : topic,
      ),
    });
    const parsed = parseExamPlanJson(raw);
    expect(parsed.topics[0]?.weight).toBe(5);
    expect(parsed.topics[0]?.estMinutes).toBe(5);
  });
});

describe("parseFlashcardsJson", () => {
  it("کارت‌ها را می‌خواند", () => {
    const parsed = parseFlashcardsJson(
      JSON.stringify({ cards: [{ front: "۲+۲؟", back: "۴" }] }),
    );
    expect(parsed.cards[0]).toEqual({ front: "۲+۲؟", back: "۴" });
  });

  it("فهرست خالی را رد می‌کند", () => {
    expect(() => parseFlashcardsJson(JSON.stringify({ cards: [] }))).toThrow();
  });
});

describe("parseEssayGradeJson", () => {
  it("نمره و معیارها را می‌خواند", () => {
    const parsed = parseEssayGradeJson(
      JSON.stringify({
        score: 8,
        perCriterion: [{ criterion: "درک", max: 4, given: 3, why: "ناقص" }],
        feedback: "آفرین. یک گام را کامل‌تر بنویس.",
      }),
    );
    expect(parsed.score).toBe(8);
    expect(parsed.perCriterion[0]?.given).toBe(3);
  });

  it("نمره معیار بیشتر از سقفش را رد می‌کند", () => {
    expect(() =>
      parseEssayGradeJson(
        JSON.stringify({
          score: 9,
          perCriterion: [{ criterion: "درک", max: 4, given: 5 }],
          feedback: "خوب.",
        }),
      ),
    ).toThrow("سقف");
  });

  it("بدون score از معیارها نمره ۰ تا ۱۰ می‌سازد", () => {
    const parsed = parseEssayGradeJson(
      JSON.stringify({
        perCriterion: [
          { criterion: "الف", max: 5, given: 5 },
          { criterion: "ب", max: 5, given: 0 },
        ],
        feedback: "نیمه راهی.",
      }),
    );
    expect(parsed.score).toBe(5);
  });
});

describe("parseQuizJson چندنوعی", () => {
  it("هر چهار نوع را نرمال می‌کند", () => {
    const raw = JSON.stringify({
      questions: [
        { type: "single", prompt: "الف؟", choices: ["۱", "۲"], correctIndex: 1 },
        { type: "multi", prompt: "ب؟", choices: ["۱", "۲", "۳"], correctIndices: [2, 0] },
        { type: "short", prompt: "ج؟", answers: ["چهار", "۴"] },
        {
          type: "essay",
          prompt: "د؟",
          rubricCriteria: [{ criterion: "توضیح", max: 10 }],
          difficulty: 4,
        },
      ],
    });
    const parsed = parseQuizJson(raw);
    expect(parsed.questions.map((q) => q.type)).toEqual(["single", "multi", "short", "essay"]);
    expect(parsed.questions[1]?.correctIndices).toEqual([0, 2]);
    expect(parsed.questions[2]?.answers).toEqual(["چهار", "۴"]);
    expect(parsed.questions[3]?.rubric).toContain("توضیح");
    expect(parsed.questions[3]?.difficulty).toBe(4);
  });

  it("خروجی قدیمی بدون type را تک‌گزینه‌ای می‌خواند", () => {
    const parsed = parseQuizJson(
      JSON.stringify({ questions: [{ prompt: "س؟", choices: ["الف", "ب"], correctIndex: 0 }] }),
    );
    expect(parsed.questions[0]?.type).toBe("single");
    expect(parsed.questions[0]?.correctIndex).toBe(0);
    expect(parsed.questions[0]?.difficulty).toBe(3);
  });

  it("سؤال تشریحی بدون rubric را رد می‌کند", () => {
    expect(() =>
      parseQuizJson(JSON.stringify({ questions: [{ type: "essay", prompt: "چرا؟" }] })),
    ).toThrow("rubric");
  });

  it("چندگزینه‌ای با اندیس بیرون از گزینه‌ها را رد می‌کند", () => {
    expect(() =>
      parseQuizJson(
        JSON.stringify({
          questions: [
            { type: "multi", prompt: "ب؟", choices: ["۱", "۲"], correctIndices: [0, 5] },
          ],
        }),
      ),
    ).toThrow("گزینه‌های درست");
  });
});

describe("parseOralQuestionJson", () => {
  it("سؤال شفاهی با rubric و نکته‌های کلیدی را می‌خواند", () => {
    const parsed = parseOralQuestionJson(
      JSON.stringify({
        question: "عدد صحیح چیست؟",
        rubric: "تعریف (۴۰)؛ مثال (۳۰)؛ جمع‌بندی (۳۰)",
        expectedPoints: ["تعریف عدد صحیح", "مثال عدد منفی"],
      }),
    );
    expect(parsed.question).toContain("عدد صحیح");
    expect(parsed.rubric).toContain("۴۰");
    expect(parsed.expectedPoints).toHaveLength(2);
  });

  it("سؤال شفاهی بدون rubric را رد می‌کند", () => {
    expect(() => parseOralQuestionJson(JSON.stringify({ question: "چرا؟" }))).toThrow("rubric");
  });
});

describe("parseOralGradeJson", () => {
  it("نمره، قوت‌ها، جاهای ناقص و پاسخ پیشنهادی را می‌خواند و نمره را گرد می‌کند", () => {
    const parsed = parseOralGradeJson(
      JSON.stringify({
        score: 72.6,
        strengths: ["تعریف درست بود"],
        gaps: ["مثال نزد"],
        suggestedAnswer: "عدد صحیح یعنی ...",
        feedback: "آفرین، تعریفت درست بود؛ دفعه بعد مثال هم بزن.",
      }),
    );
    expect(parsed.score).toBe(73);
    expect(parsed.strengths).toEqual(["تعریف درست بود"]);
    expect(parsed.gaps).toEqual(["مثال نزد"]);
    expect(parsed.suggestedAnswer).toContain("عدد صحیح");
  });

  it("نام‌های جایگزین positives/weaknesses را هم می‌خواند", () => {
    const parsed = parseOralGradeJson(
      JSON.stringify({ score: 40, positives: ["شروع خوب"], weaknesses: ["ادامه نداد"], feedback: "تلاش کن." }),
    );
    expect(parsed.strengths).toEqual(["شروع خوب"]);
    expect(parsed.gaps).toEqual(["ادامه نداد"]);
  });

  it("نمره بیرون از بازه ۰ تا ۱۰۰ را رد می‌کند", () => {
    expect(() => parseOralGradeJson(JSON.stringify({ score: 140, feedback: "خیلی خوب" }))).toThrow();
  });
});

describe("topicTitle در سؤال کوییز", () => {
  it("topicTitle امتحان آزمایشی را نگه می‌دارد", () => {
    const parsed = parseQuizJson(
      JSON.stringify({
        questions: [
          {
            type: "single",
            prompt: "س؟",
            choices: ["الف", "ب"],
            correctIndex: 1,
            topicTitle: "کسرها",
          },
        ],
      }),
    );
    expect(parsed.questions[0]?.topicTitle).toBe("کسرها");
  });
});
