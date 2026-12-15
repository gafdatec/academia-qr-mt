-- =============================================================================
-- B41 · services per academy (ADR-0001 §6): scheduled jobs of a pool, email switch and legacy QR
-- key of an academy, photo keys under `academies/<id>/`, and a controlled way to delete one
-- academy. Part 1 mirrors schema.prisma; part 2 is raw SQL Prisma ignores when diffing.
-- Nothing changes for a dedicated deployment: its photos keep their keys and its QR their format.
-- =============================================================================

-- AlterTable
ALTER TABLE "academies" ADD COLUMN     "emails_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "qr_legacy_public_key" VARCHAR(43);

-- CreateTable
CREATE TABLE "academy_jobs" (
    "academy_id" UUID NOT NULL DEFAULT alq_current_academy(),
    "job" VARCHAR(20) NOT NULL,
    "lease_until" TIMESTAMPTZ(3),
    "completed_on" DATE,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(60),
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "academy_jobs_pkey" PRIMARY KEY ("academy_id","job")
);

-- AddForeignKey
ALTER TABLE "academy_jobs" ADD CONSTRAINT "academy_jobs_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

ALTER TABLE public.academies
  ADD CONSTRAINT academies_qr_legacy_key_chk CHECK (
    qr_legacy_public_key IS NULL OR qr_legacy_public_key ~ '^[A-Za-z0-9_-]{43}$');

ALTER TABLE public.academy_jobs
  ADD CONSTRAINT academy_jobs_job_chk CHECK (job IN ('billing', 'reminders', 'maintenance', 'purge')),
  ADD CONSTRAINT academy_jobs_failures_chk CHECK (failures >= 0);

ALTER TABLE public.academy_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY alq_tenant ON public.academy_jobs AS PERMISSIVE FOR ALL TO alq_app
  USING (academy_id = (SELECT public.alq_current_academy()))
  WITH CHECK (academy_id = (SELECT public.alq_current_academy()));
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.academy_jobs
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard();

-- -----------------------------------------------------------------------------
-- Photo keys. New uploads: academies/<academy_id>/students/<id>/<uuid>.<ext>, bound to the row
-- (a photo of another academy or student can never be referenced). The B6 form stays valid for
-- photos uploaded before B41; the import of an academy rewrites it.
-- -----------------------------------------------------------------------------
ALTER TABLE public.students DROP CONSTRAINT students_photo_path_chk;
ALTER TABLE public.students
  ADD CONSTRAINT students_photo_path_chk CHECK (
    photo_path IS NULL
    OR photo_path ~ '^students/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
    OR photo_path ~ ('^academies/' || academy_id::text || '/students/' || id::text
                     || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
  );

-- -----------------------------------------------------------------------------
-- Which academies have work to do. The API role only sees the academy of its connection, so the
-- pool's scheduler asks these SECURITY DEFINER functions: they return the public identity of an
-- academy (id, subdomain, name), never its data. The work itself then runs per academy under RLS
-- (no BYPASSRLS credential in the API).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_academies_for_job(p_job text, p_today date)
  RETURNS TABLE (id uuid, slug text, name text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT a.id, a.slug::text, a.name::text
    FROM public.academies a
    LEFT JOIN public.academy_jobs j ON j.academy_id = a.id AND j.job = p_job
   WHERE a.status <> 'DELETING'
     AND j.completed_on IS DISTINCT FROM p_today
     AND (j.lease_until IS NULL OR j.lease_until <= now())
   ORDER BY coalesce(j.failures, 0), a.id
$$;

CREATE OR REPLACE FUNCTION public.alq_academies_with_due_email(p_limit integer)
  RETURNS TABLE (id uuid, slug text, name text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT a.id, a.slug::text, a.name::text
    FROM (
      SELECT e.academy_id, min(e.next_attempt_at) AS due
        FROM public.email_outbox e
       WHERE e.status IN ('PENDING', 'PROCESSING') AND e.next_attempt_at <= now()
       GROUP BY e.academy_id
    ) q
    JOIN public.academies a ON a.id = q.academy_id AND a.status <> 'DELETING'
   ORDER BY q.due, a.id
   LIMIT greatest(p_limit, 0)
$$;

REVOKE ALL ON FUNCTION public.alq_academies_for_job(text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.alq_academies_with_due_email(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.alq_academies_for_job(text, date) TO alq_app;
GRANT EXECUTE ON FUNCTION public.alq_academies_with_due_email(integer) TO alq_app;

-- -----------------------------------------------------------------------------
-- Deleting one academy. audit_logs, legal_acceptances and charge_reminders are append-only; their
-- rows may only go with the whole academy, when ALL of this is true:
--   · the transaction named the academy: set_config('alq.academy_purge', '<id>', true);
--   · the academy is marked DELETING (alq_app has no write grant on academies);
--   · the caller is not alq_app (the API never deletes an academy).
-- SECURITY INVOKER on purpose: current_user must be the caller.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_academy_purge_allowed(p_academy uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = ''
AS $$
  SELECT current_user <> 'alq_app'
     AND coalesce(current_setting('alq.academy_purge', true), '') = p_academy::text
     AND EXISTS (SELECT 1 FROM public.academies a WHERE a.id = p_academy AND a.status = 'DELETING')
$$;

CREATE OR REPLACE FUNCTION public.audit_logs_block_changes()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.alq_academy_purge_allowed(OLD.academy_id) THEN
    RETURN OLD;
  END IF;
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

CREATE OR REPLACE FUNCTION public.legal_acceptances_block_changes()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.alq_academy_purge_allowed(OLD.academy_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'legal_acceptances is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE OR REPLACE FUNCTION public.charge_reminders_immutable()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.alq_academy_purge_allowed(OLD.academy_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'charge_reminders is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;

-- No access for Supabase API roles (same as every earlier migration).
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.academy_jobs FROM %I', r);
    END IF;
  END LOOP;
END $$;

COMMENT ON TABLE public.academy_jobs IS
  'B41: last run of each scheduled job per academy of a pool (lease, day completed, failures).';
