-- =============================================================================
-- B17 · plans and subscription (22-nov-2026, decisions 33–38): signed licenses, trial start,
-- academy legal profile and the append-only copies of the accepted legal documents.
-- Part 1 mirrors schema.prisma (what `prisma migrate dev` generates); part 2 is raw SQL Prisma
-- ignores when diffing (CHECKs, trigger, singleton row, RLS).
-- =============================================================================

-- CreateEnum
CREATE TYPE "SubscriptionPlan" AS ENUM ('BASIC', 'STANDARD', 'MULTISITE');

-- CreateEnum
CREATE TYPE "LicensePeriod" AS ENUM ('MONTHLY', 'ANNUAL');

-- CreateEnum
CREATE TYPE "CustomerType" AS ENUM ('PERSON', 'PERSON_WITH_RUC', 'COMPANY');

-- CreateEnum
CREATE TYPE "LegalIdType" AS ENUM ('DNI', 'CE', 'RUC');

-- AlterEnum
ALTER TYPE "EmailTemplate" ADD VALUE 'LEGAL_ACCEPTANCE';

-- CreateTable
CREATE TABLE "subscription_licenses" (
    "id" UUID NOT NULL,
    "license_id" UUID NOT NULL,
    "instance_id" VARCHAR(64) NOT NULL,
    "academy_name" VARCHAR(160) NOT NULL,
    "plan" "SubscriptionPlan" NOT NULL,
    "student_limit" INTEGER,
    "period" "LicensePeriod" NOT NULL,
    "starts_at" DATE NOT NULL,
    "paid_until" DATE NOT NULL,
    "grace_days" SMALLINT NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "customer_document_type" "LegalIdType" NOT NULL,
    "customer_document_number" VARCHAR(12) NOT NULL,
    "token" TEXT NOT NULL,
    "activated_by" UUID,
    "activated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_state" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "trial_started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_profile" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "customer_type" "CustomerType" NOT NULL,
    "legal_name" VARCHAR(200) NOT NULL,
    "document_type" "LegalIdType" NOT NULL,
    "document_number" VARCHAR(12) NOT NULL,
    "address" VARCHAR(300) NOT NULL,
    "representative_name" VARCHAR(200),
    "representative_document_type" "LegalIdType",
    "representative_document_number" VARCHAR(12),
    "email" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "academy_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_acceptances" (
    "id" UUID NOT NULL,
    "document_id" VARCHAR(20) NOT NULL,
    "version" VARCHAR(10) NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "content" TEXT NOT NULL,
    "profile_snapshot" JSONB NOT NULL,
    "user_id" UUID NOT NULL,
    "license_id" UUID,
    "ip_sha256" CHAR(64),
    "user_agent_sha256" CHAR(64),
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_licenses_license_id_key" ON "subscription_licenses"("license_id");

-- CreateIndex
CREATE INDEX "subscription_licenses_issued_at_idx" ON "subscription_licenses"("issued_at" DESC);

-- CreateIndex
CREATE INDEX "legal_acceptances_document_id_accepted_at_idx" ON "legal_acceptances"("document_id", "accepted_at" DESC);

-- AddForeignKey
ALTER TABLE "subscription_licenses" ADD CONSTRAINT "subscription_licenses_activated_by_fkey" FOREIGN KEY ("activated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_profile" ADD CONSTRAINT "academy_profile_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

ALTER TABLE public.subscription_licenses
  ADD CONSTRAINT subscription_licenses_grace_chk CHECK (grace_days BETWEEN 0 AND 30),
  ADD CONSTRAINT subscription_licenses_limit_chk CHECK (student_limit IS NULL OR student_limit > 0),
  ADD CONSTRAINT subscription_licenses_dates_chk CHECK (paid_until >= starts_at),
  ADD CONSTRAINT subscription_licenses_instance_chk CHECK (instance_id ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  ADD CONSTRAINT subscription_licenses_customer_chk CHECK (customer_document_number ~ '^[0-9A-Z]{8,12}$');

-- Singletons: exactly one row each (id = 1). The trial starts when B17 is deployed.
ALTER TABLE public.subscription_state
  ADD CONSTRAINT subscription_state_singleton CHECK (id = 1);
INSERT INTO public.subscription_state (id, trial_started_at) VALUES (1, now());

ALTER TABLE public.academy_profile
  ADD CONSTRAINT academy_profile_singleton CHECK (id = 1),
  ADD CONSTRAINT academy_profile_document_chk CHECK (
    CASE customer_type
      WHEN 'PERSON' THEN
        (document_type = 'DNI' AND document_number ~ '^[0-9]{8}$')
        OR (document_type = 'CE' AND document_number ~ '^[0-9A-Z]{9,12}$')
      WHEN 'PERSON_WITH_RUC' THEN document_type = 'RUC' AND document_number ~ '^10[0-9]{9}$'
      ELSE document_type = 'RUC' AND document_number ~ '^20[0-9]{9}$'
    END),
  ADD CONSTRAINT academy_profile_representative_chk CHECK (
    CASE customer_type
      WHEN 'COMPANY' THEN
        representative_name IS NOT NULL
        AND representative_document_type IN ('DNI', 'CE')
        AND representative_document_number ~ '^[0-9A-Z]{8,12}$'
      ELSE representative_name IS NULL
        AND representative_document_type IS NULL
        AND representative_document_number IS NULL
    END);

ALTER TABLE public.legal_acceptances
  ADD CONSTRAINT legal_acceptances_document_chk CHECK (document_id IN ('terms', 'dpa', 'privacy')),
  ADD CONSTRAINT legal_acceptances_version_chk CHECK (version ~ '^[0-9]{1,3}\.[0-9]{1,3}$'),
  ADD CONSTRAINT legal_acceptances_sha_chk CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT legal_acceptances_ip_chk CHECK (ip_sha256 IS NULL OR ip_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT legal_acceptances_ua_chk CHECK (user_agent_sha256 IS NULL OR user_agent_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT legal_acceptances_profile_chk CHECK (jsonb_typeof(profile_snapshot) = 'object');

-- Accepted copies are evidence: append-only, like audit_logs (no UPDATE / DELETE, not even the app).
CREATE OR REPLACE FUNCTION public.legal_acceptances_block_changes()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'legal_acceptances is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER legal_acceptances_append_only
  BEFORE UPDATE OR DELETE ON public.legal_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.legal_acceptances_block_changes();

-- RLS on every new table (security.int.spec.ts) and no access for Supabase API roles.
ALTER TABLE public.subscription_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
  t text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      FOREACH t IN ARRAY ARRAY['subscription_licenses', 'subscription_state', 'academy_profile', 'legal_acceptances'] LOOP
        EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
      END LOOP;
    END IF;
  END LOOP;
END
$$;
