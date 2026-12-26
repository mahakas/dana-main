import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { clearAiResponseCache } from "../lib/aiCache.js";
import { clientIp, writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { gatewayProblem, LiteLlmError } from "../lib/litellm.js";
import { notFound, problem, ProblemError } from "../lib/problem.js";
import { parseInput } from "../lib/validate.js";

/**
 * مدیریت دروازهٔ هوش مصنوعی از پنل ادمین.
 *
 * همهٔ تماس‌ها با LiteLLM از سرور انجام می‌شود؛ کلید اصلی دروازه هرگز به
 * مرورگر نمی‌رود. عملیات نوشتن (ساخت/بستن/حذف کلید) با دلیل ادمین در audit
 * ثبت می‌شوند و خود کلید مخفی در audit نمی‌آید.
 */

const KeyParamsSchema = z.object({ id: z.string().uuid("شناسه کلید معتبر نیست") });

const CreateKeySchema = z.object({
  alias: z.string().trim().min(2, "نام کلید حداقل ۲ نویسه است").max(60),
  models: z.array(z.string().trim().min(1).max(80)).min(1, "حداقل یک مدل انتخاب کنید").max(20),
  /** واحد بودجه در LiteLLM دلار است؛ در UI هم همین را واضح می‌گوییم. */
  maxBudgetUsd: z.number().min(0).max(1_000_000).optional(),
  budgetDuration: z.enum(["1d", "7d", "30d", "1m"]).optional(),
  rpmLimit: z.number().int().min(1).max(1_000_000).optional(),
  tpmLimit: z.number().int().min(1).max(100_000_000).optional(),
});

const UsageQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});

/** پرووایدرهایی که در فرم پنل پیشنهاد می‌شوند؛ همه با LiteLLM کار می‌کنند. */
const ProviderSchema = z.enum([
  "openai",
  "openai-compatible",
  "anthropic",
  "gemini",
  "deepseek",
  "openrouter",
  "ollama",
]);

const ModelModeSchema = z.enum([
  "chat",
  "embedding",
  "audio_transcription",
  "audio_speech",
  "image_generation",
  "rerank",
]);

const ModelNameSchema = z
  .string()
  .trim()
  .min(2, "نام مدل حداقل ۲ نویسه است")
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, "نام مدل فقط حروف کوچک لاتین، عدد، خط تیره و زیرخط");

const UpstreamModelSchema = z.string().trim().min(1, "نام مدل بالادست را بنویسید").max(120);

const ApiBaseSchema = z
  .string()
  .trim()
  .max(300)
  .refine((value) => /^https?:\/\/[^\s]+$/i.test(value), "آدرس سرویس باید با http یا https شروع شود");

const ApiKeySchema = z.string().trim().min(1).max(500);

/** قیمت هر میلیون توکن به دلار؛ LiteLLM قیمت هر توکن را نگه می‌دارد. */
const PricePerMillionSchema = z.number().min(0).max(100_000);

const CreateModelSchema = z
  .object({
    name: ModelNameSchema,
    provider: ProviderSchema,
    upstreamModel: UpstreamModelSchema,
    apiBase: ApiBaseSchema.optional(),
    apiKey: ApiKeySchema.optional(),
    mode: ModelModeSchema.default("chat"),
    priceInputPerM: PricePerMillionSchema.optional(),
    priceOutputPerM: PricePerMillionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.provider === "openai-compatible" || value.provider === "ollama") && !value.apiBase) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["apiBase"],
        message: "برای این پرووایدر آدرس سرویس (base URL) اجباری است",
      });
    }
  });

const UpdateModelSchema = z
  .object({
    upstreamModel: UpstreamModelSchema.optional(),
    apiBase: z.union([ApiBaseSchema, z.null()]).optional(),
    apiKey: ApiKeySchema.optional(),
    mode: ModelModeSchema.optional(),
    priceInputPerM: PricePerMillionSchema.optional(),
    priceOutputPerM: PricePerMillionSchema.optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "حداقل یک تغییر بفرستید",
  });

const ModelParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .min(8)
    .max(200)
    .regex(/^[A-Za-z0-9_-]+$/, "شناسه مدل معتبر نیست"),
});

/** پیشوند LiteLLM برای هر پرووایدر و اینکه آیا آدرس سرویس لازم دارد. */
const PROVIDER_PREFIX: Record<z.infer<typeof ProviderSchema>, string> = {
  openai: "openai",
  "openai-compatible": "openai",
  anthropic: "anthropic",
  gemini: "gemini",
  deepseek: "deepseek",
  openrouter: "openrouter",
  ollama: "ollama",
};

interface LiteLlmModelEntry {
  model_name: string;
  litellm_params?: { model?: string; api_base?: string };
  model_info?: {
    id?: string;
    mode?: string;
    db_model?: boolean;
    input_cost_per_token?: number | null;
    output_cost_per_token?: number | null;
  };
}

interface LiteLlmKeyEntry {
  key_id: string;
  token: string;
  key_name?: string;
  key_alias?: string;
  spend?: number;
  max_budget?: number | null;
  models?: string[];
  rpm_limit?: number | null;
  tpm_limit?: number | null;
  blocked?: boolean | null;
  budget_duration?: string | null;
  created_at?: string;
}

function normalizeKey(entry: LiteLlmKeyEntry) {
  return {
    id: entry.key_id,
    alias: entry.key_alias ?? "",
    maskedKey: entry.key_name ?? "",
    models: entry.models ?? [],
    spendUsd: Number(entry.spend ?? 0),
    maxBudgetUsd: entry.max_budget ?? null,
    rpmLimit: entry.rpm_limit ?? null,
    tpmLimit: entry.tpm_limit ?? null,
    blocked: entry.blocked === true,
    budgetDuration: entry.budget_duration ?? null,
    createdAt: entry.created_at ?? null,
  };
}

function normalizeModel(entry: LiteLlmModelEntry) {
  const upstream = entry.litellm_params?.model ?? "";
  return {
    id: entry.model_info?.id ?? null,
    name: entry.model_name,
    upstream,
    provider: upstream.split("/")[0] ?? "",
    apiBase: entry.litellm_params?.api_base ?? null,
    mode: entry.model_info?.mode ?? "chat",
    dbModel: entry.model_info?.db_model === true,
    inputCostPerToken: entry.model_info?.input_cost_per_token ?? null,
    outputCostPerToken: entry.model_info?.output_cost_per_token ?? null,
  };
}

export async function registerAdminAiRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { env, db, liteLlm, aiUsage } = deps;

  async function findKey(id: string): Promise<LiteLlmKeyEntry> {
    const list = await liteLlm.get<{ keys?: LiteLlmKeyEntry[] }>("/key/list?return_full_object=true");
    const found = (list.keys ?? []).find((entry) => entry.key_id === id);
    if (!found) throw notFound("کلید پیدا نشد.");
    return found;
  }

  async function findModel(id: string): Promise<LiteLlmModelEntry> {
    const info = await liteLlm.get<{ data?: LiteLlmModelEntry[] }>("/model/info");
    const found = (info.data ?? []).find((entry) => entry.model_info?.id === id);
    if (!found) throw notFound("مدل پیدا نشد.");
    return found;
  }

  app.get("/v1/admin/ai/status", { preHandler: [app.authenticate, app.requireAdmin("ai.read")] }, async () => {
    let healthy = false;
    let dbConnected = false;
    let error: string | null = null;
    try {
      const readiness = await liteLlm.get<{ status?: string; db?: string }>("/health/readiness");
      healthy = readiness.status === "healthy";
      dbConnected = readiness.db === "connected";
    } catch {
      error = "دروازهٔ AI پاسخ نداد؛ LiteLLM و LITELLM_MASTER_KEY را بررسی کنید.";
    }

    let models: Array<{ name: string; upstream: string; mode: string }> = [];
    let keysCount = 0;
    if (healthy) {
      const [modelInfo, keyList] = await Promise.allSettled([
        liteLlm.get<{ data?: LiteLlmModelEntry[] }>("/model/info"),
        liteLlm.get<{ keys?: LiteLlmKeyEntry[] }>("/key/list?return_full_object=true"),
      ]);
      if (modelInfo.status === "fulfilled") {
        models = (modelInfo.value.data ?? []).map((entry) => ({
          name: entry.model_name,
          upstream: entry.litellm_params?.model ?? "",
          mode: entry.model_info?.mode ?? "chat",
        }));
      }
      if (keyList.status === "fulfilled") keysCount = (keyList.value.keys ?? []).length;
    }

    return { healthy, dbConnected, models, keysCount, error };
  });

  app.get("/v1/admin/ai/models", { preHandler: [app.authenticate, app.requireAdmin("ai.read")] }, async () => {
    try {
      const info = await liteLlm.get<{ data?: LiteLlmModelEntry[] }>("/model/info");
      return { models: (info.data ?? []).map(normalizeModel) };
    } catch (error) {
      gatewayProblem(error);
    }
  });

  app.post("/v1/admin/ai/models", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request, reply) => {
    const body = parseInput(CreateModelSchema, request.body);
    const actor = currentUser(request);
    let created: { model_id?: string };
    try {
      created = await liteLlm.post("/model/new", {
        model_name: body.name,
        litellm_params: {
          model: `${PROVIDER_PREFIX[body.provider]}/${body.upstreamModel}`,
          ...(body.apiBase ? { api_base: body.apiBase } : {}),
          ...(body.apiKey ? { api_key: body.apiKey } : {}),
        },
        model_info: {
          mode: body.mode,
          ...(body.priceInputPerM !== undefined ? { input_cost_per_token: body.priceInputPerM / 1_000_000 } : {}),
          ...(body.priceOutputPerM !== undefined ? { output_cost_per_token: body.priceOutputPerM / 1_000_000 } : {}),
        },
      });
    } catch (error) {
      gatewayProblem(error);
    }
    await writeAudit(db, {
      actorId: actor.id,
      action: "admin.ai_model.create",
      entity: "ai_gateway_model",
      entityId: created.model_id ?? body.name,
      // کلید API هرگز در audit نمی‌آید؛ فقط اینکه تنظیم شده یا نه.
      diff: {
        name: body.name,
        provider: body.provider,
        upstreamModel: body.upstreamModel,
        apiBase: body.apiBase ?? null,
        mode: body.mode,
        ...(body.priceInputPerM !== undefined ? { priceInputPerM: body.priceInputPerM } : {}),
        ...(body.priceOutputPerM !== undefined ? { priceOutputPerM: body.priceOutputPerM } : {}),
        hasApiKey: Boolean(body.apiKey),
        adminReason: request.adminReason,
      },
      ip: clientIp(request.headers, request.ip),
    });
    return reply.code(201).send({ id: created.model_id ?? null, name: body.name });
  });

  app.post("/v1/admin/ai/models/:id/update", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request) => {
    const { id } = parseInput(ModelParamsSchema, request.params);
    const body = parseInput(UpdateModelSchema, request.body);
    const actor = currentUser(request);
    try {
      const model = await findModel(id);
      if (model.model_info?.db_model !== true) {
        throw problem({
          status: 409,
          title: "مدل از فایل تنظیمات می‌آید",
          detail: "این مدل در config.yaml تعریف شده است؛ از پنل فقط مدل‌هایی که در پنل ساخته‌اید قابل ویرایش‌اند.",
        });
      }
      const currentUpstream = model.litellm_params?.model ?? "";
      const prefix = currentUpstream.includes("/") ? currentUpstream.split("/")[0] : "openai";
      const litellmParams: Record<string, unknown> = {};
      if (body.upstreamModel !== undefined) litellmParams.model = `${prefix}/${body.upstreamModel}`;
      if (body.apiBase !== undefined) litellmParams.api_base = body.apiBase;
      if (body.apiKey !== undefined) litellmParams.api_key = body.apiKey;
      if (body.mode !== undefined) litellmParams.mode = body.mode;
      await liteLlm.post("/model/update", {
        model_info: {
          id,
          ...(body.mode !== undefined ? { mode: body.mode } : {}),
          ...(body.priceInputPerM !== undefined ? { input_cost_per_token: body.priceInputPerM / 1_000_000 } : {}),
          ...(body.priceOutputPerM !== undefined ? { output_cost_per_token: body.priceOutputPerM / 1_000_000 } : {}),
        },
        litellm_params: litellmParams,
        ...(body.apiBase === null ? { litellm_params_to_remove: ["api_base"] } : {}),
      });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.ai_model.update",
        entity: "ai_gateway_model",
        entityId: id,
        diff: {
          name: model.model_name,
          ...(body.upstreamModel !== undefined ? { upstreamModel: body.upstreamModel } : {}),
          ...(body.apiBase !== undefined ? { apiBase: body.apiBase } : {}),
          ...(body.apiKey !== undefined ? { hasApiKey: true } : {}),
          ...(body.mode !== undefined ? { mode: body.mode } : {}),
          ...(body.priceInputPerM !== undefined ? { priceInputPerM: body.priceInputPerM } : {}),
          ...(body.priceOutputPerM !== undefined ? { priceOutputPerM: body.priceOutputPerM } : {}),
          adminReason: request.adminReason,
        },
        ip: clientIp(request.headers, request.ip),
      });
      return { updated: true };
    } catch (error) {
      if (error instanceof ProblemError) throw error;
      gatewayProblem(error);
    }
  });

  app.post("/v1/admin/ai/models/:id/delete", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request) => {
    const { id } = parseInput(ModelParamsSchema, request.params);
    const actor = currentUser(request);
    try {
      const model = await findModel(id);
      if (model.model_info?.db_model !== true) {
        throw problem({
          status: 409,
          title: "مدل از فایل تنظیمات می‌آید",
          detail: "این مدل در config.yaml تعریف شده است؛ از پنل فقط مدل‌های ساخته‌شده در پنل قابل حذف‌اند.",
        });
      }
      await liteLlm.post("/model/delete", { id });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.ai_model.delete",
        entity: "ai_gateway_model",
        entityId: id,
        diff: { name: model.model_name, upstream: model.litellm_params?.model ?? null, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return { deleted: true };
    } catch (error) {
      if (error instanceof ProblemError) throw error;
      gatewayProblem(error);
    }
  });

  app.get("/v1/admin/ai/models/:id/health", { preHandler: [app.authenticate, app.requireAdmin("ai.read")] }, async (request) => {
    const { id } = parseInput(ModelParamsSchema, request.params);
    interface HealthResult {
      healthy_count?: number;
      unhealthy_endpoints?: Array<{ error?: string; exception_status?: number }>;
    }
    const toResult = (result: HealthResult) => {
      const rawError = result.unhealthy_endpoints?.[0]?.error ?? null;
      // پیام provider کوتاه و پاک می‌شود تا کلید یا سربرگ احراز هویت در پاسخ نماند.
      const error = rawError
        ? rawError
            .replace(/sk-[A-Za-z0-9_-]+/g, "sk-…")
            .replace(/Authorization[^,}]*/gi, "Authorization: …")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 300)
        : null;
      return { healthy: (result.healthy_count ?? 0) > 0, error };
    };
    try {
      const result = await liteLlm.get<HealthResult>(`/health?model_id=${encodeURIComponent(id)}`, {
        timeoutMs: 60_000,
      });
      return toResult(result);
    } catch (error) {
      // LiteLLM وقتی هیچ endpointی سالم نیست بدنهٔ ۵۰۳ با جزئیات برمی‌گرداند.
      if (error instanceof LiteLlmError && error.status === 503 && error.payload) {
        return toResult(error.payload as HealthResult);
      }
      gatewayProblem(error);
    }
  });

  app.get("/v1/admin/ai/keys", { preHandler: [app.authenticate, app.requireAdmin("ai.read")] }, async () => {
    try {
      const list = await liteLlm.get<{ keys?: LiteLlmKeyEntry[] }>("/key/list?return_full_object=true");
      return { keys: (list.keys ?? []).map(normalizeKey) };
    } catch (error) {
      gatewayProblem(error);
    }
  });

  app.post("/v1/admin/ai/keys", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request, reply) => {
    const body = parseInput(CreateKeySchema, request.body);
    const actor = currentUser(request);
    let created: {
      key: string;
      token?: string;
      key_alias?: string;
      models?: string[];
      max_budget?: number | null;
    };
    try {
      created = await liteLlm.post("/key/generate", {
        key_alias: body.alias,
        models: body.models,
        ...(body.maxBudgetUsd !== undefined ? { max_budget: body.maxBudgetUsd } : {}),
        ...(body.budgetDuration !== undefined ? { budget_duration: body.budgetDuration } : {}),
        ...(body.rpmLimit !== undefined ? { rpm_limit: body.rpmLimit } : {}),
        ...(body.tpmLimit !== undefined ? { tpm_limit: body.tpmLimit } : {}),
      });
    } catch (error) {
      gatewayProblem(error);
    }
    // پاسخ ساخت، هش توکن را می‌دهد نه UUID کلید؛ از فهرست همان را پیدا می‌کنیم
    // تا شناسه‌ای که به UI می‌رود با شناسهٔ بقیهٔ عملیات یکی باشد.
    let keyId: string | null = null;
    if (created.token) {
      try {
        const list = await liteLlm.get<{ keys?: LiteLlmKeyEntry[] }>("/key/list?return_full_object=true");
        keyId = (list.keys ?? []).find((entry) => entry.token === created.token)?.key_id ?? null;
      } catch {
        keyId = null;
      }
    }
    await writeAudit(db, {
      actorId: actor.id,
      action: "admin.ai_key.create",
      entity: "ai_gateway_key",
      entityId: keyId ?? body.alias,
      diff: {
        alias: body.alias,
        models: body.models,
        maxBudgetUsd: body.maxBudgetUsd ?? null,
        rpmLimit: body.rpmLimit ?? null,
        adminReason: request.adminReason,
      },
      ip: clientIp(request.headers, request.ip),
    });
    // کلید مخفی فقط همین یک بار به ادمین نشان داده می‌شود و ذخیره نمی‌شود.
    return reply.code(201).send({
      id: keyId,
      alias: created.key_alias ?? body.alias,
      models: created.models ?? body.models,
      maxBudgetUsd: created.max_budget ?? body.maxBudgetUsd ?? null,
      key: created.key,
    });
  });

  app.post("/v1/admin/ai/keys/:id/block", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request) => {
    const { id } = parseInput(KeyParamsSchema, request.params);
    const actor = currentUser(request);
    try {
      const key = await findKey(id);
      await liteLlm.post("/key/block", { key: key.token });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.ai_key.block",
        entity: "ai_gateway_key",
        entityId: id,
        diff: { alias: key.key_alias ?? null, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return { blocked: true };
    } catch (error) {
      gatewayProblem(error);
    }
  });

  app.post("/v1/admin/ai/keys/:id/unblock", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request) => {
    const { id } = parseInput(KeyParamsSchema, request.params);
    const actor = currentUser(request);
    try {
      const key = await findKey(id);
      await liteLlm.post("/key/unblock", { key: key.token });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.ai_key.unblock",
        entity: "ai_gateway_key",
        entityId: id,
        diff: { alias: key.key_alias ?? null, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return { blocked: false };
    } catch (error) {
      gatewayProblem(error);
    }
  });

  app.post("/v1/admin/ai/keys/:id/delete", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request) => {
    const { id } = parseInput(KeyParamsSchema, request.params);
    const actor = currentUser(request);
    try {
      const key = await findKey(id);
      await liteLlm.post("/key/delete", { keys: [key.token] });
      await writeAudit(db, {
        actorId: actor.id,
        action: "admin.ai_key.delete",
        entity: "ai_gateway_key",
        entityId: id,
        diff: { alias: key.key_alias ?? null, adminReason: request.adminReason },
        ip: clientIp(request.headers, request.ip),
      });
      return { deleted: true };
    } catch (error) {
      gatewayProblem(error);
    }
  });

  app.post("/v1/admin/ai/cache/clear", { preHandler: [app.authenticate, app.requireAdmin("ai.write")] }, async (request) => {
    const actor = currentUser(request);
    const cleared = clearAiResponseCache();
    await writeAudit(db, {
      actorId: actor.id,
      action: "admin.ai_cache.clear",
      entity: "ai_response_cache",
      entityId: "local",
      diff: { cleared, adminReason: request.adminReason },
      ip: clientIp(request.headers, request.ip),
    });
    return { cleared };
  });

  app.get("/v1/admin/ai/usage", { preHandler: [app.authenticate, app.requireAdmin("ai.read")] }, async (request) => {
    const { days } = parseInput(UsageQuerySchema, request.query);
    const rows = await aiUsage.usage(days);
    const rate = env.TOMAN_PER_1K_TOKENS;
    const tomanOf = (tokens: number): number => Math.round((tokens * rate) / 1000);
    const mapped = rows.map((row) => ({ ...row, toman: tomanOf(row.tokens) }));

    type UsageRow = (typeof mapped)[number];
    interface UsageGroup {
      key: string;
      requests: number;
      tokens: number;
      toman: number;
    }
    const groupBy = (keyOf: (row: UsageRow) => string): UsageGroup[] => {
      const groups = new Map<string, UsageGroup>();
      for (const row of mapped) {
        const key = keyOf(row).trim() || "?";
        const group = groups.get(key) ?? { key, requests: 0, tokens: 0, toman: 0 };
        group.requests += row.requests;
        group.tokens += row.tokens;
        group.toman += row.toman;
        groups.set(key, group);
      }
      return [...groups.values()].sort((a, b) => b.tokens - a.tokens);
    };

    // مصرف کاربران خود دانا از دفتر ai_usage (که user_id واقعی دارد)؛ خطای این
    // خواندن کل گزارش دروازه را نمی‌بندد و فقط بخش کاربر خالی می‌ماند.
    let byUser: Array<{ userId: string; name: string; requests: number; tokens: number; toman: number }> = [];
    try {
      const userRows = await db.query<{
        user_id: string;
        name: string | null;
        requests: number | string;
        tokens: number | string;
      }>(
        `SELECT COALESCE(u.user_id::text, '') AS user_id, COALESCE(us.name, '') AS name,
                count(*)::bigint AS requests,
                COALESCE(sum(u.tokens_in + u.tokens_out), 0)::bigint AS tokens
           FROM ai_usage u
           LEFT JOIN users us ON us.id = u.user_id
          WHERE u.created_at >= now() - make_interval(days => $1::int)
          GROUP BY 1, 2
          ORDER BY tokens DESC
          LIMIT 50`,
        [days],
      );
      byUser = userRows.rows.map((row) => ({
        userId: row.user_id,
        name: row.name ?? "",
        requests: Number(row.requests),
        tokens: Number(row.tokens),
        toman: tomanOf(Number(row.tokens)),
      }));
    } catch (error) {
      request.log.warn({ err: error }, "خواندن مصرف کاربران از دفتر اپلیکیشن ناموفق بود");
    }

    return {
      days,
      rate,
      rows: mapped,
      totals: {
        requests: mapped.reduce((sum, row) => sum + row.requests, 0),
        tokens: mapped.reduce((sum, row) => sum + row.tokens, 0),
        toman: mapped.reduce((sum, row) => sum + row.toman, 0),
      },
      byDay: groupBy((row) => row.day).sort((a, b) => a.key.localeCompare(b.key)),
      byModel: groupBy((row) => row.model),
      byPanel: groupBy((row) => row.panel),
      byUser,
    };
  });
}
