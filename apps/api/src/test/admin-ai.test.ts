import { describe, expect, it } from "vitest";
import { can } from "../lib/admin-permissions.js";
import type { AiUsageReader, LiteLlmClient } from "../lib/litellm.js";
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
          { panel: "master", model: "dana-agnes-flash", requests: 2, tokensIn: 1000, tokensOut: 500, tokens: 1500 },
        ];
      },
    };
    const app = await makeTestApp({ db, liteLlm: fakeLiteLlm(), aiUsage });
    const response = await app.inject({ method: "GET", url: "/v1/admin/ai/usage?days=7", headers: bearer(app) });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { rate: number; rows: Array<{ toman: number }>; totals: { toman: number } };
    expect(body.rate).toBe(700);
    expect(body.rows[0]?.toman).toBe(1050);
    expect(body.totals.toman).toBe(1050);
    await app.close();
  });

  it("نقش بدون مجوز به دروازه دسترسی ندارد", async () => {
    const db = fakeDb(usersHandler, adminHandler("finance"));
    const app = await makeTestApp({ db, liteLlm: fakeLiteLlm(), aiUsage: emptyUsage });
    const response = await app.inject({ method: "GET", url: "/v1/admin/ai/status", headers: bearer(app) });
    expect(response.statusCode).toBe(403);
    await app.close();
  });
});
