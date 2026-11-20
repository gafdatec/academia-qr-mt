-- =============================================================================
-- B2 · Extensions first: the init migration declares pg_trgm GIN indexes.
-- Installed in schema "extensions" (Supabase convention, works locally too).
-- =============================================================================
-- -----------------------------------------------------------------------------
-- Extensions in a dedicated schema (Supabase convention, works locally too)
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

-- unaccent() is STABLE, an IMMUTABLE wrapper is required to use it in indexes.
CREATE OR REPLACE FUNCTION public.f_unaccent(input text)
  RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  SET search_path = ''
AS $$ SELECT extensions.unaccent('extensions.unaccent'::regdictionary, input) $$;

-- Make "extensions" resolvable for unqualified operators (e.g. pg_trgm "%") in new
-- sessions, mirroring Supabase defaults. Skipped when already present or not permitted.
DO $$
BEGIN
  IF position('extensions' in current_setting('search_path')) = 0 THEN
    EXECUTE format('ALTER DATABASE %I SET search_path = "$user", public, extensions', current_database());
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'search_path not changed (insufficient privilege)';
END
$$;
