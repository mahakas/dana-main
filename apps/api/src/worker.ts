import { Worker } from "bullmq";
import { createDb } from "./db.js";
import { loadEnv } from "./env.js";
import { processMaterialJob } from "./lib/materialProcessing.js";
import { createPaymentProviders } from "./lib/payments/index.js";
import { reconcilePendingPayments } from "./lib/payments/reconcile.js";
import { createAudioTools } from "./lib/audio.js";
import { processOralGradeJob, processPodcastJob, sweepExpiredMedia } from "./lib/mediaProcessing.js";
import { loadProviders } from "./lib/providers.js";
import { createWorkerRedisConnection, CONTENT_QUEUE_NAME, MATERIAL_QUEUE_NAME, MEDIA_QUEUE_NAME } from "./lib/queue.js";
import { processExamImportJob } from "./lib/contentImport.js";
import { processSchoolImportJob, reconcileSchoolImportCleanup } from "./lib/schoolImportJobs.js";
import { createMailer } from "./lib/mailer.js";
import { readSettingValue } from "./lib/settings.js";
import { createStorageOps } from "./lib/storage.js";
import { createTranscriber } from "./lib/stt.js";
import { createTtsProvider } from "./lib/tts.js";
import { processOutboxStorageCleanup } from "./lib/outboxStorageCleanup.js";
import { processDueWeeklyDigests } from "./lib/weeklyDigest.js";
import { runDueStudyReminders } from "./lib/reminders.js";

/**
 * پروسهٔ کارگر پردازش مواد درسی (فاز ۳): jobهای صف BullMQ را از Redis می‌گیرد
 * و استخراج متن/OCR و ساخت بردار را جدا از پروسهٔ API انجام می‌دهد تا درخواست
 * کاربر منتظر پردازش طولانی نماند و خطای OCR سرور را از کار نیندازد.
 * اجرا: pnpm --filter @dana/api worker
 */

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const providers = await loadProviders(env);
const storage = createStorageOps(env);
const connection = createWorkerRedisConnection(env.REDIS_URL);

const worker = new Worker(
  MATERIAL_QUEUE_NAME,
  async (job) => {
    await processMaterialJob({ db, env, providers, storage }, { name: job.name, data: job.data });
  },
  { connection, concurrency: 1 },
);

worker.on("completed", (job) => {
  console.info(`کارگر ماده درسی: job ${job.name} تمام شد.`);
});
worker.on("failed", (job, error) => {
  console.error(`کارگر ماده درسی: job ${job?.name ?? "?"} ناموفق بود: ${error.message}`);
});
worker.on("error", (error) => {
  console.error(`کارگر ماده درسی: خطای اتصال صف: ${error.message}`);
});

// صف رسانه فاز ۶: رونویسی گفتار سنگین و صداسازی است؛ هم‌روندی یک تا سرور کوچک
// با مدل‌های بردار کنار هم حافظه‌اش پر نشود (سند ۰۳ §۶: oral-grade و podcast).
const audioTools = createAudioTools(env);
const mediaDeps = {
  db,
  env,
  providers,
  storage,
  transcriber: createTranscriber(env, audioTools),
  tts: createTtsProvider(env),
  audioTools,
};
const mediaWorker = new Worker(
  MEDIA_QUEUE_NAME,
  async (job) => {
    if (job.name === "oral-grade") {
      await processOralGradeJob(mediaDeps, (job.data as { examId: string }).examId);
    } else if (job.name === "podcast") {
      await processPodcastJob(mediaDeps, (job.data as { podcastId: string }).podcastId);
    }
  },
  { connection, concurrency: 1 },
);

mediaWorker.on("completed", (job) => {
  console.info(`کارگر رسانه: job ${job.name} تمام شد.`);
});
mediaWorker.on("failed", (job, error) => {
  console.error(`کارگر رسانه: job ${job?.name ?? "?"} ناموفق بود: ${error.message}`);
});
mediaWorker.on("error", (error) => {
  console.error(`کارگر رسانه: خطای اتصال صف: ${error.message}`);
});

// صف ایمپورت محتوای آرشیو امتحانات (فاز ۹): اعمال ایمپورت تأییدشدهٔ ادمین محتوا
// در پس‌زمینه؛ خطای هر ردیف در گزارش job ثبت می‌شود و API را درگیر نمی‌کند.
const contentWorker = new Worker(
  CONTENT_QUEUE_NAME,
  async (job) => {
    const jobId = (job.data as { jobId?: string } | null)?.jobId;
    if (!jobId) throw new Error("شناسه کار ایمپورت در job نیست");
    if (job.name === "school-import") {
      await processSchoolImportJob({ db, providers, storage }, jobId);
    } else {
      await processExamImportJob(db, jobId);
    }
  },
  { connection, concurrency: 1 },
);
contentWorker.on("completed", (job) => {
  console.info(`کارگر محتوا: job ${job.name} تمام شد.`);
});
contentWorker.on("failed", (job, error) => {
  console.error(`کارگر محتوا: job ${job?.name ?? "?"} ناموفق بود: ${error.message}`);
});
contentWorker.on("error", (error) => {
  console.error(`کارگر محتوا: خطای اتصال صف: ${error.message}`);
});

// پاک‌سازی نگه‌داری فایل‌های صوتی (سند ۰۴): فایل اصلی شفاهی ۳۰ روز و MP3
// پادکست ۹۰ روز می‌ماند (روزها از تنظیم ادمین)؛ رونویسی و اسکریپت می‌مانند.
async function runMediaSweep(): Promise<void> {
  try {
    const summary = await sweepExpiredMedia(mediaDeps);
    if (summary.oralAudioDeleted > 0 || summary.podcastAudioDeleted > 0) {
      console.info(
        `پاک‌سازی رسانه: صوت شفاهی ${summary.oralAudioDeleted}، پادکست ${summary.podcastAudioDeleted} حذف شد.`,
      );
    }
  } catch (error) {
    console.error(`پاک‌سازی رسانه ناموفق بود: ${error instanceof Error ? error.message : "خطای ناشناخته"}`);
  }
}
const sweepTimer = setInterval(() => void runMediaSweep(), 60 * 60 * 1000);
sweepTimer.unref?.();
void runMediaSweep();

// چرخه تطبیق پرداخت‌های باز (فاز ۵، سند ۲۰ §۱۶٫۱): هر ۱۰ دقیقه استعلام از درگاه.
// خاموش/روشن از پنل ادمین (reconciliation_enabled)؛ اجرای دستی هم در پنل هست.
const paymentProviders = createPaymentProviders(env);
async function runReconciliation(): Promise<void> {
  try {
    if (!(await readSettingValue(db, "reconciliation_enabled"))) return;
    const summary = await reconcilePendingPayments({ db, payments: paymentProviders });
    if (summary.checked > 0) {
      console.info(
        `تطبیق پرداخت: بررسی ${summary.checked}، تأیید ${summary.verified}، ناموفق ${summary.failed}، منقضی ${summary.expired}، باز ${summary.stillPending}`,
      );
    }
  } catch (error) {
    console.error(`تطبیق پرداخت ناموفق بود: ${error instanceof Error ? error.message : "خطای ناشناخته"}`);
  }
}
const reconcileTimer = setInterval(() => void runReconciliation(), 10 * 60 * 1000);
reconcileTimer.unref?.();

// خلاصه هفتگی والد (فاز ۷، سند ۰۱ §۳٫۱۰): هر ۱۵ دقیقه لینک‌های سررسیدشده را
// با UPDATE شرطی claim و اعلان/ایمیل می‌فرستد؛ خاموش/روشن و بازه از پنل ادمین.
const weeklyDigestMailer = createMailer(env);
async function runWeeklyDigest(): Promise<void> {
  try {
    const summary = await processDueWeeklyDigests({ db, mailer: weeklyDigestMailer, env });
    if (summary.sent > 0 || summary.failed > 0) {
      console.info(
        `خلاصه هفتگی والد: بررسی ${summary.checked}، ارسال ${summary.sent}، اعلان ${summary.notifications}، ایمیل ${summary.emailsSent}، ناموفق ${summary.failed}`,
      );
    }
  } catch (error) {
    console.error(`خلاصه هفتگی والد ناموفق بود: ${error instanceof Error ? error.message : "خطای ناشناخته"}`);
  }
}
const weeklyDigestTimer = setInterval(() => void runWeeklyDigest(), 15 * 60 * 1000);
weeklyDigestTimer.unref?.();

// یادآوری ملایم مطالعه: هر ۳۰ دقیقه برای کاربرانی که خودشان روشن کرده‌اند؛
// سقف هفتگی، ساعت سکوت و نبود کار سررسید سمت سرور رعایت می‌شود.
async function runStudyReminders(): Promise<void> {
  try {
    const summary = await runDueStudyReminders({ db });
    if (summary.sent > 0 || summary.failed > 0) {
      console.info(
        `یادآوری مطالعه: بررسی ${summary.checked}، ارسال ${summary.sent}، ردشده ${summary.skipped}، ناموفق ${summary.failed}`,
      );
    }
  } catch (error) {
    console.error(`یادآوری مطالعه ناموفق بود: ${error instanceof Error ? error.message : "خطای ناشناخته"}`);
  }
}
const studyRemindersTimer = setInterval(() => void runStudyReminders(), 30 * 60 * 1000);
studyRemindersTimer.unref?.();

// WP-B09-STORAGE-RETRY-01-B: پاک‌سازی پایدار فایل‌های Storage ثبت‌شده در outbox موجود.
// با `FOR UPDATE SKIP LOCKED` هم‌زمان‌امن است و leaseهای منقضی‌شده پس از Crash را بازیابی می‌کند.
let outboxCleanupRunning = false;
async function runOutboxStorageCleanup(): Promise<void> {
  if (outboxCleanupRunning) return;
  outboxCleanupRunning = true;
  try {
    const summary = await processOutboxStorageCleanup({
      db,
      storage,
      workerId: `dana-worker-${process.pid}`,
    });
    if (summary.claimed > 0) {
      console.info(
        `پاک‌سازی outbox storage: دریافت ${summary.claimed}، موفق ${summary.completed}، retry ${summary.retryWait}، ناموفق دائمی ${summary.failedPermanent}`,
      );
    }
    const reconciled = await reconcileSchoolImportCleanup(db);
    if (reconciled > 0) {
      console.info(`همگام‌سازی پاک‌سازی ایمپورت مدرسه: ${reconciled} کار به‌روزرسانی شد.`);
    }
  } catch (error) {
    console.error(
      `پاک‌سازی outbox storage ناموفق بود: ${error instanceof Error ? error.message : "خطای ناشناخته"}`,
    );
  } finally {
    outboxCleanupRunning = false;
  }
}
const outboxStorageTimer = setInterval(() => void runOutboxStorageCleanup(), 15 * 1000);
outboxStorageTimer.unref?.();
void runOutboxStorageCleanup();

// نگه‌داری دوره‌ای (از پروژهٔ قبلی): پاک‌سازی کدهای OTP منقضی، نشست‌های کهنه،
// رزروهای سهمیهٔ AI، پادکست‌های ناتمام و اعلان‌های خوانده‌شدهٔ قدیمی.
async function runMaintenance(): Promise<void> {
  try {
    const [otp, sessions, reservations, podcasts, notifications] = await Promise.all([
      db.query(`DELETE FROM otp_codes WHERE expires_at < now() - interval '1 day'`),
      db.query(
        `DELETE FROM sessions
          WHERE expires_at < now() - interval '30 days'
             OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')`,
      ),
      db.query(`DELETE FROM ai_quota_reservations WHERE expires_at < now()`),
      db.query(
        `UPDATE podcasts SET status = 'failed',
                error = COALESCE(error, 'پردازش ناتمام ماند؛ دوباره بسازید'),
                updated_at = now()
          WHERE status IN ('queued', 'generating') AND updated_at < now() - interval '1 hour'`,
      ),
      db.query(`DELETE FROM notifications WHERE created_at < now() - interval '120 days' AND read_at IS NOT NULL`),
    ]);
    const summary = {
      otpDeleted: otp.rowCount ?? 0,
      sessionsDeleted: sessions.rowCount ?? 0,
      reservationsDeleted: reservations.rowCount ?? 0,
      stalePodcastsFailed: podcasts.rowCount ?? 0,
      oldNotificationsDeleted: notifications.rowCount ?? 0,
    };
    if (Object.values(summary).some((value) => value > 0)) {
      console.info(
        `نگه‌داری: OTP ${summary.otpDeleted}، نشست ${summary.sessionsDeleted}، رزرو ${summary.reservationsDeleted}، پادکست ناتمام ${summary.stalePodcastsFailed}، اعلان کهنه ${summary.oldNotificationsDeleted}`,
      );
    }
  } catch (error) {
    console.error(`نگه‌داری دوره‌ای ناموفق بود: ${error instanceof Error ? error.message : "خطای ناشناخته"}`);
  }
}
const maintenanceTimer = setInterval(() => void runMaintenance(), 10 * 60 * 1000);
maintenanceTimer.unref?.();
void runMaintenance();

async function shutdown(signal: string): Promise<void> {
  console.info(`کارگر ماده درسی: سیگنال ${signal} دریافت شد؛ توقف امن…`);
  clearInterval(reconcileTimer);
  clearInterval(sweepTimer);
  clearInterval(weeklyDigestTimer);
  clearInterval(outboxStorageTimer);
  clearInterval(maintenanceTimer);
  await worker.close().catch(() => undefined);
  await mediaWorker.close().catch(() => undefined);
  await contentWorker.close().catch(() => undefined);
  connection.disconnect();
  await db.close?.();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.info("کارگر ماده درسی آماده است.");
