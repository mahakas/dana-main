import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Env } from "../env.js";
import { problem } from "./problem.js";

/**
 * ذخیره‌سازی فایل‌های درسی (سند ۰۵ §۶ و فاز ۳): یک عملیات مشترک برای همه مسیرها.
 *
 * وقتی S3_ENDPOINT تنظیم باشد فایل‌ها در فضای سازگار با S3 (RustFS/MinIO در
 * توسعه، هر S3-compliant دیگر در production) می‌روند و مرورگر می‌تواند با
 * لینک امضاشده مستقیم (presigned PUT) آپلود کند. نبودنش یعنی دیسک محلی
 * (STORAGE_DIR) مثل قبل؛ خواندن و حذف برای فایل‌های قدیمی هر دو جا را چک
 * می‌کند تا جابه‌جایی مسیر چیزی را گم نکند. راز S3 فقط از env می‌آید.
 */

const ALLOWED_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "pdf",
  "docx",
  "jpg",
  "jpeg",
  "png",
  "webp",
]);

/** پسوند مجاز نام فایل یا null؛ همان پسوندهایی که استخراج متن از آن‌ها انجام می‌شود. */
export function extensionForFilename(filename: string): string | null {
  const ext = path.extname(filename).slice(1).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext) ? ext : null;
}

/** کلید تصادفی ذخیره فایل (هرگز نام اصلی کاربر) مثل مسیرهای قدیمی دیسک محلی: `<userId>/<uuid>.<ext>` */
export function newStoredKey(userId: string, filename: string): string | null {
  const ext = extensionForFilename(filename);
  if (!ext) return null;
  return `${userId}/${randomUUID()}.${ext}`;
}

export interface StoredObjectHead {
  bytes: number;
}

export type StorageDeleteResult = "deleted" | "not_found";

/** خطای قابل‌تشخیص و طبقه‌بندی‌شده برای عملیات حذف سخت‌گیرانه Storage (`deleteStrict`). */
export class StorageDeleteError extends Error {
  readonly retryable: boolean;
  readonly code: string;

  constructor(message: string, options: { retryable: boolean; code: string; cause?: unknown }) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "StorageDeleteError";
    this.retryable = options.retryable;
    this.code = options.code;
  }
}

const PERMANENT_DELETE_CODES = new Set([
  "AccessDenied",
  "InvalidAccessKeyId",
  "SignatureDoesNotMatch",
  "InvalidArgument",
  "NoSuchBucket",
  "MethodNotAllowed",
  "InvalidKey",
  "INVALID_KEY",
  "EACCES",
  "EPERM",
  "EISDIR",
  "EINVAL",
]);

/** طبقه‌بندی خطای حذف Storage به خطای موقت (قابل retry) یا دائمی. */
export function classifyStorageDeleteError(error: unknown): {
  retryable: boolean;
  code: string;
  message: string;
} {
  if (error instanceof StorageDeleteError) {
    return { retryable: error.retryable, code: error.code, message: error.message };
  }
  const record =
    typeof error === "object" && error !== null
      ? (error as { name?: unknown; Code?: unknown; code?: unknown; message?: unknown; $metadata?: { httpStatusCode?: unknown } })
      : {};
  const code = String(record.Code ?? record.code ?? record.name ?? "UNKNOWN");
  const status = typeof record.$metadata?.httpStatusCode === "number" ? record.$metadata.httpStatusCode : undefined;
  const message = typeof record.message === "string" && record.message.trim().length > 0 ? record.message : "خطای حذف از فضای ذخیره";
  const isPermanentStatus = status === 400 || status === 401 || status === 403 || status === 405;
  const retryable = !PERMANENT_DELETE_CODES.has(code) && !isPermanentStatus;
  return { retryable, code, message: message.slice(0, 500) };
}

/** اعتبارسنجی امن کلید فایل نسبت به محدوده مجاز مالک (`<ownerUserId>/...`). */
export function validateStorageKeyForOwner(
  key: string,
  ownerUserId: string,
): { ok: true } | { ok: false; reason: string } {
  const trimmedKey = key.trim();
  const trimmedOwner = ownerUserId.trim();
  if (!trimmedOwner || !/^[0-9a-f-]{36}$/i.test(trimmedOwner)) {
    return { ok: false, reason: "شناسه مالک نامعتبر است." };
  }
  if (!trimmedKey || trimmedKey.length > 512) {
    return { ok: false, reason: "کلید فایل خالی یا بیش از حد طولانی است." };
  }
  if (trimmedKey.includes("\0") || trimmedKey.includes("\\") || trimmedKey.startsWith("/")) {
    return { ok: false, reason: "کلید فایل دارای کاراکتر یا مسیر غیرمجاز است." };
  }
  const segments = trimmedKey.split("/");
  if (segments.length < 2 || segments.some((s) => s.length === 0 || s === "." || s === "..")) {
    return { ok: false, reason: "ساختار مسیر کلید فایل نامعتبر است." };
  }
  if (segments[0] !== trimmedOwner) {
    return { ok: false, reason: "کلید فایل خارج از محدوده مجاز مالک است." };
  }
  return { ok: true };
}

/** عملیات ذخیره‌سازی که مسیرها و کارگر از طریق RouteDeps مصرف می‌کنند (در تست‌ها ساختگی تزریق می‌شود). */
export interface StorageOps {
  /** آیا آپلود مستقیم presigned برای مرورگر پیکربندی شده است (نشانی عمومی + کلیدها) */
  presignedConfigured: boolean;
  /** لینک امضاشده کوتاه‌عمر برای PUT مستقیم مرورگر به فضای ذخیره */
  signPresignedPut(key: string, expiresSeconds: number): Promise<string>;
  /** ذخیره بایت‌ها با کلید از پیش ساخته‌شده (مسیر multipart سمت سرور) */
  put(key: string, body: Buffer, mime: string): Promise<void>;
  /** اندازه واقعی شیء یا null اگر وجود ندارد */
  head(key: string): Promise<StoredObjectHead | null>;
  /** خواندن محتوای شیء؛ اول S3 بعد دیسک محلی، نبود هر دو یعنی null */
  read(key: string): Promise<Buffer | null>;
  /** حذف از فضای ذخیره و دیسک محلی (برای فایل‌های قدیمی هر جا که هست؛ خطاها را بی‌صدا رد می‌کند) */
  delete(key: string): Promise<void>;
  /** حذف سخت‌گیرانه و idempotent: 404/NoSuchKey/ENOENT موفق محسوب می‌شود، سایر خطاها throw می‌شوند. */
  deleteStrict(key: string): Promise<StorageDeleteResult>;
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { name?: unknown; Code?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return (
    record.name === "NotFound" ||
    record.Code === "NoSuchKey" ||
    record.Code === "NotFound" ||
    record.$metadata?.httpStatusCode === 404
  );
}

function localPathForKey(storageDir: string, key: string): string | null {
  const root = path.resolve(storageDir);
  const absolute = path.resolve(storageDir, ...key.split("/"));
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) return null;
  return absolute;
}

export function createStorageOps(env: Env): StorageOps {
  const s3Configured =
    env.S3_ENDPOINT.trim().length > 0 &&
    env.S3_BUCKET.trim().length > 0 &&
    env.S3_ACCESS_KEY.trim().length > 0 &&
    env.S3_SECRET_KEY.trim().length > 0;
  const presignedConfigured = s3Configured && env.S3_PUBLIC_ENDPOINT.trim().length > 0;

  const makeClient = (endpoint: string): S3Client =>
    new S3Client({
      endpoint,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
    });

  const internalClient = s3Configured ? makeClient(env.S3_ENDPOINT) : null;
  const publicClient = presignedConfigured
    ? makeClient(env.S3_PUBLIC_ENDPOINT)
    : internalClient;

  let bucketReady: Promise<void> | null = null;
  const ensureBucket = async (): Promise<void> => {
    if (!internalClient) return;
    bucketReady ??= (async () => {
      try {
        await internalClient.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
      } catch (error) {
        if (!isNotFoundError(error) && (error as { name?: unknown })?.name !== "NotFound") {
          // بعضی پیاده‌سازی‌ها برای باکت ناموجود 404 نمی‌دهند؛ ساخت مستقیم هم همان
          // نتیجه را می‌دهد و خطای «از قبل هست» پایین نادیده گرفته می‌شود.
        }
        try {
          await internalClient.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
        } catch (createError) {
          const code = (createError as { name?: unknown })?.name;
          if (code !== "BucketAlreadyOwnedByYou" && code !== "BucketAlreadyExists") throw createError;
        }
      }
    })();
    return bucketReady;
  };

  const readLocal = async (key: string): Promise<Buffer | null> => {
    const absolute = localPathForKey(env.STORAGE_DIR, key);
    if (!absolute) return null;
    try {
      return await readFile(absolute);
    } catch {
      return null;
    }
  };

  return {
    presignedConfigured,

    async signPresignedPut(key, expiresSeconds) {
      if (!presignedConfigured || !publicClient) {
        throw problem({
          status: 503,
          title: "فضای ذخیره مستقیم",
          detail: "آپلود مستقیم به فضای ذخیره در این استقرار تنظیم نشده است.",
        });
      }
      await ensureBucket();
      // Content-Type عمداً امضا نمی‌شود تا مرورگر همان نوع واقعی فایل را بفرستد.
      return getSignedUrl(
        publicClient,
        new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
        { expiresIn: expiresSeconds },
      );
    },

    async put(key, body, mime) {
      if (internalClient) {
        await ensureBucket();
        await internalClient.send(
          new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: mime }),
        );
        return;
      }
      const absolute = localPathForKey(env.STORAGE_DIR, key);
      if (!absolute) throw problem({ status: 422, title: "درخواست نامعتبر", detail: "کلید فایل نامعتبر است." });
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, body, { mode: 0o600 });
    },

    async head(key) {
      if (internalClient) {
        try {
          const result = await internalClient.send(
            new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
          );
          return { bytes: result.ContentLength ?? 0 };
        } catch (error) {
          if (!isNotFoundError(error)) throw error;
        }
      }
      const absolute = localPathForKey(env.STORAGE_DIR, key);
      if (!absolute) return null;
      try {
        const info = await stat(absolute);
        return { bytes: info.size };
      } catch {
        return null;
      }
    },

    async read(key) {
      if (internalClient) {
        try {
          const result = await internalClient.send(
            new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
          );
          if (result.Body) {
            return Buffer.from(await result.Body.transformToByteArray());
          }
        } catch (error) {
          if (!isNotFoundError(error)) throw error;
        }
      }
      return readLocal(key);
    },

    async delete(key) {
      if (internalClient) {
        try {
          await internalClient.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
        } catch {
          // حذف فایل نباید حذف ماده/حساب را بشکند؛ نبودن شیء هم موفق حساب می‌شود.
        }
      }
      const absolute = localPathForKey(env.STORAGE_DIR, key);
      if (absolute) await unlink(absolute).catch(() => undefined);
    },

    async deleteStrict(key) {
      const trimmed = key.trim();
      if (!trimmed || trimmed.includes("\0") || trimmed.includes("\\") || trimmed.startsWith("/")) {
        throw new StorageDeleteError("کلید فایل برای حذف نامعتبر است.", {
          retryable: false,
          code: "INVALID_KEY",
        });
      }
      const segments = trimmed.split("/");
      if (segments.some((s) => s.length === 0 || s === "." || s === "..")) {
        throw new StorageDeleteError("ساختار مسیر کلید فایل برای حذف نامعتبر است.", {
          retryable: false,
          code: "INVALID_KEY",
        });
      }

      let deletedAny = false;
      if (internalClient) {
        try {
          await internalClient.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: trimmed }));
          deletedAny = true;
        } catch (error) {
          if (!isNotFoundError(error)) {
            const classified = classifyStorageDeleteError(error);
            throw new StorageDeleteError(classified.message, {
              retryable: classified.retryable,
              code: classified.code,
              cause: error,
            });
          }
        }
      }

      const absolute = localPathForKey(env.STORAGE_DIR, trimmed);
      if (!absolute) {
        throw new StorageDeleteError("مسیر دیسک محلی خارج از محدوده مجاز است.", {
          retryable: false,
          code: "INVALID_KEY",
        });
      }
      try {
        await unlink(absolute);
        deletedAny = true;
      } catch (error) {
        const code = (error as { code?: unknown })?.code;
        if (code !== "ENOENT") {
          const classified = classifyStorageDeleteError(error);
          throw new StorageDeleteError(classified.message, {
            retryable: classified.retryable,
            code: classified.code,
            cause: error,
          });
        }
      }

      return deletedAny ? "deleted" : "not_found";
    },
  };
}
