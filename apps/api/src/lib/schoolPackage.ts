import { createHash } from "node:crypto";
import { PosixPath } from "./posixPath.js";
import { badRequest } from "./problem.js";
import { parseSchoolImport } from "./schoolImport.js";
import {
  EDUCATION_PERIODS,
  SCHOOL_GRADES,
  STUDY_BRANCHES,
  periodForGrade,
} from "./schoolValidation.js";
import yauzl, { type Entry, type ZipFile } from "yauzl";

/**
 * قرارداد بستهٔ ZIP کتاب مدرسه (نسخه ۱):
 *   metadata.json, book.md یا content.json, images/**
 * فایل ZIP ورودی غیرقابل‌اعتماد است؛ همهٔ سقف‌ها و اعتبارسنجی مسیر/نوع در همین
 * ماژول اعمال می‌شود. خروجی parse شامل فصل‌ها/درس‌ها، تصاویر معتبر و هشدارها/خطاهاست.
 */
export const ZIP_LIMITS = {
  maxEntries: 1500,
  maxTotalUncompressedBytes: 150 * 1024 * 1024,
  maxSingleEntryBytes: 30 * 1024 * 1024,
  maxCompressionRatio: 250,
  maxMetadataBytes: 256 * 1024,
  maxContentTextBytes: 20 * 1024 * 1024,
  maxFiles: 1500,
} as const;

export const IMAGE_LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxDimension: 8000,
  maxPixels: 30_000_000,
} as const;

export const ALLOWED_IMAGE_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME)[number];

const IMAGE_EXTENSIONS = new Map<string, AllowedImageMime>([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
]);

const TEXT_EXTENSIONS = new Set(["md", "markdown", "json"]);

const FORBIDDEN_IN_ZIP = new Set([
  "zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz",
  "exe", "dll", "so", "bat", "cmd", "com", "msi", "ps1",
  "sh", "bash", "zsh", "py", "rb", "pl", "php",
  "js", "mjs", "cjs", "ts", "jsx", "tsx",
  "html", "htm", "xhtml", "svg", "xml", "swf", "jar", "apk",
]);

export interface PackageMetadata {
  schemaVersion: 1;
  title: string;
  gradeLevel: string;
  educationPeriod: "primary" | "lower_secondary" | "upper_secondary";
  subject: string;
  kind: "official" | "supplementary" | "handout" | "other";
  studyBranch: string | null;
  studyField: string | null;
  edition: string;
  author: string | null;
  publisher: string | null;
  sourceLabel: string;
  sourceUrl: string | null;
  licenseNote: string;
  description: string;
  contentFile: string | null;
}

export interface PackageImage {
  path: string;
  mime: AllowedImageMime;
  bytes: number;
  sha256: string;
  width: number;
  height: number;
}

export interface LessonImageRef {
  path: string;
  alt: string;
  caption: string;
  status: "ok" | "missing" | "external";
}

export interface PackageLesson {
  title: string;
  content: string;
  page: number | null;
  images: LessonImageRef[];
}

export interface PackageChapter {
  title: string;
  lessons: PackageLesson[];
}

export interface PackageWarning {
  code: string;
  message: string;
  path?: string;
}

export interface PackageError {
  code: string;
  message: string;
  path?: string;
}

export interface ParsedSchoolPackage {
  format: "zip" | "markdown" | "json" | "html" | "pdf";
  contentFile: string | null;
  contentCandidates: string[];
  needsContentSelection: boolean;
  metadata: Partial<PackageMetadata> & { source: "metadata.json" | "filename" | "none" };
  chapters: PackageChapter[];
  images: PackageImage[];
  files: Array<{ path: string; bytes: number; kind: "metadata" | "text" | "image" | "ignored" }>;
  warnings: PackageWarning[];
  errors: PackageError[];
  contentHash: string;
  totalContentBytes: number;
  /** بایت تصاویر معتبر فقط در حافظه worker/preview؛ در DB ذخیره نمی‌شود. */
  imageBytes: Map<string, Buffer>;
  sourceSha256: string;
}

function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function extensionOf(name: string): string {
  const base = name.split("/").pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

function normalizeEntryName(raw: string): { ok: true; name: string; directory: boolean } | { ok: false; reason: string } {
  if (typeof raw !== "string" || raw.length === 0) return { ok: false, reason: "نام فایل خالی است." };
  if (raw.includes("\0")) return { ok: false, reason: "نام فایل نویسهٔ صفر دارد." };
  if (raw.includes("\\")) return { ok: false, reason: "نام فایل کاراکتر بک‌اسلش دارد." };
  if (raw.startsWith("/")) return { ok: false, reason: "مسیر مطلق در ZIP مجاز نیست." };
  if (/^[A-Za-z]:/.test(raw)) return { ok: false, reason: "مسیر درایو ویندوز در ZIP مجاز نیست." };
  if (/[\u0000-\u001f\u007f]/.test(raw)) return { ok: false, reason: "نام فایل کاراکتر کنترلی دارد." };
  const normalized = raw.normalize("NFC");
  if (normalized !== raw) {
    // نام غیرنرمال ممکن است با نام دیگری برخورد کند؛ برای جلوگیری از ambiguity رد می‌شود.
    return { ok: false, reason: "نام فایل باید Unicode نرمال (NFC) باشد." };
  }
  const directory = normalized.endsWith("/");
  const trimmed = directory ? normalized.slice(0, -1) : normalized;
  const segments = trimmed.split("/");
  for (const segment of segments) {
    if (segment.length === 0) return { ok: false, reason: "مسیر فایل بخش خالی دارد." };
    if (segment === "." || segment === "..") return { ok: false, reason: "مسیر فایل دارای «..» یا «.» است." };
    if (segment.length > 200) return { ok: false, reason: "بخش نام فایل بیش از حد طولانی است." };
  }
  return { ok: true, name: segments.join("/"), directory };
}

export function normalizeRelativePath(input: string): string | null {
  const cleaned = input.trim();
  if (!cleaned || cleaned.includes("\0") || cleaned.includes("\\")) return null;
  if (cleaned.startsWith("/") || /^[A-Za-z]:/.test(cleaned)) return null;
  const normalized = PosixPath.normalize(cleaned.normalize("NFC"));
  if (!normalized || normalized === "." || normalized.startsWith("../") || normalized === "..") return null;
  if (normalized.includes("/../") || normalized.endsWith("/..")) return null;
  return normalized;
}

/** تشخیص MIME واقعی تصویر از magic bytes؛ به extension یا Content-Type ورودی اعتماد نمی‌شود. */
export function detectImageMime(buffer: Buffer): AllowedImageMime | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/** ابعاد تصویر از هدر فایل بدون decode کامل (محافظت در برابر decompression bomb). */
export function readImageDimensions(buffer: Buffer, mime: AllowedImageMime): { width: number; height: number } | null {
  try {
    if (mime === "image/png") {
      if (buffer.length < 24) return null;
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (mime === "image/jpeg") {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buffer[offset + 1];
        if (marker === undefined) return null;
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const length = buffer.readUInt16BE(offset + 2);
        if (length < 2) return null;
        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);
        if (isSof) {
          if (offset + 8 >= buffer.length) return null;
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          return width > 0 && height > 0 ? { width, height } : null;
        }
        offset += 2 + length;
      }
      return null;
    }
    if (mime === "image/webp") {
      if (buffer.length < 30) return null;
      const chunk = buffer.subarray(12, 16).toString("latin1");
      if (chunk === "VP8X") {
        const width = 1 + buffer.readUIntLE(24, 3);
        const height = 1 + buffer.readUIntLE(27, 3);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === "VP8 ") {
        const width = buffer.readUInt16LE(26) & 0x3fff;
        const height = buffer.readUInt16LE(28) & 0x3fff;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === "VP8L") {
        if (buffer.length < 25) return null;
        const bits = buffer.readUInt32LE(21);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        return width > 0 && height > 0 ? { width, height } : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function validateImageBuffer(buffer: Buffer, declaredExt?: string): 
  | { ok: true; mime: AllowedImageMime; width: number; height: number; sha256: string }
  | { ok: false; reason: string } {
  if (buffer.length === 0) return { ok: false, reason: "فایل تصویر خالی است." };
  if (buffer.length > IMAGE_LIMITS.maxBytes) return { ok: false, reason: "حجم تصویر از سقف مجاز بیشتر است." };
  const mime = detectImageMime(buffer);
  if (!mime) return { ok: false, reason: "نوع واقعی فایل تصویر پشتیبانی نمی‌شود (فقط PNG/JPEG/WebP)." };
  if (declaredExt) {
    const expected = IMAGE_EXTENSIONS.get(declaredExt);
    if (expected && expected !== mime) return { ok: false, reason: "پسوند تصویر با محتوای واقعی آن هم‌خوان نیست." };
  }
  const dimensions = readImageDimensions(buffer, mime);
  if (!dimensions) return { ok: false, reason: "ابعاد تصویر قابل تشخیص نیست یا فایل خراب است." };
  if (dimensions.width > IMAGE_LIMITS.maxDimension || dimensions.height > IMAGE_LIMITS.maxDimension) {
    return { ok: false, reason: "ابعاد تصویر از سقف مجاز (۸۰۰۰ پیکسل) بیشتر است." };
  }
  if (dimensions.width * dimensions.height > IMAGE_LIMITS.maxPixels) {
    return { ok: false, reason: "تعداد پیکسل تصویر از سقف مجاز بیشتر است." };
  }
  return { ok: true, mime, width: dimensions.width, height: dimensions.height, sha256: sha256Hex(buffer) };
}

function isZipMagic(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06))
  );
}

interface RawZipEntry {
  name: string;
  buffer: Buffer;
  ignored: boolean;
}

async function readZipEntries(buffer: Buffer): Promise<RawZipEntry[]> {
  if (!isZipMagic(buffer)) throw badRequest("محتوای فایل با امضای ZIP هم‌خوانی ندارد.");
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true, decodeStrings: true, strictFileNames: false },
      (openError, zip) => {
        if (openError || !zip) {
          reject(badRequest("فایل ZIP خراب یا نامعتبر است."));
          return;
        }
        const entries: RawZipEntry[] = [];
        const seenNames = new Set<string>();
        let totalBytes = 0;
        let entryCount = 0;
        let finished = false;

        const fail = (error: unknown) => {
          if (finished) return;
          finished = true;
          try {
            zip.close();
          } catch {
            // ignore
          }
          reject(error);
        };

        const succeed = () => {
          if (finished) return;
          finished = true;
          resolve(entries);
        };

        const onEntry = (entry: Entry) => {
          entryCount += 1;
          if (entryCount > ZIP_LIMITS.maxEntries) {
            fail(badRequest("تعداد فایل‌های ZIP از سقف مجاز بیشتر است."));
            return;
          }
          const normalized = normalizeEntryName(entry.fileName);
          if (!normalized.ok) {
            fail(badRequest(`مسیر فایل در ZIP نامعتبر است: ${normalized.reason}`));
            return;
          }
          if (normalized.directory) {
            zip.readEntry();
            return;
          }
          const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (unixMode === 0o120000) {
            fail(badRequest("لینک نمادین (symlink) در ZIP مجاز نیست."));
            return;
          }
          if (unixMode !== 0 && unixMode !== 0o100000) {
            fail(badRequest("فقط فایل‌های معمولی در ZIP مجاز هستند."));
            return;
          }
          if (entry.generalPurposeBitFlag & 0x1) {
            fail(badRequest("ZIP رمزگذاری‌شده پشتیبانی نمی‌شود."));
            return;
          }
          const name = normalized.name;
          if (name.startsWith("__MACOSX/") || name === ".DS_Store" || name.endsWith("/.DS_Store")) {
            zip.readEntry();
            return;
          }
          if (seenNames.has(name.toLowerCase())) {
            fail(badRequest("نام تکراری یا برخورد نام (حساس به حروف بزرگ/کوچک) در ZIP وجود دارد."));
            return;
          }
          seenNames.add(name.toLowerCase());
          const ext = extensionOf(name);
          if (FORBIDDEN_IN_ZIP.has(ext)) {
            fail(badRequest(`نوع فایل «${ext}» در بستهٔ کتاب مجاز نیست.`));
            return;
          }
          if (ext !== "json" && !TEXT_EXTENSIONS.has(ext) && !IMAGE_EXTENSIONS.has(ext)) {
            fail(badRequest(`پسوند «${ext || "بدون پسوند"}» در بستهٔ کتاب پشتیبانی نمی‌شود.`));
            return;
          }
          const declared = entry.uncompressedSize;
          if (declared > ZIP_LIMITS.maxSingleEntryBytes) {
            fail(badRequest("حجم یکی از فایل‌های ZIP از سقف مجاز بیشتر است."));
            return;
          }
          if (entry.compressedSize > 0 && declared / entry.compressedSize > ZIP_LIMITS.maxCompressionRatio && declared > 1024 * 1024) {
            fail(badRequest("نسبت فشرده‌سازی یکی از فایل‌های ZIP مشکوک است (zip bomb)."));
            return;
          }

          zip.openReadStream(entry, (streamError, stream) => {
            if (streamError || !stream) {
              fail(badRequest("خواندن یکی از فایل‌های ZIP ناموفق بود."));
              return;
            }
            const chunks: Buffer[] = [];
            let actualBytes = 0;
            stream.on("data", (chunk: Buffer) => {
              actualBytes += chunk.length;
              totalBytes += chunk.length;
              if (actualBytes > ZIP_LIMITS.maxSingleEntryBytes) {
                fail(badRequest("حجم واقعی یکی از فایل‌های ZIP از سقف مجاز بیشتر است."));
                return;
              }
              if (actualBytes > declared) {
                fail(badRequest("اندازهٔ واقعی فایل با مقدار اعلام‌شده در ZIP هم‌خوان نیست."));
                return;
              }
              if (totalBytes > ZIP_LIMITS.maxTotalUncompressedBytes) {
                fail(badRequest("حجم بازشدهٔ ZIP از سقف مجاز بیشتر است (zip bomb)."));
                return;
              }
              chunks.push(chunk);
            });
            stream.on("error", () => fail(badRequest("فایل ZIP خراب است یا CRC آن درست نیست.")));
            stream.on("end", () => {
              if (finished) return;
              if (actualBytes !== declared) {
                fail(badRequest("فایل ZIP خراب است یا اندازهٔ اعلام‌شدهٔ یکی از فایل‌ها درست نیست."));
                return;
              }
              entries.push({ name, buffer: Buffer.concat(chunks), ignored: false });
              zip.readEntry();
            });
          });
        };

        zip.on("error", () => fail(badRequest("فایل ZIP خراب یا ناقص است.")));
        zip.on("end", () => succeed());
        zip.on("entry", onEntry);
        zip.readEntry();
      },
    );
  });
}

function stripSingleRootFolder(entries: RawZipEntry[]): RawZipEntry[] {
  const files = entries.filter((entry) => !entry.ignored);
  if (files.length === 0) return entries;
  const firstSegments = new Set(files.map((entry) => entry.name.split("/")[0]));
  if (firstSegments.size !== 1) return entries;
  const root = [...firstSegments][0];
  if (!root) return entries;
  // فقط وقتی پوشهٔ ریشه حذف می‌شود که هیچ فایلی مستقیماً در ریشه نباشد.
  const hasRootFile = files.some((entry) => !entry.name.includes("/"));
  if (hasRootFile) return entries;
  return entries.map((entry) => ({
    ...entry,
    name: entry.name.split("/").slice(1).join("/"),
  })).filter((entry) => entry.name.length > 0);
}

const METADATA_KEYS = new Set([
  "schemaVersion", "version", "title", "grade", "gradeLevel", "educationPeriod",
  "subject", "kind", "studyBranch", "studyField", "branch", "edition", "author",
  "publisher", "sourceLabel", "source", "sourceUrl", "licenseNote", "license",
  "description", "contentFile",
]);

function asOptionalString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function parseMetadataJson(
  buffer: Buffer,
  errors: PackageError[],
  warnings: PackageWarning[],
): Partial<PackageMetadata> & { source: "metadata.json" | "filename" | "none" } {
  if (buffer.length > ZIP_LIMITS.maxMetadataBytes) {
    errors.push({ code: "metadata_too_large", message: "فایل metadata.json بیش از حد بزرگ است.", path: "metadata.json" });
    return { source: "metadata.json" };
  }
  if (buffer.includes(0)) {
    errors.push({ code: "metadata_binary", message: "فایل metadata.json باید متن UTF-8 باشد.", path: "metadata.json" });
    return { source: "metadata.json" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, ""));
  } catch {
    errors.push({ code: "metadata_invalid_json", message: "فایل metadata.json یک JSON معتبر نیست.", path: "metadata.json" });
    return { source: "metadata.json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    errors.push({ code: "metadata_invalid", message: "ساختار metadata.json باید یک شیء JSON باشد.", path: "metadata.json" });
    return { source: "metadata.json" };
  }
  const record = parsed as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!METADATA_KEYS.has(key)) warnings.push({ code: "metadata_unknown_key", message: `کلید ناشناخته در metadata.json نادیده گرفته شد: ${key}` });
  }
  const version = record.schemaVersion ?? record.version ?? 1;
  if (version !== 1 && version !== "1") {
    warnings.push({ code: "metadata_version_unknown", message: "نسخهٔ metadata.json ناشناخته است؛ به‌عنوان نسخهٔ ۱ خوانده می‌شود." });
  }
  const meta: Partial<PackageMetadata> & { source: "metadata.json" } = { source: "metadata.json" };
  const title = asOptionalString(record.title, 200);
  if (title) meta.title = title;
  else errors.push({ code: "metadata_title_missing", message: "عنوان کتاب (title) در metadata.json لازم است.", path: "metadata.json" });

  const gradeRaw = record.gradeLevel ?? record.grade;
  const grade = typeof gradeRaw === "number" ? String(gradeRaw) : asOptionalString(gradeRaw, 4);
  if (grade && (SCHOOL_GRADES as readonly string[]).includes(grade)) {
    meta.gradeLevel = grade;
    const derived = periodForGrade(grade);
    if (derived) meta.educationPeriod = derived;
  } else {
    errors.push({ code: "metadata_grade_invalid", message: "پایه (gradeLevel) باید عددی بین ۱ تا ۱۲ باشد.", path: "metadata.json" });
  }
  const periodRaw = asOptionalString(record.educationPeriod, 40);
  if (periodRaw) {
    if ((EDUCATION_PERIODS as readonly string[]).includes(periodRaw)) {
      if (meta.gradeLevel && periodForGrade(meta.gradeLevel) !== periodRaw) {
        errors.push({
          code: "metadata_period_mismatch",
          message: "دورهٔ تحصیلی (educationPeriod) با پایهٔ انتخاب‌شده هم‌خوان نیست.",
          path: "metadata.json",
        });
      }
      meta.educationPeriod = periodRaw as PackageMetadata["educationPeriod"];
    } else {
      errors.push({ code: "metadata_period_invalid", message: "مقدار educationPeriod نامعتبر است.", path: "metadata.json" });
    }
  }
  const subject = asOptionalString(record.subject, 80);
  if (subject) meta.subject = subject;
  else errors.push({ code: "metadata_subject_missing", message: "درس/موضوع (subject) در metadata.json لازم است.", path: "metadata.json" });

  const kindRaw = asOptionalString(record.kind, 30) ?? "supplementary";
  if (["official", "supplementary", "handout", "other"].includes(kindRaw)) {
    meta.kind = kindRaw as PackageMetadata["kind"];
  } else {
    errors.push({ code: "metadata_kind_invalid", message: "نوع منبع (kind) نامعتبر است.", path: "metadata.json" });
  }

  const branchRaw = asOptionalString(record.studyBranch ?? record.branch, 40);
  if (branchRaw) {
    if ((STUDY_BRANCHES as readonly string[]).includes(branchRaw)) meta.studyBranch = branchRaw;
    else errors.push({ code: "metadata_branch_invalid", message: "شاخهٔ تحصیلی (studyBranch) نامعتبر است.", path: "metadata.json" });
  }
  const field = asOptionalString(record.studyField, 80);
  if (field) meta.studyField = field;

  meta.edition = asOptionalString(record.edition, 40) ?? "1";
  meta.author = asOptionalString(record.author, 160);
  meta.publisher = asOptionalString(record.publisher, 160);
  meta.sourceLabel = asOptionalString(record.sourceLabel ?? record.source, 160) ?? "";
  meta.licenseNote = asOptionalString(record.licenseNote ?? record.license, 500) ?? "";
  meta.description = asOptionalString(record.description, 4000) ?? "";
  const sourceUrl = asOptionalString(record.sourceUrl, 500);
  if (sourceUrl) {
    try {
      const url = new URL(sourceUrl);
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
      meta.sourceUrl = url.toString();
    } catch {
      errors.push({ code: "metadata_source_url_invalid", message: "نشانی منبع (sourceUrl) معتبر نیست.", path: "metadata.json" });
    }
  }
  const contentFileRaw = asOptionalString(record.contentFile, 200);
  if (contentFileRaw) {
    const normalized = normalizeRelativePath(contentFileRaw);
    if (normalized) meta.contentFile = normalized;
    else errors.push({ code: "metadata_content_file_invalid", message: "مسیر contentFile نامعتبر است.", path: "metadata.json" });
  }
  return meta;
}

const EXTERNAL_IMAGE_PATTERN = /^(?:https?:|data:|file:|\/\/|blob:)/i;

interface ResolvedImageRef {
  raw: string;
  alt: string;
  caption: string;
  kind: "local" | "external" | "invalid";
  resolvedPath: string | null;
}

export function extractImageRefs(content: string, baseDir: string): ResolvedImageRef[] {
  const refs: ResolvedImageRef[] = [];
  const pattern = /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    const alt = (match[1] ?? "").trim();
    const raw = (match[2] ?? "").trim();
    const caption = (match[3] ?? "").trim();
    if (!raw) continue;
    if (EXTERNAL_IMAGE_PATTERN.test(raw)) {
      refs.push({ raw, alt, caption, kind: "external", resolvedPath: null });
      continue;
    }
    const withoutAnchor = raw.split("#")[0]?.split("?")[0] ?? raw;
    let decoded = withoutAnchor;
    try {
      decoded = decodeURIComponent(withoutAnchor);
    } catch {
      decoded = withoutAnchor;
    }
    const joined = baseDir ? `${baseDir}/${decoded}` : decoded;
    const resolved = normalizeRelativePath(joined);
    if (!resolved) {
      refs.push({ raw, alt, caption, kind: "invalid", resolvedPath: null });
      continue;
    }
    refs.push({ raw, alt, caption, kind: "local", resolvedPath: resolved });
  }
  return refs;
}

function markdownImageRefsInContent(
  chapters: Array<{ title: string; lessons: Array<{ title: string; content: string }> }>,
  baseDir: string,
): PackageChapter[] {
  return chapters.map((chapter) => ({
    title: chapter.title,
    lessons: chapter.lessons.map((lesson) => {
      const refs = extractImageRefs(lesson.content, baseDir);
      return {
        title: lesson.title,
        content: lesson.content,
        page: null,
        images: refs.map((ref) => ({
          path: ref.resolvedPath ?? ref.raw,
          alt: ref.alt,
          caption: ref.caption,
          status: ref.kind === "local" ? ("missing" as const) : ref.kind === "external" ? ("external" as const) : ("missing" as const),
        })),
      };
    }),
  }));
}

function canonicalContentHash(input: {
  metadata: Partial<PackageMetadata>;
  chapters: PackageChapter[];
  images: PackageImage[];
}): string {
  const normalized = {
    metadata: {
      title: input.metadata.title ?? "",
      gradeLevel: input.metadata.gradeLevel ?? "",
      subject: input.metadata.subject ?? "",
      kind: input.metadata.kind ?? "",
      edition: input.metadata.edition ?? "",
      author: input.metadata.author ?? "",
      publisher: input.metadata.publisher ?? "",
    },
    chapters: input.chapters.map((chapter) => ({
      title: chapter.title,
      lessons: chapter.lessons.map((lesson) => ({
        title: lesson.title,
        content: lesson.content.replace(/\r\n?/g, "\n").trim(),
      })),
    })),
    images: [...input.images].map((image) => `${image.path}:${image.sha256}`).sort(),
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

async function parseZipPackage(buffer: Buffer, filename: string, forcedContentFile?: string): Promise<ParsedSchoolPackage> {
  const rawEntries = await readZipEntries(buffer);
  const entries = stripSingleRootFolder(rawEntries);
  const warnings: PackageWarning[] = [];
  const errors: PackageError[] = [];
  const files: ParsedSchoolPackage["files"] = [];
  let sourceSha256 = sha256Hex(buffer);

  const byPath = new Map<string, Buffer>();
  for (const entry of entries) byPath.set(entry.name, entry.buffer);

  const metadataBuffer = byPath.get("metadata.json");
  let metadata: ParsedSchoolPackage["metadata"] = { source: "none" };
  if (metadataBuffer) {
    metadata = parseMetadataJson(metadataBuffer, errors, warnings);
    files.push({ path: "metadata.json", bytes: metadataBuffer.length, kind: "metadata" });
  } else {
    warnings.push({ code: "metadata_missing", message: "metadata.json وجود ندارد؛ مشخصات کتاب را مدیر وارد می‌کند." });
  }

  const contentCandidates = [...byPath.keys()]
    .filter((path) => {
      const ext = extensionOf(path);
      return TEXT_EXTENSIONS.has(ext) && path !== "metadata.json";
    })
    .sort();
  let contentFile: string | null = null;
  if (forcedContentFile) {
    if (!contentCandidates.includes(forcedContentFile)) {
      errors.push({
        code: "content_file_missing",
        message: `فایل محتوای انتخاب‌شده (${forcedContentFile}) در بسته پیدا نشد یا نوع آن Markdown/JSON نیست.`,
        path: forcedContentFile,
      });
    } else {
      contentFile = forcedContentFile;
    }
  } else if (metadata.contentFile) {
    if (!contentCandidates.includes(metadata.contentFile)) {
      errors.push({
        code: "content_file_missing",
        message: `فایل محتوای انتخاب‌شده (${metadata.contentFile}) در بسته پیدا نشد یا نوع آن Markdown/JSON نیست.`,
        path: metadata.contentFile,
      });
    } else {
      contentFile = metadata.contentFile;
    }
  } else if (contentCandidates.length === 1) {
    contentFile = contentCandidates[0]!;
  } else if (contentCandidates.length === 0) {
    errors.push({ code: "content_missing", message: "در بسته هیچ فایل Markdown یا JSON برای محتوای کتاب پیدا نشد." });
  } else if (byPath.has("book.md")) {
    contentFile = "book.md";
  } else if (byPath.has("content.json")) {
    contentFile = "content.json";
  } else {
    errors.push({
      code: "content_ambiguous",
      message: "چند فایل متنی در بسته وجود دارد؛ فایل اصلی محتوا (contentFile) را مشخص کنید.",
    });
  }

  const images: PackageImage[] = [];
  const imageBytes = new Map<string, Buffer>();
  for (const [path, entryBuffer] of byPath) {
    if (path === "metadata.json") continue;
    const ext = extensionOf(path);
    if (IMAGE_EXTENSIONS.has(ext)) {
      const validation = validateImageBuffer(entryBuffer, ext);
      if (!validation.ok) {
        errors.push({ code: "image_invalid", message: `تصویر «${path}»: ${validation.reason}`, path });
        continue;
      }
      images.push({
        path,
        mime: validation.mime,
        bytes: entryBuffer.length,
        sha256: validation.sha256,
        width: validation.width,
        height: validation.height,
      });
      imageBytes.set(path, entryBuffer);
      files.push({ path, bytes: entryBuffer.length, kind: "image" });
    } else if (TEXT_EXTENSIONS.has(ext)) {
      if (entryBuffer.length > ZIP_LIMITS.maxContentTextBytes) {
        errors.push({ code: "text_too_large", message: `فایل متنی «${path}» بیش از سقف مجاز است.`, path });
        continue;
      }
      files.push({ path, bytes: entryBuffer.length, kind: "text" });
    }
  }

  let chapters: PackageChapter[] = [];
  let totalContentBytes = 0;
  if (contentFile) {
    const contentBuffer = byPath.get(contentFile);
    if (!contentBuffer) {
      errors.push({ code: "content_missing", message: "فایل محتوای کتاب در بسته پیدا نشد.", path: contentFile });
    } else {
      const ext = extensionOf(contentFile);
      const parsed = await parseSchoolImport({
        filename: contentFile,
        buffer: contentBuffer,
      }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "خواندن محتوای کتاب ناموفق بود.";
        errors.push({ code: "content_parse_failed", message, path: contentFile });
        return null;
      });
      if (parsed && (parsed.format === "markdown" || parsed.format === "json")) {
        const baseDir = contentFile.includes("/") ? contentFile.slice(0, contentFile.lastIndexOf("/")) : "";
        const baseChapters = parsed.chapters.map((chapter) => ({
          title: chapter.title,
          lessons: chapter.lessons.map((lesson) => ({ title: lesson.title, content: lesson.content })),
        }));
        chapters = markdownImageRefsInContent(baseChapters, baseDir);
        totalContentBytes = chapters.reduce(
          (sum, chapter) => sum + chapter.lessons.reduce((inner, lesson) => inner + Buffer.byteLength(lesson.content, "utf8"), 0),
          0,
        );
        const usedPaths = new Set<string>();
        for (const chapter of chapters) {
          for (const lesson of chapter.lessons) {
            for (const image of lesson.images) {
              if (image.status === "external") {
                warnings.push({
                  code: "external_image",
                  message: `تصویر بیرونی (${image.path}) به‌صورت خودکار دریافت نمی‌شود و باید دستی بررسی شود.`,
                  path: image.path,
                });
                continue;
              }
              const found = images.some((item) => item.path === image.path);
              if (!found) {
                const invalidRef = extractImageRefs(lesson.content, baseDir).some(
                  (ref) => ref.kind === "invalid" && ref.raw === image.path,
                );
                if (invalidRef) {
                  errors.push({
                    code: "image_path_invalid",
                    message: `مسیر تصویر در محتوا نامعتبر است یا از ریشهٔ بسته خارج می‌شود: ${image.path}`,
                    path: image.path,
                  });
                } else {
                  errors.push({
                    code: "image_missing",
                    message: `تصویر ارجاع‌شده در محتوا در بسته پیدا نشد: ${image.path}`,
                    path: image.path,
                  });
                }
                continue;
              }
              image.status = "ok";
              usedPaths.add(image.path);
            }
          }
        }
        for (const image of images) {
          if (!usedPaths.has(image.path)) {
            warnings.push({ code: "image_unused", message: `تصویر «${image.path}» در محتوا استفاده نشده است.`, path: image.path });
          }
        }
      }
    }
  }
  if (chapters.length === 0 && errors.length === 0) {
    errors.push({ code: "content_empty", message: "در فایل محتوا هیچ فصل یا درسی پیدا نشد." });
  }

  const uniqueImages = [...new Map(images.map((image) => [image.sha256, image])).values()];
  const totalContentBytesAll = totalContentBytes + uniqueImages.reduce((sum, image) => sum + image.bytes, 0);
  return {
    format: "zip",
    contentFile,
    contentCandidates,
    needsContentSelection: errors.some((error) => error.code === "content_ambiguous"),
    metadata,
    chapters,
    images: uniqueImages,
    files,
    warnings,
    errors,
    contentHash: canonicalContentHash({ metadata, chapters, images: uniqueImages }),
    totalContentBytes: totalContentBytesAll,
    imageBytes,
    sourceSha256,
  };
}

async function parseSingleFile(filename: string, buffer: Buffer): Promise<ParsedSchoolPackage> {
  const ext = extensionOf(filename);
  const warnings: PackageWarning[] = [];
  const errors: PackageError[] = [];
  let parsed: Awaited<ReturnType<typeof parseSchoolImport>>;
  try {
    parsed = await parseSchoolImport({ filename, buffer });
  } catch (error) {
    throw error instanceof Error ? error : badRequest("خواندن فایل ورودی ناموفق بود.");
  }
  const matches = parsed.chapters.map((chapter) => ({
    title: chapter.title,
    lessons: chapter.lessons.map((lesson) => ({ title: lesson.title, content: lesson.content })),
  }));
  const chapters = markdownImageRefsInContent(matches, "");
  for (const chapter of chapters) {
    for (const lesson of chapter.lessons) {
      for (const image of lesson.images) {
        if (image.status === "external") {
          warnings.push({ code: "external_image", message: `تصویر بیرونی (${image.path}) به‌صورت خودکار دریافت نمی‌شود.`, path: image.path });
        } else {
          // ایمپورت تک‌فایلی بستهٔ تصویر ندارد؛ لینک محلی گم‌شده هشدار غیرمسدودکننده است.
          warnings.push({ code: "image_unresolved_single_file", message: `تصویر محلی «${image.path}» در ایمپورت تک‌فایلی همراه نیست.`, path: image.path });
          image.status = "missing";
        }
      }
    }
  }
  const metadata: ParsedSchoolPackage["metadata"] = { source: "none" };
  const fallbackTitle = filename.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
  if (fallbackTitle) metadata.title = fallbackTitle.slice(0, 200);
  const totalContentBytes = chapters.reduce(
    (sum, chapter) => sum + chapter.lessons.reduce((inner, lesson) => inner + Buffer.byteLength(lesson.content, "utf8"), 0),
    0,
  );
  return {
    format: parsed.format,
    contentFile: filename,
    contentCandidates: [filename],
    needsContentSelection: false,
    metadata,
    chapters,
    images: [],
    files: [{ path: filename, bytes: buffer.length, kind: "text" }],
    warnings,
    errors,
    contentHash: canonicalContentHash({ metadata, chapters, images: [] }),
    totalContentBytes,
    imageBytes: new Map(),
    sourceSha256: sha256Hex(buffer),
  };
}

/** ورودی اصلی: ZIP را با اعتبارسنجی کامل باز می‌کند؛ فایل‌های تک‌فایلی مجاز قدیمی هم پشتیبانی می‌شوند. */
export async function parseSchoolPackage(input: {
  filename: string;
  buffer: Buffer;
  contentFile?: string;
}): Promise<ParsedSchoolPackage> {
  if (!input.buffer || input.buffer.length === 0) throw badRequest("فایل ورودی خالی است.");
  const ext = extensionOf(input.filename);
  if (isZipMagic(input.buffer) || ext === "zip") {
    let forced: string | undefined;
    if (input.contentFile) {
      const selected = normalizeRelativePath(input.contentFile);
      if (!selected) throw badRequest("مسیر فایل محتوای انتخاب‌شده نامعتبر است.");
      forced = selected;
    }
    const parsed = await parseZipPackage(input.buffer, input.filename, forced);
    if (!forced && parsed.needsContentSelection) {
      // انتخاب contentFile از بخش approve هم قابل انجام است؛ اینجا فقط پیش‌نمایش برمی‌گردد.
      return parsed;
    }
    return parsed;
  }
  if (["md", "markdown", "json", "html", "htm", "pdf"].includes(ext)) {
    return parseSingleFile(input.filename, input.buffer);
  }
  throw badRequest("فرمت فایل پشتیبانی نمی‌شود؛ بستهٔ ZIP یا فایل Markdown/JSON/HTML/PDF بفرستید.");
}

/** اعتبارسنجی فیلدهای متادیتای نهایی (پس از اصلاح مدیر) برای ایجاد/جایگزینی کتاب. */
export function validateFinalMetadata(input: {
  title: string;
  gradeLevel: string;
  educationPeriod: string;
  subject: string;
  kind: string;
  studyBranch: string | null;
  studyField: string | null;
  edition: string;
  sourceUrl: string | null;
}): PackageError[] {
  const errors: PackageError[] = [];
  if (input.title.trim().length < 2) errors.push({ code: "title_invalid", message: "عنوان کتاب لازم است." });
  if (!(SCHOOL_GRADES as readonly string[]).includes(input.gradeLevel)) {
    errors.push({ code: "grade_invalid", message: "پایهٔ کتاب نامعتبر است." });
  }
  const derived = periodForGrade(input.gradeLevel);
  if (!(EDUCATION_PERIODS as readonly string[]).includes(input.educationPeriod) || (derived && derived !== input.educationPeriod)) {
    errors.push({ code: "period_invalid", message: "دورهٔ تحصیلی با پایه هم‌خوان نیست." });
  }
  if (!["official", "supplementary", "handout", "other"].includes(input.kind)) {
    errors.push({ code: "kind_invalid", message: "نوع منبع نامعتبر است." });
  }
  if (input.studyBranch && !(STUDY_BRANCHES as readonly string[]).includes(input.studyBranch)) {
    errors.push({ code: "branch_invalid", message: "شاخهٔ تحصیلی نامعتبر است." });
  }
  if (input.sourceUrl) {
    try {
      const url = new URL(input.sourceUrl);
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
    } catch {
      errors.push({ code: "source_url_invalid", message: "نشانی منبع معتبر نیست." });
    }
  }
  if (input.edition.trim().length < 1 || input.edition.trim().length > 40) {
    errors.push({ code: "edition_invalid", message: "ویرایش کتاب لازم است." });
  }
  return errors;
}

export const __test = { readZipEntries, stripSingleRootFolder, normalizeEntryName };
