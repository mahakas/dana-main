# همگام‌سازی Unified Finding Register و مرجع معماری زنده DANA

- **نسخه:** `v1.2.0` (2026-12-24)
- **اسنپ‌شات تاریخی دست‌نخورده:** `handoff/docs/DANA_Unified_Finding_Register_v4.4.md` (به‌عنوان مرجع تأییدشده ثابت باقی مانده است).

## تاریخچه نسخه‌ها
| نسخه | تاریخ | خلاصه تغییرات |
|---|---|---|
| `v1.0.0` | 2026-12-24 | ثبت اولیه یافته‌های P1 اصلاح‌شده، وضعیت فاز ۱ تا ۴ `RBAC-01`، اختلاف‌های `RBAC-DIFF-01..04`، `B17D-AUDIT-01` و `CI-PG16-PENDING`. |
| `v1.1.0` | 2026-12-24 | افزودن **۴ یافته جدید** کشف‌شده در ممیزی مستقل `me.ts` (`B09-OWNER-RACE-01`, `B09-CONSENT-DELETE-01`, `B09-AUDIT-NULL-01`, `B09-ORPHAN-TABLES-01`)، لینک‌دهی کامل به ۷ سند Track A/B و تفکیک شفاف وضعیت‌ها. |
| `v1.2.0` | 2026-12-24 | پیاده‌سازی و تست واحد **`WP-B09-OWNER-RACE-01`** با قفل مشترک `72006001` روی ۵ مسیر (`DELETE /v1/me`, `POST /v1/admin/users/:id/suspend`, `DELETE /v1/admin/users/:id`, `POST /v1/admin/team`, `POST /v1/admin/team/:userId/revoke`)؛ وضعیت PG16 همچنان `PENDING`. |

---

## جدول جامع وضعیت یافته‌ها

| شناسه | دامنه | شدت | وضعیت دقیق | شاهد فنی و سند مرجع |
|---|---|---|---|---|
| `B09-03` | پرداخت / تراکنش | P1 | **implemented + tested (CI pending)** | `fulfillOrder` داخل `db.transaction`؛ `p1-validation.test.ts` سبز؛ تست PG16 در `p1-integration.pg.test.ts` (`skipped` محلی). |
| `B08-01` | رسانه / Storage | P1 | **implemented + tested** | `sweepExpiredMedia` کلید `audio_key` را هنگام خطای `storage.delete` حفظ می‌کند (`p1-validation.test.ts`). |
| `B10-01` | حریم خصوصی / صف | P1 | **implemented + tested** | بررسی `deleted_at IS NULL` قبل از side effect در `processOralGradeJob` و `processPodcastJob` (`p1-validation.test.ts`). |
| `B17D-REFUND-01` | مالی / بازپرداخت | P1 | **implemented + tested (CI pending)** | `POST /v1/admin/refunds` با `FOR UPDATE` داخل تراکنش (`p1-validation.test.ts`؛ تست هم‌زمانی PG16 `skipped` محلی). |
| `B17D-REFUND-02` | مالی / بازپرداخت | P1 | **implemented + tested (CI pending)** | claim اتمیک `status = 'sent'` پیش از درگاه (`p1-validation.test.ts`؛ تست هم‌زمانی PG16 `skipped` محلی). |
| `B06-01` | RBAC / تیم ادمین | P1 | **implemented + tested (CI pending)** | `pg_advisory_xact_lock(72006001)` + `FOR UPDATE` در `/v1/admin/team` (`rbac-phase1.test.ts`؛ PG16 `skipped` محلی). |
| `RBAC-01` | دسترسی ادمین | P1 | **implemented + tested (flags OFF)** | کاتالوگ `0024_rbac_catalog.sql`، Shadow، ۵ مسیر owner-only، فیلتر UI و Enforce مشروط (`RBAC_SHADOW_MODE=false`, `RBAC_DB_CATALOG_ENABLED=false`). گزارش: `docs/RBAC_01_PG16_CI_EVIDENCE_REPORT.md` و `docs/RBAC_82_ROUTE_PERMISSION_MATRIX.md`. |
| `RBAC-DIFF-01` | RBAC | بالا | **statically reviewed (OPEN — policy)** | نقش `admin` همچنان ۲۷/۲۹ مجوز دارد. `docs/RBAC_DIFFERENCE_RESOLUTION_REPORT.md`. |
| `RBAC-DIFF-02` | RBAC | پایین | **statically reviewed (OPEN — design)** | `content.publish` تعریف شده ولی به هیچ مسیری متصل نیست. |
| `RBAC-DIFF-03` | RBAC | متوسط | **statically reviewed (OPEN — design)** | `/v1/admin/notifications/broadcast` زیر `settings.write` قرار دارد. |
| `RBAC-DIFF-04` | RBAC | متوسط | **statically reviewed (OPEN — design)** | `users.act` چند عملیات با ریسک متفاوت را ترکیب کرده است. |
| `B17D-AUDIT-01` | ممیزی | متوسط | **statically reviewed (OPEN — design)** | `audit.read` بدون scope است. |
| `CI-PG16-PENDING` | CI / زیرساخت | گیت انتشار | **statically reviewed (NOT CI-verified)** | `ci.yml:74-111` آماده است؛ به‌دلیل نبود Docker/Postgres/GitHub Actions در سندباکس، ۷ تست `p1-integration.pg.test.ts` به‌صورت `skipped` مانده‌اند. |
| `B09-01` | حریم خصوصی / Retention | P1 | **statically reviewed (NOT policy-approved)** | ماتریس کامل ۶۴ جدول، ماشین حالت حذف و جدول ADR آماده است (`docs/B09_01_RECONCILED_DATA_LIFECYCLE_MATRIX.md`, `docs/B09_01_DELETION_STATE_MACHINE_AND_RECOVERY.md`, `docs/B09_01_FINAL_ADR_DECISION_TABLE.md`). |
| **`B09-OWNER-RACE-01`** | امنیت / آخرین Super Admin | **P1** | **implemented + unit-tested (PG16 CI PENDING)** | `admin-owner-guard.ts` با قفل مشترک `72006001` روی ۵ مسیر (`DELETE /v1/me`, `suspend`, `admin delete`, `team upsert`, `team revoke`) + حذف S3 پس از `COMMIT`. `owner-race.test.ts` (۶/۶) و `API_TYPECHECK`/`API_BUILD` سبز؛ تست واقعی PG16 (`p1-integration.pg.test.ts` — ۸/۸ `skipped`) منتظر CI. گزارش: `docs/B09_OWNER_RACE_01_IMPLEMENTATION_REPORT_FA.md` و `docs/B09_OWNER_RACE_01_CONCURRENCY_EVIDENCE_FA.md`. |
| **`B09-CONSENT-DELETE-01`** | حقوقی / رضایت‌نامه (`me.ts:413`) | **P1 (جدید)** | **statically reviewed (OPEN — policy)** | `DELETE /v1/me` جدول `user_consents` را به‌صورت سخت حذف می‌کند و سند اثبات اخذ رضایت کاربر/والدین را از بین می‌برد (`ADR-B09-05`). |
| **`B09-AUDIT-NULL-01`** | ممیزی / اثبات حذف (`me.ts:426`) | **P2 (جدید)** | **statically reviewed (OPEN — policy)** | بلافاصله پس از ثبت `user.account.delete`، `audit_logs.actor_id` روی `NULL` تنظیم می‌شود و زنجیره اثبات حذف را تضعیف می‌کند (`ADR-B09-06`). |
| **`B09-ORPHAN-TABLES-01`** | حریم خصوصی / پاک‌سازی ناقص (`me.ts:391-451`) | **P1 (جدید)** | **statically reviewed (OPEN)** | ۱۳ جدول کاربری (`flashcards`, `flashcard_reviews`, `oral_exams`, `podcasts`, `mock_attempts`, `official_exam_attempts`, `whiteboards`, `exam_preps`, `exam_topics`, `exam_materials`, `support_requests`, `parental_controls`, `ai_quota_reservations`) و کلیدهای Storage مربوط به `oral_exams` و `podcasts` در `DELETE /v1/me` پاک نمی‌شوند (`ADR-B09-07`). |
