-- =============================================================================
-- PB14 · provisioning of the academies of a pool by the Panel Acadexy (ADR-0001 §6, phase 7).
-- The API (alq_app) still has no write grant on `academies`: it calls these functions, and only
-- after checking the Ed25519 signature of the Panel (modules/provisioning). Each one does one
-- thing to one academy, so a mistake in the API cannot touch another row or another column.
-- =============================================================================

-- AlterTable
ALTER TABLE "academies" ADD COLUMN     "signup_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "academies_signup_id_key" ON "academies"("signup_id");

-- -----------------------------------------------------------------------------
-- F41 · same function, and the academy now remembers its signup.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_trial_signup_take(
    p_token_hash text, p_academy uuid, p_trial_days integer)
  RETURNS TABLE (result text, slug text, data jsonb)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  s public.trial_signups%ROWTYPE;
  brand jsonb;
BEGIN
  SELECT * INTO s FROM public.trial_signups t WHERE t.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR s.expires_at <= now() THEN
    RETURN QUERY SELECT 'INVALID'::text, NULL::text, NULL::jsonb;
    RETURN;
  END IF;
  IF s.used_at IS NOT NULL THEN
    RETURN QUERY SELECT 'CREATED'::text, s.slug::text, NULL::jsonb;
    RETURN;
  END IF;
  brand := s.data -> 'brand';
  INSERT INTO public.academies
    (id, slug, name, status, trial_ends_at, primary_color, short_name, initials, subtitle,
     province, reply_to, signup_id, updated_at)
  VALUES
    (p_academy, s.slug, brand ->> 'academyName', 'TRIAL',
     now() + make_interval(days => least(greatest(p_trial_days, 1), 31)),
     lower(brand ->> 'primaryColor'), brand ->> 'shortName', brand ->> 'initials',
     nullif(brand ->> 'subtitle', ''), brand ->> 'province',
     s.data -> 'access' ->> 'replyToEmail', s.id, now());
  UPDATE public.trial_signups t SET used_at = now(), data = NULL WHERE t.id = s.id;
  RETURN QUERY SELECT 'OK'::text, s.slug::text, s.data;
END $$;

-- -----------------------------------------------------------------------------
-- Read: one academy or all of them (identity, plan and number of students; nobody's data).
-- `students` counts like the plan limit does (countPlanStudents).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_provision_read(p_id uuid DEFAULT NULL)
  RETURNS SETOF jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', a.id, 'slug', a.slug, 'name', a.name, 'shortName', a.short_name,
    'initials', a.initials, 'subtitle', a.subtitle, 'primaryColor', a.primary_color,
    'province', a.province, 'replyTo', a.reply_to, 'hasLogo', a.logo_path IS NOT NULL,
    'status', a.status, 'plan', a.plan, 'studentLimit', a.student_limit,
    'paidUntil', a.paid_until, 'trialEndsAt', a.trial_ends_at, 'suspendedAt', a.suspended_at,
    'addons', jsonb_build_object(
      'whatsappApi', a.addons -> 'whatsappApi' IS NOT DISTINCT FROM 'true'::jsonb,
      'paymentGateway', a.addons -> 'paymentGateway' IS NOT DISTINCT FROM 'true'::jsonb),
    'emailsEnabled', a.emails_enabled, 'signupId', a.signup_id,
    'students', (SELECT count(*) FROM public.students s
                 WHERE s.academy_id = a.id AND s.deleted_at IS NULL AND s.status IN ('ACTIVE', 'SUSPENDED')),
    'createdAt', a.created_at)
  FROM public.academies a
  WHERE p_id IS NULL OR a.id = p_id
  ORDER BY a.slug
$$;

-- -----------------------------------------------------------------------------
-- Create. The id is chosen by the Panel and is the scope of the caller's transaction (it writes
-- the administrator and the profile under RLS). OK · EXISTS (same id or same signup; returns the
-- id it has) · SLUG_TAKEN. A pending trial of the same signup is replaced by this academy.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_provision_create(
    p_id uuid, p_slug text, p_signup uuid, p_brand jsonb, p_state jsonb, p_trial_days integer)
  RETURNS TABLE (result text, id uuid)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  found_id uuid;
BEGIN
  -- Same lock as the trials of the site: a subdomain is checked and taken together.
  PERFORM pg_advisory_xact_lock(hashtextextended('alq_trial_signups', 0));
  SELECT a.id INTO found_id FROM public.academies a
   WHERE a.id = p_id OR a.signup_id = p_signup ORDER BY (a.id = p_id) DESC LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT 'EXISTS'::text, found_id;
    RETURN;
  END IF;
  DELETE FROM public.trial_signups t
   WHERE t.expires_at <= now() OR (t.id = p_signup AND t.used_at IS NULL);
  IF NOT public.alq_slug_free(p_slug) THEN
    RETURN QUERY SELECT 'SLUG_TAKEN'::text, NULL::uuid;
    RETURN;
  END IF;
  INSERT INTO public.academies (id, slug, name, status, trial_ends_at, signup_id, updated_at)
  VALUES (p_id, p_slug, p_brand ->> 'name', 'TRIAL',
          now() + make_interval(days => least(greatest(p_trial_days, 1), 31)), p_signup, now());
  PERFORM public.alq_provision_brand(p_id, p_brand);
  PERFORM public.alq_provision_state(p_id, p_state);
  RETURN QUERY SELECT 'OK'::text, p_id;
END $$;

-- Writes answer OK · NOT_FOUND · DELETING (an academy on its way out takes no more orders).
CREATE OR REPLACE FUNCTION public.alq_provision_brand(p_id uuid, p_brand jsonb)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  UPDATE public.academies a
     SET name = p_brand ->> 'name', short_name = p_brand ->> 'shortName',
         initials = p_brand ->> 'initials', subtitle = p_brand ->> 'subtitle',
         primary_color = lower(p_brand ->> 'primaryColor'), province = p_brand ->> 'province',
         reply_to = p_brand ->> 'replyTo', updated_at = now()
   WHERE a.id = p_id AND a.status <> 'DELETING';
  RETURN CASE WHEN FOUND THEN 'OK' ELSE public.alq_provision_missing(p_id) END;
END $$;

CREATE OR REPLACE FUNCTION public.alq_provision_state(p_id uuid, p_state jsonb)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  IF p_state ->> 'status' NOT IN ('TRIAL', 'ACTIVE', 'SUSPENDED') THEN
    RAISE EXCEPTION 'status not allowed' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.academies a
     SET status = (p_state ->> 'status')::public."AcademyStatus",
         plan = (p_state ->> 'plan')::public."SubscriptionPlan",
         student_limit = (p_state ->> 'studentLimit')::integer,
         paid_until = (p_state ->> 'paidUntil')::date,
         suspended_at = CASE WHEN p_state ->> 'status' = 'SUSPENDED'
                             THEN coalesce(a.suspended_at, now()) END,
         addons = p_state -> 'addons',
         emails_enabled = (p_state ->> 'emailsEnabled')::boolean,
         updated_at = now()
   WHERE a.id = p_id AND a.status <> 'DELETING';
  RETURN CASE WHEN FOUND THEN 'OK' ELSE public.alq_provision_missing(p_id) END;
END $$;

-- The CHECK academies_logo_path_chk only lets a file of this academy in.
CREATE OR REPLACE FUNCTION public.alq_provision_logo(p_id uuid, p_path text)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  UPDATE public.academies a SET logo_path = p_path, updated_at = now()
   WHERE a.id = p_id AND a.status <> 'DELETING';
  RETURN CASE WHEN FOUND THEN 'OK' ELSE public.alq_provision_missing(p_id) END;
END $$;

CREATE OR REPLACE FUNCTION public.alq_provision_missing(p_id uuid)
  RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.academies a WHERE a.id = p_id)
              THEN 'DELETING' ELSE 'NOT_FOUND' END
$$;

-- -----------------------------------------------------------------------------
-- Deletion in two steps (same rules as scripts/academy.mjs). Marked = its subdomain answers 404
-- and it has no jobs. Unmarked = SUSPENDED, until the Panel sends its state again.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_provision_mark(p_id uuid, p_deleting boolean)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  UPDATE public.academies a
     SET status = CASE WHEN p_deleting THEN 'DELETING' ELSE 'SUSPENDED' END::public."AcademyStatus",
         suspended_at = CASE WHEN p_deleting THEN NULL ELSE now() END, updated_at = now()
   WHERE a.id = p_id AND (a.status = 'DELETING') <> p_deleting;
  IF FOUND OR EXISTS (SELECT 1 FROM public.academies a WHERE a.id = p_id) THEN
    RETURN 'OK';
  END IF;
  RETURN 'NOT_FOUND';
END $$;

-- Locks the academy for the rest of the transaction: no row can be added to it meanwhile.
CREATE OR REPLACE FUNCTION public.alq_provision_lock(p_id uuid)
  RETURNS TABLE (slug text, status text)
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT a.slug::text, a.status::text FROM public.academies a WHERE a.id = p_id FOR UPDATE
$$;

-- Deletes every row of an academy marked DELETING, then the academy. `p_tables`: children before
-- parents; it must be exactly the set of academy tables (a new table can never be forgotten).
CREATE OR REPLACE FUNCTION public.alq_provision_purge(p_id uuid, p_tables text[])
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  t text;
  n bigint;
  total bigint := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.academies a WHERE a.id = p_id AND a.status = 'DELETING') THEN
    RAISE EXCEPTION 'the academy is not marked for deletion' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (SELECT array_agg(x ORDER BY x) FROM unnest(p_tables) x) IS DISTINCT FROM
     (SELECT array_agg(c.relname::text ORDER BY c.relname::text)
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_attribute a
          ON a.attrelid = c.oid AND a.attname = 'academy_id' AND NOT a.attisdropped
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r') THEN
    RAISE EXCEPTION 'not the academy tables' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM set_config('alq.academy_purge', p_id::text, true);
  FOREACH t IN ARRAY p_tables LOOP
    EXECUTE format('DELETE FROM public.%I WHERE academy_id = $1', t) USING p_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
  END LOOP;
  DELETE FROM public.academies a WHERE a.id = p_id;
  PERFORM set_config('alq.academy_purge', '', true);
  RETURN total;
END $$;

DO $$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'alq\_provision\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO alq_app', f);
  END LOOP;
END $$;
