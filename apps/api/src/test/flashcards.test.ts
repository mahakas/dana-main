import { describe, expect, it } from "vitest";
import { computeFsrsReview, retrievability } from "../lib/fsrs.js";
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

describe("computeFsrsReview", () => {
  const settings = { desiredRetention: 0.9 };
  const now = new Date("2026-01-01T12:00:00.000Z");

  it("کارت تازه با درجه خوب پایداری و فاصله اولیه می‌گیرد", () => {
    const result = computeFsrsReview(
      { stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReviewedAt: null },
      4,
      settings,
      now,
    );
    expect(result.rating).toBe(3);
    expect(result.state).toBe("new");
    expect(result.stability).toBeGreaterThan(0);
    expect(result.difficulty).toBeGreaterThanOrEqual(1);
    expect(result.difficulty).toBeLessThanOrEqual(10);
    expect(result.intervalDays).toBeGreaterThanOrEqual(1);
    expect(result.dueAt.getTime()).toBeGreaterThan(now.getTime());
  });

  it("مرور موفق پایداری و فاصله را زیاد می‌کند", () => {
    const first = computeFsrsReview(
      { stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReviewedAt: null },
      4,
      settings,
      now,
    );
    const later = new Date(now.getTime() + first.intervalDays * 86400000);
    const second = computeFsrsReview(first, 5, settings, later);
    expect(second.stability).toBeGreaterThan(first.stability);
    expect(second.intervalDays).toBeGreaterThanOrEqual(first.intervalDays);
    expect(second.predictedRetention).toBeGreaterThan(0.8);
    expect(second.predictedRetention).toBeLessThanOrEqual(1);
  });

  it("درجه دوباره خطا را می‌شمارد و پایداری را پایین می‌آورد", () => {
    const first = computeFsrsReview(
      { stability: 0, difficulty: 0, reps: 0, lapses: 1, lastReviewedAt: null },
      5,
      settings,
      now,
    );
    const later = new Date(now.getTime() + first.intervalDays * 86400000);
    const again = computeFsrsReview(first, 0, settings, later);
    expect(again.rating).toBe(1);
    expect(again.lapses).toBe(2);
    expect(again.stability).toBeLessThanOrEqual(first.stability);
    expect(again.intervalDays).toBeLessThan(first.intervalDays);
  });

  it("هدف بالاتر یادآوری فاصله را کوتاه‌تر می‌کند", () => {
    const state = { stability: 10, difficulty: 5, reps: 3, lapses: 0, lastReviewedAt: now };
    const relaxed = computeFsrsReview(state, 4, { desiredRetention: 0.8 }, now);
    const strict = computeFsrsReview(state, 4, { desiredRetention: 0.95 }, now);
    expect(strict.intervalDays).toBeLessThan(relaxed.intervalDays);
  });

  it("کارت قدیمی SM-2 با فاصلهٔ فعلی مهاجرت می‌کند و فاصله‌اش کوتاه نمی‌شود", () => {
    const result = computeFsrsReview(
      { stability: 0, difficulty: 0, reps: 5, lapses: 1, intervalDays: 30, lastReviewedAt: now },
      4,
      settings,
      now,
    );
    expect(result.state).toBe("review");
    expect(result.intervalDays).toBeGreaterThanOrEqual(30);
  });

  it("احتمال یادآوری در زمان پایداری حدود ۰٫۹ است", () => {
    expect(retrievability(30, 30)).toBeCloseTo(0.9, 5);
    expect(retrievability(0, 30)).toBe(1);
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

  it("مرور دوم موفق در SM-2 فاصله ۶ روزه می‌سازد", async () => {
    // الگوریتم SM-2 فقط وقتی از تنظیمات ادمین انتخاب شود اجرا می‌شود.
    const sm2Scheduler = (sql: string, params: unknown[]) =>
      sql.includes("FROM app_settings") && params[0] === "flashcard_scheduler"
        ? { rows: [{ value: "sm2", updated_by: null, updated_at: null }] }
        : undefined;
    const db = fakeDb(
      sm2Scheduler,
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

  it("مرور با FSRS (پیش‌فرض) فاصله را از پایداری حافظه می‌سازد", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("SELECT * FROM flashcards WHERE id = $1")
          ? {
              rows: [
                cardRow({
                  reps: 3,
                  interval_days: 5,
                  stability: 5,
                  difficulty: 5,
                  fsrs_state: "review",
                  last_reviewed_at: new Date(Date.now() - 5 * 86400000).toISOString(),
                }),
              ],
            }
          : undefined,
      (sql, params) =>
        sql.includes("UPDATE flashcards")
          ? {
              rows: [
                cardRow({
                  interval_days: params[2],
                  reps: params[3],
                  lapses: params[4],
                  due_at: params[5],
                  stability: params[7],
                  difficulty: params[8],
                  fsrs_state: params[9],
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
    const body = response.json() as { intervalDays: number; schedulerState: string; stability: number };
    expect(body.intervalDays).toBeGreaterThan(5);
    expect(body.schedulerState).toBe("review");
    expect(body.stability).toBeGreaterThan(5);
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
