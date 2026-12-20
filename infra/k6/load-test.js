// تست بار فاز ۹ دانا (k6). آستانه‌ها طبق سند ۲۰: p95 زیر ۸۰۰ms و نرخ خطا زیر ۱٪.
//
// اجرا (نمونه):
//   k6 run -e BASE_URL=http://127.0.0.1:3001/v1 -e DURATION=30s \
//          -e EXAM_SLUG=ir-konkur-math-1403 -e AUTH_TOKEN=<access-token> infra/k6/load-test.js
//
// سناریوها با نرخ ورود ثابت (constant-arrival-rate) اجرا می‌شوند تا بار واقعی‌تر از
// حلقهٔ بستهٔ VU باشد (مستندات k6: Scenarios / constant-arrival-rate).
// AUTH_TOKEN اختیاری است؛ در نبود آن سناریوی auth اجرا نمی‌شود.
import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:3001/v1").replace(/\/+$/, "");
const DURATION = __ENV.DURATION || "30s";
const EXAM_SLUG = __ENV.EXAM_SLUG || "ir-konkur-math-1403";
const AUTH_TOKEN = __ENV.AUTH_TOKEN || "";
const RATE_FACTOR = Number(__ENV.RATE_FACTOR || "1");

// آستانه‌های پذیرش رسمی فاز ۹.
export const options = {
  thresholds: {
    http_req_duration: ["p(95)<800"],
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
  },
  scenarios: {
    health: {
      executor: "constant-arrival-rate",
      exec: "health",
      rate: Math.max(1, Math.round(20 * RATE_FACTOR)),
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 10,
      maxVUs: 40,
      tags: { endpoint: "health" },
    },
    catalog: {
      executor: "constant-arrival-rate",
      exec: "catalog",
      rate: Math.max(1, Math.round(10 * RATE_FACTOR)),
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 10,
      maxVUs: 40,
      tags: { endpoint: "exam-archive-catalog" },
    },
    detail: {
      executor: "constant-arrival-rate",
      exec: "detail",
      rate: Math.max(1, Math.round(5 * RATE_FACTOR)),
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 10,
      maxVUs: 30,
      tags: { endpoint: "exam-archive-detail" },
    },
    metaAndPlans: {
      executor: "constant-arrival-rate",
      exec: "metaAndPlans",
      rate: Math.max(1, Math.round(5 * RATE_FACTOR)),
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 5,
      maxVUs: 20,
      tags: { endpoint: "meta-plans" },
    },
    ...(AUTH_TOKEN
      ? {
          authenticated: {
            executor: "constant-arrival-rate",
            exec: "authenticated",
            rate: Math.max(1, Math.round(5 * RATE_FACTOR)),
            timeUnit: "1s",
            duration: DURATION,
            preAllocatedVUs: 5,
            maxVUs: 20,
            tags: { endpoint: "auth-me" },
          },
        }
      : {}),
  },
};

function expectOk(response, name) {
  check(response, {
    [`${name} status 200`]: (r) => r.status === 200,
  });
}

export function health() {
  expectOk(http.get(`${BASE_URL}/health`, { tags: { endpoint: "health" } }), "health");
}

export function catalog() {
  const response = http.get(
    `${BASE_URL}/exam-archive?grade=${encodeURIComponent("دوازدهم")}&q=${encodeURIComponent("کنکور")}`,
    { tags: { endpoint: "exam-archive-catalog" } },
  );
  expectOk(response, "catalog");
  check(response, {
    "catalog has items": (r) => {
      try {
        const body = r.json();
        return body && Array.isArray(body.items) && body.enabled === true;
      } catch {
        return false;
      }
    },
  });
}

export function detail() {
  const response = http.get(`${BASE_URL}/exam-archive/${encodeURIComponent(EXAM_SLUG)}`, {
    tags: { endpoint: "exam-archive-detail" },
  });
  expectOk(response, "detail");
  check(response, {
    "detail has sample questions": (r) => {
      try {
        const body = r.json();
        return body && body.exam && Array.isArray(body.sampleQuestions);
      } catch {
        return false;
      }
    },
  });
}

export function metaAndPlans() {
  expectOk(
    http.get(`${BASE_URL}/meta/exam-archive`, { tags: { endpoint: "meta-exam-archive" } }),
    "meta",
  );
  expectOk(http.get(`${BASE_URL}/meta/plans`, { tags: { endpoint: "meta-plans" } }), "plans");
  expectOk(http.get(`${BASE_URL}/meta/assetlinks`, { tags: { endpoint: "assetlinks" } }), "assetlinks");
}

export function authenticated() {
  const response = http.get(`${BASE_URL}/me`, {
    headers: { Authorization: `Bearer ${AUTH_TOKEN}` },
    tags: { endpoint: "auth-me" },
  });
  expectOk(response, "me");
  // مکث کوتاه تصادفی برای شبیه‌سازی کاربر واقعی؛ نرخ اصلی را arrival-rate کنترل می‌کند.
  sleep(0.2);
}
