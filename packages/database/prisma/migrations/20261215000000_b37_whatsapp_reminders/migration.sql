-- =============================================================================
-- B37 (decision 75) · debt reminders by WhatsApp with a wa.me link (module M4, phase 1).
-- Part 1 mirrors schema.prisma (what `prisma migrate dev` generates); part 2 is raw SQL Prisma
-- ignores when diffing (CHECKs, the singleton row, triggers, RLS).
-- =============================================================================

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'WHATSAPP_REMINDER';

-- CreateEnum
CREATE TYPE "ReminderChannel" AS ENUM ('WHATSAPP');

-- CreateTable
CREATE TABLE "whatsapp_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "template" VARCHAR(1000),
    "payment_methods" VARCHAR(300) NOT NULL DEFAULT '',
    "updated_at" TIMESTAMPTZ(3),
    "updated_by" UUID,

    CONSTRAINT "whatsapp_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "charge_reminders" (
    "id" UUID NOT NULL,
    "charge_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "guardian_id" UUID,
    "channel" "ReminderChannel" NOT NULL DEFAULT 'WHATSAPP',
    "client_ref" UUID NOT NULL,
    "sent_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "charge_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "charge_reminders_student_id_created_at_idx" ON "charge_reminders"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "charge_reminders_site_id_created_at_idx" ON "charge_reminders"("site_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "charge_reminders_charge_id_client_ref_key" ON "charge_reminders"("charge_id", "client_ref");

-- AddForeignKey
ALTER TABLE "whatsapp_settings" ADD CONSTRAINT "whatsapp_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_reminders" ADD CONSTRAINT "charge_reminders_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "charges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_reminders" ADD CONSTRAINT "charge_reminders_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_reminders" ADD CONSTRAINT "charge_reminders_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_reminders" ADD CONSTRAINT "charge_reminders_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_reminders" ADD CONSTRAINT "charge_reminders_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

-- Singleton with the template (null = default of @alq/shared). The API validates the text;
-- the CHECKs only keep the row sane if someone writes it by hand.
ALTER TABLE public.whatsapp_settings
  ADD CONSTRAINT whatsapp_settings_singleton CHECK (id = 1),
  ADD CONSTRAINT whatsapp_settings_template_chk CHECK (
    template IS NULL OR (char_length(template) BETWEEN 20 AND 1000)),
  ADD CONSTRAINT whatsapp_settings_saved_chk CHECK (template IS NULL OR updated_at IS NOT NULL);
INSERT INTO public.whatsapp_settings (id) VALUES (1);

-- The reminder belongs to the charge's student and site (no reminder of another student).
CREATE OR REPLACE FUNCTION public.charge_reminders_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'charge_reminders is append-only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.charges c
    WHERE c.id = NEW.charge_id AND c.student_id = NEW.student_id AND c.site_id = NEW.site_id
  ) THEN
    RAISE EXCEPTION 'charge_reminders: charge % is not of student % at site %',
      NEW.charge_id, NEW.student_id, NEW.site_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER charge_reminders_guard_ins
  BEFORE INSERT ON public.charge_reminders
  FOR EACH ROW EXECUTE FUNCTION public.charge_reminders_guard();

-- Append-only (like audit_logs). FK actions (SET NULL of guardian/user) are still allowed:
-- they run as UPDATE with pg_trigger_depth() > 0.
CREATE OR REPLACE FUNCTION public.charge_reminders_immutable()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'charge_reminders is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER charge_reminders_immutable_upd
  BEFORE UPDATE OR DELETE ON public.charge_reminders
  FOR EACH ROW EXECUTE FUNCTION public.charge_reminders_immutable();

ALTER TABLE public.whatsapp_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charge_reminders ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON public.whatsapp_settings FROM %I', r);
      EXECUTE format('REVOKE ALL ON public.charge_reminders FROM %I', r);
    END IF;
  END LOOP;
END $$;

COMMENT ON TABLE public.whatsapp_settings IS
  'B37: WhatsApp debt reminder template and payment methods of the academy (singleton).';
COMMENT ON TABLE public.charge_reminders IS
  'B37: one row per overdue charge each time a WhatsApp reminder was opened (counter per charge). Append-only.';
