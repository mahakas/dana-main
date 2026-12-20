import { describe, expect, it } from "vitest";
import { computeSm2Review } from "../lib/sm2.js";
import {
  FLASHCARD_ID,
  USER_ID,
  bearer,
  fakeDb,
  makeTestApp,
  userRow,
} from "./helpers.js";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

function cardRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: FLASHCARD_ID,
    user_id: USER_ID,
    topic_id: null,
    front: "۲+۲ چند است؟",
    back: "۴",
    ease: 2.5,
    interval_days: 0,
    due_at: "2026-01-01T00:00:00.000Z",
    reps: 0,
    lapses: 0,
    ...overrides,
  };
}

describe("computeSm2Review", () => {
  const settings = { firstIntervalDays: 1, secondIntervalDays: 6 };

  it("توالی SM-2 را می‌سازد: ۱، ۶، و بعد ضرب در ضریب آسانی", () => {
    let state = computeSm2Review({ ease: 2.5, intervalDays: 0, reps: 0, lapses: 0 }, 4, settings);
    expect(state).toMatchObject({ reps: 1, intervalDays: 1, ease: 2.5 });
    state = computeSm2Review(state, 4, settings);
    expect(state).toMatchObject({ reps: 2, intervalDays: 6 });
    state = computeSm2Review(state, 4, settings);
    expect(state).toMatchObject({ reps: 3, intervalDays: 15 });
  });

  it("کیفیت زیر ۳ کارت را از نو شروع می‌کند و خطا را می‌شمارد", () => {
    const result = computeSm2Review({ ease: 2.5, intervalDays: 6, reps: 2, lapses: 0 }, 0, settings);
    expect(result.reps).toBe(0);
    expect(result.lapses).toBe(1);
    expect(result.intervalDays).toBe(1);
    expect(result.ease).toBeCloseTo(1.7, 5);
  });

  it("ضریب آسانی از کف ۱٫۳ پایین‌تر نمی‌رود و مرور خوبِ اول فردا زمان‌بندی می‌شود", () => {
    const now = new Date("2026-01-01T12:00:00.000Z");
    const failed = computeSm2Review({ ease: 1.4, intervalDays: 1, reps: 0, lapses: 3 }, 0, settings, now);
    expect(failed.ease).toBe(1.3);
    const good = computeSm2Review({ ease: 2.5, intervalDays: 0, reps: 0, lapses: 0 }, 5, settings, now);
    expect(good.dueAt.toISOString()).toBe("2026-01-02T12:00:00.000Z");
    expect(good.ease).toBeCloseTo(2.6, 5);
  });
});

describe("فلش‌کارت API", () => {
  it("کارت دستی ساخته می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) => (sql.includes("INSERT INTO flashcards") ? { rows: [cardRow()] } : undefined),
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: "/v1/flashcards",
      headers: bearer(app),
      payload: { front: "۲+۲ چند است؟", back: "۴" },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { front: string; dueAt: string };
    expect(body.front).toContain("۲+۲");
    await app.close();
  });

  it("مرور دوم موفق فاصله ۶ روزه می‌سازد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM flashcards WHERE id = $1")
          ? { rows: [cardRow({ reps: 1, interval_days: 1 })] }
          : undefined,
      (sql, params) =>
        sql.includes("UPDATE flashcards")
          ? {
              rows: [
                cardRow({
                  ease: params[1],
                  interval_days: params[2],
                  reps: params[3],
                  lapses: params[4],
                  due_at: params[5],
                }),
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/flashcards/${FLASHCARD_ID}/review`,
      headers: bearer(app),
      payload: { quality: 5 },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { intervalDays: number; reps: number; dueAt: string };
    expect(body.intervalDays).toBe(6);
    expect(body.reps).toBe(2);
    const days = (new Date(body.dueAt).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(5.9);
    expect(days).toBeLessThan(6.1);
    await app.close();
  });

  it("کیفیت بیرون از بازه ۰ تا ۵ رد می‌شود", async () => {
    const db = fakeDb(usersHandler);
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "POST",
      url: `/v1/flashcards/${FLASHCARD_ID}/review`,
      headers: bearer(app),
      payload: { quality: 9 },
    });
    expect(response.statusCode).toBe(422);
    await app.close();
  });
});
