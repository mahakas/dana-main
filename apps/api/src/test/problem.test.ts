import { describe, expect, it } from "vitest";
import { bearer, fakeDb, makeTestApp, userRow } from "./helpers.js";

interface ProblemBodyWithErrors {
  title: string;
  detail?: string;
  errors?: { path: string; message: string }[];
}

describe("قالب خطای RFC 7807", () => {
  it("مسیر ناشناخته ۴۰۴ با problem+json فارسی برمی‌گرداند", async () => {
    const app = await makeTestApp({ db: fakeDb() });
    const response = await app.inject({ method: "GET", url: "/v1/does-not-exist" });
    expect(response.statusCode).toBe(404);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    const body = response.json() as { title: string; status: number; type: string; instance?: string };
    expect(body.status).toBe(404);
    expect(body.title).toBe("یافت نشد");
    expect(body.type).toContain("dana.example/problems");
    expect(body.instance).toBe("/v1/does-not-exist");
    await app.close();
  });

  it("بدنه JSON خراب ۴۰۰ با problem+json برمی‌گرداند", async () => {
    const app = await makeTestApp({ db: fakeDb() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      headers: { "content-type": "application/json" },
      payload: "{bad json",
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers["content-type"]).toContain("application/problem+json");
    const body = response.json() as { title: string };
    expect(body.title).toBe("درخواست نامعتبر");
    await app.close();
  });

  it("با Accept-Language انگلیسی، عنوان و جزئیات خطا انگلیسی برمی‌گرداند", async () => {
    const app = await makeTestApp({ db: fakeDb() });
    const validation = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      headers: { "content-type": "application/json", "accept-language": "en-US,en;q=0.9" },
      payload: JSON.stringify({}),
    });
    expect(validation.statusCode).toBe(422);
    const validationBody = validation.json() as { title: string; detail?: string };
    expect(validationBody.title).toBe("Invalid request");
    expect(validationBody.detail).toBe("The request body does not match the expected format.");

    const notFound = await app.inject({
      method: "GET",
      url: "/v1/does-not-exist",
      headers: { "accept-language": "en" },
    });
    expect(notFound.statusCode).toBe(404);
    const notFoundBody = notFound.json() as { title: string; detail?: string };
    expect(notFoundBody.title).toBe("Not found");
    expect(notFoundBody.detail).toBe("This route does not exist.");
    await app.close();
  });

  it("پیام‌های اعتبارسنجی پیش‌فرض و سفارشی zod در فارسی و انگلیسی درست برمی‌گردند", async () => {
    const app = await makeTestApp({ db: fakeDb() });

    // فیلد الزامی (پیش‌فرض کتابخانه): در فارسی و انگلیسی نباید پیام بیگانه بماند.
    const requiredFa = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({}),
    });
    expect(requiredFa.statusCode).toBe(422);
    expect((requiredFa.json() as ProblemBodyWithErrors).errors?.[0]?.message).toBe("این فیلد الزامی است.");

    const requiredEn = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      headers: { "content-type": "application/json", "accept-language": "en" },
      payload: JSON.stringify({}),
    });
    expect((requiredEn.json() as ProblemBodyWithErrors).errors?.[0]?.message).toBe("This field is required.");

    // پیام سفارشی فارسی اسکیما: در انگلیسی ترجمه مشخص خودش را می‌گیرد.
    const phoneFa = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ phone: "123" }),
    });
    expect((phoneFa.json() as ProblemBodyWithErrors).errors?.[0]?.message).toBe(
      "شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد",
    );
    const phoneEn = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      headers: { "content-type": "application/json", "accept-language": "en" },
      payload: JSON.stringify({ phone: "123" }),
    });
    expect((phoneEn.json() as ProblemBodyWithErrors).errors?.[0]?.message).toBe(
      "Mobile number must start with 09 and be 11 digits",
    );
    await app.close();
  });

  it("سقف پیش‌فرض عددی (too_big) در هر دو زبان از روی کد خطا ساخته می‌شود", async () => {
    const db = fakeDb((sql) => (sql.includes("FROM users WHERE id = $1") ? { rows: [userRow()] } : undefined));
    const app = await makeTestApp({ db });

    const fa = await app.inject({
      method: "GET",
      url: "/v1/chat/threads?limit=101",
      headers: bearer(app),
    });
    expect(fa.statusCode).toBe(422);
    expect((fa.json() as ProblemBodyWithErrors).errors?.[0]).toEqual({
      path: "limit",
      message: "مقدار نباید بیش از ۱۰۰ باشد.",
    });

    const en = await app.inject({
      method: "GET",
      url: "/v1/chat/threads?limit=101",
      headers: { ...bearer(app), "accept-language": "en" },
    });
    expect(en.statusCode).toBe(422);
    expect((en.json() as ProblemBodyWithErrors).errors?.[0]).toEqual({
      path: "limit",
      message: "Value must be at most 100.",
    });
    await app.close();
  });
});
