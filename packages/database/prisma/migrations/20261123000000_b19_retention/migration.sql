-- =============================================================================
-- B19 · Retention (Ley 29733 + DS 016-2024-JUS; decisions of the user, 23-nov-2026).
-- Students are anonymized 2 years after their FIRST departure (withdrawn, or deleted without
-- being withdrawn); a reactivation cancels the count. Guardians follow their last child.
-- Payments keep the payer (student name + primary guardian name/document) for 5 years.
-- Nothing is hard-deleted: personal fields are replaced and the audit snapshots of the
-- anonymized people are redacted (the only change audit_logs allows).
-- =============================================================================

-- Enums (new values are not used in this script, so this is fine inside one transaction).
ALTER TYPE "AuditAction" ADD VALUE 'ANONYMIZE';
ALTER TYPE "EmailTemplate" ADD VALUE 'RETENTION_NOTICE';

-- Columns (schema.prisma).
ALTER TABLE "students"
  ADD COLUMN "left_at" TIMESTAMPTZ(3),
  ADD COLUMN "purge_notice_at" TIMESTAMPTZ(3),
  ADD COLUMN "anonymized_at" TIMESTAMPTZ(3);
ALTER TABLE "guardians" ADD COLUMN "anonymized_at" TIMESTAMPTZ(3);
ALTER TABLE "payments"
  ADD COLUMN "payer_snapshot" JSONB,
  ADD COLUMN "payer_cleared_at" TIMESTAMPTZ(3);

-- -----------------------------------------------------------------------------
-- Backfill: students that already left. Withdrawal date = the latest audit row that set
-- WITHDRAWN (create or update); without one, updated_at (later than the real date: the
-- conservative side). Deleted without withdrawal = deleted_at.
-- -----------------------------------------------------------------------------
UPDATE public.students s
   SET left_at = LEAST(
         s.deleted_at,
         CASE WHEN s.status = 'WITHDRAWN' THEN COALESCE(
           (SELECT max(a.created_at) FROM public.audit_logs a
             WHERE a.entity = 'student' AND a.entity_id = s.id::text
               AND a.after ->> 'status' = 'WITHDRAWN'),
           s.updated_at)
         END)
 WHERE s.deleted_at IS NOT NULL OR s.status = 'WITHDRAWN';

-- -----------------------------------------------------------------------------
-- CHECKs
-- -----------------------------------------------------------------------------
ALTER TABLE public.students
  ADD CONSTRAINT students_purge_notice_chk CHECK (purge_notice_at IS NULL OR left_at IS NOT NULL),
  ADD CONSTRAINT students_anonymized_chk CHECK (
    anonymized_at IS NULL
    OR (deleted_at IS NOT NULL AND left_at IS NOT NULL AND photo_path IS NULL
        AND notes IS NULL AND status = 'WITHDRAWN')
  );
ALTER TABLE public.guardians
  ADD CONSTRAINT guardians_anonymized_chk CHECK (
    anonymized_at IS NULL OR (deleted_at IS NOT NULL AND address IS NULL)
  );
ALTER TABLE public.payments
  ADD CONSTRAINT payments_payer_snapshot_chk CHECK (
    payer_snapshot IS NULL OR jsonb_typeof(payer_snapshot) = 'object'
  ),
  ADD CONSTRAINT payments_payer_cleared_chk CHECK (
    payer_cleared_at IS NULL OR (payer_snapshot IS NULL AND notes IS NULL)
  );

-- Candidates of the daily job (`POST /cron/purge`).
CREATE INDEX students_retention_idx ON public.students (left_at)
  WHERE left_at IS NOT NULL AND anonymized_at IS NULL;

-- -----------------------------------------------------------------------------
-- left_at is kept by the database for every path (API, imports, offline sync, SQL):
-- set on the first departure, cleared (with the notice) when the student is live and not
-- withdrawn. An anonymized student can never be restored or "un-anonymized".
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.students_track_left_at()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.anonymized_at IS NOT NULL THEN
    IF NEW.anonymized_at IS DISTINCT FROM OLD.anonymized_at OR NEW.deleted_at IS NULL THEN
      RAISE EXCEPTION 'student is anonymized' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.deleted_at IS NULL AND NEW.status <> 'WITHDRAWN' THEN
    NEW.left_at := NULL;
    NEW.purge_notice_at := NULL;
  ELSIF NEW.left_at IS NULL THEN
    NEW.left_at := COALESCE(
      LEAST(NEW.deleted_at, CASE WHEN NEW.status = 'WITHDRAWN' THEN now() END),
      now());
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER students_track_left_at
  BEFORE INSERT OR UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.students_track_left_at();

CREATE OR REPLACE FUNCTION public.guardians_anonymized_frozen()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF OLD.anonymized_at IS NOT NULL
     AND (NEW.anonymized_at IS DISTINCT FROM OLD.anonymized_at OR NEW.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'guardian is anonymized' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guardians_anonymized_frozen
  BEFORE UPDATE ON public.guardians
  FOR EACH ROW EXECUTE FUNCTION public.guardians_anonymized_frozen();

-- -----------------------------------------------------------------------------
-- audit_logs stays append-only. Single exception: inside a transaction that ran
-- `SELECT set_config('alq.audit_redaction', 'on', true)`, a snapshot (before / after) may be
-- (a) replaced whole by the retention marker, or (b) keep the same keys with some values
-- replaced by the string "Anonimizado" (free text of an anonymized student). Every other
-- column must stay identical; DELETE is always blocked.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_snapshot_redacted(old_value jsonb, new_value jsonb)
  RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  SET search_path = ''
AS $$
  SELECT CASE
    WHEN new_value IS NOT DISTINCT FROM old_value THEN true
    WHEN old_value IS NULL OR new_value IS NULL THEN false
    WHEN new_value = '{"redacted": "retention"}'::jsonb THEN true
    WHEN jsonb_typeof(old_value) <> 'object' OR jsonb_typeof(new_value) <> 'object' THEN false
    ELSE NOT EXISTS (
      SELECT 1
        FROM jsonb_each(new_value) n
        FULL JOIN jsonb_each(old_value) o ON n.key = o.key
       WHERE n.key IS NULL OR o.key IS NULL
          OR (n.value <> o.value AND n.value <> '"Anonimizado"'::jsonb))
  END;
$$;

CREATE OR REPLACE FUNCTION public.audit_logs_block_changes()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('alq.audit_redaction', true) = 'on'
     AND public.audit_snapshot_redacted(OLD.before, NEW.before)
     AND public.audit_snapshot_redacted(OLD.after, NEW.after)
     AND (NEW.id, NEW.actor_id, NEW.actor_role, NEW.site_id, NEW.action, NEW.entity,
          NEW.entity_id, NEW.ip, NEW.user_agent, NEW.created_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.actor_id, OLD.actor_role, OLD.site_id, OLD.action, OLD.entity,
          OLD.entity_id, OLD.ip, OLD.user_agent, OLD.created_at)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_logs is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;
