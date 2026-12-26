# B09-01 Reconciled Data Lifecycle Matrix (64 Real PostgreSQL Tables)

- **Version:** `1.0.0` (2026-12-24)
- **Source Snapshot:** `dana/` verified identical by SHA-256 (`c264b6499dfb682707a96990fc2995ff46ff379da33a2f04b2750795b242bc6c`) against `handoff/SHA256SUMS.txt`.
- **Exact Migration Range:** `0001_init.sql` → `0024_rbac_catalog.sql` (**24 migrations, 64 real PostgreSQL tables**).
- **Reconciles:** `dana/docs/B09_01_RETENTION_DECISION_PACKAGE_FA.md` against actual code in `dana/apps/api/src/modules/me.ts:286-455`.
- **Status:** **Statically Reviewed / Policy Pending.** No real account deletion, anonymization, or destructive migration performed.

---

## 1. Key Correction to Prior B09-01 Draft

The earlier draft stated that `DELETE /v1/me` only sets `users.deleted_at = now()`. Static review of `dana/apps/api/src/modules/me.ts:365-455` shows **actual current behavior is hybrid**:
1. Checks last active `owner` in `admin_members` (`me.ts:368-381`) — **no transaction or advisory lock (`B09-OWNER-RACE-01`)**.
2. Calls `deps.storage.delete(file.s3_key)` for `materials` only (`me.ts:383-389`) — **oral/podcast Object Storage keys are NOT deleted (`B09-ORPHAN-TABLES-01`)**.
3. Hard-deletes **18 tables** (`me.ts:391-417`): `materials`, `quiz_attempts`, `quizzes`, `chat_threads`, `notifications`, `parent_links`, `family_link_codes`, `teacher_classes`, `class_members`, `role_requests`, `user_badges`, `streaks`, `daily_challenges`, `study_time_daily`, `teacher_lessons`, `user_consents` (**`B09-CONSENT-DELETE-01`**), `sessions`, and `otp_codes` (by phone).
4. Nulls `ai_usage.user_id` (`me.ts:418`), logs `user.account.delete` to `audit_logs` (`me.ts:419-425`), then **immediately nulls `audit_logs.actor_id`** (`me.ts:426`, **`B09-AUDIT-NULL-01`**).
5. Sets `admin_members.revoked_at = now()` (`me.ts:427-432`) and nulls `content_reports.reporter_id` / `handled_by` (`me.ts:433-434`).
6. Soft-deletes/anonymizes `users` (`name='کاربر حذف‌شده'`, nulls `phone`, `email`, `password_hash`, `parent_email`, `parent_consent_at`, `birth_year`, sets `deleted_at=now()`, `me.ts:435-455`).
7. **Unpurged user tables (`B09-ORPHAN-TABLES-01`):** `flashcards`, `flashcard_reviews`, `oral_exams`, `podcasts`, `mock_attempts`, `official_exam_attempts`, `whiteboards`, `exam_preps`, `exam_topics`, `exam_materials`, `support_requests`, `parental_controls`, `ai_quota_reservations`.

---

## 2. Full 64-Table Lifecycle Matrix

Disposition key: **`DELETE`** (hard delete after grace period / immediately), **`ANONYMIZE`** (unlink PII / scrub), **`RETAIN`** (legal, financial, or immutable audit), **`RESTRICT`** (block delete while active dependency exists), **`REVIEW`** (requires explicit owner/legal decision).

| # | Table | Owner / Class | Writer / Reader / Processor | User Relationship | Current Export (`me.ts:286`) | Current Delete (`me.ts:365`) | Proposed Disposition | Retention & Justification | Legal / Financial Exception | Storage / Async Deps | Backup / Restore Behavior | Verification / Tests |
|---:|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `users` | User / **PII** | Auth, Me, Admin API | Root PK (`id`) | Exported (`toUser(..., includePrivate: true)`) | Soft-delete + PII scrub | **ANONYMIZE** | Tombstone kept for FK integrity; PII scrubbed after 30d grace | Keep row if linked to financial records | Auth sessions, worker jobs | Re-apply `deletion_ledger` on restore | `me.ts` unit + residual scan |
| 2 | `sessions` | User / Auth | Auth API | `user_id` FK | Not exported | Hard delete | **DELETE** | Immediate on logout/delete | None | Redis/token cache if any | Expires on rotation | Session invalidation test |
| 3 | `otp_codes` | User / Auth | Auth API | `target` (phone, no FK) | Not exported | Hard delete by `row.phone` | **DELETE** | 24h TTL / immediate on delete | None | SMS provider logs | Short rotation | Verify 0 rows for phone |
| 4 | `user_consents` | User / Legal | Auth, Me, Legal | `user_id` FK | Exported | **Hard delete (`B09-CONSENT-DELETE-01`)** | **RETAIN** (policy **REVIEW**) | 3y post-deletion proposed to prove consent/parental consent | Regulatory proof of consent | None | Keep in backup; ledger-safe | Fix pending ADR approval |
| 5 | `role_requests` | User / Workflow | Me, Admin | `user_id` FK | Not exported | Hard delete | **DELETE** / **REVIEW** | 30d post-decision or immediate on delete | None unless disputed | None | Rotation | Residual scan |
| 6 | `parent_links` | Family / **PII** | Family, Admin | `parent_user_id`, `child_user_id` | Exported | Hard delete | **DELETE** | Immediate on unlink/account delete | Parental consent proof stays in `user_consents` | Weekly digest job | Re-apply ledger | Residual scan |
| 7 | `family_link_codes` | Family / Auth | Family API | `child_user_id`, `consumed_by` | Not exported | Hard delete | **DELETE** | 24h TTL / immediate on delete | None | None | Rotation | Residual scan |
| 8 | `parental_controls` | Family / Safety | Family API | `child_user_id` / `parent_user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | Immediate on child/link delete | Minor-safety policy check | Enforcement guards | Re-apply ledger | Residual scan |
| 9 | `teacher_classes` | Teacher / EdTech | Teacher API | `teacher_user_id` | Not exported | Hard delete | **RESTRICT** / **ANONYMIZE** | Archive/transfer if active students exist | School/class record integrity | Student membership | Re-apply ledger | Policy ADR |
| 10 | `class_members` | Student / EdTech | Teacher API | `student_user_id` | Not exported | Hard delete | **DELETE** | Immediate / 30d grace | None | Class stats aggregate | Re-apply ledger | Residual scan |
| 11 | `teacher_lessons` | Teacher / EdTech | Teacher API | `teacher_user_id` | Not exported | Hard delete | **DELETE** / **REVIEW** | 30d grace | Shared class material decision | Linked materials | Re-apply ledger | Policy ADR |
| 12 | `subjects` | Platform / Catalog | Content Admin | None (global) | N/A | Preserved | **RETAIN** | Permanent catalog | N/A | None | Standard backup | N/A |
| 13 | `exam_preps` | User / EdTech | Study API | `user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace | None | Links to `exam_topics`, `exam_materials` | Rotation | Residual scan |
| 14 | `exam_topics` | User / EdTech | Study API | via `exam_preps` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 15 | `exam_materials` | User / EdTech | Study API | via `exam_preps`/`materials` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace | None | References `materials` | Rotation | Residual scan |
| 16 | `materials` | User / Content | Materials API, Worker | `user_id` | Exported | S3 delete + DB delete | **DELETE** | 30d grace (storage first, per `B08-01`) | None | **Object Storage (`s3_key`)**, embed jobs | Storage lifecycle + DB rotation | Storage verify + residual scan |
| 17 | `material_chunks` | User / AI RAG | Materials Worker | via `materials` (cascade) | Not exported | Cascades on `materials` delete | **DELETE** | Same as `materials` | None | Vector embeddings (`pgvector`) | Rotation | Verify 0 orphan chunks |
| 18 | `quizzes` | User / EdTech | Quiz API | `user_id` | Not exported | Hard delete | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 19 | `quiz_questions` | User / EdTech | Quiz API | via `quizzes` (cascade) | Not exported | Cascades on `quizzes` delete | **DELETE** | Same as `quizzes` | None | None | Rotation | Residual scan |
| 20 | `quiz_attempts` | User / EdTech | Quiz API | `user_id` | Exported | Hard delete | **DELETE** | 30d grace | None | Nested JSON answers | Rotation | Residual scan |
| 21 | `flashcards` | User / EdTech | Flashcard API (FSRS) | `user_id` | Exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 22 | `flashcard_reviews` | User / EdTech | Flashcard API | via `flashcards`/`user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 23 | `mock_exams` | Platform / Catalog | Content / Study API | None or creator | N/A | Preserved | **RETAIN** | Permanent catalog | N/A | None | Standard backup | N/A |
| 24 | `mock_attempts` | User / EdTech | Mock API | `user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace | None | Nested JSON answers | Rotation | Residual scan |
| 25 | `official_exams` | Platform / Catalog | Content Admin | None (global) | N/A | Preserved | **RETAIN** | Permanent catalog | N/A | None | Standard backup | N/A |
| 26 | `official_exam_versions` | Platform / Catalog | Content Admin | None (global) | N/A | Preserved | **RETAIN** | Permanent catalog | N/A | None | Standard backup | N/A |
| 27 | `official_exam_questions` | Platform / Catalog | Content Admin | None (global) | N/A | Preserved | **RETAIN** | Permanent catalog | N/A | None | Standard backup | N/A |
| 28 | `official_exam_attempts` | User / EdTech | Official Exam API | `user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace (school retention **REVIEW**) | Check official exam rules | Nested JSON answers | Rotation | Residual scan |
| 29 | `oral_exams` | User / Media | Oral API, Worker (`B10-01`) | `user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace / `sweepExpiredMedia` | Minor voice data | **Object Storage (`audio_key`)**, queued grade job | Storage delete verified before null | `B08-01` + `B10-01` tests |
| 30 | `podcasts` | User / Media | Podcast API, Worker (`B10-01`) | `user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace / `sweepExpiredMedia` | None | **Object Storage (`audio_key`)**, queued TTS job | Storage delete verified before null | `B08-01` + `B10-01` tests |
| 31 | `whiteboards` | User / EdTech | Whiteboard API | `user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | 30d grace | None | Nested JSON canvas payload | Rotation | Residual scan |
| 32 | `daily_challenges` | User / Gamification | Challenge API | `user_id` | Exported | Hard delete | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 33 | `badges` | Platform / Catalog | Seed / Admin | None (global) | Referenced in export | Preserved | **RETAIN** | Permanent catalog | N/A | None | Standard backup | N/A |
| 34 | `user_badges` | User / Gamification | Gamification | `user_id` | Exported | Hard delete | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 35 | `streaks` | User / Gamification | Gamification | `user_id` | Not exported | Hard delete | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 36 | `study_time_daily` | User / Analytics | Study API | `user_id` | Exported | Hard delete | **ANONYMIZE** / **DELETE** | 30d grace or aggregate anonymization | None | None | Rotation | Residual scan |
| 37 | `chat_threads` | User / AI | Chat API | `user_id` | Exported (`deleted_at IS NULL`) | Hard delete | **DELETE** | 30d grace | None | None | Rotation | Residual scan |
| 38 | `chat_messages` | User / AI | Chat API | via `chat_threads` (cascade) | Not exported in `me.ts:290` | Cascades on `chat_threads` delete | **DELETE** | Same as `chat_threads` | None | Nested JSON/text payloads | Rotation | Residual scan |
| 39 | `ai_usage` | Platform / Billing | AI Gateway | `user_id` (nullable) | Not exported | `UPDATE user_id = NULL` | **ANONYMIZE** | 12–24m anonymous cost/token stats | Cost & abuse accounting | None | Anonymized in backup after purge | Verify `user_id IS NULL` |
| 40 | `ai_quota_reservations` | User / AI | AI Gateway | `user_id` | Not exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **DELETE** | Delete after settlement / immediate | None | Active AI requests | Rotation | Residual scan |
| 41 | `plans` | Platform / Billing | Admin Plans | None (global) | Referenced via `orders` | Preserved | **RETAIN** | Permanent catalog | Financial history | None | Standard backup | N/A |
| 42 | `coupons` | Platform / Billing | Admin Coupons | None (global) | N/A | Preserved | **RETAIN** | Permanent / campaign life | Discount audit | None | Standard backup | N/A |
| 43 | `orders` | Finance / **Legal** | Billing API | `user_id` | Exported | Preserved (FK to tombstoned `users`) | **RETAIN** | **5–10y (REVIEW w/ tax counsel)** | Tax / accounting mandate | Payment gateway | Encrypted backup | Confirm `retained_legal` |
| 44 | `payments` | Finance / **Legal** | Billing API, Verify | via `orders`/`user_id` | Not exported | Preserved | **RETAIN** | **5–10y (REVIEW w/ tax counsel)** | Tax / gateway reconciliation | Zarinpal/gateway refs | Encrypted backup | `B17D-REFUND-01` PG test |
| 45 | `subscriptions` | Finance / **Legal** | Billing API | `user_id` | Plan code exported | Preserved (cancel active?) | **RETAIN** / **REVIEW** | Cancel active, retain historical **5–10y** | Billing history | Renewal jobs | Encrypted backup | ADR decision |
| 46 | `wallets` | Finance / **Legal** | Wallet API | `user_id` | Balance exported | Preserved | **RESTRICT** / **RETAIN** | Block or settle non-zero balance before delete | Financial custody | None | Encrypted backup | ADR decision |
| 47 | `wallet_transactions` | Finance / **Legal** | Wallet API | via `wallets`/`user_id` | Not exported | Preserved | **RETAIN** | **5–10y (REVIEW w/ tax counsel)** | Immutable financial ledger | None | Encrypted backup | Never hard-delete |
| 48 | `invoices` | Finance / **Legal** | Billing API | via `orders`/`user_id` | Not exported | Preserved | **RETAIN** | **5–10y (REVIEW w/ tax counsel)** | Tax invoice mandate | PDF Storage if generated | Encrypted backup | `B09-03` PG test |
| 49 | `refunds` | Finance / **Legal** | Admin Refunds | via `payments`/`orders` | Not exported | Preserved | **RETAIN** | **5–10y (REVIEW w/ tax counsel)** | Refund & chargeback audit | Gateway refund refs | Encrypted backup | `B17D-REFUND-02` PG test |
| 50 | `support_requests` | Support / **PII** | Support API, Admin | `user_id` | Exported | **NOT DELETED (`B09-ORPHAN-TABLES-01`)** | **ANONYMIZE** | 12m post-close (hold open disputes) | Open financial/legal ticket | Free-text PII in `message` | Rotation | Residual scan |
| 51 | `notifications` | User / Comms | Notifications API | `user_id` | Not exported | Hard delete | **DELETE** | 30–90d / immediate on delete | None | Push/SMS queue | Rotation | Residual scan |
| 52 | `notification_campaigns` | Platform / Comms | Admin Notifications | `created_by` | N/A | Preserved | **RETAIN** / **ANONYMIZE** | Scrub admin PII ref only | Operational record | Broadcast queue | Standard backup | Static |
| 53 | `content_reports` | Safety / Moderation | Content API | `reporter_id`, `handled_by` | Not exported | Nulls `reporter_id` & `handled_by` | **ANONYMIZE** | Keep anonymized safety report | Abuse/safety audit | Free-text notes | Rotation | Verify nulled refs |
| 54 | `outbox` | Platform / Async | Worker / API | Payload JSON (no FK!) | Not exported | **Not scanned (`payload` JSON!)** | **DELETE** / **ANONYMIZE** | 7–30d post-sent; purge pending for deleted user | None | Async email/SMS/push jobs | Rotation | JSON residual scan |
| 55 | `admin_members` | Admin / RBAC | Admin Team | `user_id` | Not exported | `SET revoked_at = now()` | **RETAIN** (revoked) | Permanent revoked record | Security & privilege audit | Last-owner lock (`B09-OWNER-RACE-01`) | Standard backup | `B06-01` PG test |
| 56 | `admin_approvals` | Admin / **Audit** | Admin Workflows | `requested_by`, `decided_by` | N/A | Preserved | **RETAIN** | **3–5y append-only** | 4-eyes approval audit | None | WORM/read-only backup | Static |
| 57 | `admin_permission_catalog` | Admin / RBAC | Migration `0024` | None (global) | N/A | Preserved | **RETAIN** | Permanent catalog | RBAC integrity | None | Standard backup | `rbac-phase1` + PG16 |
| 58 | `admin_role_permissions` | Admin / RBAC | Migration `0024`, Owner API | None (global) | N/A | Preserved | **RETAIN** | Permanent config | RBAC integrity | None | Standard backup | `rbac-phase1` + PG16 |
| 59 | `admin_member_permission_overrides` | Admin / RBAC | Owner API | `user_id`, `created_by` | N/A | Preserved | **RETAIN** / **RESTRICT** | Revoke/expire on member revoke; retain for audit | Privilege audit | None | Standard backup | `rbac-phase3` + PG16 |
| 60 | `audit_logs` | System / **Audit** | `writeAudit` | `actor_id` (nullable) | Not exported | **Nulls `actor_id` immediately (`B09-AUDIT-NULL-01`)** | **RETAIN** (pseudonymized) | **3–5y append-only** | Security & deletion proof | Nested `meta` JSON | WORM/read-only backup | Fix pending ADR |
| 61 | `app_settings` | Platform / Config | Admin Settings | `updated_by` | N/A | Preserved | **RETAIN** | Permanent config | None | None | Standard backup | Static |
| 62 | `feature_flags` | Platform / Config | Admin Flags | `updated_by` | N/A | Preserved | **RETAIN** | Permanent config | None | None | Standard backup | Static |
| 63 | `content_import_jobs` | Admin / Content | Admin Content | `created_by` | N/A | Preserved | **RETAIN** / **ANONYMIZE** | Operational import log | Audit trail | Import JSON payloads | Standard backup | Static |
| 64 | `content_exam_archive_requests` | Admin / Content | Admin Content | `requested_by`, `decided_by` | N/A | Preserved | **RETAIN** | Operational archive log | Audit trail | None | Standard backup | Static |

> **Inventory Reconciliation:** Exactly **64 real PostgreSQL tables** across `0001_init.sql`–`0024_rbac_catalog.sql`. Zero phantom tables included; zero migration tables omitted.
