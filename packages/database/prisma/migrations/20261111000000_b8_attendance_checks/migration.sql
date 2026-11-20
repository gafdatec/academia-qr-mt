-- =============================================================================
-- B8 · QR and attendance (raw SQL only: Prisma ignores these when diffing, schema.prisma is
-- unchanged). No new tables (RLS already enabled in B2).
-- =============================================================================

-- QR version as printed in the payload: 1..999999999 (ALQR1.<id>.<version>.<signature>).
ALTER TABLE public.students
  ADD CONSTRAINT students_qr_version_range_chk CHECK (qr_version BETWEEN 1 AND 999999999);

-- A manual record always carries its reason (the API requires it and audits it).
ALTER TABLE public.attendances
  ADD CONSTRAINT attendances_manual_notes_chk CHECK (method <> 'MANUAL' OR notes IS NOT NULL);

-- Corrections may change status and notes only: who, where, which group, which day, how it
-- was captured and its idempotency key never change (fix = new record + audit, not a rewrite).
CREATE OR REPLACE FUNCTION public.attendances_identity_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.site_id IS DISTINCT FROM OLD.site_id
     OR NEW.group_id IS DISTINCT FROM OLD.group_id
     OR NEW.session_date IS DISTINCT FROM OLD.session_date
     OR NEW.method IS DISTINCT FROM OLD.method
     OR NEW.client_ref IS DISTINCT FROM OLD.client_ref
     OR NEW.checked_in_at IS DISTINCT FROM OLD.checked_in_at THEN
    RAISE EXCEPTION 'attendances: identity columns are immutable'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER attendances_identity_immutable
  BEFORE UPDATE ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.attendances_identity_guard();
