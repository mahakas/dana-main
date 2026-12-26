# RBAC 82-Route Permission Matrix

- **Version:** `1.0.0` (2026-12-24)
- **Source Scope:** All `requireAdmin(...)` guards across `dana/apps/api/src/modules/` (**82 total routes**: 50 in `admin.ts`, 13 in `adminAiGateway.ts`, 15 in `adminContent.ts`, 1 in `notifications.ts`, 1 in `ops.ts`, 2 in `support.ts`).
- **Role Codes:** `O`=owner, `A`=admin (current 27/29), `S`=support, `F`=finance, `C`=content, `M`=moderator, `N`=analyst.
- **Test Coverage Key:** `U`=unit/mocked (`admin-management`, `rbac-phase1..4`, `rbac-shadow`), `PG`=real Postgres 16 queued (`p1-integration.pg.test.ts`, currently skipped locally).

## A. `dana/apps/api/src/modules/admin.ts` (50 routes)

| # | Method & Path | Line | Required Permission | Roles | Owner-Only | Tests |
|---:|---|---:|---|---|:---:|---|
| 1 | `GET /v1/admin/me` | 675 | *(any active admin)* | O,A,S,F,C,M,N | No | U (`rbac-phase1`, `rbac-phase4`) |
| 2 | `GET /v1/admin/users` | 691 | `users.read` | O,A,S,M,N | No | U |
| 3 | `POST /v1/admin/users/:id/suspend` | 717 | `users.act` | O,A,S,M | No | U |
| 4 | `POST /v1/admin/users/:id/unsuspend` | 742 | `users.act` | O,A,S,M | No | U |
| 5 | `POST /v1/admin/users/:id/role` | 772 | `users.role` | O,A | No | U |
| 6 | `GET /v1/admin/users/:id` | 805 | `users.read` | O,A,S,M,N | No | U |
| 7 | `PATCH /v1/admin/users/:id` | 821 | `users.act` | O,A,S,M | No | U |
| 8 | `DELETE /v1/admin/users/:id` | 936 | `users.act` | O,A,S,M | No | U |
| 9 | `POST /v1/admin/users/:id/restore` | 963 | `users.act` | O,A,S,M | No | U |
| 10 | `POST /v1/admin/users/:id/revoke-sessions` | 988 | `users.act` | O,A,S,M | No | U |
| 11 | `GET /v1/admin/role-requests` | 1013 | `users.role` | O,A | No | U |
| 12 | `POST /v1/admin/role-requests/:id/approve` | 1148 | `users.role` | O,A | No | U |
| 13 | `POST /v1/admin/role-requests/:id/reject` | 1159 | `users.role` | O,A | No | U |
| 14 | `GET /v1/admin/family/links` | 1171 | `users.read` | O,A,S,M,N | No | U |
| 15 | `PATCH /v1/admin/family/links/:id` | 1246 | `users.act` | O,A,S,M | No | U |
| 16 | `POST /v1/admin/family/weekly-digest/run` | 1285 | `users.act` | O,A,S,M | No | U |
| 17 | `DELETE /v1/admin/family/links/:id` | 1307 | `users.act` | O,A,S,M | No | U |
| 18 | `GET /v1/admin/payments` | 1333 | `payments.read` | O,A,S,F,N | No | U |
| 19 | `POST /v1/admin/payments/:id/inquiry` | 1414 | `payments.inquiry` | O,A,S,F | No | U |
| 20 | `POST /v1/admin/payments/:id/manual-verify` | 1444 | `payments.verify` | O,A,F | No | U |
| 21 | `POST /v1/admin/payments/reconcile` | 1500 | `payments.verify` | O,A,F | No | U |
| 22 | `GET /v1/admin/orders` | 1517 | `payments.read` | O,A,S,F,N | No | U |
| 23 | `GET /v1/admin/coupons` | 1613 | `coupons.read` | O,A,F | No | U |
| 24 | `POST /v1/admin/coupons` | 1661 | `coupons.write` | O,A,F | No | U |
| 25 | `PATCH /v1/admin/coupons/:id` | 1696 | `coupons.write` | O,A,F | No | U |
| 26 | `GET /v1/admin/flags` | 1752 | `flags.read` | O,A | No | U |
| 27 | `GET /v1/admin/flags/:key` | 1764 | `flags.read` | O,A | No | U |
| 28 | `PATCH /v1/admin/flags/:key` | 1782 | `flags.write` | O,A | No | U |
| 29 | `GET /v1/admin/settings` | 1837 | `settings.read` | O,A | No | U |
| 30 | `PATCH /v1/admin/settings/:key` | 1859 | `settings.write` | O,A | No | U |
| 31 | `POST /v1/admin/materials/backfill-embeddings` | 1938 | `materials.backfill` | O,A | No | U |
| 32 | `POST /v1/admin/materials/rechunk` | 2010 | `materials.backfill` | O,A | No | U |
| 33 | `GET /v1/admin/refunds` | 2096 | `payments.read` | O,A,S,F,N | No | U |
| 34 | `POST /v1/admin/refunds` | 2163 | `payments.refund` | O,A,F | No | U + PG (`B17D-REFUND-01`) |
| 35 | `POST /v1/admin/refunds/:id/approve` | 2211 | `payments.refund.approve` | O,A | No (4-eyes) | U + PG (`B17D-REFUND-02`) |
| 36 | `POST /v1/admin/refunds/:id/reject` | 2323 | `payments.refund.approve` | O,A | No | U |
| 37 | `GET /v1/admin/plans` | 2359 | `plans.read` | O,A,F,N | No | U (`rbac-shadow`, `rbac-phase4`) |
| 38 | `POST /v1/admin/plans` | 2382 | `plans.write` | O,A | No | U (`rbac-shadow`) |
| 39 | `PATCH /v1/admin/plans/:id` | 2424 | `plans.write` | O,A | No | U |
| 40 | `GET /v1/admin/team` | 2495 | `admins.read` | O | **Yes** | U (`rbac-phase4`) |
| 41 | `POST /v1/admin/team` | 2508 | `admins.write` | O | **Yes** | U (`admin-management`) |
| 42 | `POST /v1/admin/team/:userId/revoke` | 2572 | `admins.write` | O | **Yes** | U + PG (`B06-01`) |
| 43 | `GET /v1/admin/permissions/catalog` | 2642 | `admins.read` | O | **Yes** | U (`rbac-phase3`) |
| 44 | `PUT /v1/admin/permissions/roles/:role` | 2662 | `admins.write` | O | **Yes** | U (`rbac-phase3`) |
| 45 | `GET /v1/admin/team/:userId/permissions` | 2708 | `admins.read` | O | **Yes** | Statically reviewed |
| 46 | `PUT /v1/admin/team/:userId/permissions` | 2737 | `admins.write` | O | **Yes** | U (`rbac-phase3`) |
| 47 | `DELETE /v1/admin/team/:userId/permissions/:permissionKey` | 2804 | `admins.write` | O | **Yes** | Statically reviewed |
| 48 | `GET /v1/admin/overview` | 2839 | `users.read` | O,A,S,M,N | No | U |
| 49 | `GET /v1/admin/audit/filters` | 2970 | `audit.read` | O,A,F,C,M,N | No | U |
| 50 | `GET /v1/admin/audit` | 2991 | `audit.read` | O,A,F,C,M,N | No | U |

## B. `dana/apps/api/src/modules/adminAiGateway.ts` (13 routes)

| # | Method & Path | Line | Required Permission | Roles | Owner-Only | Tests |
|---:|---|---:|---|---|:---:|---|
| 51 | `GET /v1/admin/ai/status` | 204 | `ai.read` | O,A,N | No | Static |
| 52 | `GET /v1/admin/ai/models` | 236 | `ai.read` | O,A,N | No | Static |
| 53 | `POST /v1/admin/ai/models` | 245 | `ai.write` | O,A | No | Static |
| 54 | `POST /v1/admin/ai/models/:id/update` | 288 | `ai.write` | O,A | No | Static |
| 55 | `POST /v1/admin/ai/models/:id/delete` | 342 | `ai.write` | O,A | No | Static |
| 56 | `GET /v1/admin/ai/models/:id/health` | 370 | `ai.read` | O,A,N | No | Static |
| 57 | `GET /v1/admin/ai/keys` | 403 | `ai.read` | O,A,N | No | Static |
| 58 | `POST /v1/admin/ai/keys` | 412 | `ai.write` | O,A | No | Static |
| 59 | `POST /v1/admin/ai/keys/:id/block` | 469 | `ai.write` | O,A | No | Static |
| 60 | `POST /v1/admin/ai/keys/:id/unblock` | 489 | `ai.write` | O,A | No | Static |
| 61 | `POST /v1/admin/ai/keys/:id/delete` | 509 | `ai.write` | O,A | No | Static |
| 62 | `POST /v1/admin/ai/cache/clear` | 529 | `ai.write` | O,A | No | Static |
| 63 | `GET /v1/admin/ai/usage` | 543 | `ai.read` | O,A,N | No | Static |

## C. `dana/apps/api/src/modules/adminContent.ts` (15 routes)

| # | Method & Path | Line | Required Permission | Roles | Owner-Only | Tests |
|---:|---|---:|---|---|:---:|---|
| 64 | `GET /v1/admin/content/exams` | 215 | `content.read` | O,A,C,N | No | Static |
| 65 | `GET /v1/admin/content/exams/import` | 268 | `content.read` | O,A,C,N | No | Static |
| 66 | `GET /v1/admin/content/exams/archive-requests` | 283 | `content.read` | O,A,C,N | No | Static |
| 67 | `GET /v1/admin/content/exams/:id` | 335 | `content.read` | O,A,C,N | No | Static |
| 68 | `GET /v1/admin/content/exams/:id/versions` | 364 | `content.read` | O,A,C,N | No | Static |
| 69 | `PATCH /v1/admin/content/exams/:id` | 381 | `content.write` | O,A,C | No | Static |
| 70 | `POST /v1/admin/content/exams/:id/versions/:version/restore` | 511 | `content.write` | O,A,C | No | Static |
| 71 | `POST /v1/admin/content/exams/import/preview` | 602 | `content.write` | O,A,C | No | Static |
| 72 | `GET /v1/admin/content/exams/import/:id` | 650 | `content.read` | O,A,C,N | No | Static |
| 73 | `POST /v1/admin/content/exams/import/:id/confirm` | 668 | `content.write` | O,A,C | No | Static |
| 74 | `GET /v1/admin/content/exams/import/:id/report` | 726 | `content.read` | O,A,C,N | No | Static |
| 75 | `POST /v1/admin/content/exams/:id/archive-request` | 742 | `content.archive` | O,A,C | No | Static |
| 76 | `POST /v1/admin/content/exams/archive-requests/:id/decide` | 773 | `content.archive` | O,A,C | No | Static |
| 77 | `POST /v1/admin/content/exams/:id/restore` | 840 | `content.archive` | O,A,C | No | Static |
| 78 | `POST /v1/admin/content/exams/import/:id/process` | 867 | `content.write` | O,A,C | No | Static |

## D. `notifications.ts` (1), `ops.ts` (1), `support.ts` (2)

| # | Method & Path | Module & Line | Required Permission | Roles | Owner-Only | Tests |
|---:|---|---|---|---|---|:---:|
| 79 | `POST /v1/admin/notifications/broadcast` | `notifications.ts:118` | `settings.write` | O,A | No | Static |
| 80 | `GET /v1/admin/ops/health` | `ops.ts:57` | `ops.read` | O,A,N | No | Static |
| 81 | `GET /v1/admin/support-requests` | `support.ts:146` | `support.read` | O,A,S | No | Static |
| 82 | `PATCH /v1/admin/support-requests/:id` | `support.ts:204` | `support.write` | O,A,S | No | Static |

> **Total verified routes:** `50 + 13 + 15 + 1 + 1 + 2 = 82`.
