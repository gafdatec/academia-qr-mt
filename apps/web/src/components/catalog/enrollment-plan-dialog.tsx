'use client';

import type { EnrollmentDto, FeePlanRef } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo } from 'react';
import { FormProvider, type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  type EnrollmentPlanFormData,
  type EnrollmentPlanFormInput,
  enrollmentPlanFormSchema,
  enrollmentPlanValues,
  toEnrollmentPlanPayload,
} from '@/lib/catalog/enrollment-form';
import { useUpdateEnrollment } from '@/lib/catalog/enrollments-api';
import { useFeePlanOptions } from '@/lib/catalog/fee-plans-api';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { DiscountFields } from './discount-fields';

const FIELDS: Path<EnrollmentPlanFormInput>[] = [
  'feePlanId',
  'discountKind',
  'discountPercent',
  'discountAmount',
  'discountReason',
];

/** Active plans of the site, plus the enrollment's current plan when it was archived. */
export function planChoices(active: readonly FeePlanRef[], current: FeePlanRef | null) {
  if (!current || active.some((p) => p.id === current.id)) return [...active];
  return [current, ...active];
}

/** Change of plan and/or discount; applies to the fees issued from now on (B10). */
export function EnrollmentPlanDialog({
  enrollment,
  onClose,
  onDone,
}: {
  /** `null` = closed. */
  enrollment: EnrollmentDto | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const update = useUpdateEnrollment();
  const options = useFeePlanOptions(enrollment?.site.id ?? '', enrollment !== null);
  const plans = useMemo(
    () => planChoices(options.data?.items ?? [], enrollment?.feePlan ?? null),
    [options.data, enrollment],
  );
  const schema = useMemo(
    () => enrollmentPlanFormSchema((id) => plans.find((p) => p.id === id)?.amount ?? null),
    [plans],
  );
  const form = useForm<EnrollmentPlanFormInput, unknown, EnrollmentPlanFormData>({
    resolver: zodResolver(schema),
    defaultValues: enrollment ? enrollmentPlanValues(enrollment) : undefined,
  });
  const { reset } = form;
  const { reset: resetUpdate } = update;

  useEffect(() => {
    if (!enrollment) return;
    reset(enrollmentPlanValues(enrollment));
    resetUpdate();
  }, [enrollment, reset, resetUpdate]);

  const onSubmit = form.handleSubmit((data) => {
    if (!enrollment) return;
    const input = toEnrollmentPlanPayload(enrollment, data);
    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }
    update.mutate(
      { id: enrollment.id, input },
      {
        onSuccess: () =>
          onDone(
            `Se actualizó la cuota de ${enrollment.student.firstName} en ${enrollment.group.name}. Rige para las próximas cuotas.`,
          ),
        onError: (error) => applyApiFieldErrors(error, form.setError, FIELDS),
      },
    );
  });

  const pending = update.isPending;
  return (
    <Modal
      open={enrollment !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Cambiar plan o descuento"
      description="Las cuotas ya emitidas no cambian; el cambio rige desde la próxima cuota."
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="enrollment-plan-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Guardar
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form id="enrollment-plan-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {update.error ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
          {options.isError ? <Alert tone="error">{errorMessage(options.error)}</Alert> : null}
          <DiscountFields idPrefix="enrollment-plan" plans={plans} loading={options.isPending} />
        </form>
      </FormProvider>
    </Modal>
  );
}
