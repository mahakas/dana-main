# RBAC-01 PostgreSQL 16 CI Evidence Report

- **Version:** `1.0.0` (2026-12-24)
- **Migration Range:** `0001_init.sql` → `0024_rbac_catalog.sql` (24 migrations)
- **Production Flags:** `RBAC_DB_CATALOG_ENABLED=false` · `RBAC_SHADOW_MODE=false` (unchanged)
- **Git Status:** `dana/` contains **no `.git` repository (`NO_GIT_REPO`)**. No commit or push performed.

---

## 1. Execution Status & Environment Blocker (Honest Evidence)

| Requirement | State | Evidence / Blocker |
|---|---|---|
| Inspect `api-integration-pg16` workflow & PG16 service config | ✅ **Statically Reviewed** | `dana/.github/workflows/ci.yml:74-111` uses `mirror.gcr.io/pgvector/pgvector:pg16`, DB `dana_test`, port `5432`, healthcheck `pg_isready`, `DATABASE_URL=postgres://dana:dana@localhost:5432/dana_test`. |
| Verify `0024_rbac_catalog.sql` runs in CI DB (twice for idempotency) | ✅ **Statically Reviewed** | `ci.yml:103` runs `bash scripts/migrate.sh` (applies `0024_rbac_catalog.sql` once); `ci.yml:105` executes `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0024_rbac_catalog.sql` a second time; `p1-integration.pg.test.ts` also re-executes it in-test. |
| Execute all 7 `p1-integration.pg.test.ts` tests against live PostgreSQL 16 | ⏳ **CI-Verified: BLOCKED (Not Executed)** | This cloud sandbox has **no `docker`, `postgres`, `psql`, `redis-server`, or GitHub Actions runner**. Locally via Vitest: **`7 skipped`**. |
| Complete CI run URL / identifier / live DB version output | ⏳ **Pending Owner CI Run** | Cannot be generated without pushing `dana/` to a GitHub repository and running the `api-integration-pg16` job. |
| All unit/mocked RBAC tests (Phase 1–4 + Shadow + Team + P1) | ✅ **Tested (Passed)** | Executed in Linux `compute`: **`6 passed | 1 skipped (7)` files, `73 passed | 7 skipped (80)` tests**; `API_TYPECHECK=PASS`, `API_BUILD=PASS`. |
| Web workspace typecheck (`@dana/web`) | ⏳ **Not Executed** | Excluded in `compute` due to 90s job limit; must pass in CI `quality` job. |

---

## 2. Inspected Workflow Configuration (`dana/.github/workflows/ci.yml:74-111`)

```yaml
api-integration-pg16:
  runs-on: ubuntu-latest
  services:
    postgres:
      image: mirror.gcr.io/pgvector/pgvector:pg16
      env: { POSTGRES_USER: dana, POSTGRES_PASSWORD: dana, POSTGRES_DB: dana_test }
      ports: [5432:5432]
  env:
    DATABASE_URL: postgres://dana:dana@localhost:5432/dana_test
    NODE_ENV: test
```

### All 7 Integration Tests Queued in `dana/apps/api/src/test/p1-integration.pg.test.ts`
1. `RBAC-01 Phase 1`: verifies catalog has 29 rows and role counts match (`owner=29`, `admin=27`, `support=6`, `finance=8`, `content=5`, `moderator=3`, `analyst=7` → 85 total).
2. `B09-03`: real FK failure inside `fulfillOrder` rolls back `orders.status` to `pending` and creates 0 `invoices`.
3. `B17D-REFUND-01`: two independent `pg.Pool` connections racing with `SELECT ... FOR UPDATE` reserve at most `300000` on a `500000` payment (`["conflict", "created"]`).
4. `B17D-REFUND-02`: two independent `pg.Pool` connections racing on atomic `UPDATE refunds SET status = 'sent'` yield sum `rowCount = 1`.
5. `B06-01`: two active `owner`s concurrently revoking each other with `pg_advisory_xact_lock(72006001)` yield `["conflict", "revoked"]` and leave `1` active owner.
6. `RBAC-01 idempotency`: re-running `0024_rbac_catalog.sql` keeps 29 catalog rows and 85 enabled role rows with no error or duplicate.
7. `RBAC-01 overrides/rollback`: verifies `allow`, `deny`, expired override, `isOwnerOnly` rejection, `RBAC_DB_CATALOG_ENABLED=true -> false` rollback, and 4 override rows preserved intact in DB.

---

## 3. Verified Non-CI Checks (Actual Sandbox Output)

| Command | Result |
|---|---|
| `pnpm --filter @dana/shared --filter @dana/ai build` | ✅ PASS |
| `pnpm --filter @dana/api typecheck` | ✅ PASS (`API_TYPECHECK=PASS`) |
| `pnpm --filter @dana/api build` | ✅ PASS (`API_BUILD=PASS`) |
| `vitest run rbac-phase1 rbac-shadow rbac-phase3 rbac-phase4 admin-management p1-validation p1-integration.pg` | ✅ 6 passed / 1 skipped (`73 passed | 7 skipped (80)`) |

---

## 4. Exact Closure Step Required from Project Owner
When `dana/` is placed into a GitHub repository and pushed (authorized by owner):
1. Trigger GitHub Actions `CI` workflow (`quality`, `openapi`, `database`, **`api-integration-pg16`**).
2. Confirm `SHOW server_version_num >= 160000` and `7 passed (7)` in `api-integration-pg16`.
3. Attach the GitHub Actions run URL and console log back to this report to flip `CI-PG16-PENDING` to `CI-verified`.
