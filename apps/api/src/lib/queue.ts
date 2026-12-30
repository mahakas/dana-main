import { Queue } from "bullmq";
import { Redis } from "ioredis";

/**
 * صف پس‌زمینهٔ پردازش مواد درسی با BullMQ روی Redis (سند ۰۳ §۶ و سند ۰۵ §۶).
 *
 * API بعد از آپلود کامل فایل فقط job ثبت می‌کند؛ خواندن متن PDF/OCR و ساخت
 * بردارها در پروسهٔ کارگر جدا (worker.ts) انجام می‌شود تا درخواست کاربر منتظر
 * پردازش طولانی نماند. هر job با شناسهٔ یکتا به ازای ماده ساخته می‌شود
 * (idempotent): ثبت دوباره تا وقتی job قبلی فعال است job تازه نمی‌سازد و
 * تلاش‌های ناموفق با backoff نمایی خودکار تکرار می‌شوند (سند ۰۳: استخراج ۳ بار).
 */

export const MATERIAL_QUEUE_NAME = "dana-materials";

/** صف رسانه فاز ۶ (سند ۰۳ §۶): رونویسی+نمره‌دهی صوتی و ساخت پادکست. */
export const MEDIA_QUEUE_NAME = "dana-media";

/** صف ایمپورت محتوای فاز ۹ (سند ۲۰ §۹ و §۱۶٫۵): اعمال ایمپورت تأییدشده در پس‌زمینه. */
export const CONTENT_QUEUE_NAME = "dana-content";

export interface OralGradeJob {
  examId: string;
}

export interface PodcastJob {
  podcastId: string;
}

export interface MediaQueue {
  enqueueOralGrade(examId: string): Promise<void>;
  enqueuePodcast(podcastId: string): Promise<void>;
  close(): Promise<void>;
}

export interface ExtractMaterialJob {
  materialId: string;
}

export interface EmbedBackfillJob {
  materialId: string;
  userId: string;
}

export interface RechunkMaterialJob {
  materialId: string;
}

export interface ExamImportJob {
  jobId: string;
}

export interface ContentQueue {
  enqueueExamImport(jobId: string): Promise<void>;
  enqueueSchoolImport(jobId: string): Promise<void>;
  close(): Promise<void>;
}

export interface MaterialQueue {
  enqueueExtract(materialId: string): Promise<void>;
  enqueueEmbedBackfill(materialId: string, userId: string): Promise<void>;
  enqueueRechunk(materialId: string): Promise<void>;
  close(): Promise<void>;
}

/** اتصال ردیس سمت کارگر (مسدودکننده؛ طبق راهنمای BullMQ با maxRetriesPerRequest نامحدود). */
export function createWorkerRedisConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, { maxRetriesPerRequest: null });
}

export function createMaterialQueue(redisUrl: string): MaterialQueue {
  // سمت تولید job: اتصال تنبل و بدون صف آفلاین تا نبود ردیس درخواست آپلود را
  // آویزان نکند؛ خطای اتصال سریع به پیام فارسی صف در مسیرها تبدیل می‌شود.
  const connection = new Redis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
    maxRetriesPerRequest: 1,
  });
  connection.on("error", () => undefined);
  const queue = new Queue(MATERIAL_QUEUE_NAME, { connection });

  return {
    async enqueueExtract(materialId) {
      await queue.add("extract", { materialId } satisfies ExtractMaterialJob, {
        jobId: `extract-${materialId}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: { count: 50 },
      });
    },

    async enqueueEmbedBackfill(materialId, userId) {
      await queue.add("embed-backfill", { materialId, userId } satisfies EmbedBackfillJob, {
        jobId: `embed-${materialId}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: { count: 50 },
      });
    },

    async enqueueRechunk(materialId) {
      await queue.add("rechunk", { materialId } satisfies RechunkMaterialJob, {
        jobId: `rechunk-${materialId}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: { count: 50 },
      });
    },

    async close() {
      await queue.close().catch(() => undefined);
      connection.disconnect();
    },
  };
}

/** صف رسانه: همان قرارداد اتصال تنبل و شناسه یکتای job صف مواد را دارد (سند ۰۳ §۶: تلاش ۱). */
export function createMediaQueue(redisUrl: string): MediaQueue {
  const connection = new Redis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
    maxRetriesPerRequest: 1,
  });
  connection.on("error", () => undefined);
  const queue = new Queue(MEDIA_QUEUE_NAME, { connection });

  return {
    async enqueueOralGrade(examId) {
      await queue.add("oral-grade", { examId } satisfies OralGradeJob, {
        jobId: `oral-${examId}`,
        attempts: 2,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: { count: 50 },
      });
    },

    async enqueuePodcast(podcastId) {
      await queue.add("podcast", { podcastId } satisfies PodcastJob, {
        jobId: `podcast-${podcastId}`,
        attempts: 2,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: { count: 50 },
      });
    },

    async close() {
      await queue.close().catch(() => undefined);
      connection.disconnect();
    },
  };
}


/** صف محتوا: همان قرارداد اتصال تنبل و شناسه یکتای job؛ پردازش در worker.ts. */
export function createContentQueue(redisUrl: string): ContentQueue {
  const connection = new Redis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
    maxRetriesPerRequest: 1,
  });
  connection.on("error", () => undefined);
  const queue = new Queue(CONTENT_QUEUE_NAME, { connection });

  return {
    async enqueueExamImport(jobId) {
      await queue.add("exam-import", { jobId } satisfies ExamImportJob, {
        jobId: `exam-import-${jobId}`,
        attempts: 2,
        backoff: { type: "exponential", delay: 3_000 },
        removeOnComplete: true,
        removeOnFail: { count: 50 },
      });
    },
    async enqueueSchoolImport(jobId) {
      await queue.add("school-import", { jobId } satisfies ExamImportJob, {
        jobId: `school-import-${jobId}`,
        attempts: 2,
        backoff: { type: "exponential", delay: 3_000 },
        removeOnComplete: true,
        removeOnFail: { count: 50 },
      });
    },
    async close() {
      await queue.close().catch(() => undefined);
      connection.disconnect();
    },
  };
}
