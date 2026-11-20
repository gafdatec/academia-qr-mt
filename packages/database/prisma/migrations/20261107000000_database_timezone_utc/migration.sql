-- B4 · Sessions of this database default to UTC.
-- @prisma/adapter-pg reads/writes timestamptz values WITHOUT their UTC offset, so with a
-- non-UTC session TimeZone (e.g. a server or Docker image configured for America/Lima) every
-- value written by SQL now() is read back shifted by the offset, and values written by Prisma
-- are stored shifted. Supabase and postgres:17 images default to UTC; this makes it explicit.
-- Business dates in America/Lima are computed in the app (shared date util), never by the
-- session TimeZone. Applies to NEW connections. Prisma ignores ALTER DATABASE (no drift).
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'database timezone not changed (insufficient privilege): set it to UTC manually';
END
$$;
