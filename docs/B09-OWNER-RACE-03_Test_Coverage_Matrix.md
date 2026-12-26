# B09-OWNER-RACE-03 — Test Coverage Matrix

- **نسخه:** `1.0.0` (2026-12-24)
- **فایل تست اصلی:** `dana/apps/api/src/test/owner-race.pg.test.ts`

| شناسه | سناریو | لایه واقعی اجراشده | ابزار هم‌زمانی | Assertionهای اصلی | وضعیت در سندباکس |
|:---:|---|---|---|---|:---:|
| **A** | دو `DELETE /v1/me` هم‌زمان روی دو Owner فعال | Route واقعی Fastify + `createDb` (2 Pool) | `createBarrier(2)` روی `pg_advisory_xact_lock` | نتیجه دقیق `[204, 409]`، تعداد Owner فعال نهایی `= 1` | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |
| **B** | `DELETE /v1/me` در برابر `POST /v1/admin/users/:id/suspend` | Route واقعی Fastify + `createDb` (2 Pool) | `createBarrier(2)` روی `pg_advisory_xact_lock` | نتیجه دقیق `[204, 409]`، تعداد Owner فعال نهایی `= 1` | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |
| **C** | `DELETE /v1/me` در برابر `POST /v1/admin/team/:userId/revoke` | Route واقعی Fastify + `createDb` (2 Pool) | `createBarrier(2)` روی `pg_advisory_xact_lock` | نتیجه دقیق `[204, 409]`، تعداد Owner فعال نهایی `= 1` | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |
| **D** | `POST /v1/admin/users/:id/suspend` در برابر `DELETE /v1/admin/users/:id` | Route واقعی Fastify + `createDb` (2 Pool) | `createBarrier(2)` روی `pg_advisory_xact_lock` | نتیجه دقیق `[204, 409]`، تعداد Owner فعال نهایی `= 1` | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |
| **E** | تنها یک Owner فعال: حذف، تعلیق، حذف ادمین و لغو عضویت | Route واقعی Fastify + `createDb` | ترتیبی (مرز `1 -> 0`) | هر چهار درخواست `409`، `deleted_at IS NULL`، `is_suspended = false`، `revoked_at IS NULL`، Owner فعال `= 1` | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |
| **F** | Rollback واقعی پس از خطای میانی پس از گرفتن قفل `72006001` | Helper واقعی `runInOwnerTx` / `lockAdminOwnerState` / `assertNotLastActiveOwner` | `observerPool` جداگانه | `revoked_at IS NULL`، Owner فعال `= 2`، و آزاد شدن قفل (`pg_try_advisory_xact_lock(72006001) = true`) | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |
| **G** | تکرار/Idempotency لغو عضویت (`POST /v1/admin/team/:userId/revoke`) | Route واقعی Fastify + `createDb` | ترتیبی | پاسخ `204` در بار اول، `404` در بار دوم، Owner فعال `= 1` | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |
| **H** | رقابت مستقیم روی Helper واقعی با دو اتصال مستقل | Helper واقعی `admin-owner-guard.ts` + `createDb` (2 Pool) | `createBarrier(2)` پیش از lock | نتیجه دقیق `["conflict", "ok"]`، تعداد Owner فعال نهایی `= 1` | **`SKIPPED` (`PG16_VERIFICATION_PENDING`)** |

## یادداشت فنی دقیق درباره سناریوی E و پوشش مسیرهای دیگر

- **نکته سناریوی E (`admin.ts:2591-2593`):** در سناریوی `E`، درخواست `POST /v1/admin/team/${soloOwner}/revoke` توسط خود `soloOwner` ارسال می‌شود؛ بنابراین قبل از رسیدن به `runInOwnerTx` و guard آخرین Owner، به **گارد self-revoke (`409 conflict`)** برخورد می‌کند (`"برای امنیت، لغو عضویت خودتان را ادمین دیگری انجام می‌دهد"`). هرچند این پاسخ همچنان مانع از حذف خود می‌شود، برای تست مستقیم گارد آخرین Owner در این مسیر می‌توان آن را با یک `adminActor` غیرمالک نیز در پیگیری بعدی تکمیل کرد.
- **مسیر `POST /v1/admin/team` (تنزل نقش):** در کد Production با همان `runInOwnerTx` و `lockAdminOwnerState` محافظت شده و در `owner-race.test.ts` و `rbac-phase1.test.ts` تست واحد دارد؛ افزودن سناریوی رقابتی PG16 مستقیم برای آن در تکرار بعدی قابل انجام است.
- **تطبیق با SQL دستی قبلی (`p1-integration.pg.test.ts`):** ۸ تست قبلی همچنان دست‌نخورده و جدا از `owner-race.pg.test.ts` در CI اجرا می‌شوند؛ هیچ تست SQL دستی به‌عنوان اثبات اجرای Route یا Helper معرفی نشده است.
