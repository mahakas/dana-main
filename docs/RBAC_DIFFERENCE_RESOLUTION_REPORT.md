# RBAC Difference Resolution Report

- **Version:** `1.0.0` (2026-12-24)
- **Policy Constraint:** No role permissions were silently altered. Unresolved design/policy differences remain **OPEN** pending explicit product-owner approval.

| ID | Summary | Source Location | State | Technical Resolution / Open Policy Question |
|---|---|---|---|---|
| `RBAC-DIFF-01` | Blanket `admin` role receives 27/29 permissions (`ALL`) | `admin-permissions.ts:43-49`, `0024_rbac_catalog.sql` | **OPEN (Policy)** | Kept identical in Phase 1–4 backfill to preserve compatibility. Requires owner decision on which permissions to strip from `admin` once Shadow mode confirms zero unexpected mismatches. |
| `RBAC-DIFF-02` | `content.publish` is defined and seeded but bound to 0 routes | `admin-permissions.ts:33`, `adminContent.ts` | **OPEN (Design)** | Either bind to a dedicated publish endpoint or mark `is_active = false` in catalog. No silent removal performed. |
| `RBAC-DIFF-03` | `POST /v1/admin/notifications/broadcast` shares `settings.write` | `notifications.ts:118` | **OPEN (Design)** | Recommend adding dedicated `notifications.broadcast` permission in a future non-breaking release. |
| `RBAC-DIFF-04` | `users.act` bundles edit, delete, suspend, revoke-sessions, family link edit/delete, and weekly digest run | `admin.ts:717..1307` | **OPEN (Design)** | Recommend splitting into `users.edit`, `users.delete`, `users.sessions.revoke`, and `family.manage` after owner sign-off. |
| `B17D-AUDIT-01` | `audit.read` is unscoped; `finance`/`content`/`moderator`/`analyst` read all audit records | `admin.ts:2970,2991` | **OPEN (Design)** | Recommend domain-scoped audit filtering keyed to role permissions in `GET /v1/admin/audit`. |
| `B06-01` | Concurrent last-owner demotion/revocation in `/v1/admin/team` | `admin.ts:2508-2595` | **Implemented + Unit-Tested (CI Pending)** | Fixed atomically with `db.transaction` + `pg_advisory_xact_lock(72006001)` + `FOR UPDATE`. Queued in `p1-integration.pg.test.ts`. |
| `B09-OWNER-RACE-01` | **NEW (Independent Review):** `DELETE /v1/me` checks last active `owner` without transaction or advisory lock | `me.ts:368-381` | **OPEN (New P1 Finding)** | Two active `owner`s calling `DELETE /v1/me` concurrently can race to leave 0 active owners. Must reuse `pg_advisory_xact_lock(72006001)` inside a transaction (deferred pending owner approval since `me.ts` was read-only in this review). |
