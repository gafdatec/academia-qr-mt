-- B30 (decision 64) · last signed plan catalog (ACAT1) accepted by this installation.

-- CreateTable
CREATE TABLE "plan_catalog_state" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "catalog_version" INTEGER,
    "token" TEXT,
    "accepted_at" TIMESTAMPTZ(3),
    "checked_at" TIMESTAMPTZ(3),
    "last_result" VARCHAR(16),

    CONSTRAINT "plan_catalog_state_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------------------------------------
-- Raw SQL (AGENTS.md rule 9): singleton, CHECKs, RLS.
ALTER TABLE public.plan_catalog_state
  ADD CONSTRAINT plan_catalog_state_singleton CHECK (id = 1),
  -- Version, token and acceptance date go together (all set or all empty).
  ADD CONSTRAINT plan_catalog_state_accepted_chk CHECK (
    (catalog_version IS NULL AND token IS NULL AND accepted_at IS NULL)
    OR (catalog_version IS NOT NULL AND catalog_version > 0
        AND token IS NOT NULL AND token ~ '^ACAT1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$'
        AND length(token) <= 16000 AND accepted_at IS NOT NULL)),
  ADD CONSTRAINT plan_catalog_state_result_chk CHECK (
    last_result IS NULL
    OR last_result IN ('ACCEPTED', 'UNCHANGED', 'OLDER', 'INVALID', 'UNAVAILABLE', 'DISABLED'));
INSERT INTO public.plan_catalog_state (id) VALUES (1);

ALTER TABLE public.plan_catalog_state ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.plan_catalog_state FROM %I', r);
    END IF;
  END LOOP;
END $$;

COMMENT ON TABLE public.plan_catalog_state IS
  'B30: last ACAT1 catalog accepted (signature checked, versions only go up); prices for display and the trial limit.';
