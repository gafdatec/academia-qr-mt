'use client';

import {
  type AttendancePersonRef,
  type AttendanceStatusName,
  limaToday,
  type MakeupCreditDto,
} from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useRef } from 'react';
import { type UseFormRegisterReturn, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useCreateAttendance, useMakeupCredits } from '@/lib/attendance/attendance-api';
import {
  type ManualFormData,
  manualFormSchema,
  oldestManualDate,
  toManualPayload,
} from '@/lib/attendance/attendance-form';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { ATTENDANCE_STATUS_LABELS, STATUS_CHOICES } from '@/lib/attendance/labels';
import { useGroupOptions } from '@/lib/catalog/groups-api';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { formatCalendarDate, fullName } from '@/lib/people/labels';

interface ManualFormInput {
  groupId: string;
  sessionDate: string;
  status: AttendanceStatusName;
  notes: string;
  makeupCreditId: string;
  makeup: boolean;
}

export interface ManualAttendanceTarget {
  student: AttendancePersonRef;
  /** Roll call: the group and day are fixed. */
  group?: { id: string; name: string };
  date?: string;
  /** Scanner: groups of this site to choose from (the scanner's site = the student's). */
  siteId?: string;
  /** Group suggested first (today's class of the student). */
  defaultGroupId?: string;
  status?: AttendanceStatusName;
  /** The student has makeup credits (B10): offer a makeup class. */
  allowMakeup?: boolean;
}

/** Usable credit on `date`: AVAILABLE and not expired. */
export function usableCredits(credits: readonly MakeupCreditDto[], date: string) {
  return credits.filter((c) => c.state === 'AVAILABLE' && c.expiresOn >= date);
}

/**
 * Manual record (B8 `POST /attendance`): no QR, a class of another day, an excused absence, or
 * a makeup class with a credit (B10). Reason mandatory (audited). The `clientRef` stays the same
 * while group and day do not change, so a retry after a network error never records twice.
 */
export function ManualAttendanceDialog({
  target,
  onClose,
  onDone,
}: {
  target: ManualAttendanceTarget | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const create = useCreateAttendance();
  const today = limaToday();
  const schema = useMemo(() => manualFormSchema(today), [today]);
  const form = useForm<ManualFormInput, unknown, ManualFormData>({
    resolver: zodResolver(schema),
  });
  const { reset, register, formState, watch, setValue } = form;
  const { reset: resetCreate } = create;
  const attempt = useRef<{ key: string; clientRef: string } | null>(null);

  const fixedGroup = target?.group ?? null;
  const groups = useGroupOptions(
    target?.siteId ?? '',
    target !== null && !fixedGroup && !!target?.siteId,
  );
  const makeup = watch('makeup');
  const date = watch('sessionDate') ?? today;
  const credits = useMakeupCredits(target?.allowMakeup && makeup ? target.student.id : null);
  const usable = usableCredits(credits.data ?? [], date);

  useEffect(() => {
    if (!target) return;
    attempt.current = null;
    reset({
      groupId: target.group?.id ?? target.defaultGroupId ?? '',
      sessionDate: target.date ?? today,
      status: target.status ?? 'PRESENT',
      notes: '',
      makeupCreditId: '',
      makeup: false,
    });
    resetCreate();
  }, [target, today, reset, resetCreate]);

  const loadedGroups = groups.data;
  useEffect(() => {
    // A native <select> drops a value its options do not have yet: set it again once loaded.
    const wanted = form.getValues('groupId');
    if (loadedGroups && wanted) setValue('groupId', wanted);
  }, [loadedGroups, form, setValue]);

  useEffect(() => {
    // The first usable credit is chosen by default; none = no credit (the form explains it).
    if (makeup) setValue('makeupCreditId', usable[0]?.id ?? '');
    else setValue('makeupCreditId', '');
  }, [makeup, usable[0]?.id, setValue]);

  const onSubmit = form.handleSubmit((data) => {
    if (!target) return;
    const key = `${data.groupId}|${data.sessionDate}|${data.makeupCreditId}`;
    if (attempt.current?.key !== key) attempt.current = { key, clientRef: uuidv7() };
    const name = fullName(target.student);
    create.mutate(toManualPayload(target.student.id, data, attempt.current.clientRef), {
      onSuccess: (row) =>
        onDone(
          `Se registró ${ATTENDANCE_STATUS_LABELS[row.status].toLowerCase()} de ${name} en ${row.group.name} (${formatCalendarDate(row.sessionDate)}).`,
        ),
      onError: (error) =>
        applyApiFieldErrors(error, form.setError, ['groupId', 'sessionDate', 'status', 'notes']),
    });
  });

  const pending = create.isPending;
  const groupOptions = groups.data?.items ?? [];
  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Registrar asistencia manual"
      description={target ? fullName(target.student) : undefined}
      size="sm"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="manual-attendance-form"
            disabled={pending || (makeup && usable.length === 0)}
          >
            {pending ? <Spinner /> : null}
            Registrar
          </Button>
        </>
      }
    >
      <form id="manual-attendance-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {create.error ? <Alert tone="error">{errorMessage(create.error)}</Alert> : null}
        {fixedGroup ? (
          <p className="text-sm text-ink">
            Grupo <strong>{fixedGroup.name}</strong> · {formatCalendarDate(target?.date ?? today)}
          </p>
        ) : (
          <>
            {target?.allowMakeup ? (
              <Checkbox
                label="Clase de recuperación (usa un crédito de una clase cancelada)"
                {...register('makeup')}
              />
            ) : null}
            <FormField
              id="manual-group"
              label="Grupo"
              hint={
                makeup
                  ? 'Cualquier grupo activo del local.'
                  : 'Un grupo en el que está matriculado.'
              }
              error={formState.errors.groupId?.message}
            >
              {(c) => (
                <Select {...c} {...register('groupId')} disabled={groups.isPending}>
                  <option value="">Elige el grupo</option>
                  {groupOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            {groups.isError ? <Alert tone="error">{errorMessage(groups.error)}</Alert> : null}
            <FormField
              id="manual-date"
              label="Día de la clase"
              error={formState.errors.sessionDate?.message}
            >
              {(c) => (
                <Input
                  {...c}
                  {...register('sessionDate')}
                  type="date"
                  min={oldestManualDate(today)}
                  max={today}
                />
              )}
            </FormField>
            {makeup ? (
              <MakeupCreditField
                loading={credits.isPending}
                loadError={credits.error}
                credits={usable}
                register={register('makeupCreditId')}
                error={formState.errors.makeupCreditId?.message}
              />
            ) : null}
          </>
        )}
        <FormField id="manual-status" label="Estado" error={formState.errors.status?.message}>
          {(c) => (
            <Select {...c} {...register('status')}>
              {STATUS_CHOICES.map((s) => (
                <option key={s} value={s} disabled={makeup && s !== 'PRESENT' && s !== 'LATE'}>
                  {ATTENDANCE_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField
          id="manual-notes"
          label="Motivo"
          hint="Queda en la auditoría. Ejemplo: olvidó su celular, se registró en la lista."
          error={formState.errors.notes?.message}
        >
          {(c) => <Input {...c} {...register('notes')} maxLength={500} />}
        </FormField>
      </form>
    </Modal>
  );
}

function MakeupCreditField({
  loading,
  loadError,
  credits,
  register,
  error,
}: {
  loading: boolean;
  loadError: unknown;
  credits: MakeupCreditDto[];
  register: UseFormRegisterReturn;
  error: string | undefined;
}) {
  if (loading) return <Spinner label="Cargando créditos" />;
  if (loadError) return <Alert tone="error">{errorMessage(loadError)}</Alert>;
  if (credits.length === 0) {
    return (
      <Alert tone="info">
        <p>No tiene créditos de recuperación disponibles para ese día.</p>
      </Alert>
    );
  }
  return (
    <FormField id="manual-credit" label="Crédito de recuperación" error={error}>
      {(c) => (
        <Select {...c} {...register}>
          {credits.map((credit) => (
            <option key={credit.id} value={credit.id}>
              {credit.cancellation.groupName} · clase del{' '}
              {formatCalendarDate(credit.cancellation.sessionDate)} · vence el{' '}
              {formatCalendarDate(credit.expiresOn)}
            </option>
          ))}
        </Select>
      )}
    </FormField>
  );
}
