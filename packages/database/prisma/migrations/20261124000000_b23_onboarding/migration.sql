-- =============================================================================
-- B23 · in-app onboarding (24-nov-2026): progress of each user in the guides of
-- `@alq/shared` ONBOARDING_TOURS. Part 1 mirrors schema.prisma; part 2 is raw SQL Prisma
-- ignores (CHECKs, RLS).
-- =============================================================================

-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('PENDING', 'COMPLETED', 'DISMISSED');

-- CreateTable
CREATE TABLE "user_onboarding" (
    "user_id" UUID NOT NULL,
    "tour_key" VARCHAR(40) NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "OnboardingStatus" NOT NULL,
    "step" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_onboarding_pkey" PRIMARY KEY ("user_id","tour_key")
);

-- AddForeignKey
ALTER TABLE "user_onboarding" ADD CONSTRAINT "user_onboarding_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------- part 2 (raw)
-- Same rules as the shared schemas (OnboardingTourParamSchema, ONBOARDING_MAX_STEP).
ALTER TABLE public.user_onboarding
  ADD CONSTRAINT user_onboarding_tour_key_chk CHECK (tour_key ~ '^[a-z]+(\.[a-z-]+)?$'),
  ADD CONSTRAINT user_onboarding_version_chk CHECK (version BETWEEN 1 AND 1000),
  ADD CONSTRAINT user_onboarding_step_chk CHECK (step BETWEEN 0 AND 30);

-- RLS on every new table (security.int.spec.ts) and no access for Supabase API roles.
ALTER TABLE public.user_onboarding ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.user_onboarding FROM %I', r);
    END IF;
  END LOOP;
END
$$;
