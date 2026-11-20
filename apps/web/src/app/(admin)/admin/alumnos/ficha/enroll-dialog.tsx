'use client';

import { limaToday, type StudentDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo } from 'react';
import { FormProvider, type Path, useForm, useWatch } from 'react-hook-form';
import { DiscountFields } from '@/components/catalog/discount-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  type EnrollmentCreateFormData,
  type EnrollmentCreateFormInput,
  enrollmentCreateFormSchema,
  newEnrollmentValues,
  toEnrollmentCreatePayload,
} from '@/lib/catalog/enrollment-form';
import { useCreateEnrollment } from '@/lib/catalog/enrollments-api';
import { useFeePlanOptions } from '@/lib/catalog/fee-plans-api';
import { useGroupOptions } from '@/lib/catalog/groups-api';
import {
  birthYearsLabel,
  isGroupFull,
  isInCategory,
  occupancyLabel,
  paymentDayLabel,
  scheduleSummary,
} from '@/lib/catalog/labels';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { formatCalendarDate, fullName } from '@/lib/people/labels';

const FIELDS = Object.keys(
  newEnrollmentValues('2026-01-01', '2026-01-01'),
) as Path<EnrollmentCreateFormInput>[];

/** Enrolls the student in a group of HIS site, with an optional plan and discount (B7/B10). */
export function EnrollDialog({
  student,
  open,
  onClose,
  onDone,
}: {
  student: StudentDto;
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const create = useCreateEnrollment();
  const groups = useGroupOptions(student.site.id, open);
  const plans = useFeePlanOptions(student.site.id, open);
  const planList = useMemo(() => plans.data?.items ?? [], [plans.data]);
  const today = limaToday();
  const minStart = student.enrollmentDate;
  const schema = useMemo(
    () =>
      enrollmentCreateFormSchema({
        minStart,
        today,
        planAmountOf: (id) => planList.find((p) => p.id === id)?.amount ?? null,
      }),
    [minStart, today, planList],
  );
  const form = useForm<EnrollmentCreateFormInput, unknown, EnrollmentCreateFormData>({
    resolver: zodResolver(schema),
    defaultValues: newEnrollmentValues(today, minStart),
  });
  const { reset, register, formState, control } = form;
  const { reset: resetCreate } = create;
  const [groupId, feePlanId, startDate, useAnchor, anchor] = useWatch({
    control,
    name: ['groupId', 'feePlanId', 'startDate', 'useAnchor', 'billingAnchorDate'],
  });

  useEffect(() => {
    if (!open) return;
    reset(newEnrollmentValues(today, minStart));
    resetCreate();
  }, [open, today, minStart, reset, resetCreate]);

  const group = groups.data?.items.find((g) => g.id === groupId) ?? null;
  const outOfCategory = group !== null && !isInCategory(student.birthDate, group);
  const firstDue = useAnchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? anchor : startDate;
  // The preview follows the academy rule (B10): monthly from the anchor day.
  const monthly = planList.find((p) => p.id === feePlanId)?.billingMode === 'ENROLLMENT_CYCLE';

  const onSubmit = form.handleSubmit((data) => {
    create.mutate(toEnrollmentCreatePayload(student.id, data), {
      onSuccess: (saved) =>
        onDone(`${fullName(student)} quedó matriculado en ${saved.group.name}.`),
      onError: (error) => applyApiFieldErrors(error, form.setError, FIELDS),
    });
  });

  const errors = formState.errors;
  const pending = create.isPending;
  const loadError = groups.error ?? plans.error;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={`Matricular a ${fullName(student)}`}
      description={`Grupos y planes del local ${student.site.code}. Para cambiar de grupo, finaliza la matrícula actual y crea una nueva.`}
      size="lg"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="enroll-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Matricular
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form id="enroll-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {create.error ? <Alert tone="error">{errorMessage(create.error)}</Alert> : null}
          {loadError ? <Alert tone="error">{errorMessage(loadError)}</Alert> : null}
          <FormField
            id="enroll-group"
            label="Grupo"
            hint={
              group
                ? `${scheduleSummary(group.schedules)} · ${occupancyLabel(group)}${birthYearsLabel(group) ? ` · nacidos ${birthYearsLabel(group)}` : ''}`
                : groups.data && groups.data.items.length === 0
                  ? 'Este local no tiene grupos activos. Créalos en Grupos y horarios.'
                  : undefined
            }
            error={errors.groupId?.message}
          >
            {(c) => (
              <Select {...c} {...register('groupId')} disabled={groups.isPending}>
                <option value="">
                  {groups.isPending ? 'Cargando grupos…' : 'Elige el grupo…'}
                </option>
                {(groups.data?.items ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                    {isGroupFull(g) ? ' (sin cupos)' : ''}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          {group && isGroupFull(group) ? (
            <Alert tone="error">
              <p>El grupo no tiene cupos libres. Elige otro o amplía sus cupos.</p>
            </Alert>
          ) : null}
          {outOfCategory ? (
            <div className="rounded-lg border border-warning/30 bg-warning-soft p-3">
              <Checkbox
                {...register('allowOutOfCategory')}
                label="Matricular fuera de su categoría"
                hint={`Nació en ${student.birthDate.slice(0, 4)} y el grupo es para nacidos ${birthYearsLabel(group) ?? ''}. Queda registrado en la auditoría.`}
              />
              {errors.allowOutOfCategory?.message ? (
                <p className="text-sm font-medium text-danger">
                  {errors.allowOutOfCategory.message}
                </p>
              ) : null}
            </div>
          ) : null}
          <FormField
            id="enroll-start"
            label="Fecha de inicio"
            hint={`Desde su inscripción (${formatCalendarDate(minStart)}). Su primera cuota vence ese día.`}
            error={errors.startDate?.message}
          >
            {(c) => <Input {...c} {...register('startDate')} type="date" min={minStart} />}
          </FormField>
          <DiscountFields idPrefix="enroll" plans={planList} loading={plans.isPending} />
          <div className="space-y-2 rounded-lg border border-line p-3">
            <Checkbox
              {...register('useAnchor')}
              label="Ya pagó este mes fuera del sistema"
              hint="Para alumnos que vienen del Excel: la primera cuota del sistema será la de su próximo pago."
            />
            {useAnchor ? (
              <FormField
                id="enroll-anchor"
                label="Fecha de su próximo pago"
                error={errors.billingAnchorDate?.message}
              >
                {(c) => (
                  <Input {...c} {...register('billingAnchorDate')} type="date" min={startDate} />
                )}
              </FormField>
            ) : null}
            {monthly && /^\d{4}-\d{2}-\d{2}$/.test(firstDue) ? (
              <p className="text-sm text-muted" aria-live="polite">
                Primera cuota: {formatCalendarDate(firstDue)}. Después paga el{' '}
                {paymentDayLabel(firstDue)}.
              </p>
            ) : null}
          </div>
        </form>
      </FormProvider>
    </Modal>
  );
}
