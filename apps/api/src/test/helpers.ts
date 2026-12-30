import { randomUUID } from "node:crypto";
import type { Providers } from "@dana/ai";
import type { FastifyInstance } from "fastify";
import { buildApp, type AppOptions } from "../app.js";
import type { Db } from "../db.js";
import { loadEnv, type Env } from "../env.js";
import type { AudioTools } from "../lib/audio.js";
import { MockPaymentProvider } from "../lib/payments/mock.js";
import type { ContentQueue, MaterialQueue, MediaQueue } from "../lib/queue.js";
import type { Transcriber } from "../lib/stt.js";
import type { TtsProvider } from "../lib/tts.js";

export const USER_ID = "11111111-1111-4111-8111-111111111111";
export const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
export const TARGET_USER_ID = "33333333-3333-4333-8333-333333333333";
export const THREAD_ID = "44444444-4444-4444-8444-444444444444";
export const ORDER_ID = "55555555-5555-4555-8555-555555555555";
export const PAYMENT_ID = "66666666-6666-4666-8666-666666666666";
export const MATERIAL_ID = "77777777-7777-4777-8777-777777777777";
export const QUIZ_ID = "88888888-8888-4888-8888-888888888888";
export const QUESTION_ID = "99999999-9999-4999-8999-999999999999";
export const ATTEMPT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const EXAM_PREP_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
export const TOPIC_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
export const FLASHCARD_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
export const MOCK_EXAM_ID = "12121212-1212-4121-8121-121212121212";
export const MOCK_ATTEMPT_ID = "34343434-3434-4343-8343-343434343434";
export const ORAL_EXAM_ID = "56565656-5656-4565-8565-565656565656";
export const PODCAST_ID = "78787878-7878-4787-8787-787878787878";
export const WHITEBOARD_ID = "89898989-8989-4898-9898-898989898989";
export const OTP_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export function makeTestEnv(overrides: NodeJS.ProcessEnv = {}): Env {
  return loadEnv({
    NODE_ENV: "test",
    JWT_SECRET: "test-secret-0123456789abcdef",
    STORAGE_DIR: "/tmp/opencode/dana-api-test-uploads",
    PUBLIC_URL: "http://localhost:3001",
    ...overrides,
  });
}

export function fakeProviders(overrides: Partial<Providers> = {}): Providers {
  return {
    chat: {
      chat: async function* (): AsyncGenerator<string> {
        yield "پاسخ آزمایشی";
      },
    },
    embeddings: {
      embed: async (texts) => texts.map((_, index) => [0.1, 0.2, index]),
    },
    ...overrides,
  };
}

export type FakeHandler = (
  sql: string,
  params: unknown[],
) => { rows: Record<string, unknown>[]; rowCount?: number } | undefined;

export interface FakeQuery {
  sql: string;
  params: unknown[];
}

export type FakeDb = Db & { queries: FakeQuery[] };

/**
 * دیتابیس ساختگی برای تست‌های واحد: هر کوئری با اولین handler مطابق پاسخ داده می‌شود.
 * تست‌هایی که رفتار واقعی Postgres را می‌سنجند با دلیل skip می‌شوند.
 */
export function fakeDb(...handlers: FakeHandler[]): FakeDb {
  const queries: FakeQuery[] = [];
  const db: FakeDb = {
    queries,
    query: async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      for (const handler of handlers) {
        const response = handler(sql, params);
        if (response) {
          return {
            rows: response.rows as unknown as R[],
            rowCount: response.rowCount ?? response.rows.length,
          };
        }
      }
      // زیرساخت رزرو سهمیه در تست‌های نامرتبط با سهمیه به‌صورت پیش‌فرض موفق است؛
      // تست‌های رزرو می‌توانند handler اختصاصی زودتر از این‌ها بدهند.
      if (sql.includes("pg_advisory_xact_lock")) {
        return { rows: [{ pg_advisory_xact_lock: null }] as unknown as R[], rowCount: 1 };
      }
      if (sql.includes("DELETE FROM ai_quota_reservations")) {
        return { rows: [] as unknown as R[], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO ai_quota_reservations")) {
        return { rows: [{ id: randomUUID() }] as unknown as R[], rowCount: 1 };
      }
      throw new Error(`کوئری غیرمنتظره در تست: ${sql}`);
    },
    // تراکنش ساختگی همان دیتابیس را برمی‌گرداند؛ BEGIN/COMMIT واقعی وجود ندارد.
    transaction: async <T>(work: (tx: Db) => Promise<T>): Promise<T> => work(db),
  };
  return db;
}

export interface FakeMaterialQueue extends MaterialQueue {
  extracts: string[];
  backfills: Array<{ materialId: string; userId: string }>;
  rechunks: string[];
}

/** صف جعلی برای تست‌ها: فراخوانی‌ها را ثبت می‌کند و به ردیس وصل نمی‌شود. */
export function fakeQueue(): FakeMaterialQueue {
  const extracts: string[] = [];
  const backfills: Array<{ materialId: string; userId: string }> = [];
  const rechunks: string[] = [];
  return {
    extracts,
    backfills,
    rechunks,
    async enqueueExtract(materialId) {
      extracts.push(materialId);
    },
    async enqueueEmbedBackfill(materialId, userId) {
      backfills.push({ materialId, userId });
    },
    async enqueueRechunk(materialId) {
      rechunks.push(materialId);
    },
    async close() {},
  };
}

export interface FakeMediaQueue extends MediaQueue {
  orals: string[];
  podcasts: string[];
}

/** صف رسانه جعلی برای تست‌ها: فراخوانی‌ها را ثبت می‌کند و به ردیس وصل نمی‌شود. */
export function fakeMediaQueue(): FakeMediaQueue {
  const orals: string[] = [];
  const podcasts: string[] = [];
  return {
    orals,
    podcasts,
    async enqueueOralGrade(examId) {
      orals.push(examId);
    },
    async enqueuePodcast(podcastId) {
      podcasts.push(podcastId);
    },
    async close() {},
  };
}

export interface FakeContentQueue extends ContentQueue {
  examImports: string[];
  schoolImports: string[];
}

/** صف محتوای جعلی برای تست‌های ایمپورت آرشیو (فاز ۹). */
export function fakeContentQueue(): FakeContentQueue {
  const examImports: string[] = [];
  const schoolImports: string[] = [];
  return {
    examImports,
    schoolImports,
    async enqueueExamImport(jobId) {
      examImports.push(jobId);
    },
    async enqueueSchoolImport(jobId) {
      schoolImports.push(jobId);
    },
    async close() {},
  };
}

/** رونویسی ساختگی: متن ثابت برمی‌گرداند و ورودی را ثبت می‌کند. */
export function fakeTranscriber(text = "عدد صحیح یعنی عددهای مثبت و منفی و صفر."): Transcriber & { calls: number } {
  const transcriber: Transcriber & { calls: number } = {
    calls: 0,
    async transcribe() {
      transcriber.calls += 1;
      return text;
    },
  };
  return transcriber;
}

/** صداسازی ساختگی: WAV نامعتبر واقعی ولی کافی برای مسیر ذخیره/مونتاژ ساختگی. */
export function fakeTts(): TtsProvider & { texts: string[] } {
  const tts: TtsProvider & { texts: string[] } = {
    texts: [],
    async synthesize(text) {
      tts.texts.push(text);
      return Buffer.from("RIFF-fake-wav");
    },
  };
  return tts;
}

export function fakeAudioTools(overrides: Partial<AudioTools> = {}): AudioTools {
  return {
    async probeDurationSec() {
      return 12;
    },
    async convertToWav16k(buffer) {
      return buffer;
    },
    async assemblePodcastMp3() {
      return { buffer: Buffer.from("ID3-fake-mp3"), durationSec: 42 };
    },
    ...overrides,
  };
}

export async function makeTestApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = await buildApp({
    env: makeTestEnv(),
    providers: fakeProviders(),
    payment: new MockPaymentProvider("http://localhost:3001"),
    queue: fakeQueue(),
    mediaQueue: fakeMediaQueue(),
    contentQueue: fakeContentQueue(),
    transcriber: fakeTranscriber(),
    tts: fakeTts(),
    audioTools: fakeAudioTools(),
    ...options,
  });
  await app.ready();
  return app;
}

export function tokenFor(app: FastifyInstance, userId: string = USER_ID, role = "student"): string {
  return app.jwt.sign({ sub: userId, role, jti: randomUUID() }, { header: { alg: "HS256", typ: "at+jwt" } });
}

export function bearer(app: FastifyInstance, userId: string = USER_ID, role = "student"): { authorization: string } {
  return { authorization: `Bearer ${tokenFor(app, userId, role)}` };
}

export function userRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: USER_ID,
    name: "سارا",
    phone: "09999000001",
    email: null,
    role: "student",
    is_suspended: false,
    deleted_at: null,
    grade_level: "دوازدهم",
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

export function threadRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: THREAD_ID,
    user_id: USER_ID,
    title: "گفتگوی جدید",
    mode: "step",
    pinned_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    deleted_at: null,
    ...overrides,
  };
}

export function orderRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ORDER_ID,
    user_id: USER_ID,
    plan_id: null,
    kind: "subscription",
    amount_rial: "500000",
    discount_rial: "0",
    total_rial: "500000",
    status: "pending",
    meta: {},
    created_at: "2026-01-01T00:00:00.000Z",
    paid_at: null,
    ...overrides,
  };
}

export function paymentRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: PAYMENT_ID,
    order_id: ORDER_ID,
    provider: "zarinpal",
    status: "callback_received",
    amount_rial: "500000",
    authority: "mock-authority",
    ref_id: null,
    card_pan: null,
    created_at: "2026-01-01T00:00:00.000Z",
    verified_at: null,
    ...overrides,
  };
}

const CRC32_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC32_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP ساده بدون فشرده‌سازی برای ساخت docx حداقلی در تست‌ها. */
function zipStore(entries: Array<[string, string]>): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.from(content, "utf8");
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x800, 8);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

/** ساخت بافر docx حداقلی با پاراگراف‌های داده‌شده (برای تست مسیر آپلود). */
export function makeDocxBuffer(paragraphs: string[]): Buffer {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const body = paragraphs.map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`).join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  return zipStore([
    ["[Content_Types].xml", contentTypes],
    ["_rels/.rels", rels],
    ["word/document.xml", document],
  ]);
}

/** ساخت بافر PDF حداقلی یک‌صفحه‌ای با متن داده‌شده (برای تست مسیر آپلود). */
export function makePdfBuffer(text: string): Buffer {
  const streamText = text ? `BT /F1 24 Tf 72 720 Td (${text}) Tj ET` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${streamText.length} >>\nstream\n${streamText}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "binary");
}

/**
 * ساخت بافر PDF اسکن‌شده حداقلی: یک صفحه با یک تصویر خام تمام‌صفحه و بدون
 * هیچ لایه متنی؛ مسیر OCR اسکن‌شده (رندر صفحه + tesseract) را تمرین می‌دهد.
 */
export function makeScannedPdfBuffer(): Buffer {
  const pixels = Buffer.alloc(8 * 8 * 3, 180);
  const contentStream = Buffer.from("q 612 0 0 792 0 0 cm /Im1 Do Q", "latin1");
  const objects: Buffer[] = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "latin1"),
    Buffer.from(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>",
      "latin1",
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${contentStream.length} >>\nstream\n`, "latin1"),
      contentStream,
      Buffer.from("\nendstream", "latin1"),
    ]),
    Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${pixels.length} >>\nstream\n`,
        "latin1",
      ),
      pixels,
      Buffer.from("\nendstream", "latin1"),
    ]),
  ];
  const header = Buffer.from("%PDF-1.4\n", "latin1");
  const chunks: Buffer[] = [header];
  const offsets: number[] = [];
  let byteLength = header.length;
  objects.forEach((obj, index) => {
    offsets.push(byteLength);
    const head = Buffer.from(`${index + 1} 0 obj\n`, "latin1");
    const tail = Buffer.from("\nendobj\n", "latin1");
    chunks.push(head, obj, tail);
    byteLength += head.length + obj.length + tail.length;
  });
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${byteLength}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}

export function materialRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: MATERIAL_ID,
    user_id: USER_ID,
    title: "جزوه ریاضی",
    kind: "text",
    s3_key: `${USER_ID}/file.txt`,
    mime: "text/plain",
    bytes: "12",
    status: "ready",
    error: null,
    chunk_version: 2,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}
