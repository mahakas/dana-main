# B09-OWNER-RACE-02 — Regression Test Report

- **نسخه:** `1.0.0` (2026-12-24)
- **محیط اجرا:** Linux `compute` (نصب ایزوله `--filter @dana/api... --ignore-scripts`، بدون PostgreSQL 16 زنده)
- **همه نتایج این گزارش حاصل اجرای تازه همین نوبت هستند.**

| بررسی / فایل تست | وضعیت | نتیجه واقعی |
|---|:---:|---|
| `pnpm --filter @dana/shared build` | **PASS** | `Done` |
| `pnpm --filter @dana/ai build` | **PASS** | `Done` |
| `pnpm --filter @dana/api typecheck` | **PASS** | `API_TYPECHECK=PASS` |
| `pnpm --filter @dana/api build` | **PASS** | `API_BUILD=PASS` |
| `src/test/owner-race.test.ts` | **PASS** | `6 passed` (`355ms`) |
| `src/test/admin-management.test.ts` | **PASS** | `41 passed` (`1181ms`) |
| `src/test/p1-validation.test.ts` | **PASS** | `10 passed` (`285ms`) |
| `src/test/rbac-phase1.test.ts` | **PASS** | `9 passed` (`272ms`) |
| `src/test/me.test.ts` | **PASS** | `8 passed` (`285ms`) |
| `src/test/rbac-phase3.test.ts` | **PASS** | `5 passed` (`311ms`) |
| `src/test/rbac-phase4.test.ts` | **PASS** | `4 passed` (`288ms`) |
| `src/test/rbac-shadow.test.ts` | **PASS** | `4 passed` (`245ms`) |
| `src/test/p1-integration.pg.test.ts` | **SKIPPED** | `8 skipped` (`PG16_VERIFICATION_PENDING` — بدون PG16 زنده) |
| `@dana/web` typecheck/build | **NOT RUN** | خارج از محدوده تایم‌اوت ۹۰ ثانیه `compute` (باید در CI `quality` تأیید شود) |

**جمع کل Vitest:** `Test Files 8 passed | 1 skipped (9)` — `Tests 87 passed | 8 skipped (95)` — مدت اجرا: `26.38s`.

## بررسی عدم ایجاد Regression در رفتارهای مجاور
- ✅ حذف حساب کاربران عادی (`me.test.ts`: ۸/۸)
- ✅ تعلیق، رفع تعلیق، حذف نرم و مدیریت تیم ادمین (`admin-management.test.ts`: ۴۱/۴۱)
- ✅ فازهای ۱ تا ۴ و Shadow حالت RBAC بدون تغییر فعال‌سازی پرچم‌ها (`rbac-phase1/3/4`, `rbac-shadow`: ۲۲/۲۲)
- ✅ عدم حذف فایل Storage پیش از `COMMIT` در `DELETE /v1/me` (`owner-race.test.ts`)
- ✅ عدم تغییر Consent، Audit یا سیاست Retention
