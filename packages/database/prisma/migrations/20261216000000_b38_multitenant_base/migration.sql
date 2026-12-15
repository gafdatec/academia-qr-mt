-- =============================================================================
-- B38 · multitenant base (ADR-0001, 16-dic-2026): table `academies` (tenant), `academy_id` on
-- every academy table (existing rows → the academy created here), natural keys unique per
-- academy, the three singletons become one row per academy, and a guard trigger that rejects
-- references to rows of another academy. Nothing changes for a dedicated deployment: it has
-- exactly one academy and alq_current_academy() falls back to it.
-- Part 1 mirrors schema.prisma (what `prisma migrate dev` generates, with the backfill the
-- engine cannot write); part 2 is raw SQL Prisma ignores when diffing (functions, CHECKs,
-- triggers, RLS). B39 adds the policies; the schema guard test (tenant-schema.int.spec.ts)
-- keeps every future table in line.
-- =============================================================================

-- CreateEnum
CREATE TYPE "AcademyStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED', 'DELETING');

-- CreateTable
CREATE TABLE "academies" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "status" "AcademyStatus" NOT NULL DEFAULT 'TRIAL',
    "plan" "SubscriptionPlan",
    "student_limit" INTEGER,
    "trial_ends_at" TIMESTAMPTZ(3),
    "paid_until" DATE,
    "suspended_at" TIMESTAMPTZ(3),
    "sport" VARCHAR(40),
    "logo_path" VARCHAR(300),
    "primary_color" CHAR(7),
    "secondary_color" CHAR(7),
    "reply_to" VARCHAR(160),
    "addons" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "academies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "academies_slug_key" ON "academies"("slug");

-- CreateIndex
CREATE INDEX "academies_status_idx" ON "academies"("status");

-- -----------------------------------------------------------------------------
-- The academy of this installation (dedicated deployment = the only row). Name from the legal
-- profile when there is one. The slug is a placeholder: B40 sets the real subdomain
-- (dedicated: the INSTANCE_ID). Every existing row of every table belongs to it.
-- -----------------------------------------------------------------------------
INSERT INTO "academies" ("id", "slug", "name", "status", "updated_at")
VALUES (
  gen_random_uuid(),
  'academia',
  COALESCE((SELECT left(btrim(p.legal_name), 160) FROM public.academy_profile p LIMIT 1), 'Academia'),
  'ACTIVE',
  CURRENT_TIMESTAMP
);

-- The academy of the transaction: the `app.academy_id` setting (B39 sets it per transaction)
-- or, when it is not set, the only academy (dedicated deployment). Two or more academies and no
-- setting → error: a pool deployment never writes a row into a guessed academy.
CREATE OR REPLACE FUNCTION public.alq_current_academy()
  RETURNS uuid
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  setting text := current_setting('app.academy_id', true);
  found uuid[];
BEGIN
  IF setting IS NOT NULL AND setting <> '' THEN
    RETURN setting::uuid;
  END IF;
  SELECT array_agg(a.id) INTO found FROM (SELECT id FROM public.academies LIMIT 2) a;
  IF found IS NULL OR cardinality(found) <> 1 THEN
    RAISE EXCEPTION 'no academy for this transaction (app.academy_id is not set)'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN found[1];
END $$;

COMMENT ON FUNCTION public.alq_current_academy() IS
  'B38: academy of the transaction (app.academy_id) or the only academy of a dedicated deployment.';

-- -----------------------------------------------------------------------------
-- academy_id on every academy table. A constant default fills the existing rows without an
-- UPDATE (no row triggers: audit_logs, legal_acceptances and charge_reminders are append-only);
-- then the default becomes alq_current_academy().
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  aid uuid := (SELECT id FROM public.academies);
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users',
    'user_sites',
    'sessions',
    'devices',
    'password_reset_tokens',
    'sites',
    'sequences',
    'students',
    'guardians',
    'student_guardians',
    'groups',
    'group_schedules',
    'fee_plans',
    'enrollments',
    'attendances',
    'charges',
    'payments',
    'payment_allocations',
    'charge_installments',
    'uniform_deliveries',
    'enrollment_leaves',
    'class_cancellations',
    'makeup_credits',
    'notifications',
    'email_outbox',
    'import_batches',
    'subscription_licenses',
    'subscription_state',
    'academy_profile',
    'whatsapp_settings',
    'charge_reminders',
    'legal_acceptances',
    'legal_publications',
    'user_onboarding',
    'audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN "academy_id" UUID NOT NULL DEFAULT %L::uuid', t, aid);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN "academy_id" SET DEFAULT alq_current_academy()', t);
  END LOOP;
END
$$;

-- Singletons (id = 1) → one row per academy: primary key academy_id.
ALTER TABLE "subscription_state" DROP CONSTRAINT "subscription_state_singleton";
ALTER TABLE "subscription_state" DROP CONSTRAINT "subscription_state_pkey";
ALTER TABLE "subscription_state" DROP COLUMN "id";
ALTER TABLE "subscription_state" ADD CONSTRAINT "subscription_state_pkey" PRIMARY KEY ("academy_id");
ALTER TABLE "academy_profile" DROP CONSTRAINT "academy_profile_singleton";
ALTER TABLE "academy_profile" DROP CONSTRAINT "academy_profile_pkey";
ALTER TABLE "academy_profile" DROP COLUMN "id";
ALTER TABLE "academy_profile" ADD CONSTRAINT "academy_profile_pkey" PRIMARY KEY ("academy_id");
ALTER TABLE "whatsapp_settings" DROP CONSTRAINT "whatsapp_settings_singleton";
ALTER TABLE "whatsapp_settings" DROP CONSTRAINT "whatsapp_settings_pkey";
ALTER TABLE "whatsapp_settings" DROP COLUMN "id";
ALTER TABLE "whatsapp_settings" ADD CONSTRAINT "whatsapp_settings_pkey" PRIMARY KEY ("academy_id");
-- legal_publications: per academy (the families of each academy are told once).
ALTER TABLE "legal_publications" DROP CONSTRAINT "legal_publications_pkey";
ALTER TABLE "legal_publications" ADD CONSTRAINT "legal_publications_pkey" PRIMARY KEY ("academy_id", "document_id", "version");

-- Natural keys: unique per academy (DropIndex + CreateIndex)
DROP INDEX "users_username_key";
DROP INDEX "users_email_key";
DROP INDEX "sites_code_key";
DROP INDEX "students_document_type_document_number_key";
DROP INDEX "guardians_document_type_document_number_key";
DROP INDEX "attendances_client_ref_key";
DROP INDEX "payments_receipt_number_key";
DROP INDEX "payments_client_ref_key";
DROP INDEX "notifications_dedupe_key_key";
DROP INDEX "email_outbox_idempotency_key_key";
DROP INDEX "import_batches_sha256_key";

-- CreateIndex
CREATE UNIQUE INDEX "users_academy_id_username_key" ON "users"("academy_id", "username");

-- CreateIndex
CREATE UNIQUE INDEX "users_academy_id_email_key" ON "users"("academy_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "sites_academy_id_code_key" ON "sites"("academy_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "students_academy_id_document_type_document_number_key" ON "students"("academy_id", "document_type", "document_number");

-- CreateIndex
CREATE UNIQUE INDEX "guardians_academy_id_document_type_document_number_key" ON "guardians"("academy_id", "document_type", "document_number");

-- CreateIndex
CREATE UNIQUE INDEX "attendances_academy_id_client_ref_key" ON "attendances"("academy_id", "client_ref");

-- CreateIndex
CREATE UNIQUE INDEX "payments_academy_id_receipt_number_key" ON "payments"("academy_id", "receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "payments_academy_id_client_ref_key" ON "payments"("academy_id", "client_ref");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_academy_id_dedupe_key_key" ON "notifications"("academy_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "email_outbox_academy_id_idempotency_key_key" ON "email_outbox"("academy_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "import_batches_academy_id_sha256_key" ON "import_batches"("academy_id", "sha256");

-- CreateIndex
CREATE INDEX "user_sites_academy_id_idx" ON "user_sites"("academy_id");

-- CreateIndex
CREATE INDEX "sessions_academy_id_idx" ON "sessions"("academy_id");

-- CreateIndex
CREATE INDEX "devices_academy_id_idx" ON "devices"("academy_id");

-- CreateIndex
CREATE INDEX "password_reset_tokens_academy_id_idx" ON "password_reset_tokens"("academy_id");

-- CreateIndex
CREATE INDEX "sequences_academy_id_idx" ON "sequences"("academy_id");

-- CreateIndex
CREATE INDEX "student_guardians_academy_id_idx" ON "student_guardians"("academy_id");

-- CreateIndex
CREATE INDEX "groups_academy_id_idx" ON "groups"("academy_id");

-- CreateIndex
CREATE INDEX "group_schedules_academy_id_idx" ON "group_schedules"("academy_id");

-- CreateIndex
CREATE INDEX "fee_plans_academy_id_idx" ON "fee_plans"("academy_id");

-- CreateIndex
CREATE INDEX "enrollments_academy_id_idx" ON "enrollments"("academy_id");

-- CreateIndex
CREATE INDEX "charges_academy_id_idx" ON "charges"("academy_id");

-- CreateIndex
CREATE INDEX "payment_allocations_academy_id_idx" ON "payment_allocations"("academy_id");

-- CreateIndex
CREATE INDEX "charge_installments_academy_id_idx" ON "charge_installments"("academy_id");

-- CreateIndex
CREATE INDEX "uniform_deliveries_academy_id_idx" ON "uniform_deliveries"("academy_id");

-- CreateIndex
CREATE INDEX "enrollment_leaves_academy_id_idx" ON "enrollment_leaves"("academy_id");

-- CreateIndex
CREATE INDEX "class_cancellations_academy_id_idx" ON "class_cancellations"("academy_id");

-- CreateIndex
CREATE INDEX "makeup_credits_academy_id_idx" ON "makeup_credits"("academy_id");

-- CreateIndex
CREATE INDEX "subscription_licenses_academy_id_idx" ON "subscription_licenses"("academy_id");

-- CreateIndex
CREATE INDEX "charge_reminders_academy_id_idx" ON "charge_reminders"("academy_id");

-- CreateIndex
CREATE INDEX "legal_acceptances_academy_id_idx" ON "legal_acceptances"("academy_id");

-- CreateIndex
CREATE INDEX "user_onboarding_academy_id_idx" ON "user_onboarding"("academy_id");

-- CreateIndex
CREATE INDEX "audit_logs_academy_id_idx" ON "audit_logs"("academy_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_sites" ADD CONSTRAINT "user_sites_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "groups" ADD CONSTRAINT "groups_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "group_schedules" ADD CONSTRAINT "group_schedules_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "fee_plans" ADD CONSTRAINT "fee_plans_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "charge_installments" ADD CONSTRAINT "charge_installments_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "uniform_deliveries" ADD CONSTRAINT "uniform_deliveries_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "enrollment_leaves" ADD CONSTRAINT "enrollment_leaves_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "class_cancellations" ADD CONSTRAINT "class_cancellations_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "makeup_credits" ADD CONSTRAINT "makeup_credits_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "subscription_licenses" ADD CONSTRAINT "subscription_licenses_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "subscription_state" ADD CONSTRAINT "subscription_state_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "academy_profile" ADD CONSTRAINT "academy_profile_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "whatsapp_settings" ADD CONSTRAINT "whatsapp_settings_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "charge_reminders" ADD CONSTRAINT "charge_reminders_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "legal_publications" ADD CONSTRAINT "legal_publications_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_onboarding" ADD CONSTRAINT "user_onboarding_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_academy_id_fkey" FOREIGN KEY ("academy_id") REFERENCES "academies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

-- Subdomain and brand sanity (the API validates first). Reserved names never become a subdomain.
ALTER TABLE public.academies
  ADD CONSTRAINT academies_slug_chk CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' AND slug !~ '--'),
  ADD CONSTRAINT academies_slug_reserved_chk CHECK (slug NOT IN (
    'www', 'demo', 'notificaciones', 'api', 'app', 'admin', 'mail', 'panel', 'registro',
    'soporte', 'ayuda', 'status', 'static', 'cdn', 'smtp', 'ftp', 'blog', 'docs')),
  ADD CONSTRAINT academies_name_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 160),
  ADD CONSTRAINT academies_limit_chk CHECK (student_limit IS NULL OR student_limit > 0),
  ADD CONSTRAINT academies_colors_chk CHECK (
    (primary_color IS NULL OR primary_color ~ '^#[0-9a-f]{6}$')
    AND (secondary_color IS NULL OR secondary_color ~ '^#[0-9a-f]{6}$')),
  ADD CONSTRAINT academies_addons_chk CHECK (jsonb_typeof(addons) = 'object'),
  ADD CONSTRAINT academies_suspended_chk CHECK ((status = 'SUSPENDED') = (suspended_at IS NOT NULL));

-- A new academy gets its per-academy rows at once (trial clock, WhatsApp settings), like the
-- singletons the migrations created before B38.
CREATE OR REPLACE FUNCTION public.academies_create_rows()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.subscription_state (academy_id, trial_started_at) VALUES (NEW.id, now());
  INSERT INTO public.whatsapp_settings (academy_id) VALUES (NEW.id);
  RETURN NULL;
END $$;

CREATE TRIGGER academies_create_rows
  AFTER INSERT ON public.academies
  FOR EACH ROW EXECUTE FUNCTION public.academies_create_rows();

-- Tenant guard (every academy table, BEFORE INSERT OR UPDATE):
--   · academy_id never changes;
--   · each referenced row (trigger arguments: column, table, column, table...) belongs to the
--     same academy. SECURITY DEFINER: with RLS (B39) the parent of another academy would be
--     invisible to the API role, and the plain FK check would still accept it.
-- A parent that does not exist is left to the FK. Only changed references are checked.
CREATE OR REPLACE FUNCTION public.alq_tenant_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
DECLARE
  new_row jsonb;
  old_row jsonb;
  i integer := 0;
  ref text;
  parent_academy uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.academy_id IS DISTINCT FROM OLD.academy_id THEN
    RAISE EXCEPTION '%.academy_id cannot change', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  IF TG_NARGS = 0 THEN
    RETURN NEW;
  END IF;
  new_row := to_jsonb(NEW);
  IF TG_OP = 'UPDATE' THEN
    old_row := to_jsonb(OLD);
  END IF;
  WHILE i < TG_NARGS LOOP
    ref := new_row ->> TG_ARGV[i];
    IF ref IS NOT NULL AND (old_row IS NULL OR ref IS DISTINCT FROM old_row ->> TG_ARGV[i]) THEN
      EXECUTE format('SELECT academy_id FROM public.%I WHERE id = $1::uuid', TG_ARGV[i + 1])
        INTO parent_academy USING ref;
      IF parent_academy IS NOT NULL AND parent_academy <> NEW.academy_id THEN
        RAISE EXCEPTION '%.%: the % row belongs to another academy',
          TG_TABLE_NAME, TG_ARGV[i], TG_ARGV[i + 1] USING ERRCODE = 'foreign_key_violation';
      END IF;
    END IF;
    i := i + 2;
  END LOOP;
  RETURN NEW;
END $$;

CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard();
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.user_sites
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users', 'site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.devices
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users', 'site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.password_reset_tokens
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.sites
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard();
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.sequences
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users', 'site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.guardians
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.student_guardians
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('student_id', 'students', 'guardian_id', 'guardians');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.groups
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.group_schedules
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('group_id', 'groups');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.fee_plans
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('student_id', 'students', 'group_id', 'groups', 'fee_plan_id', 'fee_plans');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('student_id', 'students', 'site_id', 'sites', 'group_id', 'groups', 'group_schedule_id', 'group_schedules', 'recorded_by_id', 'users', 'charge_id', 'charges', 'device_id', 'devices');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.charges
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('student_id', 'students', 'site_id', 'sites', 'enrollment_id', 'enrollments', 'created_by_id', 'users', 'waived_by_id', 'users', 'installment_set_by_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('student_id', 'students', 'site_id', 'sites', 'registered_by_id', 'users', 'voided_by_id', 'users', 'device_id', 'devices');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('payment_id', 'payments', 'charge_id', 'charges');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.charge_installments
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('charge_id', 'charges');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.uniform_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('student_id', 'students', 'site_id', 'sites', 'charge_id', 'charges', 'delivered_by_id', 'users', 'revoked_by_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.enrollment_leaves
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('enrollment_id', 'enrollments', 'student_id', 'students', 'site_id', 'sites', 'created_by_id', 'users', 'cancelled_by_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.class_cancellations
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('site_id', 'sites', 'group_id', 'groups', 'group_schedule_id', 'group_schedules', 'created_by_id', 'users', 'revoked_by_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.makeup_credits
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('student_id', 'students', 'site_id', 'sites', 'cancellation_id', 'class_cancellations', 'used_attendance_id', 'attendances');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users', 'site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.email_outbox
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('site_id', 'sites');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.import_batches
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('created_by_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.subscription_licenses
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('activated_by', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.subscription_state
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard();
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.academy_profile
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('updated_by', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.whatsapp_settings
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('updated_by', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.charge_reminders
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('charge_id', 'charges', 'student_id', 'students', 'site_id', 'sites', 'guardian_id', 'guardians', 'sent_by_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.legal_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.legal_publications
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard();
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.user_onboarding
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('user_id', 'users');
CREATE TRIGGER alq_tenant_guard BEFORE INSERT OR UPDATE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.alq_tenant_guard('actor_id', 'users', 'site_id', 'sites');

-- RLS on every new table (security.int.spec.ts); the policies come in B39.
ALTER TABLE public.academies ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.academies IS
  'B38: academies (tenants). Dedicated deployment: one row; pool: managed by the Panel Acadexy.';
