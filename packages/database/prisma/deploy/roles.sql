-- =============================================================================
-- B14 · Runtime role of the API in production (ARQUITECTURA §11).
-- Run by scripts/deploy-db.mjs AFTER `prisma migrate deploy`, as the database owner
-- (Railway: `postgres`), on every deploy: idempotent, re-grants new tables.
-- The password comes from the session setting alq.app_password (set by the script with a
-- bound parameter, never interpolated by the shell nor logged).
--
-- alq_app: LOGIN, no superuser, no DDL, no TRUNCATE, and (B39) NO BYPASSRLS: the policies
-- `alq_tenant` of migration b39_tenant_rls only show the academy of the connection
-- (`app.academy_id`, set by the API's pool) or the only academy of a dedicated deployment.
-- It cannot alter the schema, read other roles, touch the migration history or write academies.
--
-- B39 · alq_ops: BYPASSRLS without superuser or DDL, for work that spans academies (the Panel's
-- provisioning, the global cron of B41, backups). LOGIN only when alq.ops_password is set
-- (OPS_DB_PASSWORD in deploy-db.mjs); otherwise it exists WITHOUT LOGIN so the grants are ready.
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

ALTER ROLE alq_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT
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
-- The migration history belongs to the deploy step only (B39: guarded, so the script also runs
-- on databases built from the migration files without Prisma, i.e. the integration tests).
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON TABLE public._prisma_migrations FROM alq_app';
  END IF;
END
$$;
-- B39: academies are created, changed and deleted by the Panel (alq_ops), never by the API.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.academies FROM alq_app;
-- F41: pending trials hold personal data and belong to no academy: only through the functions
-- alq_trial_signup_* (the grants above would open the table again on every deploy).
REVOKE ALL ON TABLE public.trial_signups FROM alq_app;

-- Objects created by later migrations (same owner) get the same grants on creation.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO alq_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO alq_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO alq_app;

-- -----------------------------------------------------------------------------
-- B39 · alq_ops (BYPASSRLS): cross-academy work. No DDL, no TRUNCATE, no migration history.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  pw text := current_setting('alq.ops_password', true);
BEGIN
  IF pw IS NOT NULL AND pw <> '' AND length(pw) < 24 THEN
    RAISE EXCEPTION 'alq.ops_password must have at least 24 characters';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alq_ops') THEN
    EXECUTE 'CREATE ROLE alq_ops NOLOGIN';
  END IF;
  IF pw IS NOT NULL AND pw <> '' THEN
    EXECUTE format('ALTER ROLE alq_ops WITH LOGIN PASSWORD %L', pw);
  ELSE
    EXECUTE 'ALTER ROLE alq_ops WITH NOLOGIN';
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO alq_ops', current_database());
END
$$;

ALTER ROLE alq_ops NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS INHERIT
  CONNECTION LIMIT 10;
ALTER ROLE alq_ops SET search_path = "$user", public, extensions;
ALTER ROLE alq_ops SET idle_in_transaction_session_timeout = '120s';

GRANT USAGE ON SCHEMA public, extensions TO alq_ops;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO alq_ops;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO alq_ops;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, extensions TO alq_ops;
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON TABLE public._prisma_migrations FROM alq_ops';
  END IF;
END
$$;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO alq_ops;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO alq_ops;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO alq_ops;
