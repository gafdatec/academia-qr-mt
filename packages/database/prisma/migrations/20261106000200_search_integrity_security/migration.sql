-- =============================================================================
-- B2 · Objects that schema.prisma cannot express (see docs/ARQUITECTURA.md §6).
-- Prisma Migrate leaves them untouched when diffing (verified in B2: diff DB -> schema is empty).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Smart search by full name (accent/typo tolerant) — used by GET /api/v1/search (B12)
--    (DNI/phone trigram indexes are declared in schema.prisma)
--    Query pattern: public.f_unaccent(lower(first_name || ' ' || last_name)) % public.f_unaccent(lower($1))
-- -----------------------------------------------------------------------------
CREATE INDEX students_full_name_trgm_idx ON public.students
  USING gin (public.f_unaccent(lower(first_name || ' ' || last_name)) extensions.gin_trgm_ops);
CREATE INDEX guardians_full_name_trgm_idx ON public.guardians
  USING gin (public.f_unaccent(lower(first_name || ' ' || last_name)) extensions.gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- 2. Partial unique index: one ACTIVE enrollment per student and group
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX enrollments_active_student_group_key
  ON public.enrollments (student_id, group_id) WHERE status = 'ACTIVE';

-- -----------------------------------------------------------------------------
-- 3. Integrity checks
-- -----------------------------------------------------------------------------
ALTER TABLE public.users
  ADD CONSTRAINT users_email_lowercase_chk CHECK (email IS NULL OR email = lower(email)),
  ADD CONSTRAINT users_failed_login_count_chk CHECK (failed_login_count >= 0);

ALTER TABLE public.sites
  ADD CONSTRAINT sites_minutes_chk CHECK (check_in_opens_minutes_before >= 0 AND late_tolerance_minutes >= 0),
  ADD CONSTRAINT sites_days_chk CHECK (payment_grace_days >= 0 AND due_soon_reminder_days >= 0),
  ADD CONSTRAINT sites_latitude_chk CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT sites_longitude_chk CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);

ALTER TABLE public.sequences
  ADD CONSTRAINT sequences_value_chk CHECK (value >= 0);

ALTER TABLE public.students
  ADD CONSTRAINT students_dni_format_chk CHECK (document_type <> 'DNI' OR document_number ~ '^[0-9]{8}$'),
  ADD CONSTRAINT students_birth_before_enrollment_chk CHECK (birth_date < enrollment_date),
  ADD CONSTRAINT students_qr_version_chk CHECK (qr_version >= 1);

ALTER TABLE public.guardians
  ADD CONSTRAINT guardians_dni_format_chk CHECK (document_type <> 'DNI' OR document_number ~ '^[0-9]{8}$'),
  ADD CONSTRAINT guardians_email_lowercase_chk CHECK (email = lower(email)),
  ADD CONSTRAINT guardians_phone_format_chk CHECK (phone ~ '^\+?[0-9]{6,15}$');

ALTER TABLE public.groups
  ADD CONSTRAINT groups_capacity_chk CHECK (capacity IS NULL OR capacity > 0),
  ADD CONSTRAINT groups_birth_years_chk CHECK (min_birth_year IS NULL OR max_birth_year IS NULL OR min_birth_year <= max_birth_year);

ALTER TABLE public.group_schedules
  ADD CONSTRAINT group_schedules_time_chk CHECK (end_time > start_time);

ALTER TABLE public.fee_plans
  ADD CONSTRAINT fee_plans_amount_chk CHECK (amount >= 0),
  ADD CONSTRAINT fee_plans_due_day_chk CHECK (due_day IS NULL OR due_day BETWEEN 1 AND 28),
  ADD CONSTRAINT fee_plans_cycle_days_chk CHECK (cycle_days IS NULL OR cycle_days > 0),
  ADD CONSTRAINT fee_plans_sessions_chk CHECK (sessions_per_cycle IS NULL OR sessions_per_cycle > 0);

ALTER TABLE public.enrollments
  ADD CONSTRAINT enrollments_discount_chk CHECK (discount_amount >= 0),
  ADD CONSTRAINT enrollments_dates_chk CHECK (end_date IS NULL OR end_date >= start_date);

ALTER TABLE public.charges
  ADD CONSTRAINT charges_amounts_chk CHECK (amount >= 0 AND discount >= 0 AND discount <= amount AND amount_paid >= 0),
  ADD CONSTRAINT charges_sessions_chk CHECK (sessions_used >= 0 AND (sessions_included IS NULL OR sessions_included > 0)),
  ADD CONSTRAINT charges_period_chk CHECK (period_start IS NULL OR period_end IS NULL OR period_end >= period_start);

ALTER TABLE public.payments
  ADD CONSTRAINT payments_amount_chk CHECK (amount > 0),
  ADD CONSTRAINT payments_void_chk CHECK ((status = 'VOIDED') = (voided_at IS NOT NULL));

ALTER TABLE public.payment_allocations
  ADD CONSTRAINT payment_allocations_amount_chk CHECK (amount > 0);

ALTER TABLE public.email_outbox
  ADD CONSTRAINT email_outbox_attempts_chk CHECK (attempts >= 0 AND attempts <= max_attempts);

-- -----------------------------------------------------------------------------
-- 4. Audit log is append-only (no UPDATE / DELETE, not even from the app)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_logs_block_changes()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.audit_logs_block_changes();

-- -----------------------------------------------------------------------------
-- 5. Supabase hardening: tables are reachable ONLY through our API.
--    RLS on with no policies = Supabase Data API (anon/authenticated) sees nothing.
--    Our backend connects as the table owner, which bypasses RLS.
--    Every future migration that creates a table MUST enable RLS
--    (enforced by the test packages/database/test/security.int.spec.ts).
-- -----------------------------------------------------------------------------
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon';
    EXECUTE 'REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated';
    EXECUTE 'REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated';
  END IF;
END
$$;
