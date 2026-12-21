import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { RouteDeps } from "../app.js";
import { clientIp, writeAudit } from "../lib/audit.js";
import { currentUser } from "../lib/auth.js";
import { gatewayProblem } from "../lib/litellm.js";
import { notFound } from "../lib/problem.js";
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

interface LiteLlmModelEntry {
  model_name: string;
  litellm_params?: { model?: string };
  model_info?: { mode?: string };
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

export async function registerAdminAiRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { env, db, liteLlm, aiUsage } = deps;

  async function findKey(id: string): Promise<LiteLlmKeyEntry> {
    const list = await liteLlm.get<{ keys?: LiteLlmKeyEntry[] }>("/key/list?return_full_object=true");
    const found = (list.keys ?? []).find((entry) => entry.key_id === id);
    if (!found) throw notFound("کلید پیدا نشد.");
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

  app.get("/v1/admin/ai/usage", { preHandler: [app.authenticate, app.requireAdmin("ai.read")] }, async (request) => {
    const { days } = parseInput(UsageQuerySchema, request.query);
    const rows = await aiUsage.usage(days);
    const rate = env.TOMAN_PER_1K_TOKENS;
    const mapped = rows.map((row) => ({
      ...row,
      toman: Math.round((row.tokens * rate) / 1000),
    }));
    return {
      days,
      rate,
      rows: mapped,
      totals: {
        requests: mapped.reduce((sum, row) => sum + row.requests, 0),
        tokens: mapped.reduce((sum, row) => sum + row.tokens, 0),
        toman: mapped.reduce((sum, row) => sum + row.toman, 0),
      },
    };
  });
}
