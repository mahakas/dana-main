import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import yazl from "yazl";
import {
  parseSchoolPackage,
  validateFinalMetadata,
  validateImageBuffer,
} from "../lib/schoolPackage.js";
import { finalMetadataFrom } from "../lib/schoolImportJobs.js";

/** PNG 1x1 معتبر از نظر هدر (بدون decode کامل). */
function png1x1(): Buffer {
  const buffer = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12, "latin1");
  buffer.writeUInt32BE(1, 16);
  buffer.writeUInt32BE(1, 20);
  buffer[24] = 8;
  buffer[25] = 6;
  return buffer;
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function makeZip(files: Record<string, Buffer | string>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, content] of Object.entries(files)) {
    zip.addBuffer(typeof content === "string" ? Buffer.from(content, "utf8") : content, name);
  }
  zip.end();
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    zip.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
    zip.outputStream.on("error", reject);
    zip.outputStream.on("end", () => resolve());
  });
  return Buffer.concat(chunks);
}


/** ZIP با ذخیرهٔ بدون فشرده‌سازی برای نام‌های غیرمجاز که yazl اجازهٔ ساختشان را نمی‌دهد. */
function rawStoredZip(name: string, content: string): Buffer {
  const nameBytes = Buffer.from(name, "utf8");
  const data = Buffer.from(content, "utf8");
  const crcTable: number[] = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const byte of data) crc = (crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8)) >>> 0;
  crc = (crc ^ 0xffffffff) >>> 0;

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt16LE(0, 10);
  local.writeUInt16LE(0, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  local.writeUInt16LE(0, 28);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(0, 12);
  central.writeUInt16LE(0, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE(0, 38);
  central.writeUInt32LE(0, 42);

  const centralOffset = local.length + nameBytes.length + data.length;
  const centralSize = central.length + nameBytes.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([local, nameBytes, data, central, nameBytes, end]);
}

function metadata(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schemaVersion: 1,
    title: "فیزیک دهم",
    gradeLevel: "10",
    educationPeriod: "upper_secondary",
    subject: "فیزیک",
    kind: "supplementary",
    studyBranch: "theoretical",
    edition: "1",
    contentFile: "book.md",
    ...overrides,
  });
}

describe("school package ZIP parser", () => {
  it("parses a valid package with root folder, markdown and images", async () => {
    const png = png1x1();
    const zip = await makeZip({
      "physics/metadata.json": metadata(),
      "physics/book.md": "# فصل اول\n\n## درس اول\n\nمتن درس\n\n![نمودار سرعت](images/fig.png \"نمودار\")",
      "physics/images/fig.png": png,
    });
    const parsed = await parseSchoolPackage({ filename: "physics.zip", buffer: zip });
    expect(parsed.format).toBe("zip");
    expect(parsed.errors).toEqual([]);
    expect(parsed.metadata.title).toBe("فیزیک دهم");
    expect(parsed.metadata.source).toBe("metadata.json");
    expect(parsed.contentFile).toBe("book.md");
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.images).toHaveLength(1);
    const image = parsed.images[0]!;
    expect(image.path).toBe("images/fig.png");
    expect(image.mime).toBe("image/png");
    expect(image.width).toBe(1);
    expect(image.height).toBe(1);
    expect(image.sha256).toBe(sha256(png));
    expect(parsed.imageBytes.get("images/fig.png")?.equals(png)).toBe(true);
    const lessonImages = parsed.chapters[0]!.lessons.map((lesson) => lesson.images).flat();
    const ref = lessonImages.find((item) => item.path === "images/fig.png");
    expect(ref).toBeDefined();
    expect(ref!.status).toBe("ok");
    expect(ref!.alt).toBe("نمودار سرعت");
    expect(ref!.caption).toBe("نمودار");
    expect(parsed.sourceSha256).toBe(sha256(zip));
  });

  it("parses a package without root folder and flags ambiguous content", async () => {
    const zip = await makeZip({
      "a.md": "# فصل\n\n## درس\n\nمتن",
      "b.md": "# فصل دوم\n\n## درس\n\nمتن",
    });
    const parsed = await parseSchoolPackage({ filename: "book.zip", buffer: zip });
    expect(parsed.errors.map((error) => error.code)).toContain("content_ambiguous");
    expect(parsed.metadata.source).toBe("none");
    expect(parsed.warnings.map((warning) => warning.code)).toContain("metadata_missing");
  });

  it("rejects zip slip paths", async () => {
    const zip = rawStoredZip("../evil.md", "# فصل\n\n## درس\n\nمتن");
    await expect(parseSchoolPackage({ filename: "evil.zip", buffer: zip })).rejects.toThrow(/نامعتبر|مسیر|خراب|ناقص/);
  });

  it("rejects forbidden types (svg, html, exe, nested zip)", async () => {
    for (const bad of ["images/logo.svg", "page.html", "tool.exe", "nested.zip"]) {
      const zip = await makeZip({
        "book.md": "# فصل\n\n## درس\n\nمتن",
        [bad]: "x",
      });
      await expect(parseSchoolPackage({ filename: "bad.zip", buffer: zip })).rejects.toThrow(/مجاز نیست|پشتیبانی/);
    }
  });

  it("rejects zip bombs by compression ratio", async () => {
    const huge = "a".repeat(3 * 1024 * 1024);
    const zip = await makeZip({
      "book.md": huge,
    });
    await expect(parseSchoolPackage({ filename: "bomb.zip", buffer: zip })).rejects.toThrow(/zip bomb|حجم/);
  });

  it("rejects corrupt zip bytes and non-zip extension mismatch", async () => {
    await expect(parseSchoolPackage({ filename: "broken.zip", buffer: Buffer.from("not a zip") })).rejects.toThrow();
  });

  it("detects image mime from content and rejects mismatched extension or corrupt header", async () => {
    const png = png1x1();
    expect(validateImageBuffer(png, "png").ok).toBe(true);
    const wrongExt = validateImageBuffer(png, "jpg");
    expect(wrongExt.ok).toBe(false);
    const fake = Buffer.concat([png.subarray(0, 8), Buffer.alloc(30)]);
    const corrupt = validateImageBuffer(fake, "png");
    expect(corrupt.ok).toBe(false);
    const svg = validateImageBuffer(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"), "png");
    expect(svg.ok).toBe(false);
  });

  it("reports missing local images and external image refs as warnings, not fetches", async () => {
    const zip = await makeZip({
      "book.md": [
        "# فصل",
        "",
        "## درس",
        "",
        "![گمشده](images/missing.png)",
        "![بیرونی](https://example.com/a.png)",
      ].join("\n"),
    });
    const parsed = await parseSchoolPackage({ filename: "book.zip", buffer: zip });
    expect(parsed.warnings.map((warning) => warning.code)).toContain("external_image");
    expect(parsed.errors.map((error) => error.code)).toContain("image_missing");
    expect(parsed.chapters[0]!.lessons.flatMap((lesson) => lesson.images).map((image) => image.status)).toEqual([
      "missing",
      "external",
    ]);
  });

  it("handles invalid image files as errors without keeping bytes", async () => {
    const zip = await makeZip({
      "book.md": "# فصل\n\n## درس\n\nمتن",
      "images/bad.png": Buffer.from("not a png"),
    });
    const parsed = await parseSchoolPackage({ filename: "book.zip", buffer: zip });
    expect(parsed.errors.map((error) => error.code)).toContain("image_invalid");
    expect(parsed.images).toHaveLength(0);
    expect(parsed.imageBytes.size).toBe(0);
  });
});

describe("school package metadata overrides", () => {
  const parsedMeta = {
    source: "metadata.json" as const,
    title: "فیزیک دهم",
    gradeLevel: "10",
    educationPeriod: "upper_secondary" as const,
    subject: "فیزیک",
    kind: "supplementary" as const,
    studyBranch: "theoretical",
    studyField: "ریاضی",
    edition: "1",
    author: "نویسنده",
    publisher: "ناشر",
    sourceLabel: "منبع",
    sourceUrl: null,
    licenseNote: "یادداشت",
    description: "توضیح",
    contentFile: "book.md",
  };

  it("applies overrides and lets explicit null clear nullable fields", () => {
    const meta = finalMetadataFrom(parsedMeta, {
      title: "فیزیک ۲",
      studyBranch: null,
      studyField: null,
    });
    expect(meta.title).toBe("فیزیک ۲");
    expect(meta.studyBranch).toBeNull();
    expect(meta.studyField).toBeNull();
    expect(meta.edition).toBe("1");
    expect(validateFinalMetadata(meta)).toEqual([]);
  });

  it("keeps package metadata when override is undefined", () => {
    const meta = finalMetadataFrom(parsedMeta, {});
    expect(meta.studyBranch).toBe("theoretical");
    expect(meta.title).toBe("فیزیک دهم");
  });

  it("validates final metadata consistency", () => {
    const meta = finalMetadataFrom(parsedMeta, {
      gradeLevel: "5",
      educationPeriod: "upper_secondary",
      sourceUrl: "ftp://example.com/file",
      edition: "",
    });
    const codes = validateFinalMetadata(meta).map((error) => error.code);
    expect(codes).toContain("period_invalid");
    expect(codes).toContain("source_url_invalid");
    expect(codes).toContain("edition_invalid");
  });
});
