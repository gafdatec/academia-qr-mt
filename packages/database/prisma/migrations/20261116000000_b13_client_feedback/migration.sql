-- =============================================================================
-- B13 · client feedback (16-nov-2026): payment plans (pago a cuenta), uniform deliveries,
-- student leaves (descanso) and the instant an enrollment ended.
-- Part 1 mirrors schema.prisma (what `prisma migrate dev` generates); part 2 is raw SQL Prisma
-- ignores when diffing (CHECKs, partial indexes, triggers, functions, RLS).
-- =============================================================================

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'CHARGE_PLAN_SET';
ALTER TYPE "AuditAction" ADD VALUE 'UNIFORM_DELIVERED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE 'DEBT_REMINDER_SENT';

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN "ended_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "charges" ADD COLUMN "installment_note" VARCHAR(200),
ADD COLUMN "installment_set_by_id" UUID,
ADD COLUMN "installment_set_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "charge_installments" (
    "id" UUID NOT NULL,
    "charge_id" UUID NOT NULL,
    "number" SMALLINT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "due_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "charge_installments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_deliveries" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "charge_id" UUID,
    "delivered_on" DATE NOT NULL,
    "items" VARCHAR(200) NOT NULL,
    "received_by" VARCHAR(120),
    "notes" VARCHAR(300),
    "delivered_by_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" UUID,
    "revoke_reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "uniform_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollment_leaves" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "shift_days" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enrollment_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "charge_installments_charge_id_number_key" ON "charge_installments"("charge_id", "number");

-- CreateIndex
CREATE INDEX "uniform_deliveries_student_id_delivered_on_idx" ON "uniform_deliveries"("student_id", "delivered_on");

-- CreateIndex
CREATE INDEX "uniform_deliveries_site_id_delivered_on_idx" ON "uniform_deliveries"("site_id", "delivered_on");

-- CreateIndex
CREATE INDEX "enrollment_leaves_enrollment_id_start_date_idx" ON "enrollment_leaves"("enrollment_id", "start_date");

-- CreateIndex
CREATE INDEX "enrollment_leaves_student_id_start_date_idx" ON "enrollment_leaves"("student_id", "start_date");

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_installment_set_by_id_fkey" FOREIGN KEY ("installment_set_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_installments" ADD CONSTRAINT "charge_installments_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "charges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_deliveries" ADD CONSTRAINT "uniform_deliveries_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_deliveries" ADD CONSTRAINT "uniform_deliveries_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_deliveries" ADD CONSTRAINT "uniform_deliveries_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "charges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_deliveries" ADD CONSTRAINT "uniform_deliveries_delivered_by_id_fkey" FOREIGN KEY ("delivered_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_deliveries" ADD CONSTRAINT "uniform_deliveries_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_leaves" ADD CONSTRAINT "enrollment_leaves_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_leaves" ADD CONSTRAINT "enrollment_leaves_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_leaves" ADD CONSTRAINT "enrollment_leaves_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_leaves" ADD CONSTRAINT "enrollment_leaves_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_leaves" ADD CONSTRAINT "enrollment_leaves_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

-- Enrollments already ended: the best known instant is their last update. ENDED ⇔ ended_at.
UPDATE public.enrollments SET ended_at = updated_at WHERE status = 'ENDED';
ALTER TABLE public.enrollments
  ADD CONSTRAINT enrollments_ended_at_chk CHECK ((status = 'ENDED') = (ended_at IS NOT NULL));

-- Ending without the instant (raw SQL, tools) takes the current time. The API always sends it.
CREATE OR REPLACE FUNCTION public.enrollments_ended_at_default()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'ENDED' AND NEW.ended_at IS NULL THEN
    NEW.ended_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER enrollments_ended_at_default
  BEFORE INSERT OR UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.enrollments_ended_at_default();

-- Charges: the plan metadata goes together.
ALTER TABLE public.charges
  ADD CONSTRAINT charges_installment_set_chk CHECK (
    (installment_set_at IS NOT NULL) OR (installment_note IS NULL AND installment_set_by_id IS NULL)
  );

-- Installments: positive parts numbered 1..6.
ALTER TABLE public.charge_installments
  ADD CONSTRAINT charge_installments_number_chk CHECK (number BETWEEN 1 AND 6),
  ADD CONSTRAINT charge_installments_amount_chk CHECK (amount > 0);

-- A plan is consistent at COMMIT: no parts at all, or 2-6 parts numbered 1..n with strictly
-- ascending dates whose amounts add up to the net amount of the charge.
CREATE OR REPLACE FUNCTION public.charge_installments_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
DECLARE
  target uuid := coalesce(NEW.charge_id, OLD.charge_id);
  parts int;
  top int;
  total numeric(12, 2);
  net numeric(12, 2);
  unordered boolean;
BEGIN
  SELECT count(*), coalesce(max(number), 0), coalesce(sum(amount), 0)
    INTO parts, top, total
    FROM public.charge_installments WHERE charge_id = target;
  IF parts = 0 THEN
    RETURN NULL;
  END IF;
  SELECT amount - discount INTO net FROM public.charges WHERE id = target;
  SELECT EXISTS (
    SELECT 1 FROM public.charge_installments a
    JOIN public.charge_installments b ON b.charge_id = a.charge_id AND b.number = a.number + 1
    WHERE a.charge_id = target AND b.due_date <= a.due_date
  ) INTO unordered;
  IF parts < 2 OR top <> parts OR total <> net OR unordered THEN
    RAISE EXCEPTION 'charge_installments: a plan needs 2-6 parts numbered 1..n, ascending dates and the net amount of the charge'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER charge_installments_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.charge_installments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.charge_installments_guard();

-- Date of the oldest money still owed on a charge: its due date, or with a plan the date of the
-- first part not covered by what was paid (payments fill the parts in order). NULL when nothing
-- is owed. SINGLE SOURCE of "when is it due" for the scanner, the offline roster, search,
-- dashboard, reports, reminders and the portal: a charge is overdue ⇔ this date < cut-off.
CREATE OR REPLACE FUNCTION public.charge_next_due(
  p_charge uuid, p_net numeric, p_paid numeric, p_due date
) RETURNS date
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_paid >= p_net THEN NULL
    ELSE coalesce(
      (SELECT x.due_date
         FROM (SELECT i.due_date, i.number,
                      sum(i.amount) OVER (ORDER BY i.number) AS upto
                 FROM public.charge_installments i
                WHERE i.charge_id = p_charge) x
        WHERE x.upto > p_paid
        ORDER BY x.number
        LIMIT 1),
      p_due)
  END
$$;

-- Money already due before `p_cutoff` and not paid: the whole balance without a plan, or the
-- parts due before the cut-off minus what was paid.
CREATE OR REPLACE FUNCTION public.charge_overdue_amount(
  p_charge uuid, p_net numeric, p_paid numeric, p_due date, p_cutoff date
) RETURNS numeric
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = ''
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.charge_installments i WHERE i.charge_id = p_charge)
      THEN greatest(
        (SELECT coalesce(sum(i.amount), 0) FROM public.charge_installments i
          WHERE i.charge_id = p_charge AND i.due_date < p_cutoff) - p_paid, 0)
    WHEN p_due < p_cutoff THEN greatest(p_net - p_paid, 0)
    ELSE 0
  END::numeric(12, 2)
$$;

-- Uniform deliveries: one live delivery per charge; a revocation carries its reason.
CREATE UNIQUE INDEX uniform_deliveries_live_charge_key
  ON public.uniform_deliveries (charge_id)
  WHERE revoked_at IS NULL AND charge_id IS NOT NULL;

ALTER TABLE public.uniform_deliveries
  ADD CONSTRAINT uniform_deliveries_items_chk CHECK (length(btrim(items)) >= 2),
  ADD CONSTRAINT uniform_deliveries_revoke_chk CHECK (
    (revoked_at IS NULL) = (revoke_reason IS NULL)
  );

-- Leaves: inclusive range of at most 90 days, a reason, and no overlap between the live leaves
-- of one enrollment (the API also checks it under the enrollment row lock).
ALTER TABLE public.enrollment_leaves
  ADD CONSTRAINT enrollment_leaves_range_chk CHECK (
    end_date >= start_date AND end_date - start_date < 90
  ),
  ADD CONSTRAINT enrollment_leaves_reason_chk CHECK (length(btrim(reason)) >= 3),
  ADD CONSTRAINT enrollment_leaves_shift_chk CHECK (shift_days BETWEEN 0 AND 90),
  ADD CONSTRAINT enrollment_leaves_cancel_chk CHECK (
    (cancelled_at IS NULL) = (cancel_reason IS NULL)
  );

CREATE OR REPLACE FUNCTION public.enrollment_leaves_no_overlap()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF NEW.cancelled_at IS NULL AND EXISTS (
    SELECT 1 FROM public.enrollment_leaves l
    WHERE l.enrollment_id = NEW.enrollment_id AND l.id <> NEW.id AND l.cancelled_at IS NULL
      AND l.start_date <= NEW.end_date AND l.end_date >= NEW.start_date
  ) THEN
    RAISE EXCEPTION 'enrollment_leaves: overlaps another leave of the enrollment'
      USING ERRCODE = 'exclusion_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER enrollment_leaves_no_overlap
  BEFORE INSERT OR UPDATE ON public.enrollment_leaves
  FOR EACH ROW EXECUTE FUNCTION public.enrollment_leaves_no_overlap();

-- RLS on the new tables (security.int.spec.ts) and no access for Supabase API roles.
ALTER TABLE public.charge_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uniform_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollment_leaves ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format(
        'REVOKE ALL ON public.charge_installments, public.uniform_deliveries, public.enrollment_leaves FROM %I', r);
    END IF;
  END LOOP;
END
$$;
