# گزارش امکان‌سنجی اجرای تست‌های P1 روی PostgreSQL 16 واقعی (CI / Staging)

- **تاریخ:** 2026-12-24
- **منبع بررسی‌شده:** `dana/.github/workflows/ci.yml`
- **وضعیت فعلی سندباکس:** فاقد `docker`، `postgres`، `psql` و `redis-server`؛ بنابراین تست‌های دیتابیس زنده اینجا قابل اجرا نیستند.

---

## ۱. وضعیت فعلی CI پروژه (استخراج واقعی از `ci.yml`)

فایل `dana/.github/workflows/ci.yml` هم‌اکنون ۳ job دارد:

1. **`quality`** (`ubuntu-latest`، Node `22`، `pnpm`):
   - `pnpm install --frozen-lockfile`
   - `pnpm -r typecheck`
   - `pnpm --filter @dana/ai test`
   - `pnpm --filter @dana/api test`
   - `pnpm --filter @dana/web test`
   - `pnpm -r build`
   - **کمبود:** هیچ سرویس PostgreSQL یا Redis به این job متصل نیست؛ بنابراین تست‌های `apps/api/src/test/*.test.ts` (از جمله `p1-validation.test.ts`) فعلاً با DB شبیه‌سازی‌شده اجرا می‌شوند.

2. **`openapi`** (`ubuntu-latest`، Python `3.12`):
   - اعتبارسنجی `specs/openapi.yaml`.

3. **`database`** (`ubuntu-latest`):
   - از تصویر آماده و کش‌شده **`mirror.gcr.io/pgvector/pgvector:pg16`** استفاده می‌کند!
   - تنظیمات آماده: `POSTGRES_USER=dana`, `POSTGRES_PASSWORD=dana`, `POSTGRES_DB=dana`, پورت `5432:5432`, healthcheck با `pg_isready`.
   - `scripts/migrate.sh` و `db/seed.sql` را اجرا می‌کند و سپس روی یک دیتابیس دوم (`dana_ci_fresh`) مایگریشن از صفر را تست می‌کند.

---

## ۲. نتیجه‌گیری امکان‌سنجی

**✅ کاملاً امکان‌پذیر و کم‌هزینه در CI موجود پروژه!**
چون تصویر `mirror.gcr.io/pgvector/pgvector:pg16` و اسکریپت `scripts/migrate.sh` همین الان در `ci.yml` تنظیم و تأیید شده‌اند، نیازی به زیرساخت خارجی جدید برای اثبات رفتار واقعی `READ COMMITTED`، `FOR UPDATE` و rollback تراکنش‌های P1 نداریم.

---

## ۳. پیشنهاد تغییر دقیق برای افزودن Job تست یکپارچه P1 با Postgres 16

پیشنهاد می‌شود یک job جدید (یا مرحله اضافه در `database`) با نام `api-integration-pg16` در `.github/workflows/ci.yml` اضافه شود تا job فعلی `quality` کند نشود:

```yaml
  api-integration-pg16:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: mirror.gcr.io/pgvector/pgvector:pg16
        env:
          POSTGRES_USER: dana
          POSTGRES_PASSWORD: dana
          POSTGRES_DB: dana_test
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U dana -d dana_test"
          --health-interval 5s
          --health-timeout 3s
          --health-retries 10
    env:
      DATABASE_URL: postgres://dana:dana@localhost:5432/dana_test
      NODE_ENV: test
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: sudo apt-get update && sudo apt-get install -y postgresql-client
      - run: bash scripts/migrate.sh
      - run: pnpm install --frozen-lockfile --filter @dana/api...
      - run: pnpm --filter @dana/shared --filter @dana/ai build
      - name: اجرای تست‌های تراکنش و هم‌زمانی P1 روی Postgres 16 واقعی
        run: pnpm --filter @dana/api exec vitest run src/test/p1-integration.pg.test.ts
```

> **نکته اجرایی:** فایل `p1-validation.test.ts` فعلی برای DB شبیه‌سازی‌شده نوشته شده است؛ برای CI واقعی، یک فایل جداگانه `p1-integration.pg.test.ts` با دو connection واقعی (`pg.Pool`) اضافه شود که تنها وقتی `DATABASE_URL` تنظیم شده اجرا گردد.

---

## ۴. سناریوهای P1 که روی PostgreSQL 16 واقعی باید اثبات شوند

| اصلاح | چه چیزی در Postgres 16 واقعی بررسی می‌شود | معیار قبولی |
|---|---|---|
| **B09-03 (`fulfillOrder`)** | rollback واقعی در شکست درج `subscriptions` یا `wallet_transactions` (trigger/constraint خطازا) | سفارش `pending` می‌ماند، بدون فاکتور/اشتراک/اعتبار اضافه |
| **B17D-REFUND-01 (`POST /v1/admin/refunds`)** | دو تراکنش هم‌زمان واقعی با `SELECT ... FOR UPDATE` روی همان `payment_id` | دقیقاً یکی `201` و دیگری `409`؛ جمع `refunds` از مبلغ پرداخت بیشتر نمی‌شود |
| **B17D-REFUND-02 (`approve`)** | دو `UPDATE ... WHERE status = 'requested' AND requested_by <> $2` هم‌زمان | فقط **۱** اتصال claim را می‌برد و درگاه دقیقاً ۱ بار صدا زده می‌شود |
| **B06-01 (پیش‌نیاز RBAC-01)** | دو تنزل/لغو هم‌زمان بین دو `owner` با `SELECT ... FOR UPDATE` | دقیقاً یکی موفق و دیگری `409`؛ تعداد `owner` فعال هرگز `0` نمی‌شود |

---

## ۵. گزینه Staging (اگر نیاز به Redis یا Storage واقعی باشد)
- برای `B08-01` (`sweepExpiredMedia`) و `B10-01` (`processOralGradeJob` / `processPodcastJob`) همراه با صف BullMQ/Redis، می‌توان در همین job سرویس `redis:7-alpine` یا یک محیط Staging ایزوله (با `DATABASE_URL` و `REDIS_URL` جدا از Production) را اضافه کرد.
- هیچ تنظیم Production در این گزارش تغییر داده نشده است.
