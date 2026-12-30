import { Jimp, JimpMime } from "jimp";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { createWorker, type Worker } from "tesseract.js";
import { badRequest, ProblemError, problem } from "./problem.js";

/**
 * استخراج متن از فایل آپلودی (متنی، PDF، Word و تصویر) برای ساخت material_chunks.
 * نوع فایل از پسوند + امضای باینری (magic bytes) تعیین می‌شود؛ mime ارسالی کلاینت قابل اعتماد نیست.
 * PDF به‌صورت صفحه‌به‌صفحه خوانده می‌شود تا شماره صفحه هر تکه برای ارجاع منبع
 * بماند؛ PDF اسکن‌شده بدون لایه متن با رندر صفحه و OCR خوانده می‌شود (فاز ۳).
 */
export type MaterialKind = "text" | "pdf" | "docx" | "image";

export interface ExtractedUpload {
  kind: MaterialKind;
  /** mime استاندارد بر اساس نوع واقعی فایل، نه هدر کلاینت */
  mime: string;
  text: string;
  /** متن هر صفحه PDF (فقط برای PDF) تا تکه‌ها شماره صفحه داشته باشند. */
  pages?: Array<{ page: number; text: string }>;
  /** تعداد کل صفحه‌های PDF (فقط برای PDF). */
  pageCount?: number;
}

/** گزینه‌های مسیر PDF اسکن‌شده؛ از تنظیم‌های زمان‌اجرای ادمین می‌آیند. */
export interface ExtractOptions {
  scannedPdfOcrEnabled?: boolean;
  scannedPdfMaxPages?: number;
  /** سرویس OCR خارجی سازگار با OpenAI (اختیاری)؛ اگر نباشد OCR محلی اجرا می‌شود. */
  ocrProvider?: { baseUrl: string; apiKey: string; model: string } | null;
}

/** چند صفحه PDF در هر دور رندر و OCR شود تا حافظه با فایل‌های پرصفحه بالا نزند. */
const SCANNED_PDF_BATCH = 10;

/** دستور به مدل بینایی برای OCR؛ فقط متن خالص می‌خواهیم. */
const OCR_PROMPT =
  "متن این تصویر را دقیق و کامل بنویس. فقط متن را برگردان، بدون توضیح. اگر متن فارسی است فارسی بنویس.";

export interface UploadSource {
  filename: string;
  buffer: Buffer;
  /** پوشه کش داده‌های زبان OCR؛ از STORAGE_DIR مشتق می‌شود تا بین ری‌استارت‌ها بماند */
  ocrCacheDir: string;
}

/** سقف متن استخراج‌شده؛ بیشتر از این یعنی فایل باید به بخش‌های کوچک‌تر تقسیم شود. */
export const MAX_EXTRACTED_CHARS = 2_000_000;

/** سقف حجم فایل ورودی برای جلوگیری از مصرف حافظهٔ زیاد در پردازش PDF/OCR/Whisper. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** بالای این اطمینان (۰ تا ۱۰۰)، خوانش مستقیم پذیرفته می‌شود و چرخش‌های دیگر امتحان نمی‌شوند. */
const OCR_ACCEPT_CONFIDENCE = 60;
/** پایین‌تر از این اطمینان، متن تصویر ناخواناست و فایل با پیام روشن رد می‌شود، نه اینکه متن آشغال به‌عنوان ماده آماده شود. */
const OCR_MIN_CONFIDENCE = 50;

const EXTENSIONS: Record<string, { kind: MaterialKind; mime: string }> = {
  txt: { kind: "text", mime: "text/plain" },
  md: { kind: "text", mime: "text/markdown" },
  markdown: { kind: "text", mime: "text/markdown" },
  pdf: { kind: "pdf", mime: "application/pdf" },
  docx: {
    kind: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
  png: { kind: "image", mime: "image/png" },
  webp: { kind: "image", mime: "image/webp" },
};

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
}

/**
 * نوع و mime نمایشی از روی پسوند نام فایل؛ برای شروع آپلود presigned لازم است.
 * صحت واقعی محتوا در زمان استخراج با امضای باینری سنجیده می‌شود، نه این حدس.
 */
export function kindForFilename(filename: string): { kind: MaterialKind; mime: string; ext: string } | null {
  const ext = extensionOf(filename);
  const definition = EXTENSIONS[ext];
  if (!definition || ext.length === 0) return null;
  return { kind: definition.kind, mime: definition.mime, ext };
}

function hasBytes(buffer: Buffer, bytes: number[], offset = 0): boolean {
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

function magicMatches(kind: MaterialKind, ext: string, buffer: Buffer): boolean {
  switch (kind) {
    case "pdf":
      return buffer.length >= 4 && buffer.toString("latin1", 0, 4) === "%PDF";
    case "docx":
      return hasBytes(buffer, [0x50, 0x4b, 0x03, 0x04]);
    case "image":
      if (ext === "jpg" || ext === "jpeg") return hasBytes(buffer, [0xff, 0xd8, 0xff]);
      if (ext === "png") return hasBytes(buffer, [0x89, 0x50, 0x4e, 0x47]);
      if (ext === "webp") {
        return (
          buffer.length >= 12 &&
          buffer.toString("latin1", 0, 4) === "RIFF" &&
          buffer.toString("latin1", 8, 12) === "WEBP"
        );
      }
      return false;
    case "text":
      return !buffer.includes(0);
  }
}

function requireText(text: string, emptyDetail: string): string {
  if (!text.trim()) throw badRequest(emptyDetail);
  if (text.length > MAX_EXTRACTED_CHARS) {
    throw badRequest("متن استخراج‌شده بیش از حد طولانی است؛ فایل را به بخش‌های کوچک‌تر تقسیم کنید.");
  }
  return text;
}

interface PdfPagesResult {
  pages: Array<{ page: number; text: string }>;
  total: number;
}

/**
 * متن PDF صفحه‌به‌صفحه؛ اگر هیچ صفحه‌ای لایه متن نداشته باشد (اسکن تصویری)،
 * صفحه‌ها با `getScreenshot` به PNG رندر و با همان OCR تصویر خوانده می‌شوند.
 * سقف صفحه اسکن‌شده از تنظیم ادمین می‌آید تا پردازش هم‌زمان بی‌نهایت طول نکشد.
 */
async function extractPdfPages(source: UploadSource, options: ExtractOptions): Promise<PdfPagesResult> {
  const scannedEnabled = options.scannedPdfOcrEnabled ?? true;
  const scannedMaxPages = options.scannedPdfMaxPages ?? 10;
  const parser = new PDFParse({ data: source.buffer });
  try {
    const result = await parser.getText();
    const textPages = result.pages
      .map((page) => ({ page: page.num, text: page.text.trim() }))
      .filter((page) => page.text.length > 0);
    if (textPages.length > 0) return { pages: textPages, total: result.total };

    if (!scannedEnabled) {
      throw badRequest(
        "از این PDF متن قابل استخراج پیدا نشد؛ اگر فایل اسکن تصویری است، صفحه‌ها را به‌صورت تصویر آپلود کنید.",
      );
    }
    if (result.total > scannedMaxPages) {
      throw badRequest(
        `این PDF اسکن‌شده ${result.total} صفحه دارد و پردازش خودکار تا ${scannedMaxPages} صفحه در هر فایل پشتیبانی می‌شود؛ فایل را به بخش‌های کوچک‌تر تقسیم کنید.`,
      );
    }

    // همهٔ صفحه‌ها در دسته‌های کوچک رندر و OCR می‌شوند؛ فایل ۱۷۳ صفحه‌ای هم کامل
    // خوانده می‌شود بدون اینکه همهٔ تصویرها یک‌جا در حافظه بمانند.
    const ocrPages: Array<{ page: number; text: string }> = [];
    for (let start = 1; start <= result.total; start += SCANNED_PDF_BATCH) {
      const end = Math.min(start + SCANNED_PDF_BATCH - 1, result.total);
      const shots = await parser.getScreenshot({
        imageBuffer: true,
        desiredWidth: 1600,
        first: start,
        last: end,
      });
      const ordered = [...shots.pages].sort((a, b) => a.pageNumber - b.pageNumber);
      for (const shot of ordered) {
        const ocr = await ocrImage(Buffer.from(shot.data), source.ocrCacheDir, options.ocrProvider);
        // صفحه ناخوانا (اطمینان زیر آستانه تصویر) بی‌متن می‌ماند، نه اینکه متن آشغال وارد جزوه شود.
        if (ocr.confidence !== null && ocr.confidence < OCR_MIN_CONFIDENCE) continue;
        const text = ocr.text.trim();
        if (text.length > 0) ocrPages.push({ page: shot.pageNumber, text });
      }
    }
    if (ocrPages.length === 0) {
      throw badRequest(
        "از این PDF متن قابل استخراج پیدا نشد؛ اگر فایل اسکن تصویری است، صفحه‌ها را واضح‌تر و به‌صورت تصویر آپلود کنید.",
      );
    }
    return { pages: ocrPages, total: result.total };
  } catch (error) {
    if (error instanceof ProblemError) throw error;
    throw badRequest("خواندن این فایل PDF ممکن نشد؛ فایل خراب یا رمزدار است.");
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function extractDocxText(buffer: Buffer): Promise<string> {
  try {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  } catch {
    throw badRequest("خواندن این فایل Word ممکن نشد؛ فایل خراب است.");
  }
}

// یک ورکر OCR تنبل و اشتراکی؛ فراخوانی‌ها صف می‌شوند تا یک ورکر دو کار هم‌زمان نگیرد.
let ocrWorker: Promise<Worker> | null = null;
let ocrChain: Promise<unknown> = Promise.resolve();

function getOcrWorker(cacheDir: string): Promise<Worker> {
  if (!ocrWorker) {
    ocrWorker = createWorker(["fas", "eng"], 1, { cachePath: cacheDir }).catch((error: unknown) => {
      ocrWorker = null;
      throw error;
    });
  }
  return ocrWorker;
}

interface OcrResult {
  text: string;
  confidence: number | null;
}

async function recognizeOnce(worker: Worker, buffer: Buffer): Promise<OcrResult> {
  const { data } = await worker.recognize(buffer);
  return {
    text: data.text,
    confidence: typeof data.confidence === "number" ? data.confidence : null,
  };
}

async function rotateForOcr(buffer: Buffer, degrees: number): Promise<Buffer> {
  const image = await Jimp.read(buffer);
  image.rotate(degrees);
  return image.getBuffer(JimpMime.jpeg);
}

function imageMime(buffer: Buffer): string {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 4 && buffer.toString("latin1", 0, 4) === "RIFF") return "image/webp";
  return "image/png";
}

/** OCR با سرویس سازگار با OpenAI؛ خطا یعنی فراخواننده به OCR محلی برمی‌گردد. */
async function ocrWithProvider(
  buffer: Buffer,
  provider: { baseUrl: string; apiKey: string; model: string },
): Promise<string> {
  const baseUrl = provider.baseUrl.trim().replace(/\/$/, "");
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(provider.apiKey.trim().length > 0 ? { authorization: `Bearer ${provider.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: provider.model,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: OCR_PROMPT },
            {
              type: "image_url",
              image_url: { url: `data:${imageMime(buffer)};base64,${buffer.toString("base64")}` },
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`OCR provider HTTP ${response.status}`);
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? "";
}

async function ocrImage(
  buffer: Buffer,
  cacheDir: string,
  provider?: ExtractOptions["ocrProvider"],
): Promise<OcrResult> {
  if (provider && provider.baseUrl.trim().length > 0) {
    try {
      const text = await ocrWithProvider(buffer, provider);
      if (text.trim().length > 0) return { text, confidence: null };
    } catch {
      // سرویس خارجی خطا داد: همان OCR محلی به‌عنوان پشتیبان اجرا می‌شود.
    }
  }
  const run = async (): Promise<OcrResult> => {
    const worker = await getOcrWorker(cacheDir);
    let best = await recognizeOnce(worker, buffer);
    // عکس چرخیده (۹۰/۱۸۰/۲۷۰ درجه) در حالت پیش‌فرض آشغال خوانده می‌شود و AUTO_OSD در
    // tesseract.js برایش متن خالی برمی‌گرداند (issueهای #940 و #1084)؛ پس چرخش واقعی
    // را امتحان می‌کنیم و بر اساس اطمینان OCR بهترین خوانش را نگه می‌داریم.
    if (best.confidence === null || best.confidence < OCR_ACCEPT_CONFIDENCE) {
      for (const degrees of [90, 180, 270]) {
        try {
          const candidate = await recognizeOnce(worker, await rotateForOcr(buffer, degrees));
          if (
            candidate.confidence !== null &&
            (best.confidence === null || candidate.confidence > best.confidence)
          ) {
            best = candidate;
          }
        } catch {
          break;
        }
      }
    }
    return best;
  };
  const current = ocrChain.then(run, run);
  ocrChain = current.catch(() => undefined);
  return current;
}

export async function extractUploadText(
  source: UploadSource,
  options: ExtractOptions = {},
): Promise<ExtractedUpload> {
  if (source.buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw badRequest("فایل بزرگ‌تر از حد مجاز است؛ آن را به بخش‌های کوچک‌تر تقسیم کنید.");
  }
  const ext = extensionOf(source.filename);
  const definition = EXTENSIONS[ext];
  if (!definition) {
    throw badRequest("این نوع فایل پشتیبانی نمی‌شود؛ فایل متنی، PDF، Word یا تصویر ارسال کنید.");
  }
  if (!magicMatches(definition.kind, ext, source.buffer)) {
    if (definition.kind === "text") throw badRequest("فایل باید متن UTF-8 باشد.");
    throw badRequest("محتوای فایل با نوع آن همخوانی ندارد؛ یک فایل سالم ارسال کنید.");
  }

  let text: string;
  let pdfPages: ExtractedUpload["pages"];
  let pdfPageCount: number | undefined;
  switch (definition.kind) {
    case "text":
      text = requireText(
        source.buffer.toString("utf8").replace(/^\uFEFF/, ""),
        "فایل متنی خالی است یا متن خوانا ندارد.",
      );
      break;
    case "pdf": {
      const extractedPdf = await extractPdfPages(source, options);
      pdfPages = extractedPdf.pages;
      pdfPageCount = extractedPdf.total;
      text = requireText(
        extractedPdf.pages.map((page) => page.text).join("\n\n"),
        "از این PDF متن قابل استخراج پیدا نشد؛ اگر فایل اسکن تصویری است، صفحه‌ها را به‌صورت تصویر آپلود کنید.",
      );
      break;
    }
    case "docx":
      text = requireText(
        await extractDocxText(source.buffer),
        "از این فایل Word متن قابل استخراج پیدا نشد.",
      );
      break;
    case "image": {
      let ocr: OcrResult;
      try {
        ocr = await ocrImage(source.buffer, source.ocrCacheDir, options.ocrProvider);
      } catch {
        throw problem({
          status: 503,
          title: "سرویس پردازش فایل",
          detail: "خواندن متن از تصویر در حال حاضر ممکن نیست؛ کمی بعد دوباره تلاش کنید.",
        });
      }
      if (ocr.confidence !== null && ocr.confidence < OCR_MIN_CONFIDENCE) {
        throw badRequest(
          "متن این تصویر خوانا نیست؛ عکس را صاف و مستقیم بگیرید تا نوشته‌ها واضح در کادر باشند و دوباره آپلود کنید.",
        );
      }
      text = requireText(
        ocr.text,
        "از این تصویر متن خوانده نشد؛ تصویر واضح‌تری با نور بهتر آپلود کنید.",
      );
      break;
    }
  }

  return {
    kind: definition.kind,
    mime: definition.mime,
    text,
    ...(pdfPages ? { pages: pdfPages, pageCount: pdfPageCount } : {}),
  };
}
