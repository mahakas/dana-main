# پایش، معیارها و تست بار دانا

این سند معیارهای Prometheus، سلامت عملیاتی ادمین، تست بار k6 و Runbook
هشدارها را پوشش می‌دهد (فاز ۹، سند ۲۰ §۱۶).

## ۱. معیارهای Prometheus

مسیر `GET /metrics` روی ریشهٔ سرور API (نه زیر `/v1`) خروجی متنی Prometheus
می‌دهد. پیاده‌سازی بدون وابستگی در `apps/api/src/lib/metrics.ts` است و در
`onResponse` هر درخواست به‌روز می‌شود (برچسب مسیر از `routeOptions.url` الگو،
بدون شناسهٔ خام).

کنترل دسترسی: اگر `METRICS_TOKEN` تنظیم شود، هدر
`Authorization: Bearer <token>` لازم است (در غیر این صورت 401). اگر در
`NODE_ENV=production` توکن خالی باشد مسیر 404 می‌شود؛ در توسعه/آزمون باز است.

| معیار | نوع | توضیح |
|---|---|---|
| `dana_http_requests_total{method,route,status}` | counter | تعداد درخواست‌های HTTP بر اساس مسیر الگو و کد وضعیت |
| `dana_http_request_duration_seconds{method,route}` | histogram | تأخیر درخواست‌ها با سطل‌های `0.05, 0.1, 0.25, 0.5, 0.8, 1, 2, 5` ثانیه و `+Inf` |
| `dana_uptime_seconds` | gauge | زمان فعالیت فرایند API |
| `dana_memory_rss_bytes` / `dana_memory_heap_used_bytes` | gauge | مصرف حافظهٔ فرایند |
| `dana_db_available` | gauge | ۱ اگر `SELECT 1` اخیر موفق بوده باشد |

نمونهٔ scrape (Prometheus):

```yaml
scrape_configs:
  - job_name: dana-api
    metrics_path: /metrics
    authorization:
      credentials_file: /etc/prometheus/dana-metrics-token
    static_configs:
      - targets: ["127.0.0.1:3001"]
```

نمونهٔ هشدار (قواعد Prometheus):

```yaml
groups:
  - name: dana
    rules:
      - alert: DanaHighErrorRate
        expr: |
          sum(rate(dana_http_requests_total{status=~"5.."}[5m]))
          /
          clamp_min(sum(rate(dana_http_requests_total[5m])), 0.001) > 0.01
        for: 5m
        labels: { severity: critical }
        annotations: { summary: "نرخ خطای 5xx بالای ۱٪ در ۵ دقیقه" }
      - alert: DanaSlowRequests
        expr: |
          histogram_quantile(
            0.95,
            sum by (le) (rate(dana_http_request_duration_seconds_bucket[5m]))
          ) > 0.8
        for: 10m
        labels: { severity: warning }
        annotations: { summary: "p95 تأخیر بالای ۸۰۰ms" }
      - alert: DanaApiDown
        expr: up{job="dana-api"} == 0
        for: 2m
        labels: { severity: critical }
        annotations: { summary: "API دانا در دسترس نیست" }
      - alert: DanaDbUnavailable
        expr: dana_db_available == 0
        for: 2m
        labels: { severity: critical }
        annotations: { summary: "دیتابیس از دید API در دسترس نیست" }
      - alert: DanaMemoryHigh
        expr: dana_memory_rss_bytes > 1.5e9
        for: 15m
        labels: { severity: warning }
        annotations: { summary: "مصرف حافظهٔ API بالای ۱٫۵ گیگابایت" }
```

## ۲. سلامت عملیاتی ادمین

`GET /v1/admin/ops/health` با مجوز `ops.read` (نقش‌های `owner`، `admin`،
`analyst`) در تب «سلامت عملیاتی» صفحهٔ `/admin/content` نمایش داده می‌شود:
وضعیت DB و تأخیر آن، uptime/حافظهٔ فرایند، پرداخت‌های باز و اشتراک‌های فعال،
امتحانات فعال/آرشیوی و درخواست‌های آرشیو باز، ایمپورت‌های در صف/ناموفق،
پیام‌های ارسال‌نشدهٔ outbox و نام صف‌ها. برای کاربر بدون مجوز 403 برمی‌گردد.

## ۳. تست بار k6

اسکریپت: `infra/k6/load-test.js`. آستانه‌های پذیرش: `p(95)<800ms`،
`http_req_failed<0.01` و `checks>0.99`. سناریوها با `constant-arrival-rate`:
سلامت (۲۰ rps)، کاتالوگ آرشیو با فیلتر (۱۰ rps)، جزئیات امتحان (۵ rps)،
متا/پلن‌ها/assetlinks (۵ rps × سه درخواست) و در صورت تنظیم `AUTH_TOKEN`
سناریوی `GET /me` (۵ rps).

اجرا:

```bash
k6 run -e BASE_URL=http://127.0.0.1:3001/v1 -e DURATION=30s \
  -e EXAM_SLUG=ir-konkur-math-1403 infra/k6/load-test.js
```

نتیجهٔ اجرای زنده روی همین سرور (نسخهٔ k6 v2.4.0 دانلودشده از انتشار رسمی
GitHub در `/tmp/opencode`، `DURATION=20s`، بدون سناریوی auth):

- ۱۰۰۶ درخواست HTTP با نرخ ۵۰٫۲۹ rps، ۰ خطا (`http_req_failed=0.00%`).
- تأخیر: میانگین ۲٫۸۶ms، میانه ۲٫۱۴ms، p(95)=۶٫۲۳ms، حداکثر ۳۸٫۹۳ms.
- checks: ‏۱۳۰۸ از ۱۳۰۸ قبول (۱۰۰٪). هر سه آستانه سبز.
- محدودیت: این اجرا روی همان ماشین تک‌نفره و با `AI_PROVIDER=mock`/دیتابیس
  محلی است؛ بار staging با ترافیک AI واقعی و چند نمونهٔ API انجام نشده است.

## ۴. Runbook کوتاه

| نشانه | گام‌ها |
|---|---|
| `DanaApiDown` | `systemctl/ps` سرویس API، لاگ `/tmp/opencode/live-api.log` یا لاگ سرویس، `curl /v1/health`، بررسی `DATABASE_URL`/`REDIS_URL` |
| `DanaDbUnavailable` | اتصال Postgres، فضای دیسک، `pg_isready`، لاگ API؛ در صورت نیاز بازگردانی طبق `docs/ops/backup-restore.md` |
| `DanaHighErrorRate` | جست‌وجوی `status=5xx` در `/metrics` و لاگ API؛ بررسی صف/worker و تنظیم‌های جدید ادمین؛ در صورت نیاز خاموش‌کردن قابلیت با تنظیم runtime |
| `DanaSlowRequests` | بررسی کندی DB (`ops/health` latency)، صف، مصرف حافظه؛ اجرای k6 برای بازتولید |
| ایمپورت گیرکرده | تب «ایمپورت محتوا» → «به‌روزرسانی وضعیت»؛ در صورت نیاز `POST .../import/{id}/process` با دلیل و audit |
| صف در دسترس نیست (503 `queue-unavailable`) | بررسی Redis و فرایند worker (`worker:dev`)؛ کار در وضعیت `preview` می‌ماند و تأیید دوباره ممکن است |
| خرید درون‌برنامه‌ای خطا می‌دهد | بررسی `iap_enabled`، نگاشت `iap_product_map`، کلیدهای RSA/توکن مایکت در env؛ `GET /v1/iap/products` |
