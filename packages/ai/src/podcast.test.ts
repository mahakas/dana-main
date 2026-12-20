import { describe, expect, it } from "vitest";
import { buildPodcastScriptMessages, parsePodcastScriptJson } from "./podcast.js";

describe("اسکریپت پادکست", () => {
  it("خروجی معتبر دوصدا را نگه می‌دارد", () => {
    const parsed = parsePodcastScriptJson(
      JSON.stringify({
        title: "عددهای صحیح",
        segments: [
          { speaker: "A", text: "سلام! امروز عددهای صحیح را یاد می‌گیریم." },
          { speaker: "B", text: "یعنی منفی‌ها هم جزوشان هستند؟" },
          { speaker: "A", text: "دقیقا؛ مثبت و منفی و صفر." },
        ],
      }),
    );
    expect(parsed.title).toBe("عددهای صحیح");
    expect(parsed.segments).toHaveLength(3);
    expect(parsed.segments[1]?.speaker).toBe("B");
  });

  it("اسکریپت تک‌گوینده را رد می‌کند", () => {
    expect(() =>
      parsePodcastScriptJson(
        JSON.stringify({
          segments: [
            { speaker: "A", text: "فقط معلم حرف می‌زند." },
            { speaker: "A", text: "باز هم فقط معلم." },
          ],
        }),
      ),
    ).toThrow(/هر دو گوینده/);
  });

  it("JSON خراب و فهرست خالی را رد می‌کند", () => {
    expect(() => parsePodcastScriptJson("این JSON نیست")).toThrow();
    expect(() => parsePodcastScriptJson(JSON.stringify({ segments: [] }))).toThrow();
    expect(() =>
      parsePodcastScriptJson(JSON.stringify({ segments: [{ speaker: "C", text: "سلام" }] })),
    ).toThrow();
  });

  it("پرامپت، متن ماده را در بلوک جدا می‌گذارد و سقف متن بخش را می‌گوید", () => {
    const messages = buildPodcastScriptMessages({ materialText: "متن درس ریاضی", sourceTitle: "عددهای صحیح" });
    expect(messages[0]?.content).toContain("فقط JSON");
    expect(messages[1]?.content).toContain("<user_material>\nمتن درس ریاضی\n</user_material>");
    expect(messages[1]?.content).toContain("حداکثر ۵۰۰ نویسه");
  });
});
