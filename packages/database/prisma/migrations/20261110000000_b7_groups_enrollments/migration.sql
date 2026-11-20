-- =============================================================================
-- B7 · groups, schedules, fee plans and enrollments (raw SQL only: Prisma ignores these when
-- diffing, schema.prisma is unchanged). No new tables (RLS already enabled in B2).
-- =============================================================================

-- An OPEN enrollment (ACTIVE or PAUSED) holds a place: at most one per student and group.
-- Replaces the B2 index, which only covered ACTIVE.
DROP INDEX IF EXISTS public.enrollments_active_student_group_key;
CREATE UNIQUE INDEX enrollments_open_student_group_key
  ON public.enrollments (student_id, group_id) WHERE status IN ('ACTIVE', 'PAUSED');

ALTER TABLE public.groups
  ADD CONSTRAINT groups_birth_year_range_chk CHECK (
    (min_birth_year IS NULL OR min_birth_year BETWEEN 1950 AND 2100)
    AND (max_birth_year IS NULL OR max_birth_year BETWEEN 1950 AND 2100)
  ),
  ADD CONSTRAINT groups_capacity_max_chk CHECK (capacity IS NULL OR capacity <= 500);

-- Wall-clock slots of 15 minutes to 6 hours (the API also rejects overlaps per group).
ALTER TABLE public.group_schedules
  ADD CONSTRAINT group_schedules_duration_chk CHECK (
    end_time - start_time BETWEEN INTERVAL '15 minutes' AND INTERVAL '6 hours'
  );

-- Billing fields must match the billing mode (same rules as billingRuleErrors in @alq/shared).
ALTER TABLE public.fee_plans
  ADD CONSTRAINT fee_plans_currency_chk CHECK (currency = 'PEN'),
  ADD CONSTRAINT fee_plans_amount_max_chk CHECK (amount <= 99999.99),
  ADD CONSTRAINT fee_plans_cycle_days_max_chk CHECK (cycle_days IS NULL OR cycle_days <= 366),
  ADD CONSTRAINT fee_plans_sessions_max_chk CHECK (sessions_per_cycle IS NULL OR sessions_per_cycle <= 100),
  ADD CONSTRAINT fee_plans_billing_calendar_chk CHECK (
    billing_mode <> 'CALENDAR_MONTH' OR (due_day IS NOT NULL AND cycle_days IS NULL)
  ),
  ADD CONSTRAINT fee_plans_billing_due_day_chk CHECK (
    due_day IS NULL OR billing_mode = 'CALENDAR_MONTH'
  ),
  ADD CONSTRAINT fee_plans_billing_cycle_chk CHECK (
    billing_mode <> 'ENROLLMENT_CYCLE' OR cycle_days IS NOT NULL
  ),
  ADD CONSTRAINT fee_plans_billing_package_chk CHECK (
    billing_mode <> 'SESSION_PACKAGE' OR sessions_per_cycle IS NOT NULL
  );

-- ENDED <=> end date; a discount needs a reason and a fee plan.
ALTER TABLE public.enrollments
  ADD CONSTRAINT enrollments_end_date_status_chk CHECK ((status = 'ENDED') = (end_date IS NOT NULL)),
  ADD CONSTRAINT enrollments_discount_max_chk CHECK (discount_amount <= 99999.99),
  ADD CONSTRAINT enrollments_discount_reason_chk CHECK (
    discount_amount = 0 OR (discount_reason IS NOT NULL AND fee_plan_id IS NOT NULL)
  );
