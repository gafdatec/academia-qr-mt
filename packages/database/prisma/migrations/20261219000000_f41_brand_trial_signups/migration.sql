-- =============================================================================
-- F40 + F41 · brand of an academy of a pool, and trials opened from the site (ADR-0001 §6).
-- Part 1 mirrors schema.prisma; part 2 is raw SQL Prisma ignores when diffing.
-- A dedicated deployment does not change: its brand is in the build and it never opens trials.
-- =============================================================================

-- AlterTable
ALTER TABLE "academies" ADD COLUMN     "initials" VARCHAR(3),
ADD COLUMN     "province" VARCHAR(80),
ADD COLUMN     "short_name" VARCHAR(40),
ADD COLUMN     "subtitle" VARCHAR(60);

-- CreateTable
CREATE TABLE "trial_signups" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(40) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "email_hash" CHAR(64) NOT NULL,
    "data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "trial_signups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trial_signups_slug_key" ON "trial_signups"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "trial_signups_token_hash_key" ON "trial_signups"("token_hash");

-- CreateIndex
CREATE INDEX "trial_signups_expires_at_idx" ON "trial_signups"("expires_at");

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

ALTER TABLE public.academies
  ADD CONSTRAINT academies_brand_text_chk CHECK (
    (short_name IS NULL OR char_length(btrim(short_name)) >= 2)
    AND (initials IS NULL OR char_length(btrim(initials)) >= 1)
    AND (province IS NULL OR char_length(btrim(province)) >= 2)),
  -- The logo is served to anybody: only a file of this academy, in its own folder.
  ADD CONSTRAINT academies_logo_path_chk CHECK (
    logo_path IS NULL
    OR logo_path ~ ('^academies/' || id::text || '/brand/[0-9a-z-]{1,60}\.(jpg|png|webp)$'));

ALTER TABLE public.trial_signups
  ADD CONSTRAINT trial_signups_hashes_chk CHECK (
    token_hash ~ '^[0-9a-f]{64}$' AND email_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT trial_signups_data_chk CHECK (
    (used_at IS NULL) = (data IS NOT NULL)
    AND (data IS NULL OR jsonb_typeof(data) = 'object'));

-- No policy on purpose: alq_app reaches these rows only through the functions below.
ALTER TABLE public.trial_signups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_signups FROM alq_app;

-- -----------------------------------------------------------------------------
-- May this subdomain be given? Same rules as the CHECKs of academies. A pending signup of
-- another person keeps its subdomain until it expires.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_slug_free(p_slug text)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT p_slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'
     AND p_slug !~ '--'
     AND p_slug NOT IN (
       'www', 'demo', 'notificaciones', 'api', 'app', 'admin', 'mail', 'panel', 'registro',
       'soporte', 'ayuda', 'status', 'static', 'cdn', 'smtp', 'ftp', 'blog', 'docs')
     AND NOT EXISTS (SELECT 1 FROM public.academies a WHERE a.slug = p_slug)
     AND NOT EXISTS (SELECT 1 FROM public.trial_signups t WHERE t.slug = p_slug)
$$;

-- -----------------------------------------------------------------------------
-- Step 1: keep a signup until its email is confirmed. `p_exact` = the person typed the
-- subdomain (taken → SLUG_TAKEN); otherwise it came from the name and gets a number.
-- Results: OK (slug kept, new link) · CREATED (this signup already has its academy) ·
-- SLUG_TAKEN · TRIAL_USED (the document already has an academy) · DAILY_LIMIT.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.alq_trial_signup_open(
    p_id uuid, p_slug text, p_exact boolean, p_token_hash text, p_email_hash text,
    p_document text, p_data jsonb, p_ttl_hours integer, p_daily_limit integer)
  RETURNS TABLE (result text, slug text)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  existing public.trial_signups%ROWTYPE;
  chosen text := p_slug;
  n integer := 1;
BEGIN
  -- One at a time: the subdomain and the daily limit are checked and taken together.
  PERFORM pg_advisory_xact_lock(hashtextextended('alq_trial_signups', 0));
  DELETE FROM public.trial_signups t WHERE t.expires_at <= now();

  SELECT * INTO existing FROM public.trial_signups t WHERE t.id = p_id;
  IF FOUND AND existing.used_at IS NOT NULL THEN
    RETURN QUERY SELECT 'CREATED'::text, existing.slug::text;
    RETURN;
  END IF;
  -- The same person again (retry or corrected data): only the newest link works.
  DELETE FROM public.trial_signups t
   WHERE t.used_at IS NULL AND (t.id = p_id OR t.email_hash = p_email_hash);

  IF EXISTS (SELECT 1 FROM public.academy_profile p WHERE p.document_number = p_document) THEN
    RETURN QUERY SELECT 'TRIAL_USED'::text, NULL::text;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.trial_signups t WHERE t.created_at > now() - interval '1 day')
     >= p_daily_limit THEN
    RETURN QUERY SELECT 'DAILY_LIMIT'::text, NULL::text;
    RETURN;
  END IF;

  WHILE NOT public.alq_slug_free(chosen) LOOP
    n := n + 1;
    IF p_exact OR n > 50 THEN
      RETURN QUERY SELECT 'SLUG_TAKEN'::text, NULL::text;
      RETURN;
    END IF;
    chosen := rtrim(left(p_slug, 36), '-') || '-' || n;
  END LOOP;

  INSERT INTO public.trial_signups (id, slug, token_hash, email_hash, data, expires_at)
  VALUES (p_id, chosen, p_token_hash, p_email_hash, p_data, now() + make_interval(hours => p_ttl_hours));
  RETURN QUERY SELECT 'OK'::text, chosen;
END $$;

-- -----------------------------------------------------------------------------
-- Step 2: the link was opened. Creates the academy in TRIAL with the id of the caller's scope
-- (its transaction then writes the administrator and the profile under RLS) and forgets the
-- personal data of the signup. Nothing of the academy can be chosen here but its brand: the
-- plan, the limit and any other status stay with the Panel.
-- Results: OK (with the signup) · CREATED (opened before) · INVALID (unknown or expired).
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
     province, reply_to, updated_at)
  VALUES
    (p_academy, s.slug, brand ->> 'academyName', 'TRIAL',
     now() + make_interval(days => least(greatest(p_trial_days, 1), 31)),
     lower(brand ->> 'primaryColor'), brand ->> 'shortName', brand ->> 'initials',
     nullif(brand ->> 'subtitle', ''), brand ->> 'province',
     s.data -> 'access' ->> 'replyToEmail', now());
  UPDATE public.trial_signups t SET used_at = now(), data = NULL WHERE t.id = s.id;
  RETURN QUERY SELECT 'OK'::text, s.slug::text, s.data;
END $$;

-- Signups nobody confirmed (personal data): gone with the daily maintenance of the pool.
CREATE OR REPLACE FUNCTION public.alq_trial_signups_purge()
  RETURNS integer
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = ''
AS $$
  WITH gone AS (DELETE FROM public.trial_signups t WHERE t.expires_at <= now() RETURNING 1)
  SELECT count(*)::integer FROM gone
$$;

REVOKE ALL ON FUNCTION public.alq_slug_free(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.alq_trial_signup_open(uuid, text, boolean, text, text, text, jsonb, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.alq_trial_signup_take(text, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.alq_trial_signups_purge() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.alq_trial_signup_open(uuid, text, boolean, text, text, text, jsonb, integer, integer) TO alq_app;
GRANT EXECUTE ON FUNCTION public.alq_trial_signup_take(text, uuid, integer) TO alq_app;
GRANT EXECUTE ON FUNCTION public.alq_trial_signups_purge() TO alq_app;

-- No access for Supabase API roles (same as every earlier migration).
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.trial_signups FROM %I', r);
    END IF;
  END LOOP;
END $$;

COMMENT ON TABLE public.trial_signups IS
  'F41: trials asked for on the site until the email is confirmed (24 h). Only through alq_trial_signup_*.';
