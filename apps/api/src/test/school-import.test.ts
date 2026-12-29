import { describe, expect, it } from "vitest";
import { parseSchoolImport } from "../lib/schoolImport.js";

function mdBuffer(text: string): Buffer {
  return Buffer.from(text, "utf8");
}

describe("school import parser", () => {
  it("markdown headings become chapters and lessons", async () => {
    const source = [
      "# فصل اول: حرکت",
      "مقدمهٔ فصل",
      "## درس اول: سرعت",
      "متن سرعت",
      "### مثال",
      "مثال سرعت",
      "## درس دوم: شتاب",
      "متن شتاب",
      "# فصل دوم: نیرو",
      "## درس اول: قوانین نیوتن",
      "متن قوانین",
    ].join("\n");
    const parsed = await parseSchoolImport({ filename: "physics.md", buffer: mdBuffer(source) });
    expect(parsed.format).toBe("markdown");
    expect(parsed.chapters.map((chapter) => chapter.title)).toEqual(["فصل اول: حرکت", "فصل دوم: نیرو"]);
    const first = parsed.chapters[0]!;
    expect(first.lessons.map((lesson) => lesson.title)).toEqual(["فصل اول: حرکت", "درس اول: سرعت", "درس دوم: شتاب"]);
    expect(first.lessons[1]!.content).toContain("متن سرعت");
    expect(first.lessons[1]!.content).toContain("مثال");
  });

  it("html headings become chapters and lessons and entities are decoded", async () => {
    const html = "<html><body><h1>فصل ۱ &amp; مقدمه</h1><p>متن مقدمه</p><h2>درس ۱</h2><p>متن درس &lt;یک&gt;</p><script>alert(1)</script></body></html>";
    const parsed = await parseSchoolImport({ filename: "book.html", buffer: mdBuffer(html) });
    expect(parsed.format).toBe("html");
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0]!.title).toBe("فصل ۱ & مقدمه");
    expect(parsed.chapters[0]!.lessons.map((lesson) => lesson.title)).toEqual(["فصل ۱ & مقدمه", "درس ۱"]);
    expect(parsed.chapters[0]!.lessons[1]!.content).toContain("متن درس <یک>");
    expect(parsed.chapters[0]!.lessons[1]!.content).not.toContain("alert");
  });

  it("json accepts chapters with lessons", async () => {
    const json = JSON.stringify({
      title: "ریاضی",
      chapters: [
        {
          title: "فصل اول",
          lessons: [
            { title: "درس اول", content: "متن اول" },
            { title: "درس دوم", text: "متن دوم" },
          ],
        },
      ],
    });
    const parsed = await parseSchoolImport({ filename: "math.json", buffer: mdBuffer(json) });
    expect(parsed.format).toBe("json");
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0]!.lessons.map((lesson) => lesson.title)).toEqual(["درس اول", "درس دوم"]);
  });

  it("json accepts a flat lesson array", async () => {
    const json = JSON.stringify([
      { title: "درس الف", content: "متن الف" },
      { title: "درس ب", content: "متن ب" },
    ]);
    const parsed = await parseSchoolImport({ filename: "notes.json", buffer: mdBuffer(json) });
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0]!.title).toBe("notes");
    expect(parsed.chapters[0]!.lessons).toHaveLength(2);
  });

  it("rejects unsupported extensions and invalid JSON", async () => {
    await expect(parseSchoolImport({ filename: "a.txt", buffer: mdBuffer("متن") })).rejects.toThrow();
    await expect(parseSchoolImport({ filename: "a.json", buffer: mdBuffer("{bad") })).rejects.toThrow();
  });
});
