import { describe, expect, it } from "vitest";
import { can } from "../lib/admin-permissions.js";
import { LiteLlmError, type AiUsageReader, type LiteLlmClient } from "../lib/litellm.js";
import { bearer, fakeDb, makeTestApp, USER_ID, userRow } from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1")
    ? { rows: [userRow({ id: USER_ID, role: "admin" })] }
    : undefined;

const adminHandler = (role: string) => (sql: string, params: unknown[]) =>
  sql.includes("FROM admin_members") && String(params[0]) === USER_ID ? { rows: [{ role }] } : undefined;

const auditHandler = (sql: string) =>
  sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined;

const KEY_ROW = {
  key_id: "11111111-aaaa-4aaa-8aaa-111111111111",
  token: "hash-of-key-not-the-secret",
  key_name: "sk-...abcd",
  key_alias: "panel-1",
  spend: 0.25,
  max_budget: 5,
  models: ["dana-agnes-flash"],
  rpm_limit: 20,
  tpm_limit: 2000,
  blocked: false,
  budget_duration: "30d",
  created_at: "2026-12-21T00:00:00Z",
};

function fakeLiteLlm(overrides: {
  get?: (path: string) => Promise<unknown>;
  post?: (path: string, body?: unknown) => Promise<unknown>;
} = {}): LiteLlmClient {
  return {
    get: async (path) => (await overrides.get?.(path)) as never,
    post: async (path, body) => (await overrides.post?.(path, body)) as never,
  };
}

const emptyUsage: AiUsageReader = { usage: async () => [] };

describe("مدیریت دروازهٔ AI", () => {
  it("ماتریس مجوز دروازه درست است", () => {
    expect(can("owner", "ai.write")).toBe(true);
    expect(can("admin", "ai.read")).toBe(true);
    expect(can("analyst", "ai.read")).toBe(true);
    expect(can("analyst", "ai.write")).toBe(false);
    expect(can("finance", "ai.read")).toBe(false);
  });

  it("وضعیت دروازه، مدل‌ها و تعداد کلیدها را برمی‌گرداند", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path === "/health/readiness") return { status: "healthy", db: "connected" };
        if (path === "/model/info")
          return {
            data: [
              { model_name: "dana-tutor", litellm_params: { model: "openai/gpt-4o-mini" }, model_info: { mode: "chat" } },
            ],
          };
        if (path.startsWith("/key/list")) return { keys: [KEY_ROW] };
        throw new Error(`unexpected ${path}`);
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({ method: "GET", url: "/v1/admin/ai/status", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      healthy: boolean;
      dbConnected: boolean;
      models: Array<{ name: string; upstream: string }>;
      keysCount: number;
    };
    expect(body.healthy).toBe(true);
    expect(body.dbConnected).toBe(true);
    expect(body.models[0]).toEqual({ name: "dana-tutor", upstream: "openai/gpt-4o-mini", mode: "chat" });
    expect(body.keysCount).toBe(1);
    await app.close();
  });

  it("کلید ساخته‌شده فقط یک بار برمی‌گردد و audit بدون خود کلید ثبت می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"), auditHandler);
    const calls: Array<{ path: string; body: unknown }> = [];
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path.startsWith("/key/list")) return { keys: [KEY_ROW] };
        throw new Error(`unexpected ${path}`);
      },
      post: async (path, body) => {
        calls.push({ path, body });
        return {
          key: "sk-secret-once",
          token: KEY_ROW.token,
          key_alias: "panel-1",
          models: ["dana-agnes-flash"],
          max_budget: 5,
        };
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/ai/keys",
      headers: { ...bearer(app), "x-admin-reason": "ساخت کلید برای پنل یک" },
      payload: { alias: "panel-1", models: ["dana-agnes-flash"], maxBudgetUsd: 5, rpmLimit: 20 },
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { key: string }).key).toBe("sk-secret-once");
    expect((response.json() as { id: string }).id).toBe(KEY_ROW.key_id);
    expect(calls[0]?.path).toBe("/key/generate");
    expect(calls[0]?.body).toMatchObject({ key_alias: "panel-1", models: ["dana-agnes-flash"], max_budget: 5 });

    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.ai_key.create");
    expect(JSON.stringify(audit?.params)).not.toContain("sk-secret-once");
    await app.close();
  });

  it("بدون دلیل ادمین، ساخت کلید رد می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db, liteLlm: fakeLiteLlm(), aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/ai/keys",
      headers: bearer(app),
      payload: { alias: "panel-1", models: ["dana-agnes-flash"] },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });

  it("بستن کلید با شناسه، توکن هش‌شده را به دروازه می‌فرستد نه کلید خام", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"), auditHandler);
    const posted: Array<{ path: string; body: unknown }> = [];
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path.startsWith("/key/list")) return { keys: [KEY_ROW] };
        throw new Error(`unexpected ${path}`);
      },
      post: async (path, body) => {
        posted.push({ path, body });
        return {};
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/ai/keys/${KEY_ROW.key_id}/block`,
      headers: { ...bearer(app), "x-admin-reason": "بستن کلید پنل یک" },
    });
    expect(response.statusCode).toBe(200);
    expect(posted[0]).toEqual({ path: "/key/block", body: { key: KEY_ROW.token } });
    await app.close();
  });

  it("مصرف را با نرخ هر هزار توکن به تومان تبدیل می‌کند", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const aiUsage: AiUsageReader = {
      usage: async (days) => {
        expect(days).toBe(7);
        return [
          {
            day: "2026-12-20",
            panel: "master",
            model: "dana-agnes-flash",
            user: "",
            requests: 2,
            tokensIn: 1000,
            tokensOut: 500,
            tokens: 1500,
          },
        ];
      },
    };
    const app = await makeTestApp({ db, liteLlm: fakeLiteLlm(), aiUsage });
    const response = await app.inject({ method: "GET", url: "/v1/admin/ai/usage?days=7", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      rate: number;
      rows: Array<{ toman: number }>;
      totals: { toman: number };
      byDay: Array<{ key: string; toman: number }>;
      byModel: Array<{ key: string; tokens: number }>;
    };
    expect(body.rate).toBe(700);
    expect(body.rows[0]?.toman).toBe(1050);
    expect(body.totals.toman).toBe(1050);
    expect(body.byDay).toEqual([{ key: "2026-12-20", requests: 2, tokens: 1500, toman: 1050 }]);
    expect(body.byModel[0]?.key).toBe("dana-agnes-flash");
    await app.close();
  });

  it("نقش بدون مجوز به دروازه دسترسی ندارد", async () => {
    const db = fakeDb(usersHandler, adminHandler("finance"));
    const app = await makeTestApp({ db, liteLlm: fakeLiteLlm(), aiUsage: emptyUsage });
    const response = await app.inject({ method: "GET", url: "/v1/admin/ai/status", headers: bearer(app) });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it("فهرست مدل‌ها کلید API را برنمی‌گرداند", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path === "/model/info")
          return {
            data: [
              {
                model_name: "dana-gpt",
                litellm_params: { model: "openai/gpt-4o-mini", api_base: "https://api.example.com/v1", api_key: "sk-super-secret" },
                model_info: { id: "22222222-bbbb-4bbb-8bbb-222222222222", mode: "chat", db_model: true },
              },
            ],
          };
        throw new Error(`unexpected ${path}`);
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({ method: "GET", url: "/v1/admin/ai/models", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain("sk-super-secret");
    const body = response.json() as { models: Array<Record<string, unknown>> };
    expect(body.models[0]).toMatchObject({
      name: "dana-gpt",
      upstream: "openai/gpt-4o-mini",
      provider: "openai",
      apiBase: "https://api.example.com/v1",
      dbModel: true,
    });
    await app.close();
  });

  it("مدل تازه با آدرس و کلید به دروازه اضافه می‌شود و کلید در audit نمی‌آید", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"), auditHandler);
    const posted: Array<{ path: string; body: unknown }> = [];
    const liteLlm = fakeLiteLlm({
      post: async (path, body) => {
        posted.push({ path, body });
        return { model_id: "33333333-cccc-4ccc-8ccc-333333333333" };
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/ai/models",
      headers: { ...bearer(app), "x-admin-reason": "افزودن پرووایدر آزمایشی" },
      payload: {
        name: "dana-gpt",
        provider: "openai-compatible",
        upstreamModel: "gpt-4o-mini",
        apiBase: "https://api.example.com/v1",
        apiKey: "sk-super-secret",
        mode: "chat",
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.body).not.toContain("sk-super-secret");
    expect(posted[0]).toEqual({
      path: "/model/new",
      body: {
        model_name: "dana-gpt",
        litellm_params: {
          model: "openai/gpt-4o-mini",
          api_base: "https://api.example.com/v1",
          api_key: "sk-super-secret",
        },
        model_info: { mode: "chat" },
      },
    });
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.ai_model.create");
    expect(JSON.stringify(audit?.params)).not.toContain("sk-super-secret");
    await app.close();
  });

  it("برای پرووایدر سازگار با OpenAI بدون آدرس، درخواست رد می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const app = await makeTestApp({ db, liteLlm: fakeLiteLlm(), aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/ai/models",
      headers: { ...bearer(app), "x-admin-reason": "افزودن پرووایدر آزمایشی" },
      payload: { name: "dana-gpt", provider: "openai-compatible", upstreamModel: "gpt-4o-mini" },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });

  it("مدل تعریف‌شده در فایل تنظیمات از پنل حذف نمی‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path === "/model/info")
          return {
            data: [
              {
                model_name: "dana-tutor",
                litellm_params: { model: "openai/gpt-4o-mini" },
                model_info: { id: "44444444-dddd-4ddd-8ddd-444444444444", db_model: false },
              },
            ],
          };
        throw new Error(`unexpected ${path}`);
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/ai/models/44444444-dddd-4ddd-8ddd-444444444444/delete",
      headers: { ...bearer(app), "x-admin-reason": "تلاش برای حذف مدل کانفیگ" },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it("مدل ساخته‌شده در پنل حذف می‌شود و audit ثبت می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"), auditHandler);
    const posted: Array<{ path: string; body: unknown }> = [];
    const modelId = "55555555-eeee-4eee-8eee-555555555555";
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path === "/model/info")
          return {
            data: [
              {
                model_name: "dana-gpt",
                litellm_params: { model: "openai/gpt-4o-mini" },
                model_info: { id: modelId, db_model: true },
              },
            ],
          };
        throw new Error(`unexpected ${path}`);
      },
      post: async (path, body) => {
        posted.push({ path, body });
        return {};
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: `/v1/admin/ai/models/${modelId}/delete`,
      headers: { ...bearer(app), "x-admin-reason": "حذف پرووایدر آزمایشی" },
    });
    expect(response.statusCode).toBe(200);
    expect(posted[0]).toEqual({ path: "/model/delete", body: { id: modelId } });
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit?.params[1]).toBe("admin.ai_model.delete");
    await app.close();
  });

  it("قیمت هر میلیون توکن به قیمت هر توکن LiteLLM تبدیل می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"), auditHandler);
    const posted: Array<{ path: string; body: unknown }> = [];
    const liteLlm = fakeLiteLlm({
      post: async (path, body) => {
        posted.push({ path, body });
        return { model_id: "66666666-ffff-4fff-8fff-666666666666" };
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "POST",
      url: "/v1/admin/ai/models",
      headers: { ...bearer(app), "x-admin-reason": "افزودن مدل با قیمت" },
      payload: {
        name: "dana-priced",
        provider: "openai",
        upstreamModel: "gpt-4o-mini",
        apiKey: "sk-secret",
        priceInputPerM: 2,
        priceOutputPerM: 8,
      },
    });
    expect(response.statusCode).toBe(201);
    const body = posted[0]?.body as { model_info: Record<string, number> };
    expect(body.model_info.input_cost_per_token).toBeCloseTo(0.000002);
    expect(body.model_info.output_cost_per_token).toBeCloseTo(0.000008);
    expect(body.model_info.mode).toBe("chat");
    await app.close();
  });

  it("پاسخ ۵۰۳ سلامت هم به نتیجهٔ ناسالم تبدیل می‌شود", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const modelId = "88888888-bbbb-4bbb-8bbb-888888888888";
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path === `/health?model_id=${modelId}`)
          throw new LiteLlmError(503, "all unhealthy", {
            healthy_count: 0,
            unhealthy_endpoints: [{ error: "AuthenticationError: no key", exception_status: 401 }],
          });
        throw new Error(`unexpected ${path}`);
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "GET",
      url: `/v1/admin/ai/models/${modelId}/health`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { healthy: boolean; error: string };
    expect(body.healthy).toBe(false);
    expect(body.error).toContain("AuthenticationError");
    await app.close();
  });

  it("سلامت یک مدل را از دروازه می‌خواند و خطای provider را پاک برمی‌گرداند", async () => {
    const db = fakeDb(usersHandler, adminHandler("owner"));
    const modelId = "77777777-aaaa-4aaa-8aaa-777777777777";
    const liteLlm = fakeLiteLlm({
      get: async (path) => {
        if (path === `/health?model_id=${modelId}`)
          return {
            healthy_count: 0,
            unhealthy_endpoints: [
              { error: "AuthenticationError: bad key sk-super-secret Authorization: Bearer sk-super-secret", exception_status: 401 },
            ],
          };
        throw new Error(`unexpected ${path}`);
      },
    });
    const app = await makeTestApp({ db, liteLlm, aiUsage: emptyUsage });
    const response = await app.inject({
      method: "GET",
      url: `/v1/admin/ai/models/${modelId}/health`,
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { healthy: boolean; error: string };
    expect(body.healthy).toBe(false);
    expect(body.error).not.toContain("sk-super-secret");
    expect(body.error).toContain("sk-…");
    await app.close();
  });
});
