# B19 — Retention: students who left are anonymized after 2 years (`apps/api`, `packages/*`)

**Status: implemented, pending verify-b19 + security audit B19-A.** Decision 42 (user, 23-nov-2026). Ley 29733 + DS 016-2024-JUS: the legal documents promise 2 years after leaving and the tax period for payments.

**Rules**
- **Anonymize, never delete** (rule 5). Clock = **first departure** `students.left_at`, kept by the DB trigger `students_track_left_at` on every path (API, imports, offline sync, SQL): set when the student is withdrawn, or deleted without being withdrawn; cleared (with `purge_notice_at`) when the student is live and not withdrawn. Backfill: latest audit row that set WITHDRAWN, else `updated_at`; deleted → `deleted_at`.
- **Notice:** students whose 2 years end within 30 days get `purge_notice_at`; every SYSTEM_ADMIN gets one in-app notice and one `RETENTION_NOTICE` email (count + date, never names). **Nobody is anonymized without a notice at least 30 days old**: the first run after deploying announces the backlog and anonymizes it 30 days later. Limits are whole Lima days (`retentionDates`, `cutoffs`).
- **Student** (`StudentAnonymizer`, one tx, `lockBilling` then row lock): payments paid in the last 5 years get `payer_snapshot` (student name + primary guardian name/document); older ones are cleared; payment notes and void reasons, attendance notes, discount/waive/leave/uniform reasons become `Anonimizado` (or NULL); portal account anonymized (login `anon-<id>`, no email, password `!`, INACTIVE, deleted; sessions, reset tokens and its notifications deleted); row → `Alumno Anonimizado`, type OTHER + `X<19 hex>`, birth date 1 Jan of the same year, no photo/notes, WITHDRAWN, `qr_version + 1`, deleted, `anonymized_at`. The photo object is deleted from the bucket BEFORE the tx (B16 order); a bucket failure skips that student until the next run.
- **Guardian** (`GuardianAnonymizer`): when no linked student is left un-anonymized (or no links and deleted 2 years ago). Names/document/contact replaced (`000000000`, `anonimizado@anonimizado.invalid`), address NULL, account anonymized; consent dates stay.
- **Payers:** 5 years after `paid_at` the snapshot goes (`payer_cleared_at`); amounts, dates, receipt and allocations stay forever.
- **Audit:** `audit_logs` stays append-only; the trigger accepts only, inside `set_config('alq.audit_redaction','on', true)`, a snapshot replaced by `{"redacted":"retention"}` or the same keys with values `"Anonimizado"`. Student/guardian/user rows are redacted whole; attendance/enrollment/charge/payment/leave/uniform rows of the student lose their free-text keys. New `ANONYMIZE` rows (system actor) carry counts only.
- Anonymized students/guardians can never be restored: API 409 `PERSON_ANONYMIZED`, DB trigger refuses too.

**Endpoint:** `POST /cron/purge` (`CRON_SECRET`, `?dryRun=1` = counts only) → `PurgeRunResultDto` (noticed, noticeMessages, students, guardians, payments, photoErrors, remaining). Batch 100 students per run. Railway `cron-purge` `10 9 * * *` (04:10 Lima).

**Gotchas**
1. Open debts do not stop the anonymization (the 2 years are what the documents promise).
2. Backups keep anonymized data up to 30 days (`BACKUP_RETENTION_DAYS`).
3. A new table or column with personal data or free text of a student MUST be added to `StudentAnonymizer` (and its audit key to `FREE_TEXT_KEYS`).
4. e2e (`b19-retention.e2e-spec.ts`) backdates only its own rows: never move the Clock in this suite (other files share the database).
