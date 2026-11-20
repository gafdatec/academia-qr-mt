-- =============================================================================
-- B10 · billing (monthly fee anchored to the enrollment day), payments, class cancellations
-- and makeup credits. Part 1 mirrors schema.prisma (what `prisma migrate dev` generates);
-- part 2 is raw SQL Prisma ignores when diffing (CHECKs, partial/expression indexes,
-- triggers, RLS).
-- =============================================================================

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'CLASS_CANCELLED';

-- AlterEnum
ALTER TYPE "EmailTemplate" ADD VALUE 'CLASS_CANCELLED';

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'CHARGE_WAIVED';
ALTER TYPE "AuditAction" ADD VALUE 'CLASS_CANCELLED';

-- AlterTable
ALTER TABLE "sites" ADD COLUMN "makeup_credit_days" INTEGER NOT NULL DEFAULT 30;

-- AlterTable
ALTER TABLE "fee_plans" ALTER COLUMN "cycle_days" DROP DEFAULT;

-- AlterTable (the anchor is backfilled before it becomes NOT NULL)
ALTER TABLE "enrollments" ADD COLUMN "discount_percent" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN "billing_anchor_date" DATE,
ADD COLUMN "billing_periods_issued" INTEGER NOT NULL DEFAULT 0;

UPDATE "enrollments" e
SET "billing_anchor_date" = e."start_date",
    "billing_periods_issued" = (
      SELECT count(*)::int FROM "charges" c
      WHERE c."enrollment_id" = e."id" AND c."concept" = 'MONTHLY_FEE'
    );

ALTER TABLE "enrollments" ALTER COLUMN "billing_anchor_date" SET NOT NULL;

-- AlterTable
ALTER TABLE "charges" ADD COLUMN "created_by_id" UUID,
ADD COLUMN "waived_at" TIMESTAMPTZ(3),
ADD COLUMN "waived_by_id" UUID,
ADD COLUMN "waived_reason" VARCHAR(300);

-- CreateTable
CREATE TABLE "class_cancellations" (
    "id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "group_schedule_id" UUID,
    "session_date" DATE NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "created_by_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" UUID,
    "revoke_reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "class_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "makeup_credits" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "cancellation_id" UUID NOT NULL,
    "expires_on" DATE NOT NULL,
    "used_attendance_id" UUID,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "makeup_credits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "class_cancellations_site_id_session_date_idx" ON "class_cancellations"("site_id", "session_date");

-- CreateIndex
CREATE INDEX "class_cancellations_group_id_session_date_idx" ON "class_cancellations"("group_id", "session_date");

-- CreateIndex
CREATE UNIQUE INDEX "makeup_credits_used_attendance_id_key" ON "makeup_credits"("used_attendance_id");

-- CreateIndex
CREATE INDEX "makeup_credits_student_id_expires_on_idx" ON "makeup_credits"("student_id", "expires_on");

-- CreateIndex
CREATE UNIQUE INDEX "makeup_credits_cancellation_id_student_id_key" ON "makeup_credits"("cancellation_id", "student_id");

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_waived_by_id_fkey" FOREIGN KEY ("waived_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_cancellations" ADD CONSTRAINT "class_cancellations_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_cancellations" ADD CONSTRAINT "class_cancellations_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_cancellations" ADD CONSTRAINT "class_cancellations_group_schedule_id_fkey" FOREIGN KEY ("group_schedule_id") REFERENCES "group_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_cancellations" ADD CONSTRAINT "class_cancellations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_cancellations" ADD CONSTRAINT "class_cancellations_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_credits" ADD CONSTRAINT "makeup_credits_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_credits" ADD CONSTRAINT "makeup_credits_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_credits" ADD CONSTRAINT "makeup_credits_cancellation_id_fkey" FOREIGN KEY ("cancellation_id") REFERENCES "class_cancellations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_credits" ADD CONSTRAINT "makeup_credits_used_attendance_id_fkey" FOREIGN KEY ("used_attendance_id") REFERENCES "attendances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- Part 2 · raw SQL
-- =============================================================================

-- Sites: validity of makeup credits.
ALTER TABLE public.sites
  ADD CONSTRAINT sites_makeup_credit_days_chk CHECK (makeup_credit_days BETWEEN 1 AND 365);

-- Fee plans: ENROLLMENT_CYCLE is monthly (client rule) → no cycle_days any more.
-- (the old CHECK required cycle_days on ENROLLMENT_CYCLE: drop it before clearing the column)
ALTER TABLE public.fee_plans DROP CONSTRAINT fee_plans_billing_cycle_chk;
UPDATE public.fee_plans SET cycle_days = NULL WHERE billing_mode = 'ENROLLMENT_CYCLE';
ALTER TABLE public.fee_plans
  ADD CONSTRAINT fee_plans_billing_cycle_chk CHECK (
    billing_mode <> 'ENROLLMENT_CYCLE' OR cycle_days IS NULL
  );

-- Enrollments: one kind of discount (amount OR percent), with a reason and a plan; billing
-- anchor never before the start; periods counter in range.
ALTER TABLE public.enrollments DROP CONSTRAINT enrollments_discount_reason_chk;
ALTER TABLE public.enrollments
  ADD CONSTRAINT enrollments_discount_percent_chk CHECK (discount_percent BETWEEN 0 AND 100),
  ADD CONSTRAINT enrollments_one_discount_chk CHECK (discount_amount = 0 OR discount_percent = 0),
  ADD CONSTRAINT enrollments_discount_reason_chk CHECK (
    (discount_amount = 0 AND discount_percent = 0)
    OR (discount_reason IS NOT NULL AND fee_plan_id IS NOT NULL)
  ),
  ADD CONSTRAINT enrollments_billing_anchor_chk CHECK (billing_anchor_date >= start_date),
  ADD CONSTRAINT enrollments_billing_periods_chk CHECK (billing_periods_issued BETWEEN 0 AND 1200);

-- Inserts without an anchor (raw SQL, tools) start billing on the enrollment's start date.
-- The API always sends it.
CREATE OR REPLACE FUNCTION public.enrollments_billing_anchor_default()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  IF NEW.billing_anchor_date IS NULL THEN
    NEW.billing_anchor_date := NEW.start_date;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER enrollments_billing_anchor_default
  BEFORE INSERT ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.enrollments_billing_anchor_default();

-- Charges: net = amount − discount; amount_paid and status always agree; waivers carry who,
-- when and why; generated fee charges carry their period.
ALTER TABLE public.charges
  ADD CONSTRAINT charges_amount_max_chk CHECK (amount <= 99999.99),
  ADD CONSTRAINT charges_paid_le_net_chk CHECK (amount_paid <= amount - discount),
  ADD CONSTRAINT charges_status_pending_chk CHECK (status <> 'PENDING' OR amount_paid = 0),
  ADD CONSTRAINT charges_status_partial_chk CHECK (
    status <> 'PARTIALLY_PAID' OR (amount_paid > 0 AND amount_paid < amount - discount)
  ),
  ADD CONSTRAINT charges_status_paid_chk CHECK (status <> 'PAID' OR amount_paid = amount - discount),
  ADD CONSTRAINT charges_waived_chk CHECK (
    (status = 'WAIVED') = (waived_at IS NOT NULL)
    AND (waived_at IS NULL OR waived_reason IS NOT NULL)
  ),
  ADD CONSTRAINT charges_fee_period_chk CHECK (
    concept <> 'MONTHLY_FEE' OR enrollment_id IS NULL
    OR (period_start IS NOT NULL AND period_end IS NOT NULL)
  );

-- Payments: PEN, same cap as plan amounts.
ALTER TABLE public.payments
  ADD CONSTRAINT payments_currency_chk CHECK (currency = 'PEN'),
  ADD CONSTRAINT payments_amount_max_chk CHECK (amount <= 99999.99);

-- Allocations: same student on both sides and never more than the payment amount.
CREATE OR REPLACE FUNCTION public.payment_allocations_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
DECLARE
  pay_student uuid;
  pay_amount numeric(10, 2);
  charge_student uuid;
  total numeric(12, 2);
BEGIN
  SELECT student_id, amount INTO pay_student, pay_amount
    FROM public.payments WHERE id = NEW.payment_id;
  SELECT student_id INTO charge_student FROM public.charges WHERE id = NEW.charge_id;
  IF pay_student IS DISTINCT FROM charge_student THEN
    RAISE EXCEPTION 'payment_allocations: payment and charge belong to different students'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(amount), 0) INTO total
    FROM public.payment_allocations WHERE payment_id = NEW.payment_id AND id <> NEW.id;
  IF total + NEW.amount > pay_amount THEN
    RAISE EXCEPTION 'payment_allocations: allocations exceed the payment amount'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_allocations_guard
  BEFORE INSERT OR UPDATE ON public.payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.payment_allocations_guard();

-- Class cancellations: one live cancellation per group, day and slot (NULL slot = whole day).
CREATE UNIQUE INDEX class_cancellations_live_key
  ON public.class_cancellations (
    group_id, session_date, coalesce(group_schedule_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE revoked_at IS NULL;

ALTER TABLE public.class_cancellations
  ADD CONSTRAINT class_cancellations_reason_chk CHECK (length(btrim(reason)) >= 3),
  ADD CONSTRAINT class_cancellations_revoke_chk CHECK (
    (revoked_at IS NULL) = (revoke_reason IS NULL)
  );

-- Makeup credits: used ⇔ attendance + time; a used credit is never revoked.
ALTER TABLE public.makeup_credits
  ADD CONSTRAINT makeup_credits_used_chk CHECK ((used_at IS NULL) = (used_attendance_id IS NULL)),
  ADD CONSTRAINT makeup_credits_used_not_revoked_chk CHECK (
    used_at IS NULL OR revoked_at IS NULL
  );

-- RLS on the new tables (security.int.spec.ts) and no access for Supabase API roles.
ALTER TABLE public.class_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.makeup_credits ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.class_cancellations, public.makeup_credits FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.class_cancellations, public.makeup_credits FROM authenticated';
  END IF;
END
$$;
