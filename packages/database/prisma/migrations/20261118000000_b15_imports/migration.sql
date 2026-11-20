-- =============================================================================
-- B15 · bulk load of the client's Excel (17-nov-2026, decision 28): one row per load.
-- Part 1 mirrors schema.prisma (what `prisma migrate dev` generates); part 2 is raw SQL Prisma
-- ignores when diffing (CHECKs, RLS).
-- =============================================================================

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'IMPORT';

-- CreateTable
CREATE TABLE "import_batches" (
    "id" UUID NOT NULL,
    "file_name" VARCHAR(200) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "created_by_id" UUID,
    "summary" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "import_batches_sha256_key" ON "import_batches"("sha256");

-- CreateIndex
CREATE INDEX "import_batches_created_at_idx" ON "import_batches"("created_at");

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

ALTER TABLE public.import_batches
  ADD CONSTRAINT import_batches_sha256_hex CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT import_batches_summary_object CHECK (jsonb_typeof(summary) = 'object');

-- RLS on the new table (security.int.spec.ts) and no access for Supabase API roles.
ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.import_batches FROM %I', r);
    END IF;
  END LOOP;
END
$$;
