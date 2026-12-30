import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import type { Providers } from "@dana/ai";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { createDb, type Db } from "./db.js";
import { loadEnv, parseTrustProxy, type Env } from "./env.js";
import { makeAuthenticate, makeRequireAdmin } from "./lib/auth.js";
import {
  createPaymentProviders,
  type PaymentProvider,
  type PaymentProviderRegistry,
} from "./lib/payments/index.js";
import { generateInvoicePdf, type InvoicePdfGenerator } from "./lib/payments/invoicePdf.js";
import { generateReportPdf, type ReportPdfGenerator } from "./lib/report.js";
import { createAudioTools, type AudioTools } from "./lib/audio.js";
import { createIapVerifier, type IapVerifier } from "./lib/iap.js";
import { createAiUsage, createLiteLlm, type AiUsageReader, type LiteLlmClient } from "./lib/litellm.js";
import { MetricsRegistry } from "./lib/metrics.js";
import { loadProviders } from "./lib/providers.js";
import {
  createContentQueue,
  createMaterialQueue,
  createMediaQueue,
  type ContentQueue,
  type MaterialQueue,
  type MediaQueue,
} from "./lib/queue.js";
import { createStorageOps, type StorageOps } from "./lib/storage.js";
import { createMailer, type Mailer } from "./lib/mailer.js";
import { createSmsSender, type SmsSender } from "./lib/sms.js";
import { createTranscriber, type Transcriber } from "./lib/stt.js";
import { createTtsProvider, type TtsProvider } from "./lib/tts.js";
import {
  ProblemError,
  isPublishedBlueprintImmutableViolation,
  problem,
  sendProblem,
  tooManyRequests,
} from "./lib/problem.js";
import { createAiRateLimiter, type AiRateLimiter } from "./lib/rate-limit.js";
import { zodProblem } from "./lib/validate.js";
import { registerAdminRoutes } from "./modules/admin.js";
import { registerAdminAiRoutes } from "./modules/adminAiGateway.js";
import { registerAdminContentRoutes } from "./modules/adminContent.js";
import { registerAuthRoutes } from "./modules/auth.js";
import { registerBillingRoutes } from "./modules/billing.js";
import { registerChatRoutes } from "./modules/chat.js";
import { registerExamArchiveRoutes } from "./modules/examArchive.js";
import { registerExamPrepRoutes } from "./modules/examPrep.js";
import { registerFlashcardRoutes } from "./modules/flashcards.js";
import { registerFamilyRoutes } from "./modules/family.js";
import { registerGamificationRoutes } from "./modules/gamification.js";
import { registerIapRoutes } from "./modules/iap.js";
import { registerMaterialRoutes } from "./modules/materials.js";
import { registerMeRoutes } from "./modules/me.js";
import { registerMockExamRoutes } from "./modules/mockExams.js";
import { registerKonkurRoutes } from "./modules/konkur.js";
import { registerMistakeRoutes } from "./modules/mistakes.js";
import { registerNotebookRoutes } from "./modules/notebook.js";
import { registerNotificationRoutes } from "./modules/notifications.js";
import { registerOpsRoutes } from "./modules/ops.js";
import { registerOralExamRoutes } from "./modules/oralExams.js";
import { registerMetaRoutes } from "./modules/meta.js";
import { registerPaymentRoutes } from "./modules/payments.js";
import { registerPodcastRoutes } from "./modules/podcasts.js";
import { registerQuizRoutes } from "./modules/quizzes.js";
import { registerSchoolRoutes } from "./modules/school.js";
import { registerSchoolAdminRoutes } from "./modules/schoolAdmin.js";
import { registerSchoolResourceRoutes } from "./modules/schoolResources.js";
import { registerTeacherRoutes } from "./modules/teacher.js";
import { registerSupportRoutes } from "./modules/support.js";
import { registerWhiteboardRoutes } from "./modules/whiteboards.js";
import { registerCounselRoutes } from "./modules/counsel.js";
import { registerVideoLibraryRoutes } from "./modules/videoLibrary.js";
import { registerVideoAiRoutes } from "./modules/videoAi.js";
import { registerDiagnosticRoutes } from "./modules/diagnostics.js";
import { registerWritingRoutes } from "./modules/writing.js";
import { registerStudyLoopRoutes } from "./modules/studyLoop.js";

/** وابستگی‌های مسیرها؛ در تست‌ها با نسخه‌های ساختگی جایگزین می‌شوند. */
export interface RouteDeps {
  env: Env;
  db: Db;
  providers: Providers;
  /** ارائه‌دهنده پیش‌فرض محیط؛ برای مسیر verify قدیمی و تست‌ها. */
  payment: PaymentProvider;
  /** رجیستری همه درگاه‌ها (زرین‌پال/زیبال/mock) برای انتخاب درگاه و پرداخت‌های ذخیره‌شده. */
  paymentProviders: PaymentProviderRegistry;
  invoicePdf: InvoicePdfGenerator;
  /** سازنده PDF گزارش والد/معلم (فاز ۷)؛ در تست‌ها نسخه ساختگی تزریق می‌شود. */
  reportPdf: ReportPdfGenerator;
  queue: MaterialQueue;
  mediaQueue: MediaQueue;
  contentQueue: ContentQueue;
  storage: StorageOps;
  transcriber: Transcriber;
  tts: TtsProvider;
  audioTools: AudioTools;
  /** ایمیل رضایت والد (فاز ۷ تکمیل)؛ در تست‌ها نسخه جعلی تزریق می‌شود. */
  mailer: Mailer;
  /** تأییدکنندهٔ خرید بازار/مایکت (فاز ۸)؛ در تست‌ها نسخه ساختگی تزریق می‌شود. */
  iapVerifier: IapVerifier;
  /** رجیستری متریک Prometheus (فاز ۹)؛ برای هر نمونهٔ app جدا ساخته می‌شود. */
  metrics: MetricsRegistry;
  /** سقف نرخ مسیرهای AI؛ در تست‌ها نسخهٔ حافظه‌ای تزریق می‌شود. */
  rateLimiter: AiRateLimiter;
  /** ارسال پیامک OTP؛ در تست‌ها نسخهٔ ساختگی تزریق می‌شود. */
  sms: SmsSender;
  /** کلاینت مدیریت دروازهٔ AI؛ در تست‌ها نسخهٔ ساختگی تزریق می‌شود. */
  liteLlm: LiteLlmClient;
  /** خوانندهٔ گزارش مصرف دروازه؛ در تست‌ها نسخهٔ ساختگی تزریق می‌شود. */
  aiUsage: AiUsageReader;
}

export interface AppOptions {
  env?: Env;
  db?: Db;
  providers?: Providers;
  payment?: PaymentProvider;
  paymentProviders?: PaymentProviderRegistry;
  invoicePdf?: InvoicePdfGenerator;
  reportPdf?: ReportPdfGenerator;
  queue?: MaterialQueue;
  mediaQueue?: MediaQueue;
  contentQueue?: ContentQueue;
  storage?: StorageOps;
  transcriber?: Transcriber;
  tts?: TtsProvider;
  audioTools?: AudioTools;
  mailer?: Mailer;
  iapVerifier?: IapVerifier;
  metrics?: MetricsRegistry;
  rateLimiter?: AiRateLimiter;
  sms?: SmsSender;
  liteLlm?: LiteLlmClient;
  aiUsage?: AiUsageReader;
  logger?: boolean;
}

function titleForStatus(status: number): string {
  switch (status) {
    case 400:
    case 422:
      return "درخواست نامعتبر";
    case 401:
      return "احراز هویت نامعتبر";
    case 403:
      return "دسترسی مجاز نیست";
    case 404:
      return "یافت نشد";
    case 405:
      return "متد پشتیبانی نمی‌شود";
    case 409:
      return "وضعیت نامعتبر";
    case 413:
      return "حجم فایل بیش از حد مجاز";
    case 415:
      return "نوع محتوا پشتیبانی نمی‌شود";
    case 429:
      return "درخواست بیش از حد";
    default:
      return "خطا در درخواست";
  }
}

function detailForStatus(status: number): string {
  switch (status) {
    case 404:
      return "مسیر یا مورد درخواستی پیدا نشد.";
    case 415:
      return "نوع محتوای ارسالی پشتیبانی نمی‌شود.";
    case 413:
      return "فایل ارسالی بزرگ‌تر از سقف مجاز است.";
    default:
      return "درخواست با خطا مواجه شد.";
  }
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const env = options.env ?? loadEnv();
  const ownsDb = options.db === undefined;
  const db = options.db ?? createDb(env.DATABASE_URL);
  const providers = options.providers ?? (await loadProviders(env));
  const paymentProviders =
    options.paymentProviders ??
    (options.payment
      ? {
          defaultProvider: options.payment,
          defaultCode: options.payment.code === "mock" ? ("mock" as const) : options.payment.code,
          get: () => options.payment,
          forPayment: () => options.payment!,
        }
      : createPaymentProviders(env));
  const payment = options.payment ?? paymentProviders.defaultProvider;
  const invoicePdf = options.invoicePdf ?? generateInvoicePdf;
  const reportPdf = options.reportPdf ?? generateReportPdf;
  const ownsQueue = options.queue === undefined;
  const queue = options.queue ?? createMaterialQueue(env.REDIS_URL);
  const ownsMediaQueue = options.mediaQueue === undefined;
  const mediaQueue = options.mediaQueue ?? createMediaQueue(env.REDIS_URL);
  const ownsContentQueue = options.contentQueue === undefined;
  const contentQueue = options.contentQueue ?? createContentQueue(env.REDIS_URL);
  const storage = options.storage ?? createStorageOps(env);
  const audioTools = options.audioTools ?? createAudioTools(env);
  const transcriber = options.transcriber ?? createTranscriber(env, audioTools);
  const tts = options.tts ?? createTtsProvider(env);
  const mailer = options.mailer ?? createMailer(env);
  const iapVerifier = options.iapVerifier ?? createIapVerifier(env);
  const metrics = options.metrics ?? new MetricsRegistry();
  const rateLimiter =
    options.rateLimiter ??
    createAiRateLimiter({ redisUrl: env.REDIS_URL, nodeEnv: env.NODE_ENV });
  const sms = options.sms ?? createSmsSender(env);
  const liteLlm =
    options.liteLlm ?? createLiteLlm({ baseUrl: env.LITELLM_BASE_URL, masterKey: env.LITELLM_MASTER_KEY });
  const ownsAiUsage = options.aiUsage === undefined;
  const aiUsage = options.aiUsage ?? createAiUsage(env.LITELLM_DATABASE_URL);

  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    bodyLimit: Math.max(env.MAX_UPLOAD_MB * 1024 * 1024, 1024 * 1024),
  });

  // کوکی refresh باید پیش از هوک‌های onRequest خوانده شود.
  await app.register(cookie);
  await app.register(cors, {
    origin: env.WEB_ORIGIN.split(",").map((origin) => origin.trim()),
    credentials: true,
  });
  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: env.ACCESS_TTL_SECONDS },
  });
  await app.register(multipart, {
    limits: {
      fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
      files: 1,
      fields: 10,
    },
  });

  // درخواست‌های بی‌بدنه (مثل refresh و خروج) از پشت بعضی پروکسی‌ها/تونل‌ها با
  // Transfer-Encoding: chunked و بدون Content-Type می‌رسند و Fastify برایشان ۴۱۵ می‌دهد.
  // پارسر catch-all بدنه خالی را {} می‌کند؛ بدنه واقعی با نوع ناشناخته همچنان ۴۱۵ می‌ماند.
  app.addContentTypeParser("*", { parseAs: "string" }, (_request, body, done) => {
    if (typeof body === "string" && body.trim() === "") return done(null, {});
    const error = new Error("Unsupported Media Type") as Error & { statusCode: number };
    error.statusCode = 415;
    return done(error);
  });

  // هدرهای امنیتی روی همه پاسخ‌های API؛ پاسخ‌های حجیم عمومی نیستند (no-store).
  // پاسخ SSE چت با reply.hijack از این هوک رد نمی‌شود و همان هدرها را دستی در chat.ts دارد.
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    reply.header("Cache-Control", "no-store");
    reply.raw.removeHeader("x-powered-by");
    return payload;
  });

  // ثبت متریک HTTP در پایان هر پاسخ؛ مسیر الگوی route (نه URL خام) برای
  // جلوگیری از انفجار کارتینالیتی برچسب‌ها و نشت شناسه‌ها.
  app.addHook("onResponse", async (request, reply) => {
    const route = (request as { routeOptions?: { url?: string } }).routeOptions?.url ?? "unmatched";
    metrics.observeRequest(request.method, route, reply.statusCode, reply.elapsedTime / 1000);
  });

  // سقف درخواست مسیرهای پرهزینه هوش مصنوعی در دقیقه برای هر IP (OWASP LLM10).
  // چالش روزانه GET است ولی در اولین درخواست هر روز تولید مدل دارد و باید مشمول همین سقف باشد.
  // شمارنده در production روی Redis مشترک است (چند replica) و در قطع Redis محلی می‌شود.
  const AI_POST_ROUTE_RE =
    /^\/(?:v1\/chat\/threads\/[^/]+\/messages|v1\/chat\/transcribe|v1\/quizzes|v1\/quizzes\/[^/]+\/answers|v1\/quizzes\/[^/]+\/hint|v1\/diagnostics|v1\/diagnostics\/[^/]+\/plan|v1\/writing\/submissions|v1\/concept-map|v1\/exam-preps|v1\/flashcards\/generate|v1\/mock-exams|v1\/oral-exams\/question|v1\/oral-exams\/[^/]+\/answer|v1\/oral-exams\/[^/]+\/audio|v1\/podcasts|v1\/teacher\/lessons)$/;
  const AI_PATCH_ROUTE_RE = /^\/v1\/materials\/[^/]+$/;
  const AI_GET_ROUTE_RE = /^\/v1\/gamification\/daily-challenge\/today$/;
  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0] ?? request.url;
    const isLimitedRoute =
      (request.method === "POST" && AI_POST_ROUTE_RE.test(path)) ||
      (request.method === "PATCH" && AI_PATCH_ROUTE_RE.test(path)) ||
      (request.method === "GET" && AI_GET_ROUTE_RE.test(path));
    if (!isLimitedRoute) return;
    const result = await rateLimiter.hit(request.ip);
    if (!result.allowed) {
      reply.header("Retry-After", String(result.retryAfterSeconds));
      return sendProblem(
        reply,
        tooManyRequests("به سقف درخواست در دقیقه رسیدید؛ کمی صبر کنید و دوباره تلاش کنید."),
        request.url,
      );
    }
  });

  app.decorateRequest("authUser", null);
  app.decorateRequest("adminRole", null);
  app.decorateRequest("adminReason", null);
  app.decorate("authenticate", makeAuthenticate(db));
  app.decorate("requireAdmin", makeRequireAdmin(db));

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ProblemError) {
      return sendProblem(reply, error, request.url);
    }
    // محافظ دیتابیس (Trigger 0032/0033) خطای DA001/DA002/DA003 می‌دهد؛ هر سه
    // همان قانون «نسخهٔ منتشرشده تغییرناپذیر است» هستند و به یک کد پایدار تبدیل
    // می‌شوند تا هیچ پیام خام دیتابیس به کلاینت نشت نکند.
    if (isPublishedBlueprintImmutableViolation(error)) {
      return sendProblem(
        reply,
        problem({
          status: 409,
          title: "نسخهٔ منتشرشده تغییر نمی‌کند",
          code: "BLUEPRINT_PUBLISHED_IMMUTABLE",
          detail: "ترکیب آزمون منتشرشده تغییرناپذیر است؛ برای تغییر، نسخهٔ تازه بسازید.",
        }),
        request.url,
      );
    }
    if (error instanceof ZodError) {
      return sendProblem(reply, zodProblem(error), request.url);
    }
    const statusCode =
      typeof (error as { statusCode?: unknown } | null)?.statusCode === "number"
        ? (error as { statusCode: number }).statusCode
        : 500;
    if (statusCode >= 400 && statusCode < 500) {
      request.log.warn({ err: error }, "خطای درخواست");
      return sendProblem(
        reply,
        problem({
          status: statusCode,
          title: titleForStatus(statusCode),
          detail: detailForStatus(statusCode),
        }),
        request.url,
      );
    }
    request.log.error({ err: error }, "خطای سرور");
    return sendProblem(
      reply,
      problem({
        status: 500,
        title: "خطای سرور",
        detail: "مشکلی پیش آمد؛ دوباره تلاش کنید.",
      }),
      request.url,
    );
  });

  app.setNotFoundHandler((request, reply) => {
    return sendProblem(
      reply,
      problem({
        status: 404,
        title: "یافت نشد",
        // جزئیات آدرس (از جمله query و توکن‌های احتمالی) در پاسخ بازتاب داده نمی‌شود.
        detail: "این مسیر وجود ندارد.",
      }),
      request.url,
    );
  });

  const deps: RouteDeps = {
    env,
    db,
    providers,
    payment,
    paymentProviders,
    invoicePdf,
    reportPdf,
    queue,
    mediaQueue,
    contentQueue,
    storage,
    transcriber,
    tts,
    audioTools,
    mailer,
    iapVerifier,
    metrics,
    rateLimiter,
    sms,
    liteLlm,
    aiUsage,
  };
  if (ownsDb || ownsQueue || ownsMediaQueue || ownsContentQueue || ownsAiUsage) {
    app.addHook("onClose", async () => {
      if (ownsQueue) await queue.close().catch(() => undefined);
      if (ownsMediaQueue) await mediaQueue.close().catch(() => undefined);
      if (ownsContentQueue) await contentQueue.close().catch(() => undefined);
      if (ownsDb) await db.close?.();
      if (ownsAiUsage) await aiUsage.close?.().catch(() => undefined);
    });
  }
  app.addHook("onClose", async () => {
    await rateLimiter.close().catch(() => undefined);
  });
  await registerAuthRoutes(app, deps);
  await registerMeRoutes(app, deps);
  await registerNotificationRoutes(app, deps);
  await registerMetaRoutes(app, deps);
  await registerMaterialRoutes(app, deps);
  await registerChatRoutes(app, deps);
  await registerQuizRoutes(app, deps);
  await registerMistakeRoutes(app, deps);
  await registerSchoolRoutes(app, deps);
  await registerExamPrepRoutes(app, deps);
  await registerFlashcardRoutes(app, deps);
  await registerNotebookRoutes(app, deps);
  await registerKonkurRoutes(app, deps);
  await registerMockExamRoutes(app, deps);
  await registerOralExamRoutes(app, deps);
  await registerPodcastRoutes(app, deps);
  await registerWhiteboardRoutes(app, deps);
  await registerFamilyRoutes(app, deps);
  await registerTeacherRoutes(app, deps);
  await registerGamificationRoutes(app, deps);
  await registerBillingRoutes(app, deps);
  await registerPaymentRoutes(app, deps);
  await registerIapRoutes(app, deps);
  await registerExamArchiveRoutes(app, deps);
  await registerOpsRoutes(app, deps);
  await registerSupportRoutes(app, deps);
  await registerAdminRoutes(app, deps);
  await registerAdminAiRoutes(app, deps);
  await registerAdminContentRoutes(app, deps);
  await registerSchoolAdminRoutes(app, deps);
  await registerSchoolResourceRoutes(app, deps);
  await registerCounselRoutes(app, deps);
  await registerVideoLibraryRoutes(app, deps);
  await registerVideoAiRoutes(app, deps);
  await registerDiagnosticRoutes(app, deps);
  await registerWritingRoutes(app, deps);
  await registerStudyLoopRoutes(app, deps);

  return app;
}
