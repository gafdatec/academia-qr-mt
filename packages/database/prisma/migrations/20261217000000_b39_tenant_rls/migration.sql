-- =============================================================================
-- B39 · tenant isolation in the database (ADR-0001 §4, layer 2), 17-dic-2026.
--
-- Every academy table gets the policy `alq_tenant` for the runtime role alq_app:
--   USING / WITH CHECK (academy_id = (SELECT alq_current_academy()))
-- alq_current_academy() is the `app.academy_id` of the connection (the API's pool sets it from
-- the academy scope of each request) or, without it, the only academy of a dedicated
-- deployment; with two or more academies and no setting it raises 42501 (fail closed).
-- The sub-select makes PostgreSQL evaluate it once per statement (initPlan), not per row.
--
-- Policies are only for alq_app (TO alq_app): any other role without BYPASSRLS still sees
-- nothing (the B2 defense against Supabase's anon/authenticated). The database owner and
-- alq_ops (BYPASSRLS, prisma/deploy/roles.sql) are not filtered: migrations, backups, the
-- Panel and the global cron of B41. roles.sql removes BYPASSRLS from alq_app.
--
-- alq_app must exist before a policy can name it: created here without LOGIN when missing
-- (fresh database, CI); roles.sql gives it LOGIN and its password on every deploy.
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alq_app') THEN
    CREATE ROLE alq_app NOLOGIN;
  END IF;
END
$$;

-- Policies on every table that has academy_id (all of them since B38; the schema guard test
-- fails for a later table without its policy).
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'academy_id' AND NOT a.attisdropped
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
    ORDER BY c.relname
  LOOP
    EXECUTE format(
      'CREATE POLICY alq_tenant ON public.%I AS PERMISSIVE FOR ALL TO alq_app '
      'USING (academy_id = (SELECT public.alq_current_academy())) '
      'WITH CHECK (academy_id = (SELECT public.alq_current_academy()))',
      t);
  END LOOP;
END
$$;

-- academies: the API reads its own academy only and never writes it (the Panel does, B40+,
-- through alq_ops). roles.sql also revokes INSERT/UPDATE/DELETE from alq_app.
CREATE POLICY alq_tenant ON public.academies AS PERMISSIVE FOR SELECT TO alq_app
  USING (id = (SELECT public.alq_current_academy()));

-- plan_catalog_state: global on purpose (the catalog signed by GafdaTec, the same for every
-- academy; B30 verifies the signature before writing it).
CREATE POLICY alq_global ON public.plan_catalog_state AS PERMISSIVE FOR ALL TO alq_app
  USING (true) WITH CHECK (true);

-- Academy by slug (B39: the deployment academy of a request; B40: the subdomain). Only the id,
-- whatever the RLS of the caller: a slug is public (it is the subdomain).
CREATE OR REPLACE FUNCTION public.alq_academy_id(p_slug text)
  RETURNS uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
  SELECT a.id FROM public.academies a WHERE a.slug = p_slug
$$;

COMMENT ON FUNCTION public.alq_academy_id(text) IS
  'B39: id of the academy with this slug (subdomain), or NULL. Visible to alq_app.';
