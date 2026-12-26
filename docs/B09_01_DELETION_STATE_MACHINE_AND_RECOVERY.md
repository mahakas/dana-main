# B09-01 Deletion State Machine and Recovery Design

- **Version:** `1.0.0` (2026-12-24)
- **Status:** **Design Proposal (Not Yet Implemented).** No destructive migration or account deletion worker executed.
- **Purpose:** Replace ad-hoc sequential queries in `dana/apps/api/src/modules/me.ts:365-455` with a durable, idempotent, auditable, and backup-safe deletion lifecycle.

---

## 1. Deletion State Machine

```text
REQUESTED
   │  (validate last-owner lock, active wallet balance, open disputes)
   ▼
GRACE_PERIOD (proposed 30d; sessions & OTPs revoked immediately; user login blocked)
   ├──[user cancels within grace]──► CANCELLED (restores active status if not yet purged)
   │
   ▼  (grace expired, worker acquires row lock)
PRE_CHECKS_PASSED
   │
   ▼
ASYNC_JOBS_FENCED  (cancel/skip pending oral, podcast, digest, outbox jobs for user_id)
   │
   ▼
STORAGE_PURGING    (delete Object Storage keys for materials, oral_exams, podcasts; verify 404/deleted)
   │  (on failure -> RETRY_WAIT with exponential backoff -> DEAD_LETTER after N retries)
   ▼
DB_PURGING         (single tx: hard-delete DELETE tables, scrub ANONYMIZE tables, keep RETAIN rows)
   │
   ▼
RESIDUAL_SCAN      (automated scan across all 64 tables, JSON/text payloads, UUID arrays, Storage)
   │  (if residual > 0 -> RETRY_WAIT / ALERT)
   ▼
COMPLETED          (write immutable deletion_receipt + append to externalized deletion_ledger)
```

---

## 2. Core Guarantees

| Guarantee | Mechanism |
|---|---|
| **Last-Owner Safety (`B09-OWNER-RACE-01`)** | Acquire `pg_advisory_xact_lock(72006001)` + `SELECT ... FOR UPDATE` inside the same transaction for both `DELETE /v1/me` and `/v1/admin/team/:userId/revoke`. |
| **Idempotency** | Every deletion job is keyed by `deletion_request_id` + `manifest_version`. Repeating `STORAGE_PURGING` treats `NoSuchKey`/`404` as success. Repeating `DB_PURGING` deletes 0 rows cleanly without error. |
| **Retries & Backoff** | Transient Storage/DB errors move the request to `RETRY_WAIT` (exponential backoff, e.g., 1m → 5m → 30m → 2h → 6h). After max attempts, transition to `DEAD_LETTER` and alert ops without losing progress or marking `COMPLETED`. |
| **Partial Failure Recovery** | Each phase persists a checkpoint (`phase_status` JSON per table/storage bucket). Resuming never re-nulls a Storage key before confirmed delete (`B08-01` rule). |
| **Auditability (`B09-AUDIT-NULL-01`)** | Instead of immediately nulling `audit_logs.actor_id`, retain a non-reversible pseudonym (`actor_hash = sha256(salt + user_id)`) or dedicated `subject_ref` linked to `deletion_request_id`, so deletion proof remains intact without retaining raw PII. |
| **Consent Preservation (`B09-CONSENT-DELETE-01`)** | Pending ADR approval, move `user_consents` out of the hard-delete block into `RETAIN` (detached to tombstone/pseudonym) so prior user/parental consent can be legally demonstrated. |

---

## 3. Nested Payloads, UUID Arrays, Object Storage & Queued Jobs

1. **Nested JSON / text payloads:**
   - `outbox.payload`: scan and purge pending/queued rows referencing `user_id`, `phone`, or `email`; redact PII from historical sent payloads past retention.
   - `audit_logs.meta`: allowlist non-PII keys at write time; scrub legacy phone/email/name keys during purge (or keep pseudonymized per ADR).
   - `support_requests.message` / `admin_note`: redact structured PII fields and flag free-text tickets with `pii_scrubbed_at` once closed.
   - `quiz_attempts`, `mock_attempts`, `official_exam_attempts`, `whiteboards`: full row deletion removes embedded JSON answers/drawings.
2. **UUID arrays & cross-user references:**
   - Check `parent_links` (`parent_user_id`, `child_user_id`), `family_link_codes` (`child_user_id`, `consumed_by`), `teacher_classes` (`teacher_user_id`), `class_members` (`student_user_id`), `content_reports` (`reporter_id`, `handled_by`), and `admin_approvals` (`requested_by`, `decided_by`).
   - Run a post-purge residual query checking `user_id` across **all** FK columns and JSONB text casts (`payload::text LIKE '%' || $user_id || '%'`).
3. **Object Storage:**
   - Enumerate keys from **all** media-bearing tables: `materials.s3_key`, `oral_exams.audio_key`, `podcasts.audio_key`, and any generated invoice PDFs (retained only if legally required).
   - Delete object first, confirm success/404, then clear DB row/key (`B08-01` guarantee).
4. **Queued / async jobs:**
   - Maintain `B10-01` guard (`deleted_at IS NULL`) inside `processOralGradeJob`, `processPodcastJob`, weekly digest, and notification workers so in-flight jobs abort with zero side effects even if dequeued after `GRACE_PERIOD` starts.

---

## 4. `deletion_ledger` & Backup-Restore Reconciliation

Because PostgreSQL backups are immutable snapshots, restoring a backup taken before a deletion would otherwise **resurrect deleted users**.

### Proposed Schema (Additive, Future Migration Only — Not Applied)
- `deletion_requests`: tracks state machine (`id`, `user_id`, `state`, `manifest_version`, `requested_at`, `grace_ends_at`, `completed_at`, `attempt_count`, `last_error`, `checkpoint_json`).
- `deletion_ledger`: append-only table stored **independently** of user-data restore (or replicated to a separate minimal WORM bucket/store):
  - `id`, `subject_hash` (`sha256(pepper + user_id)`), `user_id`, `manifest_version`, `completed_at`, `storage_verified_at`, `retention_summary_json`.

### Mandatory DR Restore Runbook
1. Restore PostgreSQL snapshot into isolated recovery environment.
2. **Before reopening public traffic**, execute `reapply-deletion-ledger` job against the restored DB for every ledger entry with `completed_at >= snapshot_timestamp`.
3. Re-run the `RESIDUAL_SCAN` check on the restored database (must return `0` unexpected PII rows).
4. Record restore verification receipt (`dr_drill_id`, `reapplied_count`, `residual_count = 0`).

---

## 5. Acceptance Tests (To Add Only After ADR Approval)
- Dry-run mode reports exact candidate row counts across all 64 tables with 0 mutations.
- Concurrent `DELETE /v1/me` by last two `owner`s leaves exactly 1 active `owner`.
- Simulated Storage outage transitions job to `RETRY_WAIT` and preserves DB keys for retry.
- Full cycle leaves `0` rows in `DELETE` tables, `0` unverified Storage keys, pseudonymized `audit_logs`, and intact `RETAIN` financial rows.
- Restore drill re-applies `deletion_ledger` and blocks resurrection of a tombstoned account.
