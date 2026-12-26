import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db.js";
import { processOralGradeJob, processPodcastJob, sweepExpiredMedia } from "../lib/mediaProcessing.js";
import { fulfillOrder } from "../lib/payments/fulfill.js";
import { MockPaymentProvider } from "../lib/payments/mock.js";
import type { OrderRow } from "../lib/serialize.js";
import type { StorageOps } from "../lib/storage.js";
import {
  bearer,
  fakeAudioTools,
  fakeDb,
  fakeProviders,
  fakeTranscriber,
  fakeTts,
  makeTestApp,
  makeTestEnv,
  ORAL_EXAM_ID,
  ORDER_ID,
  OTHER_USER_ID,
  PAYMENT_ID,
  PODCAST_ID,
  USER_ID,
} from "./helpers.js";

const REFUND_ID = "91919191-9191-4919-8919-919191919191";
const PLAN_ID = "41414141-4141-4414-8414-414141414141";

function baseOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: ORDER_ID,
    user_id: USER_ID,
    kind: "subscription",
    plan_id: PLAN_ID,
    plan_code: "pro",
    plan_interval: "month",
    amount_rial: "500000",
    discount_rial: "0",
    total_rial: "500000",
    status: "pending",
    paid_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function fakeStorage(overrides: Partial<StorageOps> = {}): StorageOps {
  return {
    put: vi.fn(async () => undefined),
    read: vi.fn(async () => Buffer.from("audio")),
    delete: vi.fn(async () => undefined),
    exists: vi.fn(async () => true),
    ...overrides,
  } as unknown as StorageOps;
}

const adminOwnerHandlers = [
  (sql: string) =>
    sql.includes("FROM users WHERE id = $1")
      ? { rows: [{ id: USER_ID, phone: "09120000001", name: "مالک", role: "admin", status: "active" }] }
      : undefined,
  (sql: string) =>
    sql.includes("FROM admin_members")
      ? { rows: [{ user_id: USER_ID, role: "owner", status: "active" }] }
      : undefined,
  (sql: string) => (sql.includes("INSERT INTO audit_logs") ? { rows: [], rowCount: 1 } : undefined),
];

function verifiedPayment(amountRial = "500000") {
  return {
    id: PAYMENT_ID,
    order_id: ORDER_ID,
    provider: "mock",
    authority: "MOCK-AUTH-1",
    ref_id: "MOCK-REF-1",
    card_pan: "603799******1234",
    amount_rial: amountRial,
    status: "verified",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

describe("P1 Validation — B09-03: fulfillOrder atomicity & rollback", () => {
  it("در شکست INSERT subscriptions کل تراکنش rollback می‌شود و سفارش fulfilled نمی‌ماند", async () => {
    const state = {
      orderStatus: "pending",
      subscriptions: 0,
      invoices: 0,
      committed: false,
      rolledBack: false,
    };

    const db: Db = {
      query: async () => {
        throw new Error("کوئری نباید خارج از تراکنش اجرا شود");
      },
      transaction: async <T>(work: (tx: Db) => Promise<T>): Promise<T> => {
        const snapshot = { ...state };
        const tx: Db = {
          query: async <R>(sql: string) => {
            if (sql.includes("UPDATE orders SET status = 'fulfilled'")) {
              if (state.orderStatus === "fulfilled") return { rows: [] as R[], rowCount: 0 };
              state.orderStatus = "fulfilled";
              return { rows: [{ id: ORDER_ID }] as R[], rowCount: 1 };
            }
            if (sql.includes("INSERT INTO subscriptions")) {
              throw new Error("simulated subscription DB failure");
            }
            if (sql.includes("SELECT nextval('invoice_number_seq')")) {
              return { rows: [{ nextval: 1 }] as R[], rowCount: 1 };
            }
            if (sql.includes("INSERT INTO invoices")) {
              state.invoices += 1;
              return { rows: [] as R[], rowCount: 1 };
            }
            return { rows: [] as R[], rowCount: 0 };
          },
        };
        try {
          const result = await work(tx);
          state.committed = true;
          return result;
        } catch (err) {
          state.orderStatus = snapshot.orderStatus;
          state.subscriptions = snapshot.subscriptions;
          state.invoices = snapshot.invoices;
          state.rolledBack = true;
          throw err;
        }
      },
    };

    await expect(fulfillOrder(db, baseOrder(), "mock")).rejects.toThrow("simulated subscription DB failure");
    expect(state.rolledBack).toBe(true);
    expect(state.committed).toBe(false);
    expect(state.orderStatus).toBe("pending");
    expect(state.invoices).toBe(0);
  });

  it("در شکست INSERT wallet_transactions کل تراکنش شارژ کیف پول rollback می‌شود", async () => {
    const state = { orderStatus: "pending", balance: 0n, txCount: 0, rolledBack: false };
    const db: Db = {
      query: async () => {
        throw new Error("خارج از تراکنش ممنوع");
      },
      transaction: async <T>(work: (tx: Db) => Promise<T>): Promise<T> => {
        const snapshot = { ...state };
        const tx: Db = {
          query: async <R>(sql: string) => {
            if (sql.includes("UPDATE orders SET status = 'fulfilled'")) {
              state.orderStatus = "fulfilled";
              return { rows: [{ id: ORDER_ID }] as R[], rowCount: 1 };
            }
            if (sql.includes("INSERT INTO wallets")) {
              state.balance += 500000n;
              return { rows: [] as R[], rowCount: 1 };
            }
            if (sql.includes("INSERT INTO wallet_transactions")) {
              throw new Error("simulated ledger failure");
            }
            return { rows: [] as R[], rowCount: 0 };
          },
        };
        try {
          return await work(tx);
        } catch (err) {
          state.orderStatus = snapshot.orderStatus;
          state.balance = snapshot.balance;
          state.txCount = snapshot.txCount;
          state.rolledBack = true;
          throw err;
        }
      },
    };

    await expect(fulfillOrder(db, baseOrder({ kind: "wallet_topup", plan_id: null }), "mock")).rejects.toThrow(
      "simulated ledger failure",
    );
    expect(state.rolledBack).toBe(true);
    expect(state.orderStatus).toBe("pending");
    expect(state.balance).toBe(0n);
  });

  it("ایدمپوتنسی: اگر سفارش قبلاً fulfilled باشد هیچ اشتراک یا فاکتور جدیدی ساخته نمی‌شود", async () => {
    const executed: string[] = [];
    const db: Db = {
      query: async () => ({ rows: [], rowCount: 0 }),
      transaction: async <T>(work: (tx: Db) => Promise<T>): Promise<T> => {
        return work({
          query: async <R>(sql: string) => {
            executed.push(sql);
            return { rows: [] as R[], rowCount: 0 };
          },
        });
      },
    };
    await fulfillOrder(db, baseOrder({ status: "fulfilled" }), "mock");
    expect(executed).toHaveLength(1);
    expect(executed[0]).toContain("UPDATE orders SET status = 'fulfilled'");
  });

  it("در retry پس از رفع خطا، سفارش یک‌بار فعال و فاکتور صادر می‌شود", async () => {
    let failOnce = true;
    const state = { orderStatus: "pending", subscriptions: 0, invoices: 0 };
    const db: Db = {
      query: async () => {
        throw new Error("خارج از تراکنش ممنوع");
      },
      transaction: async <T>(work: (tx: Db) => Promise<T>): Promise<T> => {
        const snapshot = { ...state };
        const tx: Db = {
          query: async <R>(sql: string) => {
            if (sql.includes("UPDATE orders SET status = 'fulfilled'")) {
              if (state.orderStatus === "fulfilled") return { rows: [] as R[], rowCount: 0 };
              state.orderStatus = "fulfilled";
              return { rows: [{ id: ORDER_ID }] as R[], rowCount: 1 };
            }
            if (sql.includes("INSERT INTO subscriptions")) {
              state.subscriptions += 1;
              return { rows: [] as R[], rowCount: 1 };
            }
            if (sql.includes("SELECT nextval('invoice_number_seq')")) {
              if (failOnce) {
                failOnce = false;
                throw new Error("transient invoice failure");
              }
              return { rows: [{ nextval: 42 }] as R[], rowCount: 1 };
            }
            if (sql.includes("INSERT INTO invoices")) {
              state.invoices += 1;
              return { rows: [] as R[], rowCount: 1 };
            }
            return { rows: [] as R[], rowCount: 0 };
          },
        };
        try {
          return await work(tx);
        } catch (err) {
          state.orderStatus = snapshot.orderStatus;
          state.subscriptions = snapshot.subscriptions;
          state.invoices = snapshot.invoices;
          throw err;
        }
      },
    };

    await expect(fulfillOrder(db, baseOrder(), "mock")).rejects.toThrow("transient invoice failure");
    expect(state.orderStatus).toBe("pending");
    expect(state.subscriptions).toBe(0);

    await fulfillOrder(db, baseOrder(), "mock");
    expect(state.orderStatus).toBe("fulfilled");
    expect(state.subscriptions).toBe(1);
    expect(state.invoices).toBe(1);
  });
});

describe("P1 Validation — B08-01: sweepExpiredMedia preserves audio_key on delete failure", () => {
  it("در شکست storage.delete، کلید audio_key پاک نمی‌شود و پس از بازیابی در retry پاک می‌شود", async () => {
    const keys = new Map<string, string | null>([
      [ORAL_EXAM_ID, "oral/1.webm"],
      [PODCAST_ID, "podcasts/1.mp3"],
    ]);
    let storageDown = true;
    const storage = fakeStorage({
      delete: vi.fn(async (key: string) => {
        if (storageDown && key === "oral/1.webm") throw new Error("S3 503");
        if (storageDown && key === "podcasts/1.mp3") throw new Error("S3 503");
      }),
    });

    const db = fakeDb(
      (sql) =>
        sql.includes("setting") || sql.includes("app_settings")
          ? { rows: [{ value: 30 }] }
          : undefined,
      (sql) =>
        sql.includes("SELECT id, audio_key FROM oral_exams")
          ? {
              rows: keys.get(ORAL_EXAM_ID)
                ? [{ id: ORAL_EXAM_ID, audio_key: keys.get(ORAL_EXAM_ID) }]
                : [],
            }
          : undefined,
      (sql) =>
        sql.includes("SELECT id, audio_key FROM podcasts")
          ? {
              rows: keys.get(PODCAST_ID)
                ? [{ id: PODCAST_ID, audio_key: keys.get(PODCAST_ID) }]
                : [],
            }
          : undefined,
      (sql, params) => {
        if (sql.includes("UPDATE oral_exams SET audio_key = NULL")) {
          keys.set(String(params[0]), null);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes("UPDATE podcasts SET audio_key = NULL")) {
          keys.set(String(params[0]), null);
          return { rows: [], rowCount: 1 };
        }
        return undefined;
      },
    );

    const deps = {
      db,
      env: makeTestEnv(),
      providers: fakeProviders(),
      storage,
      transcriber: fakeTranscriber(),
      tts: fakeTts(),
      audioTools: fakeAudioTools(),
    };

    const first = await sweepExpiredMedia(deps);
    expect(first.oralAudioDeleted).toBe(0);
    expect(first.podcastAudioDeleted).toBe(0);
    expect(keys.get(ORAL_EXAM_ID)).toBe("oral/1.webm");
    expect(keys.get(PODCAST_ID)).toBe("podcasts/1.mp3");

    storageDown = false;
    const second = await sweepExpiredMedia(deps);
    expect(second.oralAudioDeleted).toBe(1);
    expect(second.podcastAudioDeleted).toBe(1);
    expect(keys.get(ORAL_EXAM_ID)).toBeNull();
    expect(keys.get(PODCAST_ID)).toBeNull();
  });
});

describe("P1 Validation — B10-01: deleted account stops oral/podcast jobs before side effects", () => {
  it("processOralGradeJob برای کاربر حذف‌شده (deleted_at IS NOT NULL) هیچ تماس storage/STT/AI ندارد", async () => {
    const storage = fakeStorage();
    const transcriber = fakeTranscriber();
    const transcribeSpy = vi.spyOn(transcriber, "transcribe");
    const providers = fakeProviders();
    const chatSpy = vi.spyOn(providers.chat, "chat");

    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT * FROM oral_exams WHERE id = $1")
          ? {
              rows: [
                {
                  id: ORAL_EXAM_ID,
                  user_id: USER_ID,
                  question: "سؤال",
                  rubric: "معیار",
                  status: "queued",
                  audio_key: "oral/1.webm",
                  transcript: null,
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM users WHERE id = $1 AND deleted_at IS NULL") ? { rows: [] } : undefined),
    );

    await processOralGradeJob(
      {
        db,
        env: makeTestEnv(),
        providers,
        storage,
        transcriber,
        tts: fakeTts(),
        audioTools: fakeAudioTools(),
      },
      ORAL_EXAM_ID,
    );

    expect(storage.read).not.toHaveBeenCalled();
    expect(transcribeSpy).not.toHaveBeenCalled();
    expect(chatSpy).not.toHaveBeenCalled();
    expect(db.queries.some((q) => q.sql.startsWith("UPDATE oral_exams"))).toBe(false);
  });

  it("processPodcastJob برای کاربر حذف‌شده هیچ تماس TTS/AI/storage ندارد", async () => {
    const storage = fakeStorage();
    const tts = fakeTts();
    const ttsSpy = vi.spyOn(tts, "synthesize");
    const providers = fakeProviders();
    const chatSpy = vi.spyOn(providers.chat, "chat");

    const db = fakeDb(
      (sql) =>
        sql.includes("SELECT * FROM podcasts WHERE id = $1")
          ? {
              rows: [
                {
                  id: PODCAST_ID,
                  user_id: USER_ID,
                  topic_id: null,
                  material_ids: ["11111111-1111-4111-8111-111111111112"],
                  title: "پادکست",
                  voice: "female",
                  status: "queued",
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM users WHERE id = $1 AND deleted_at IS NULL") ? { rows: [] } : undefined),
    );

    await processPodcastJob(
      {
        db,
        env: makeTestEnv(),
        providers,
        storage,
        transcriber: fakeTranscriber(),
        tts,
        audioTools: fakeAudioTools(),
      },
      PODCAST_ID,
    );

    expect(ttsSpy).not.toHaveBeenCalled();
    expect(chatSpy).not.toHaveBeenCalled();
    expect(storage.put).not.toHaveBeenCalled();
    expect(db.queries.some((q) => q.sql.startsWith("UPDATE podcasts"))).toBe(false);
  });
});

describe("P1 Validation — B17D-REFUND-01 & B17D-REFUND-02: refund concurrency & gateway failure", () => {
  it("B17D-REFUND-01: دو درخواست هم‌زمان بازپرداخت با قفل FOR UPDATE در تراکنش بیش از مبلغ پرداخت رزرو نمی‌کنند", async () => {
    const refunds: Array<{ id: string; amount_rial: string; status: string }> = [];
    let lockQueue: Promise<void> = Promise.resolve();
    const sawForUpdate: string[] = [];

    const innerDb = fakeDb(
      ...adminOwnerHandlers,
      (sql) => {
        if (sql.includes("FROM payments WHERE id = $1")) {
          if (sql.includes("FOR UPDATE")) sawForUpdate.push(sql);
          return { rows: [verifiedPayment("500000")] };
        }
        return undefined;
      },
      (sql) => {
        if (sql.includes("FROM refunds") && sql.includes("SUM")) {
          const total = refunds.reduce((sum, r) => sum + BigInt(r.amount_rial), 0n);
          return { rows: [{ total: total.toString() }] };
        }
        return undefined;
      },
      (sql, params) => {
        if (sql.includes("INSERT INTO refunds")) {
          const row = {
            id: refunds.length === 0 ? REFUND_ID : "92929292-9292-4929-8929-929292929292",
            payment_id: String(params[0]),
            amount_rial: String(params[1]),
            reason: String(params[2]),
            status: "requested",
            gateway_ref: null,
            requested_by: String(params[3]),
            approved_by: null,
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
          };
          refunds.push({ id: row.id, amount_rial: row.amount_rial, status: row.status });
          return { rows: [row] };
        }
        return undefined;
      },
    );

    const db: Db = {
      query: innerDb.query,
      transaction: async <T>(work: (tx: Db) => Promise<T>): Promise<T> => {
        let release!: () => void;
        const next = new Promise<void>((resolve) => {
          release = resolve;
        });
        const prev = lockQueue;
        lockQueue = next;
        await prev;
        try {
          return await work(innerDb);
        } finally {
          release();
        }
      },
    };

    const app = await makeTestApp({ db, payment: new MockPaymentProvider("http://localhost:3001") });
    const headers = { ...bearer(app), "x-admin-reason": "تست هم‌زمانی بازپرداخت" };
    const [r1, r2] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/v1/admin/refunds",
        headers,
        payload: { paymentId: PAYMENT_ID, amountRial: 300000, reason: "درخواست اول" },
      }),
      app.inject({
        method: "POST",
        url: "/v1/admin/refunds",
        headers,
        payload: { paymentId: PAYMENT_ID, amountRial: 300000, reason: "درخواست دوم" },
      }),
    ]);

    const codes = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
    expect(codes).toEqual([201, 409]);
    expect(refunds).toHaveLength(1);
    expect(sawForUpdate.length).toBeGreaterThanOrEqual(2);
    await app.close();
  });

  it("B17D-REFUND-02: در دو تأیید هم‌زمان فقط یک درخواست درگاه را صدا می‌زند (claim اتمیک sent)", async () => {
    let refundStatus = "requested";
    let gatewayCalls = 0;

    class CountingProvider extends MockPaymentProvider {
      override async refund(input: { authority: string; amountRial: bigint }) {
        gatewayCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return super.refund(input);
      }
    }

    const baseRow = {
      id: REFUND_ID,
      payment_id: PAYMENT_ID,
      amount_rial: "500000",
      reason: "پرداخت تکراری",
      gateway_ref: null as string | null,
      requested_by: OTHER_USER_ID,
      approved_by: null as string | null,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };

    const db = fakeDb(
      ...adminOwnerHandlers,
      (sql) =>
        sql.includes("FROM refunds WHERE id = $1") ? { rows: [{ ...baseRow, status: refundStatus }] } : undefined,
      (sql) => (sql.includes("FROM payments WHERE id = $1") ? { rows: [verifiedPayment("500000")] } : undefined),
      (sql, params) => {
        if (sql.includes("UPDATE refunds SET status = 'sent'")) {
          if (refundStatus !== "requested") return { rows: [], rowCount: 0 };
          refundStatus = "sent";
          return { rows: [{ ...baseRow, status: "sent", approved_by: String(params[1]) }], rowCount: 1 };
        }
        if (sql.includes("UPDATE refunds SET status = 'done'")) {
          if (refundStatus !== "sent") return { rows: [], rowCount: 0 };
          refundStatus = "done";
          return {
            rows: [
              {
                ...baseRow,
                status: "done",
                approved_by: String(params[1]),
                gateway_ref: String(params[2]),
              },
            ],
            rowCount: 1,
          };
        }
        return undefined;
      },
      (sql) =>
        sql.startsWith("UPDATE payments") || sql.startsWith("UPDATE orders") || sql.startsWith("UPDATE subscriptions")
          ? { rows: [], rowCount: 1 }
          : undefined,
    );

    const app = await makeTestApp({ db, payment: new CountingProvider("http://localhost:3001") });
    const headers = { ...bearer(app), "x-admin-reason": "تست claim اتمیک درگاه" };
    const [r1, r2] = await Promise.all([
      app.inject({ method: "POST", url: `/v1/admin/refunds/${REFUND_ID}/approve`, headers }),
      app.inject({ method: "POST", url: `/v1/admin/refunds/${REFUND_ID}/approve`, headers }),
    ]);

    const codes = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    expect(gatewayCalls).toBe(1);
    expect(refundStatus).toBe("done");
    await app.close();
  });

  it("B17D-REFUND-02: در پرتاب استثنا از درگاه، بازپرداخت sent -> failed می‌شود و پرداخت دست‌نخورده می‌ماند", async () => {
    let refundStatus = "requested";
    class ThrowingProvider extends MockPaymentProvider {
      override async refund(): Promise<{ ok: boolean; refId?: string; raw: unknown }> {
        throw new Error("gateway timeout");
      }
    }

    const db = fakeDb(
      ...adminOwnerHandlers,
      (sql) =>
        sql.includes("FROM refunds WHERE id = $1")
          ? {
              rows: [
                {
                  id: REFUND_ID,
                  payment_id: PAYMENT_ID,
                  amount_rial: "500000",
                  reason: "تست خطای شبکه",
                  status: refundStatus,
                  requested_by: OTHER_USER_ID,
                  approved_by: null,
                  created_at: "2026-01-01T00:00:00.000Z",
                },
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM payments WHERE id = $1") ? { rows: [verifiedPayment("500000")] } : undefined),
      (sql) => {
        if (sql.includes("UPDATE refunds SET status = 'sent'")) {
          refundStatus = "sent";
          return { rows: [{ id: REFUND_ID, status: "sent" }], rowCount: 1 };
        }
        if (sql.includes("UPDATE refunds SET status = 'failed'")) {
          expect(refundStatus).toBe("sent");
          refundStatus = "failed";
          return { rows: [], rowCount: 1 };
        }
        return undefined;
      },
    );

    const app = await makeTestApp({ db, payment: new ThrowingProvider("http://localhost:3001") });
    const res = await app.inject({
      method: "POST",
      url: `/v1/admin/refunds/${REFUND_ID}/approve`,
      headers: { ...bearer(app), "x-admin-reason": "تست خطای شبکه درگاه" },
    });

    expect(res.statusCode).toBe(502);
    expect(refundStatus).toBe("failed");
    expect(db.queries.some((q) => q.sql.startsWith("UPDATE payments SET status = 'refunded'"))).toBe(false);
    await app.close();
  });
});
