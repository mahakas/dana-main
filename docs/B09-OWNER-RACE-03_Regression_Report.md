# B09-OWNER-RACE-03 — Regression Report

- **نسخه:** `1.0.0` (2026-12-24)
- **محیط اجرا:** Linux `compute` (نصب ایزوله `--filter @dana/api... --ignore-scripts`، بدون PostgreSQL 16 زنده)
- **تمامی نتایج زیر حاصل اجرای تازه همین Work Package هستند.**

| بررسی / فایل تست | وضعیت | نتیجه واقعی |
|---|:---:|---|
| `pnpm --filter @dana/shared build` | **PASS** | `Done` |
| `pnpm --filter @dana/ai build` | **PASS** | `Done` |
| `pnpm --filter @dana/api typecheck` | **PASS** | `API_TYPECHECK=PASS` |
| `pnpm --filter @dana/api build` | **PASS** | `API_BUILD=PASS` |
| `src/test/admin-management.test.ts` | **PASS** | `41 passed` (`1044ms`) |
| `src/test/p1-validation.test.ts` | **PASS** | `10 passed` (`255ms`) |
| `src/test/rbac-phase1.test.ts` | **PASS** | `9 passed` (`245ms`) |
| `src/test/me.test.ts` | **PASS** | `8 passed` (`304ms`) |
| `src/test/owner-race.test.ts` | **PASS** | `6 passed` (`270ms`) |
| `src/test/rbac-phase3.test.ts` | **PASS** | `5 passed` (`259ms`) |
| `src/test/rbac-shadow.test.ts` | **PASS** | `4 passed` (`245ms`) |
| `src/test/rbac-phase4.test.ts` | **PASS** | `4 passed` (`230ms`) |
| `src/test/owner-race.pg.test.ts` | **SKIPPED** | `8 skipped` (`PG16_VERIFICATION_PENDING` — بدون PG16 زنده) |
| `src/test/p1-integration.pg.test.ts` | **SKIPPED** | `8 skipped` (`PG16_VERIFICATION_PENDING` — بدون PG16 زنده) |
| `@dana/web` typecheck/build | **NOT RUN** | خارج از محدوده تایم‌اوت ۹۰ ثانیه `compute` |

**جمع کل اجرای تازه Vitest:**
- `Test Files  8 passed | 2 skipped (10)`
- `Tests       87 passed | 16 skipped (103)`
- `Duration    24.73s` (`transform 923ms, setup 0ms, collect 19.60s, tests 2.85s`)

## نتیجه‌گیری Regression
- صفر `FAIL` در تمامی بررسی‌های build، typecheck و تست‌های واحد/RBAC/مدیریت ادمین/حذف حساب.
- ۱۶ تست PG16 واقعی به‌درستی و با دلیل صریح `SKIPPED` ثبت شدند (`0` خطای کاذب یا ادعای موفقیت ساختگی).
