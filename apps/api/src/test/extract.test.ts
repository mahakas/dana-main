import { describe, expect, it } from "vitest";
import { extractUploadText } from "../lib/extract.js";
import { makeDocxBuffer, makePdfBuffer } from "./helpers.js";

const OCR_CACHE = "/tmp/opencode/dana-extract-test-tessdata";

/** یک PNG واقعی ۱×۱ برای تست مسیر تصویر. */
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

const OCR_PROVIDER = { baseUrl: "https://ocr.example.com/v1", apiKey: "test-key", model: "vision-test" };

describe("استخراج متن فایل آپلودی", () => {
  it("txt با BOM خوانده می‌شود و BOM حذف می‌شود", async () => {
    const buffer = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from("متن ریاضی جلسه اول", "utf8"),
    ]);
    const result = await extractUploadText({ filename: "a.txt", buffer, ocrCacheDir: OCR_CACHE });
    expect(result.kind).toBe("text");
    expect(result.text).toBe("متن ریاضی جلسه اول");
  });

  it("پسوند markdown به‌عنوان متن پذیرفته می‌شود", async () => {
    const result = await extractUploadText({
      filename: "notes.markdown",
      buffer: Buffer.from("# تیتر\n\nمتن درس", "utf8"),
      ocrCacheDir: OCR_CACHE,
    });
    expect(result.kind).toBe("text");
    expect(result.mime).toBe("text/markdown");
    expect(result.text).toContain("متن درس");
  });

  it("PDF متنی لایه متن آن استخراج می‌شود", async () => {
    const result = await extractUploadText({
      filename: "a.pdf",
      buffer: makePdfBuffer("Hello DanaEXAM 123"),
      ocrCacheDir: OCR_CACHE,
    });
    expect(result.kind).toBe("pdf");
    expect(result.text).toContain("Hello DanaEXAM 123");
  });

  it("PDF اسکن‌شده بدون لایه متن با پیام روشن رد می‌شود", async () => {
    await expect(
      extractUploadText(
        { filename: "scan.pdf", buffer: makePdfBuffer(""), ocrCacheDir: OCR_CACHE },
        // مسیر OCR واقعی در تست جداگانه مواد (با OCR ساختگی) پوشانده می‌شود؛ اینجا فقط دروازه رد شدن سنجیده می‌شود.
        { scannedPdfOcrEnabled: false },
      ),
    ).rejects.toThrow(/متن قابل استخراج پیدا نشد/);
  });

  it("PDF متنی صفحه و تعداد صفحه را برمی‌گرداند", async () => {
    const result = await extractUploadText({
      filename: "a.pdf",
      buffer: makePdfBuffer("Hello page one"),
      ocrCacheDir: OCR_CACHE,
    });
    expect(result.pageCount).toBe(1);
    expect(result.pages).toEqual([{ page: 1, text: "Hello page one" }]);
  });

  it("با OCR خارجی، متن تصویر از provider خوانده می‌شود", async () => {
    const original = global.fetch;
    let calledUrl = "";
    global.fetch = (async (url: string | URL | Request) => {
      calledUrl = String(url);
      return new Response(JSON.stringify({ choices: [{ message: { content: "متن از سرویس OCR" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      const result = await extractUploadText(
        { filename: "a.png", buffer: TINY_PNG, ocrCacheDir: OCR_CACHE },
        { ocrProvider: OCR_PROVIDER },
      );
      expect(result.text).toBe("متن از سرویس OCR");
      expect(calledUrl).toBe("https://ocr.example.com/v1/chat/completions");
    } finally {
      global.fetch = original;
    }
  });

  it("PDF اسکن‌شده با OCR خارجی صفحه‌به‌صفحه پردازش می‌شود", async () => {
    const original = global.fetch;
    let calls = 0;
    global.fetch = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ choices: [{ message: { content: `صفحهٔ ${calls}` } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      const result = await extractUploadText(
        { filename: "scan.pdf", buffer: makePdfBuffer(""), ocrCacheDir: OCR_CACHE },
        { scannedPdfMaxPages: 300, ocrProvider: OCR_PROVIDER },
      );
      expect(calls).toBe(1);
      expect(result.text).toContain("صفحهٔ 1");
      expect(result.pageCount).toBe(1);
    } finally {
      global.fetch = original;
    }
  });

  it("PDF اسکن‌شده بیش از سقف ایمنی با پیام روشن رد می‌شود", async () => {
    await expect(
      extractUploadText(
        { filename: "scan.pdf", buffer: makePdfBuffer(""), ocrCacheDir: OCR_CACHE },
        { scannedPdfMaxPages: 0 },
      ),
    ).rejects.toThrow(/پردازش خودکار/);
  });

  it("Word متنش استخراج می‌شود", async () => {
    const result = await extractUploadText({
      filename: "a.docx",
      buffer: makeDocxBuffer(["مشتق تابع یعنی سرعت تغییر", "انتگرال مساحت زیر منحنی است"]),
      ocrCacheDir: OCR_CACHE,
    });
    expect(result.kind).toBe("docx");
    expect(result.text).toContain("مشتق تابع یعنی سرعت تغییر");
    expect(result.text).toContain("انتگرال مساحت زیر منحنی است");
  });

  it("محتوای ناهمخوان با پسوند رد می‌شود", async () => {
    await expect(
      extractUploadText({
        filename: "fake.pdf",
        buffer: Buffer.from("این فایل PDF نیست", "utf8"),
        ocrCacheDir: OCR_CACHE,
      }),
    ).rejects.toThrow(/همخوانی ندارد/);
    await expect(
      extractUploadText({
        filename: "fake.docx",
        buffer: Buffer.from("این فایل Word نیست", "utf8"),
        ocrCacheDir: OCR_CACHE,
      }),
    ).rejects.toThrow(/همخوانی ندارد/);
  });

  it("پسوند پشتیبانی‌نشده و فایل متنی خالی رد می‌شوند", async () => {
    await expect(
      extractUploadText({
        filename: "a.exe",
        buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
        ocrCacheDir: OCR_CACHE,
      }),
    ).rejects.toThrow(/پشتیبانی نمی‌شود/);
    await expect(
      extractUploadText({
        filename: "empty.txt",
        buffer: Buffer.from("   \n  ", "utf8"),
        ocrCacheDir: OCR_CACHE,
      }),
    ).rejects.toThrow(/خالی است/);
  });
});
