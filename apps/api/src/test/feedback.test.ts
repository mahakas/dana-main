import { describe, expect, it } from "vitest";
import { bearer, fakeDb, makeTestApp, userRow, USER_ID } from "./helpers.js";

const MESSAGE_ID = "99999999-9999-4999-8999-999999999999";
const FEEDBACK_ID = "abababab-abab-4bab-8bab-abababababab";

const usersHandler = (sql: string) =>
  sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined;

const adminHandler = (role = "owner") => (sql: string) =>
  sql.includes("FROM admin_members") && sql.includes("SELECT role") ? { rows: [{ role }] } : undefined;

const FEEDBACK_LIST_ROW = {
  id: FEEDBACK_ID,
  message_id: MESSAGE_ID,
  rating: -1,
  comment: "خیلی خلاصه بود",
  status: "new",
  created_at: "2026-12-28T10:00:00.000Z",
  updated_at: "2026-12-28T10:00:00.000Z",
  reviewed_at: null,
  message_content: "پاسخ معلم",
  thread_title: "تمرین ریاضی",
  user_name: "سارا",
  user_phone: "09120000000",
  reviewed_by_name: null,
};

describe("بازخورد پاسخ‌های معلم (حلقهٔ بازخورد)", () => {
  it("کاربر می‌تواند به پاسخ معلم خودش بازخورد بدهد و ردیف به‌روز می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM chat_messages m JOIN chat_threads t") && sql.includes("role")
          ? { rows: [{ id: MESSAGE_ID, role: "assistant" }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO chat_message_feedback")
          ? {
              rows: [
                {
                  message_id: MESSAGE_ID,
                  rating: -1,
                  comment: "خیلی خلاصه بود",
                  updated_at: "2026-12-28T10:00:00.000Z",
                },
              ],
            }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "PUT",
      url: `/v1/chat/messages/${MESSAGE_ID}/feedback`,
      headers: bearer(app),
      payload: { rating: -1, comment: "  خیلی خلاصه بود  " },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      messageId: MESSAGE_ID,
      rating: -1,
      comment: "خیلی خلاصه بود",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    const insert = db.queries.find((query) => query.sql.includes("INSERT INTO chat_message_feedback"));
    expect(insert?.params).toEqual([MESSAGE_ID, USER_ID, -1, "خیلی خلاصه بود"]);
    await app.close();
  });

  it("بازخورد به پیام کاربر دیگر یا پیام غیرمعلم رد می‌شود", async () => {
    const foreignDb = fakeDb(usersHandler, (sql) =>
      sql.includes("FROM chat_messages m JOIN chat_threads t") ? { rows: [] } : undefined,
    );
    const foreignApp = await makeTestApp({ db: foreignDb });
    const foreign = await foreignApp.inject({
      method: "PUT",
      url: `/v1/chat/messages/${MESSAGE_ID}/feedback`,
      headers: bearer(foreignApp),
      payload: { rating: 1 },
    });
    expect(foreign.statusCode).toBe(404);
    await foreignApp.close();

    const userMessageDb = fakeDb(
      usersHandler,
      (sql) =>
        sql.includes("FROM chat_messages m JOIN chat_threads t")
          ? { rows: [{ id: MESSAGE_ID, role: "user" }] }
          : undefined,
    );
    const userMessageApp = await makeTestApp({ db: userMessageDb });
    const userMessage = await userMessageApp.inject({
      method: "PUT",
      url: `/v1/chat/messages/${MESSAGE_ID}/feedback`,
      headers: bearer(userMessageApp),
      payload: { rating: 1 },
    });
    expect(userMessage.statusCode).toBe(422);
    await userMessageApp.close();
  });

  it("ورودی بازخورد اعتبارسنجی دارد (امتیاز فقط ۱ یا ‎-۱ و توضیح حداکثر ۵۰۰ نویسه)", async () => {
    const db = fakeDb(usersHandler);
    const app = await makeTestApp({ db });
    const badRating = await app.inject({
      method: "PUT",
      url: `/v1/chat/messages/${MESSAGE_ID}/feedback`,
      headers: bearer(app),
      payload: { rating: 0 },
    });
    expect(badRating.statusCode).toBe(422);
    const longComment = await app.inject({
      method: "PUT",
      url: `/v1/chat/messages/${MESSAGE_ID}/feedback`,
      headers: bearer(app),
      payload: { rating: -1, comment: "x".repeat(501) },
    });
    expect(longComment.statusCode).toBe(422);
    await app.close();
  });

  it("ادمین فهرست و شمارش بازخوردها را با فیلتر وضعیت/امتیاز می‌گیرد", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler(),
      (sql) =>
        sql.includes("FROM chat_message_feedback") && sql.includes("FILTER (WHERE status")
          ? { rows: [{ new: 1, reviewed: 2, dismissed: 0 }] }
          : undefined,
      (sql) =>
        sql.includes("JOIN chat_messages m ON m.id = f.message_id")
          ? { rows: [FEEDBACK_LIST_ROW] }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/feedback?status=new&rating=down&limit=10&offset=0",
      headers: bearer(app),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      total: number;
      counts: { new: number; reviewed: number; dismissed: number };
      items: Array<{
        id: string;
        rating: number;
        status: string;
        userName: string;
        messageContent: string;
      }>;
    };
    expect(body.total).toBe(1);
    expect(body.counts).toEqual({ new: 1, reviewed: 2, dismissed: 0 });
    expect(body.items[0]?.id).toBe(FEEDBACK_ID);
    expect(body.items[0]?.rating).toBe(-1);
    expect(body.items[0]?.userName).toBe("سارا");
    expect(body.items[0]?.messageContent).toBe("پاسخ معلم");
    const list = db.queries.find((query) => query.sql.includes("JOIN chat_messages m ON m.id = f.message_id"));
    expect(list?.params).toEqual(["new", -1, 10, 0]);
    await app.close();
  });

  it("ادمین برای تغییر وضعیت بازخورد به دلیل حداقل ۵ نویسه نیاز دارد و تغییر ممیزی می‌شود", async () => {
    const db = fakeDb(
      usersHandler,
      adminHandler(),
      (sql) =>
        sql.includes("UPDATE chat_message_feedback")
          ? { rows: [{ id: FEEDBACK_ID, status: "reviewed", reviewed_at: "2026-12-28T11:00:00.000Z" }] }
          : undefined,
      (sql) =>
        sql.includes("INSERT INTO audit_logs")
          ? { rows: [{ id: "1" }], rowCount: 1 }
          : undefined,
    );
    const app = await makeTestApp({ db });
    const withoutReason = await app.inject({
      method: "PATCH",
      url: `/v1/admin/feedback/${FEEDBACK_ID}`,
      headers: bearer(app),
      payload: { status: "reviewed" },
    });
    expect(withoutReason.statusCode).toBe(422);

    const response = await app.inject({
      method: "PATCH",
      url: `/v1/admin/feedback/${FEEDBACK_ID}`,
      headers: { ...bearer(app), "x-admin-reason": "بررسی کیفیت پاسخ" },
      payload: { status: "reviewed" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: FEEDBACK_ID,
      status: "reviewed",
      reviewedAt: "2026-12-28T11:00:00.000Z",
    });
    const audit = db.queries.find((query) => query.sql.includes("INSERT INTO audit_logs"));
    expect(audit).toBeDefined();
    expect(JSON.stringify(audit?.params)).toContain("feedback.update");
    await app.close();
  });
});
