-- =============================================================================
-- B14 · Runtime role of the API in production (ARQUITECTURA §11).
-- Run by scripts/deploy-db.mjs AFTER `prisma migrate deploy`, as the database owner
-- (Railway: `postgres`), on every deploy: idempotent, re-grants new tables.
-- The password comes from the session setting alq.app_password (set by the script with a
-- bound parameter, never interpolated by the shell nor logged).
--
-- alq_app: LOGIN, no superuser, no DDL, no TRUNCATE. BYPASSRLS because every table has RLS
-- enabled WITHOUT policies (defense in depth against Supabase's anon/authenticated roles):
-- a non-owner role would otherwise see no rows. The owner already bypasses RLS today, so the
-- behaviour of the API does not change; what changes is that it cannot alter the schema,
-- read other roles or touch the migration history.
-- =============================================================================
DO $$
DECLARE
  pw text := current_setting('alq.app_password', true);
BEGIN
  IF pw IS NULL OR length(pw) < 24 THEN
    RAISE EXCEPTION 'alq.app_password must have at least 24 characters';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alq_app') THEN
    EXECUTE format('CREATE ROLE alq_app LOGIN PASSWORD %L', pw);
  ELSE
    EXECUTE format('ALTER ROLE alq_app WITH LOGIN PASSWORD %L', pw);
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO alq_app', current_database());
END
$$;

ALTER ROLE alq_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS INHERIT
  CONNECTION LIMIT 30;
-- pg_trgm operators are used unqualified: the migration sets this on the DATABASE, but a
-- database restored from a dump (pg_dump does not carry ALTER DATABASE settings) would lose it.
ALTER ROLE alq_app SET search_path = "$user", public, extensions;
-- A transaction left open by a bug must not hold locks forever.
ALTER ROLE alq_app SET idle_in_transaction_session_timeout = '120s';

-- Nobody but the owner creates objects in public (already the default since PostgreSQL 15).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public, extensions TO alq_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO alq_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO alq_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, extensions TO alq_app;
-- The migration history belongs to the deploy step only.
REVOKE ALL ON TABLE public._prisma_migrations FROM alq_app;

-- Objects created by later migrations (same owner) get the same grants on creation.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO alq_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO alq_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO alq_app;
