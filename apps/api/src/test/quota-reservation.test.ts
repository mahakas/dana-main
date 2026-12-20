import { describe, expect, it } from "vitest";
import { releaseQuotaReservation, reserveQuota } from "../lib/usage.js";
import { USER_ID, fakeDb } from "./helpers.js";

describe("رزرو اتمیک سهمیه", () => {
  it("داخل تراکنش قفل مشورتی می‌گیرد، سهمیه را می‌شمارد و رزرو درج می‌کند", async () => {
    const db = fakeDb((sql) =>
      sql.includes("FROM subscriptions")
        ? {
            rows: [
              {
                subscription_limit: "5",
                free_limit: "3",
                used_today: 2,
              },
            ],
          }
        : undefined,
    );
    const result = await reserveQuota(db, USER_ID, "chat");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reservation.feature).toBe("chat");
    expect(result.reservation.limit).toBe(5);
    expect(result.reservation.used).toBe(2);
    expect(result.reservation.id).toBeTruthy();

    const lockIndex = db.queries.findIndex((query) => query.sql.includes("pg_advisory_xact_lock"));
    const quotaIndex = db.queries.findIndex((query) => query.sql.includes("FROM subscriptions"));
    const insertIndex = db.queries.findIndex((query) =>
      query.sql.includes("INSERT INTO ai_quota_reservations"),
    );
    expect(lockIndex).toBeGreaterThan(-1);
    expect(lockIndex).toBeLessThan(quotaIndex);
    expect(quotaIndex).toBeLessThan(insertIndex);
    expect(db.queries[lockIndex]?.params[0]).toBe(`dana:quota:chat:${USER_ID}`);
    expect(db.queries[insertIndex]?.params).toEqual([USER_ID, "chat"]);
    // شمارش سهمیه رزروهای فعال را هم لحاظ می‌کند.
    expect(db.queries[quotaIndex]?.sql).toContain("FROM ai_quota_reservations");
  });

  it("با پر بودن سهمیه رزروی درج نمی‌شود", async () => {
    const db = fakeDb((sql) =>
      sql.includes("FROM subscriptions")
        ? {
            rows: [
              {
                subscription_limit: null,
                free_limit: "3",
                used_today: 3,
              },
            ],
          }
        : undefined,
    );
    const result = await reserveQuota(db, USER_ID, "chat");
    expect(result).toEqual({ ok: false, limit: 3, used: 3 });
    expect(db.queries.some((query) => query.sql.includes("INSERT INTO ai_quota_reservations"))).toBe(false);
  });

  it("آزادسازی رزرو با شناسه حذف می‌کند و خطای آن پاسخ اصلی را نمی‌شکند", async () => {
    const db = fakeDb();
    await releaseQuotaReservation(db, "reservation-1");
    const deletion = db.queries.find((query) =>
      query.sql.includes("DELETE FROM ai_quota_reservations WHERE id = $1"),
    );
    expect(deletion?.params).toEqual(["reservation-1"]);

    const failingDb = fakeDb((sql) => {
      if (sql.includes("DELETE FROM ai_quota_reservations WHERE id = $1")) {
        throw new Error("db down");
      }
      return undefined;
    });
    await expect(releaseQuotaReservation(failingDb, "reservation-2")).resolves.toBeUndefined();
  });
});
