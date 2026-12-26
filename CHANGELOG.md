# CHANGELOG - تغییرات ممیزی Production (۲۰۲۶-۱۲-۲۰)

> فقط تغییرات این ممیزی؛ تاریخچهٔ فازهای قبلی در `docs/changelog/` است.

## امنیت

- **fastify** از 5.12.9 به 5.12.10 (وصلهٔ امنیتی HTTP/2، GHSA-7qrp-hgc9-5878).
- **next** از 15.5.29 به 15.5.31 (backport امنیتی شاخهٔ 15.x).
- **postcss** با `overrides` در `pnpm-workspace.yaml` به `>=8.5.23` (سه هشدار وابستگی داخلی next).
- CSP وب وابسته به محیط شد: `unsafe-eval` فقط در توسعه، HSTS فقط در production، `connect-src` فقط مبدأهای واقعی API/S3.
- سقف نرخ مسیرهای AI از حافظهٔ تک‌پروسه‌ای به شمارندهٔ مشترک Redis با TTL و fallback محلی منتقل شد (`apps/api/src/lib/rate-limit.ts`).
- service worker مسیرهای `/a`، `/admin`، `/shared` و `/login` را کش نمی‌کند و کش صفحه‌ها با خروج/ورود پاک می‌شود (`dana-shell-v3`).
- OTP در production فقط با ارائه‌دهندهٔ واقعی پیامک ارسال می‌شود؛ بدون تنظیم، پاسخ ۵۰۳ است و در خطای ارسال کد باطل می‌شود. آداپتور کاوه‌نگار اضافه شد (`lib/sms.ts`).

## استقرار

- `apps/api/Dockerfile` و `apps/web/Dockerfile` چندمرحله‌ای با کاربر غیر root، healthcheck و image تولیدی.
- `docker-compose.prod.yml` با شبکهٔ داخلی، volumeها، healthcheck و تنها درگاه عمومی Caddy.
- `infra/Caddyfile` برای TLS خودکار، پراکسی API/SSE و بستن `/metrics`.
- `.env.production.example` و `.dockerignore`.
- اسکریپت‌های API: `start` حالا `node dist/index.js` و `worker:start` افزوده شد؛ پکیج‌های `@dana/ai` و `@dana/shared` به `dist` ساخته و اکسپورت می‌شوند (دیگر `tsx` در production لازم نیست).

## دیتابیس

- `scripts/migrate.sh` تنها منبع اجرای مایگریشن: ترتیب خودکار همهٔ `db/migrations/*.sql`، جدول `schema_migrations`، checksum برای تشخیص تغییر فایل اجراشده، قفل اجرای هم‌زمان و baseline دیتابیس قدیمی.
- `package.json` (root)، `scripts/smoke.sh` و CI همگی از همین runner استفاده می‌کنند.

## مستندات

- گزارش‌ها و راهنماهای جدید: `AUDIT_REPORT.md`، `AUDIT_COVERAGE.md`، `SECURITY_AUDIT.md`، `PERFORMANCE_AUDIT.md`، `FEATURE_RESEARCH.md`، `DEPLOYMENT.md`، `ENVIRONMENT_VARIABLES.md`، `RUNBOOK.md`، `RELEASE_CHECKLIST.md` و همین فایل.
- `docs/SECURITY-PRIVACY.md`، `docs/PROJECT_BLUEPRINT.md`، `README.md` و `db/README.md` با وضعیت جدید همگام شدند.

## تست

- تست‌های جدید: `apps/api/src/test/sms.test.ts` (۳) و `apps/api/src/test/rate-limit.test.ts` (۱)؛ `apps/web/lib/service-worker.test.ts` (۴).
- نتیجه: ۴۳۰ pass + ۱ skip؛ typecheck و build سبز.
