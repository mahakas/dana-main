# B09-OWNER-RACE-02 — Owner Path Matrix

- **نسخه:** `1.0.0` (2026-12-24)
- **اسکوپ جست‌وجو:** کل `dana/apps/api/src/` و `dana/apps/worker/` (در حال حاضر پوشه `worker` فاقد ارجاع به `admin_members` است).

| Route / Service | محل دقیق | تغییر وضعیت Owner | Transaction | Shared Lock (`72006001`) | Row Lock (`FOR UPDATE`) | Last Owner Guard | Test | وضعیت نهایی |
|---|---|:---:|:---:|:---:|:---:|:---:|---|---|
| `DELETE /v1/me` | `dana/apps/api/src/modules/me.ts:363` | بله (`revoked_at`, `deleted_at`) | ✅ `runInOwnerTx` | ✅ `lockAdminOwnerState` | ✅ `lockAdminMember` | ✅ `assertNotLastActiveOwner` | `owner-race.test.ts`, `me.test.ts`, PG16 queued | **`NEEDS_RUNTIME_VERIFICATION`** |
| `POST /v1/admin/users/:id/suspend` | `dana/apps/api/src/modules/admin.ts:715` | بله (`is_suspended = true`) | ✅ `runInOwnerTx` | ✅ `lockAdminOwnerState` | ✅ `lockAdminMember` | ✅ `assertNotLastActiveOwner` | `owner-race.test.ts`, `admin-management.test.ts`, PG16 queued | **`NEEDS_RUNTIME_VERIFICATION`** |
| `DELETE /v1/admin/users/:id` | `dana/apps/api/src/modules/admin.ts:934` | بله (`deleted_at`, `is_suspended`) | ✅ `runInOwnerTx` | ✅ `lockAdminOwnerState` | ✅ `lockAdminMember` | ✅ `assertNotLastActiveOwner` | `owner-race.test.ts`, `admin-management.test.ts`, PG16 queued | **`NEEDS_RUNTIME_VERIFICATION`** |
| `POST /v1/admin/team` | `dana/apps/api/src/modules/admin.ts:2508` | بله (تنزل نقش `owner`) | ✅ `runInOwnerTx` | ✅ `lockAdminOwnerState` | ✅ `lockAdminMember` | ✅ `countActiveOwners` | `owner-race.test.ts`, `rbac-phase1.test.ts`, `admin-management.test.ts` | **`NEEDS_RUNTIME_VERIFICATION`** |
| `POST /v1/admin/team/:userId/revoke` | `dana/apps/api/src/modules/admin.ts:2570` | بله (`revoked_at = now()`) | ✅ `runInOwnerTx` | ✅ `lockAdminOwnerState` | ✅ `lockAdminMember` | ✅ `countActiveOwners` | `owner-race.test.ts`, `rbac-phase1.test.ts`, PG16 queued | **`NEEDS_RUNTIME_VERIFICATION`** |
| `POST /v1/admin/users/:id/role` | `dana/apps/api/src/modules/admin.ts:772` | خیر (فقط `users.role`) | N/A | N/A | N/A | N/A | `admin-management.test.ts` | **`NOT_APPLICABLE`** |
| `PATCH /v1/admin/users/:id` | `dana/apps/api/src/modules/admin.ts:886` | خیر (فقط پروفایل و `users.role`) | N/A | N/A | N/A | N/A | `admin-management.test.ts` | **`NOT_APPLICABLE`** |
| `POST /v1/admin/role-requests/:id/approve` | `dana/apps/api/src/modules/admin.ts:1142` | خیر (فقط `users.role`) | N/A | N/A | N/A | N/A | `phase7.test.ts` | **`NOT_APPLICABLE`** |
| `POST /v1/admin/users/:id/unsuspend` | `dana/apps/api/src/modules/admin.ts:764` | خیر (فقط فعال‌سازی) | N/A | N/A | N/A | N/A | `admin-management.test.ts` | **`NOT_APPLICABLE`** |
| `POST /v1/admin/users/:id/restore` | `dana/apps/api/src/modules/admin.ts:994` | خیر (فقط بازگردانی) | N/A | N/A | N/A | N/A | `admin-management.test.ts` | **`NOT_APPLICABLE`** |
| `family.ts` (`role='parent'`) | `dana/apps/api/src/modules/family.ts:299` | خیر (فقط `users.role` از `student` به `parent`) | N/A | N/A | N/A | N/A | `phase7.test.ts` | **`NOT_APPLICABLE`** |
| `DELETE FROM users` مستقیم (test only) | `dana/apps/api/src/test/live-db.test.ts:26` | فقط تست | N/A | N/A | N/A | N/A | Test only | **`NOT_APPLICABLE`** |
| مسیرهای Worker (`apps/worker`) | `dana/apps/worker/` | هیچ ارجاعی به `admin_members` یافت نشد | N/A | N/A | N/A | N/A | N/A | **`NOT_APPLICABLE`** |

> **توضیح وضعیت `NEEDS_RUNTIME_VERIFICATION`:** هیچ مسیر **`UNPROTECTED`** یا **`PARTIALLY_PROTECTED`** در کد Production باقی نمانده است؛ دلیل عدم ثبت `VERIFIED_SAFE` فقط اجرا نشدن تست واقعی PostgreSQL 16 (`PG16_VERIFICATION_PENDING`) است.
