import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  API_URL,
  DEFAULT_PHONE,
  applyAuth,
  freshAuthState,
  clearOtpCodes,
} from "./helpers";

/**
 * E2E سرتاسری فازهای ۲۰ تا ۲۲ روی API و وب واقعی بدون Mock:
 * - DANA-COUNSEL-20: منبع DEMO، برنامهٔ منتشرشده، پروفایل با رضایت، پیشنهاد provisional، اعتراض، پنل ادمین و صفحهٔ دانش‌آموز.
 * - DANA-VIDEO-LIB-21: ثبت ویدئو، زیرنویس زمان‌دار، تأیید حقوق، تأیید کیفیت، انتشار، جست‌وجوی زیرنویس، تماشا/پیشرفت و پنل ادمین.
 * - DANA-VIDEO-AI-22: کار AI از منبع تأییدشده، پردازش، بررسی خودکار، بازبینی انسانی، انتشار با برچسب AI و دیده‌شدن در کتابخانه.
 *
 * ردیف‌ها شناسهٔ یکتای `phase2022-e2e-` دارند و به‌دلیل triggerهای تغییرناپذیری حذف نمی‌شوند.
 */

const PREFIX = "phase2022-e2e-";
const ADMIN_PHONE = process.env.E2E_ADMIN_PHONE ?? "09999000000";
const REASON = "تست پذیرش سرتاسری فازهای ۲۰ تا ۲۲";

let adminToken = "";
let studentToken = "";

async function getToken(request: APIRequestContext, phone: string): Promise<string> {
  clearOtpCodes();
  const otp = await request.post(`${API_URL}/auth/otp/request`, { data: { phone } });
  if (!otp.ok()) throw new Error(`OTP request failed for ${phone}: ${otp.status()}`);
  const payload = (await otp.json()) as { devCode?: string };
  const verify = await request.post(`${API_URL}/auth/otp/verify`, {
    data: { phone, code: payload.devCode ?? "123456" },
  });
  if (!verify.ok()) throw new Error(`OTP verify failed for ${phone}: ${verify.status()}`);
  const body = (await verify.json()) as { accessToken?: string };
  if (!body.accessToken) throw new Error(`no accessToken for ${phone}`);
  return body.accessToken;
}

function adminHeaders(token = adminToken) {
  return {
    authorization: `Bearer ${token}`,
    "x-admin-reason": encodeURIComponent(REASON),
  };
}

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function setSetting(
  request: APIRequestContext,
  key: string,
  value: boolean | number | string,
): Promise<void> {
  const res = await request.patch(`${API_URL}/admin/settings/${key}`, {
    headers: adminHeaders(),
    data: { value },
  });
  expect(res.ok(), `PATCH setting ${key}`).toBe(true);
}

test.describe.serial("فازهای ۲۰ تا ۲۲ — مشاوره، کتابخانهٔ ویدئو و استودیوی AI", () => {
  test.beforeAll(async ({ request }) => {
    adminToken = await getToken(request, ADMIN_PHONE);
    studentToken = await getToken(request, DEFAULT_PHONE);
    await setSetting(request, "counsel_enabled", true);
    await setSetting(request, "counsel_demo_data_enabled", true);
    await setSetting(request, "video_library_enabled", true);
    await setSetting(request, "video_ai_enabled", true);
    await setSetting(request, "video_ai_max_daily_jobs_per_user", 50);
    await setSetting(request, "video_ai_daily_budget_rial", 500_000_000);
  });

  test.afterAll(async ({ request }) => {
    await setSetting(request, "counsel_demo_data_enabled", false);
    await setSetting(request, "video_ai_max_daily_jobs_per_user", 5);
    await setSetting(request, "video_ai_daily_budget_rial", 100_000_000);
  });

  test("چرخهٔ کامل مشاوره، کتابخانهٔ ویدئو و ویدئوی AI در API و مرورگر", async ({
    page,
    request,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    const sourceCode = `${PREFIX}src-${suffix}`;
    const programSlug = `${PREFIX}prog-${suffix}`;
    const programTitle = `مهندسی کامپیوتر آزمون ${suffix}`;
    const videoSlug = `${PREFIX}video-${suffix}`;
    const videoTitle = `مشتق و آهنگ تغییر ${suffix}`;
    const transcriptPhrase = `قاعدهٔ زنجیره‌ای ${suffix}`;
    const aiTitle = `ویدئوی هوش مصنوعی احتمال ${suffix}`;

    // ---------- ۱) مشاوره: ساخت منبع DEMO، تأیید، برنامه و انتشار ----------
    const sourceRes = await request.post(`${API_URL}/admin/counsel/sources`, {
      headers: adminHeaders(),
      data: {
        code: sourceCode,
        title: "دفترچهٔ نمونهٔ E2E",
        publisher: "ناشر آزمایشی",
        sourceUrl: "https://example.invalid/counsel-source",
        sourceKind: "demo",
        version: "1",
        effectiveFrom: "2026-01-01",
        effectiveTo: "2030-12-31",
        verificationNote: "دادهٔ نمونه برای تست",
      },
    });
    expect(sourceRes.status(), await sourceRes.text()).toBe(201);
    const sourceId = ((await sourceRes.json()) as { source: { id: string } }).source.id;

    const approveRes = await request.post(`${API_URL}/admin/counsel/sources/${sourceId}/approve`, {
      headers: adminHeaders(),
      data: { verificationNote: "تأیید آزمایشی منبع نمونه" },
    });
    expect(approveRes.status(), await approveRes.text()).toBe(200);

    const programRes = await request.post(`${API_URL}/admin/counsel/programs`, {
      headers: adminHeaders(),
      data: {
        sourceId,
        slug: programSlug,
        titleFa: programTitle,
        titleEn: `E2E Computer Engineering ${suffix}`,
        degreeLevel: "bachelor",
        examGroup: "ریاضی",
        studyField: "کامپیوتر",
        university: "دانشگاه نمونهٔ E2E",
        city: "تهران",
        province: "تهران",
        capacity: 40,
        cutoffRankMin: 100,
        cutoffRankMax: 900,
        prerequisites: ["ریاضی"],
      },
    });
    expect(programRes.status(), await programRes.text()).toBe(201);
    const programId = ((await programRes.json()) as { program: { id: string } }).program.id;

    const publishProgram = await request.post(
      `${API_URL}/admin/counsel/programs/${programId}/publish`,
      { headers: adminHeaders(), data: {} },
    );
    expect(publishProgram.status(), await publishProgram.text()).toBe(200);

    const profileRes = await request.put(`${API_URL}/counsel/profile`, {
      headers: authHeaders(studentToken),
      data: {
        interests: ["کامپیوتر"],
        preferredFields: ["کامپیوتر"],
        preferredCities: ["تهران"],
        selfReported: { rankEstimate: 500 },
        priorities: { field: 5, city: 4 },
        constraints: { province: "تهران", allowedDegreeLevels: ["bachelor"] },
        consent: true,
        consentVersion: "counsel-consent-v1",
      },
    });
    expect(profileRes.status(), await profileRes.text()).toBe(200);

    const recRes = await request.post(`${API_URL}/counsel/recommendations`, {
      headers: authHeaders(studentToken),
      data: {},
    });
    expect(recRes.status(), await recRes.text()).toBe(201);
    const recBody = (await recRes.json()) as {
      recommendation: {
        id: string;
        dataQuality: string;
        provisional: boolean;
        label: string;
        options: Array<{ programId: string; titleFa: string; source: { label: string } }>;
      };
    };
    expect(recBody.recommendation.dataQuality).toBe("demo");
    expect(recBody.recommendation.provisional).toBe(true);
    expect(recBody.recommendation.label).toBe("DEMO_PROVISIONAL");
    expect(recBody.recommendation.options.some((option) => option.programId === programId)).toBe(true);

    const disputeRes = await request.post(`${API_URL}/counsel/disputes`, {
      headers: authHeaders(studentToken),
      data: {
        programId,
        sourceId,
        kind: "data_error",
        message: "برای تست، ظرفیت این برنامهٔ نمونه نیازمند بررسی است.",
      },
    });
    expect(disputeRes.status(), await disputeRes.text()).toBe(201);
    const disputeId = ((await disputeRes.json()) as { dispute: { id: string } }).dispute.id;

    // ---------- ۲) کتابخانهٔ ویدئو: ثبت، زیرنویس، حقوق، کیفیت، انتشار ----------
    const videoRes = await request.post(`${API_URL}/admin/videos/items`, {
      headers: adminHeaders(),
      data: {
        slug: videoSlug,
        titleFa: videoTitle,
        titleEn: `Derivative E2E ${suffix}`,
        description: "ویدئوی آزمایشی برای فاز ۲۱",
        provider: "embed",
        sourceUrl: "https://example.invalid/video-source",
        embedUrl: "https://example.invalid/embed/e2e",
        durationSeconds: 180,
        language: "fa",
        subjectSlug: "math",
        gradeLevel: "12",
        curriculumNode: "book:e2e:chapter:1:lesson:1",
        topic: "مشتق",
        level: "intro",
        ageMin: 15,
        ageMax: 19,
        rightsType: "licensed",
        rightsLicense: "CC-BY-4.0-E2E",
        rightsHolder: "مالک آزمایشی E2E",
        rightsEvidenceUrl: "https://example.invalid/license-evidence",
        rightsExpiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        attributionText: "منبع آزمایشی E2E",
      },
    });
    expect(videoRes.status(), await videoRes.text()).toBe(201);
    const videoId = ((await videoRes.json()) as { video: { id: string } }).video.id;

    const transcriptRes = await request.post(`${API_URL}/admin/videos/items/${videoId}/transcript`, {
      headers: adminHeaders(),
      data: {
        segments: [
          { startSeconds: 10, endSeconds: 25, text: `${transcriptPhrase} برای توابع مرکب به کار می‌رود.` },
          { startSeconds: 30, endSeconds: 48, text: "مشتق حاصل‌ضرب و خارج‌قسمت را جداگانه تمرین کن." },
        ],
      },
    });
    expect(transcriptRes.status(), await transcriptRes.text()).toBe(200);

    const rightsRes = await request.post(`${API_URL}/admin/videos/items/${videoId}/verify-rights`, {
      headers: adminHeaders(),
      data: {
        rightsStatus: "verified",
        rightsLicense: "CC-BY-4.0-E2E",
        rightsHolder: "مالک آزمایشی E2E",
        rightsEvidenceUrl: "https://example.invalid/license-evidence",
        rightsExpiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        attributionText: "منبع آزمایشی E2E",
      },
    });
    expect(rightsRes.status(), await rightsRes.text()).toBe(200);

    const moderateRes = await request.post(`${API_URL}/admin/videos/items/${videoId}/moderate`, {
      headers: adminHeaders(),
      data: { qualityStatus: "approved" },
    });
    expect(moderateRes.status(), await moderateRes.text()).toBe(200);

    const publishVideo = await request.post(`${API_URL}/admin/videos/items/${videoId}/publish`, {
      headers: adminHeaders(),
      data: {},
    });
    expect(publishVideo.status(), await publishVideo.text()).toBe(200);

    const searchRes = await request.get(
      `${API_URL}/videos/search/transcript?q=${encodeURIComponent(transcriptPhrase)}`,
      { headers: authHeaders(studentToken) },
    );
    expect(searchRes.status()).toBe(200);
    const searchBody = (await searchRes.json()) as {
      items: Array<{ video?: { id: string }; videoId?: string; startSeconds: number }>;
    };
    expect(searchBody.items.length).toBeGreaterThan(0);
    expect(searchBody.items[0]?.startSeconds).toBe(10);

    const progressRes = await request.post(`${API_URL}/videos/${videoId}/progress`, {
      headers: authHeaders(studentToken),
      data: { positionSeconds: 42, watchedSeconds: 42 },
    });
    expect(progressRes.status(), await progressRes.text()).toBe(200);

    // ---------- ۳) ویدئوی AI: منبع تأییدشده، ساخت، پردازش، بازبینی، انتشار ----------
    const sourcesRes = await request.get(`${API_URL}/admin/video-ai/sources`, {
      headers: authHeaders(adminToken),
    });
    expect(sourcesRes.status()).toBe(200);
    const sourcesBody = (await sourcesRes.json()) as {
      bookLessons: Array<{ id: string; title: string }>;
      officialQuestions: Array<{ id: string }>;
    };
    let aiSourceKind: "book_lesson" | "official_exam_question";
    let aiSourceId: string;
    if (sourcesBody.bookLessons.length > 0) {
      aiSourceKind = "book_lesson";
      aiSourceId = sourcesBody.bookLessons[0]!.id;
    } else {
      expect(sourcesBody.officialQuestions.length).toBeGreaterThan(0);
      aiSourceKind = "official_exam_question";
      aiSourceId = sourcesBody.officialQuestions[0]!.id;
    }

    const jobRes = await request.post(`${API_URL}/admin/video-ai/jobs`, {
      headers: adminHeaders(),
      data: {
        title: aiTitle,
        brief: "ویدئوی کوتاه آزمایشی برای احتمال مستقل",
        language: "fa",
        targetDurationSec: 60,
        sourceKind: aiSourceKind,
        sourceId: aiSourceId,
        curriculumNode: "book:test:ai-e2e",
        provider: "local",
        model: "template-v1",
        idempotencyKey: `${PREFIX}idem-${suffix}`,
      },
    });
    expect(jobRes.status(), await jobRes.text()).toBe(201);
    const jobId = ((await jobRes.json()) as { job: { id: string } }).job.id;

    const processRes = await request.post(`${API_URL}/admin/video-ai/jobs/${jobId}/process`, {
      headers: adminHeaders(),
      data: {},
    });
    expect(processRes.status(), await processRes.text()).toBe(200);
    expect(((await processRes.json()) as { job: { status: string } }).job.status).toBe("in_review");

    const reviewRes = await request.post(`${API_URL}/admin/video-ai/jobs/${jobId}/review`, {
      headers: adminHeaders(),
      data: { decision: "approve", notes: "بازبینی انسانی E2E: اسکریپت و انتساب درست است." },
    });
    expect(reviewRes.status(), await reviewRes.text()).toBe(200);

    const publishAiRes = await request.post(`${API_URL}/admin/video-ai/jobs/${jobId}/publish`, {
      headers: adminHeaders(),
      data: {},
    });
    expect(publishAiRes.status(), await publishAiRes.text()).toBe(200);
    const publishedAi = (await publishAiRes.json()) as {
      job: { status: string };
      videoId: string;
      aiLabel: string;
    };
    expect(publishedAi.job.status).toBe("published");
    expect(publishedAi.aiLabel).toBe("AI_GENERATED");

    const libraryRes = await request.get(`${API_URL}/videos?limit=100`, {
      headers: authHeaders(studentToken),
    });
    expect(libraryRes.status()).toBe(200);
    const libraryBody = (await libraryRes.json()) as {
      items: Array<{ id: string; titleFa: string; isAiGenerated: boolean; aiLabel: string | null }>;
    };
    const libraryVideo = libraryBody.items.find((item) => item.id === videoId);
    expect(libraryVideo?.titleFa).toBe(videoTitle);
    const libraryAi = libraryBody.items.find((item) => item.id === publishedAi.videoId);
    expect(libraryAi?.titleFa).toBe(aiTitle);
    expect(libraryAi?.isAiGenerated).toBe(true);
    expect(libraryAi?.aiLabel).toBe("AI_GENERATED");

    // ---------- ۴) بررسی پنل‌های ادمین در مرورگر ----------
    const adminState = await freshAuthState(request, ADMIN_PHONE);
    await applyAuth(page.context(), page, adminState);

    await page.goto("/admin?tab=counsel", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "مشاوره و انتخاب رشته" }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(programTitle).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(sourceCode).first()).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: "test-results/phase2022-counsel-admin.png", fullPage: true });

    // پاسخ به اعتراض دانش‌آموز از API و بررسی stats
    const resolveRes = await request.post(`${API_URL}/admin/counsel/disputes/${disputeId}/resolve`, {
      headers: adminHeaders(),
      data: { status: "resolved", resolution: "در تست E2E بررسی و پاسخ داده شد." },
    });
    expect(resolveRes.status(), await resolveRes.text()).toBe(200);

    await page.goto("/admin?tab=videos", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "کتابخانهٔ ویدئو" }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(videoTitle).first()).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: "test-results/phase2022-videos-admin.png", fullPage: true });

    await page.goto("/admin?tab=videoAi", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "استودیو ویدئوی هوش مصنوعی" }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(aiTitle).first()).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: "test-results/phase2022-video-ai-admin.png", fullPage: true });

    // ---------- ۵) بررسی صفحات دانش‌آموز در مرورگر ----------
    const studentState = await freshAuthState(request, DEFAULT_PHONE);
    await page.context().clearCookies();
    await applyAuth(page.context(), page, studentState);

    await page.goto("/a/counsel", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "مشاوره و انتخاب رشته" }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText("دادهٔ نمونه — آزمایشی").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(programTitle).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("دلایل پیشنهاد").first()).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: "test-results/phase2022-counsel-student.png", fullPage: true });

    await page.goto("/a/videos", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "کتابخانهٔ ویدئو" }).first()).toBeVisible({
      timeout: 20_000,
    });

    // جست‌وجوی زیرنویس از UI و دیدن timestamp
    const transcriptInput = page.getByLabel("جست‌وجو در متن زیرنویس");
    await transcriptInput.fill(transcriptPhrase);
    await page.getByRole("button", { name: "جست‌وجو در متن زیرنویس" }).click();
    await expect(page.getByText("نتیجه‌های زیرنویس")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("لحظهٔ 0:10").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(videoTitle).first()).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: "test-results/phase2022-videos-student.png", fullPage: true });
  });
});
