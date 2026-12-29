import { PDFParse } from "pdf-parse";
import { badRequest } from "./problem.js";

/**
 * ایمپورت فایل مدرسه: PDF، JSON، Markdown و HTML را به فصل/درس تبدیل می‌کند.
 * سرفصل‌های فایل (h1..h6 در HTML/Markdown و خطوط «فصل/درس/...» در PDF) سطح
 * فصل و درس را می‌سازند و متن هر بخش داخل همان درس می‌نشیند.
 */
export interface ImportedLesson {
  title: string;
  content: string;
}

export interface ImportedChapter {
  title: string;
  lessons: ImportedLesson[];
}

export interface ParsedSchoolImport {
  format: "pdf" | "json" | "markdown" | "html";
  chapters: ImportedChapter[];
}

const MAX_CHAPTER_TITLE = 200;
const MAX_LESSON_TITLE = 240;
const MAX_LESSON_CONTENT = 200_000;
const MAX_CHAPTERS = 300;
const MAX_LESSONS = 1000;

type OutlineToken =
  | { type: "heading"; level: number; title: string }
  | { type: "text"; text: string };

interface OutlineSection {
  level: number;
  title: string;
  body: string;
}

function cleanTitle(value: string, maxLength: number, fallback: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return fallback;
  return normalized.slice(0, maxLength);
}

function normalizeContent(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function joinParts(a: string, b: string): string {
  if (!a.trim()) return b;
  if (!b.trim()) return a;
  return `${a.trim()}\n\n${b.trim()}`;
}

/**
 * ساخت فصل/درس از توکن‌های سرفصل و متن.
 * کوچک‌ترین سطح سرفصل موجود سطح فصل و سطح بعدی سطح درس می‌شود.
 */
function buildOutline(tokens: OutlineToken[], fallbackTitle: string): ImportedChapter[] {
  const sections: OutlineSection[] = [];
  let preamble = "";
  let currentSection: OutlineSection | null = null;

  for (const token of tokens) {
    if (token.type === "heading") {
      const title = token.title.replace(/\s+/g, " ").trim();
      if (!title) continue;
      if (currentSection) sections.push(currentSection);
      currentSection = { level: token.level, title, body: "" };
    } else {
      const text = token.text.trim();
      if (!text) continue;
      if (currentSection) currentSection.body = joinParts(currentSection.body, text);
      else preamble = joinParts(preamble, text);
    }
  }
  if (currentSection) sections.push(currentSection);

  const chapters: ImportedChapter[] = [];
  const pushChapter = (title: string, body?: string): ImportedChapter => {
    const chapter: ImportedChapter = { title: cleanTitle(title, MAX_CHAPTER_TITLE, fallbackTitle), lessons: [] };
    if (body && body.trim()) {
      chapter.lessons.push({
        title: cleanTitle(title, MAX_LESSON_TITLE, fallbackTitle),
        content: body.trim(),
      });
    }
    chapters.push(chapter);
    return chapter;
  };

  if (preamble.trim()) pushChapter(fallbackTitle, preamble);

  const levels = [...new Set(sections.map((section) => section.level))].sort((a, b) => a - b);
  const chapterLevel = levels[0] ?? 1;
  const lessonLevel = levels[1] ?? null;

  let chapter: ImportedChapter | null = null;
  let chapterIntro = "";
  let lesson: ImportedLesson | null = null;

  const flushChapterIntro = () => {
    if (!chapter) return;
    if (chapterIntro.trim() && chapter.lessons.length === 0) {
      chapter.lessons.push({
        title: cleanTitle(chapter.title, MAX_LESSON_TITLE, fallbackTitle),
        content: chapterIntro.trim(),
      });
      chapterIntro = "";
    }
  };

  for (const section of sections) {
    if (section.level === chapterLevel) {
      flushChapterIntro();
      chapter = pushChapter(section.title);
      chapterIntro = section.body;
      lesson = null;
      continue;
    }
    if (lessonLevel !== null && section.level === lessonLevel) {
      if (!chapter) {
        chapter = pushChapter(fallbackTitle);
        chapterIntro = "";
      }
      if (chapterIntro.trim()) {
        chapter.lessons.push({
          title: cleanTitle(chapter.title, MAX_LESSON_TITLE, fallbackTitle),
          content: chapterIntro.trim(),
        });
        chapterIntro = "";
      }
      lesson = {
        title: cleanTitle(section.title, MAX_LESSON_TITLE, fallbackTitle),
        content: section.body,
      };
      chapter.lessons.push(lesson);
      continue;
    }
    // سرفصل عمیق‌تر: بخشی از متن فصل یا درس جاری می‌ماند.
    const chunk = joinParts(section.title, section.body);
    if (lesson) lesson.content = joinParts(lesson.content, chunk);
    else if (chapter) chapterIntro = joinParts(chapterIntro, chunk);
    else chapter = pushChapter(section.title, chunk);
  }
  flushChapterIntro();

  return finalizeOutline(chapters);
}

/** پاک‌سازی نهایی: حذف درس‌های خالی، شکستن متن‌های بلند و اعمال سقف تعداد. */
function finalizeOutline(chapters: ImportedChapter[]): ImportedChapter[] {
  const result: ImportedChapter[] = [];
  let lessonTotal = 0;
  for (const chapter of chapters) {
    const title = cleanTitle(chapter.title, MAX_CHAPTER_TITLE, "فصل");
    const lessons: ImportedLesson[] = [];
    for (const lesson of chapter.lessons) {
      const content = normalizeContent(lesson.content);
      if (!content) continue;
      const lessonTitle = cleanTitle(lesson.title, MAX_LESSON_TITLE, "درس");
      if (content.length <= MAX_LESSON_CONTENT) {
        lessons.push({ title: lessonTitle, content });
      } else {
        let start = 0;
        let part = 1;
        while (start < content.length) {
          let end = Math.min(start + MAX_LESSON_CONTENT, content.length);
          if (end < content.length) {
            const cut = content.lastIndexOf("\n", end);
            if (cut > start + MAX_LESSON_CONTENT / 2) end = cut;
          }
          lessons.push({
            title: cleanTitle(`${lessonTitle} (${part})`, MAX_LESSON_TITLE, lessonTitle),
            content: content.slice(start, end).trim(),
          });
          start = end;
          part += 1;
        }
      }
      if (lessonTotal + lessons.length > MAX_LESSONS) break;
    }
    if (lessons.length === 0) continue;
    lessonTotal += lessons.length;
    result.push({ title, lessons });
    if (result.length >= MAX_CHAPTERS) break;
  }
  return result;
}

// ===== Markdown =====

function markdownToTokens(source: string): OutlineToken[] {
  const tokens: OutlineToken[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let buffer: string[] = [];
  let inFence = false;

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) tokens.push({ type: "text", text });
    buffer = [];
  };

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      buffer.push(line);
      continue;
    }
    if (inFence) {
      buffer.push(line);
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      tokens.push({ type: "heading", level: heading[1]!.length, title: heading[2]!.replace(/[*_`]/g, "").trim() });
      continue;
    }
    buffer.push(line);
  }
  flush();
  return tokens;
}

// ===== HTML =====

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)));
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, " ");
}

function htmlToTokens(source: string): OutlineToken[] {
  let html = source.replace(/<!--[\s\S]*?-->/g, "");
  html = html.replace(/<(script|style|head|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  html = html.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level: string, inner: string) => {
    const title = decodeEntities(stripTags(inner)).replace(/\s+/g, " ").trim();
    return title ? `\n\u0001H${level}\u0001${title}\n` : "\n";
  });
  html = html.replace(/<li\b[^>]*>/gi, "\n• ");
  html = html.replace(/<(br|hr)\b[^>]*\/?>/gi, "\n");
  html = html.replace(/<\/(p|div|section|article|main|header|footer|li|tr|table|ul|ol|blockquote|pre|td|th|dt|dd)>/gi, "\n");
  html = html.replace(/<[^>]+>/g, "");
  html = decodeEntities(html);

  const tokens: OutlineToken[] = [];
  let buffer: string[] = [];
  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) tokens.push({ type: "text", text });
    buffer = [];
  };

  for (const rawLine of html.replace(/\r\n?/g, "\n").split("\n")) {
    const marker = /^\u0001H([1-6])\u0001(.*)$/.exec(rawLine.trim());
    if (marker) {
      flush();
      tokens.push({ type: "heading", level: Number(marker[1]), title: marker[2]!.trim() });
      continue;
    }
    buffer.push(rawLine.replace(/\u0001/g, ""));
  }
  flush();
  return tokens;
}

// ===== JSON =====

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join("\n\n");
  return "";
}

function pickString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function mapJsonLesson(item: unknown, fallbackTitle: string): ImportedLesson | null {
  if (typeof item === "string") {
    const content = normalizeContent(item);
    return content ? { title: fallbackTitle, content } : null;
  }
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const record = item as Record<string, unknown>;
  const title = pickString(record, ["title", "name", "heading", "lessonTitle", "عنوان"]);
  const content = asText(
    record.content ?? record.text ?? record.body ?? record.markdown ?? record.description ?? record["متن"],
  );
  const normalized = normalizeContent(content);
  if (!normalized) return null;
  return {
    title: cleanTitle(title || fallbackTitle, MAX_LESSON_TITLE, fallbackTitle),
    content: normalized,
  };
}

function mapJsonLessons(list: unknown, fallbackTitle: string): ImportedLesson[] {
  if (!Array.isArray(list)) return [];
  const lessons: ImportedLesson[] = [];
  for (const item of list) {
    const lesson = mapJsonLesson(item, fallbackTitle);
    if (lesson) lessons.push(lesson);
  }
  return lessons;
}

function mapJsonChapter(item: unknown, fallbackTitle: string): ImportedChapter | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const record = item as Record<string, unknown>;
  const title = cleanTitle(
    pickString(record, ["title", "name", "heading", "chapterTitle", "عنوان"]) || fallbackTitle,
    MAX_CHAPTER_TITLE,
    fallbackTitle,
  );
  const nested = record.lessons ?? record.items ?? record.sections;
  if (Array.isArray(nested)) {
    const lessons = mapJsonLessons(nested, title);
    return lessons.length > 0 ? { title, lessons } : null;
  }
  const single = mapJsonLesson(record, title);
  return single ? { title, lessons: [single] } : null;
}

function jsonToChapters(source: string, fallbackTitle: string): ImportedChapter[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw badRequest("فایل JSON معتبر نیست؛ ساختار آن را بررسی کنید.");
  }

  const chapters: ImportedChapter[] = [];
  const root = parsed;

  if (Array.isArray(root)) {
    const looksLikeChapters = root.some(
      (item) => item && typeof item === "object" && !Array.isArray(item) && Array.isArray((item as Record<string, unknown>).lessons),
    );
    if (looksLikeChapters) {
      for (const item of root) {
        const chapter = mapJsonChapter(item, fallbackTitle);
        if (chapter) chapters.push(chapter);
      }
    } else {
      const lessons = mapJsonLessons(root, fallbackTitle);
      if (lessons.length > 0) chapters.push({ title: fallbackTitle, lessons });
    }
  } else if (root && typeof root === "object") {
    const record = root as Record<string, unknown>;
    const rootTitle = cleanTitle(
      pickString(record, ["title", "name", "bookTitle", "عنوان"]) || fallbackTitle,
      MAX_CHAPTER_TITLE,
      fallbackTitle,
    );
    const chapterList = record.chapters ?? record.sections;
    if (Array.isArray(chapterList)) {
      for (const item of chapterList) {
        const chapter = mapJsonChapter(item, rootTitle);
        if (chapter) chapters.push(chapter);
      }
    }
    if (chapters.length === 0 && Array.isArray(record.lessons)) {
      const lessons = mapJsonLessons(record.lessons, rootTitle);
      if (lessons.length > 0) chapters.push({ title: rootTitle, lessons });
    }
    if (chapters.length === 0) {
      const single = mapJsonLesson(record, rootTitle);
      if (single) chapters.push({ title: rootTitle, lessons: [single] });
    }
  }

  if (chapters.length === 0) {
    throw badRequest("در فایل JSON هیچ فصل یا درسی با عنوان و متن پیدا نشد.");
  }
  return chapters;
}

// ===== PDF =====

const CHAPTER_HEADING =
  /^(فصل|بخش|واحد|مبحث|Chapter|Unit|Part)(\s*[\d۰-۹٠-٩]+|\s*[:：\-–—]|\s|$)/i;
const LESSON_HEADING =
  /^(درس|گفتار|زیرفصل|موضوع|Lesson|Section|Topic)(\s*[\d۰-۹٠-٩]+|\s*[:：\-–—]|\s|$)/i;

function pdfHeadingLevel(line: string): number | null {
  const text = line.replace(/\s+/g, " ").trim();
  if (text.length === 0 || text.length > 80) return null;
  if (/[.!؟?،,;:]$/.test(text)) return null;
  if (CHAPTER_HEADING.test(text)) return 1;
  if (LESSON_HEADING.test(text)) return 2;
  return null;
}

async function extractPdfPages(buffer: Buffer): Promise<Array<{ page: number; text: string }>> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.pages
      .map((page) => ({ page: page.num, text: page.text.replace(/\r\n?/g, "\n").trim() }))
      .filter((page) => page.text.length > 0);
  } catch {
    throw badRequest("خواندن این فایل PDF ممکن نشد؛ فایل خراب یا رمزدار است.");
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

function pdfPagesToChapters(pages: Array<{ page: number; text: string }>, fallbackTitle: string): ImportedChapter[] {
  const tokens: OutlineToken[] = [];
  let buffer: string[] = [];
  let sawHeading = false;

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) tokens.push({ type: "text", text });
    buffer = [];
  };

  for (const page of pages) {
    for (const line of page.text.split("\n")) {
      const level = pdfHeadingLevel(line);
      if (level !== null) {
        sawHeading = true;
        flush();
        tokens.push({ type: "heading", level, title: line.trim() });
        continue;
      }
      buffer.push(line);
    }
    buffer.push("");
  }
  flush();

  if (sawHeading) {
    const chapters = buildOutline(tokens, fallbackTitle);
    if (chapters.length > 0) return chapters;
  }

  // PDF بدون سرفصل قابل تشخیص: صفحه‌ها در درس‌های چندصفحه‌ای گروه‌بندی می‌شوند.
  const lessons: ImportedLesson[] = [];
  let group: string[] = [];
  let groupChars = 0;
  let firstPage = 0;
  let lastPage = 0;
  let index = 1;
  const flushGroup = () => {
    const content = normalizeContent(group.join("\n\n"));
    if (!content) return;
    const range = firstPage === lastPage ? `صفحه ${firstPage}` : `صفحه‌های ${firstPage} تا ${lastPage}`;
    lessons.push({ title: cleanTitle(range || `بخش ${index}`, MAX_LESSON_TITLE, `بخش ${index}`), content });
    group = [];
    groupChars = 0;
    index += 1;
  };
  for (const page of pages) {
    if (group.length > 0 && groupChars + page.text.length > 8000) flushGroup();
    if (group.length === 0) firstPage = page.page;
    lastPage = page.page;
    group.push(page.text);
    groupChars += page.text.length;
  }
  flushGroup();
  if (lessons.length === 0) {
    throw badRequest("از این PDF متن قابل استخراج پیدا نشد.");
  }
  return finalizeOutline([{ title: fallbackTitle, lessons }]);
}

// ===== ورودی اصلی =====

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
}

function baseName(filename: string): string {
  const withoutPath = filename.split(/[\\/]/).pop() ?? filename;
  const dot = withoutPath.lastIndexOf(".");
  const name = dot > 0 ? withoutPath.slice(0, dot) : withoutPath;
  return cleanTitle(name.replace(/[_]+/g, " "), MAX_CHAPTER_TITLE, "محتوای واردشده");
}

function decodeUtf8(buffer: Buffer, label: string): string {
  if (buffer.includes(0)) {
    throw badRequest(`فایل ${label} باید متن UTF-8 باشد و بایت صفر نداشته باشد.`);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
  } catch {
    throw badRequest(`فایل ${label} باید متن UTF-8 معتبر باشد.`);
  }
}

export async function parseSchoolImport(input: {
  filename: string;
  buffer: Buffer;
}): Promise<ParsedSchoolImport> {
  const ext = extensionOf(input.filename);
  const fallbackTitle = baseName(input.filename);

  if (ext === "pdf") {
    if (input.buffer.length < 4 || input.buffer.toString("latin1", 0, 4) !== "%PDF") {
      throw badRequest("محتوای فایل با پسوند PDF همخوانی ندارد؛ فایل سالم ارسال کنید.");
    }
    const pages = await extractPdfPages(input.buffer);
    if (pages.length === 0 || pages.every((page) => page.text.length < 10)) {
      throw badRequest("از این PDF متن قابل استخراج پیدا نشد؛ فایل اسکن‌شده تصویری پشتیبانی نمی‌شود.");
    }
    const chapters = pdfPagesToChapters(pages, fallbackTitle);
    if (chapters.length === 0) throw badRequest("از این PDF محتوایی برای ساخت فصل و درس پیدا نشد.");
    return { format: "pdf", chapters };
  }

  if (ext === "json") {
    const source = decodeUtf8(input.buffer, "JSON");
    const chapters = finalizeOutline(jsonToChapters(source, fallbackTitle));
    if (chapters.length === 0) throw badRequest("در فایل JSON محتوایی برای ساخت فصل و درس پیدا نشد.");
    return { format: "json", chapters };
  }

  if (ext === "md" || ext === "markdown") {
    const source = decodeUtf8(input.buffer, "Markdown");
    const chapters = buildOutline(markdownToTokens(source), fallbackTitle);
    if (chapters.length === 0) throw badRequest("در فایل Markdown متن یا سرفصلی پیدا نشد.");
    return { format: "markdown", chapters };
  }

  if (ext === "html" || ext === "htm") {
    const source = decodeUtf8(input.buffer, "HTML");
    const chapters = buildOutline(htmlToTokens(source), fallbackTitle);
    if (chapters.length === 0) throw badRequest("در فایل HTML متن یا سرفصلی پیدا نشد.");
    return { format: "html", chapters };
  }

  throw badRequest("فرمت فایل پشتیبانی نمی‌شود؛ فقط PDF، JSON، Markdown (md) یا HTML بفرستید.");
}

// برای تست‌های داخلی بدون وابستگی به Fastify
export const __test = { buildOutline, markdownToTokens, htmlToTokens, jsonToChapters, pdfPagesToChapters };
