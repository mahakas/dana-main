# B09-OWNER-RACE-03 — PostgreSQL 16 CI Report

- **نسخه:** `1.0.0` (2026-12-24)
- **وضعیت اجرای GitHub Actions:** **NOT RUN** (پوشه `dana/` فاقد `.git` است — `NO_GIT_REPO`؛ هیچ Push یا اجرای واقعی CI انجام نشده است)
- **وضعیت گیت دیتابیس واقعی:** **`PG16_VERIFICATION_PENDING`**

---

## ۱. تغییرات اعمال‌شده در `dana/.github/workflows/ci.yml`

در Job موجود `api-integration-pg16` (خطوط `110-114`):

```yaml
      - name: اجرای تست‌های هم‌زمانی و تراکنش P1 روی PostgreSQL 16 واقعی
        run: |
          psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SHOW server_version; SHOW server_version_num;"
          pnpm --filter @dana/api exec vitest run src/test/p1-integration.pg.test.ts src/test/owner-race.pg.test.ts
```

این گام پیش از اجرای تست‌ها:
1. نسخه دقیق سرور PostgreSQL را با `SHOW server_version;` و `SHOW server_version_num;` در لاگ CI ثبت می‌کند.
2. تست‌های هم‌زمانی واقعی `src/test/owner-race.pg.test.ts` (۸ تست روی Helper و Route واقعی) را در کنار `src/test/p1-integration.pg.test.ts` (۸ تست قرارداد SQL قبلی) اجرا می‌کند.

---

## ۲. وضعیت محیط فعلی سندباکس

- `docker` / `postgres` / `psql` / `redis-server`: در دسترس نیست.
- `DATABASE_URL` زنده: تنظیم نیست.
- `.git` در `dana/`: وجود ندارد (`NO_GIT_REPO`).
- بنابراین هیچ ادعایی درباره اجرای واقعی GitHub Actions یا PostgreSQL 16 مطرح نمی‌شود.

---

## ۳. دستورالعمل اجرا پس از اتصال به مخزن GitHub

1. انتقال مجاز محتوای `dana/` به مخزن GitHub پروژه.
2. اجرای Workflow `ci.yml` و Job `api-integration-pg16`.
3. ثبت خروجی واقعی:
   - `server_version` و `server_version_num` (`>= 160000`)
   - نام Run و شناسه Commit
   - خروجی کامل Vitest (`16 passed, 0 failed, 0 skipped` برای دو فایل PG16)
4. تنها پس از تأیید خروجی سبز و بازبینی مستقل، تغییر وضعیت `B09-OWNER-RACE-01` از `CODE_FIXED_PG16_PENDING` به `CLOSED_VERIFIED`.
