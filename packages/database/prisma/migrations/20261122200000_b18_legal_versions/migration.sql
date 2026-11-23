-- =============================================================================
-- B18 · versioned legal documents (22-nov-2026): when each version was first served by this
-- installation (the 14 days to accept count from here) and the privacy-policy notice to the
-- families. Part 1 mirrors schema.prisma; part 2 is raw SQL Prisma ignores (CHECKs, RLS).
-- =============================================================================

-- AlterEnum
ALTER TYPE "EmailTemplate" ADD VALUE 'LEGAL_PRIVACY_UPDATE';

-- CreateTable
CREATE TABLE "legal_publications" (
    "document_id" VARCHAR(20) NOT NULL,
    "version" VARCHAR(10) NOT NULL,
    "effective_from" DATE NOT NULL,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "families_notified_at" TIMESTAMPTZ(3),
    "families_notified" INTEGER,

    CONSTRAINT "legal_publications_pkey" PRIMARY KEY ("document_id","version")
);

-- ----------------------------------------------------------------------------- part 2 (raw)
ALTER TABLE public.legal_publications
  ADD CONSTRAINT legal_publications_document_chk CHECK (document_id IN ('terms', 'dpa', 'privacy')),
  ADD CONSTRAINT legal_publications_version_chk CHECK (version ~ '^[0-9]{1,3}\.[0-9]{1,3}$'),
  ADD CONSTRAINT legal_publications_notified_chk CHECK (
    (families_notified_at IS NULL AND families_notified IS NULL)
    OR (document_id = 'privacy' AND families_notified_at IS NOT NULL
        AND families_notified IS NOT NULL AND families_notified >= 0)
  );

-- RLS on every new table (security.int.spec.ts) and no access for Supabase API roles.
ALTER TABLE public.legal_publications ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.legal_publications FROM %I', r);
    END IF;
  END LOOP;
END
$$;
