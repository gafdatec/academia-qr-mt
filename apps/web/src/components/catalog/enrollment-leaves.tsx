'use client';

import { addDaysIso, type EnrollmentDto, type LeaveDto, leaveDays } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Ban, ChevronDown, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { ReasonDialog } from '@/components/billing/reason-dialog';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  daysLabel,
  endEarlySchema,
  isOpenLeave,
  LEAVE_STATE_LABELS,
  LEAVE_STATE_TONES,
} from '@/lib/catalog/leave-form';
import { useCancelLeave, useEndLeaveEarly, useLeaves } from '@/lib/catalog/leaves-api';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { formatCalendarDate } from '@/lib/people/labels';
import { leaveDoneMessage } from './leave-dialog';

/**
 * F15 history of the leaves of one enrollment (loaded on demand) with "Terminar antes" and
 * "Anular" for the ones still open. Both give the days not used back to the payment dates.
 */
export function EnrollmentLeaves({
  enrollment,
  canWrite,
  onDone,
}: {
  enrollment: EnrollmentDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const [open, setOpen] = useState(enrollment.leave !== null);
  // A leave just registered (or found on a re-read) opens the history.
  const current = enrollment.leave?.id ?? null;
  useEffect(() => {
    if (current) setOpen(true);
  }, [current]);
  const leaves = useLeaves(enrollment.id, open);
  const [ending, setEnding] = useState<LeaveDto | null>(null);
  const [cancelling, setCancelling] = useState<LeaveDto | null>(null);
  const cancel = useCancelLeave();

  return (
    <div className="space-y-2">
      <Button size="sm" variant="link" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ChevronDown aria-hidden="true" className={open ? 'rotate-180' : undefined} />
        Descansos
      </Button>
      {!open ? null : leaves.isPending ? (
        <Spinner label="Cargando descansos" />
      ) : leaves.isError ? (
        <Alert tone="error">{errorMessage(leaves.error)}</Alert>
      ) : leaves.data.length === 0 ? (
        <p className="text-sm text-muted">No registra descansos.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line text-sm">
          {leaves.data.map((leave) => (
            <li key={leave.id} className="flex flex-wrap items-start gap-2 p-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="flex flex-wrap items-center gap-2 text-ink">
                  <span className={leave.state === 'CANCELLED' ? 'line-through' : 'font-semibold'}>
                    {formatCalendarDate(leave.startDate)} al {formatCalendarDate(leave.endDate)}
                  </span>
                  <Badge tone={LEAVE_STATE_TONES[leave.state]}>
                    {LEAVE_STATE_LABELS[leave.state]}
                  </Badge>
                </p>
                <p className="text-muted">
                  {daysLabel(leave.days)}
                  {leave.shiftDays > 0
                    ? ` · vencimientos corridos ${daysLabel(leave.shiftDays)}`
                    : ' · sin cambio de fechas de pago'}
                  {leave.reason ? ` · ${leave.reason}` : ''}
                </p>
              </div>
              {canWrite && isOpenLeave(leave) ? (
                <div className="flex flex-wrap gap-1">
                  {leave.days > 1 ? (
                    <Button size="sm" variant="ghost" onClick={() => setEnding(leave)}>
                      <Undo2 aria-hidden="true" />
                      Terminar antes
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      cancel.reset();
                      setCancelling(leave);
                    }}
                  >
                    <Ban aria-hidden="true" />
                    Anular
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canWrite ? (
        <>
          <EndEarlyDialog
            leave={ending}
            enrollment={enrollment}
            onClose={() => setEnding(null)}
            onDone={(message) => {
              setEnding(null);
              onDone(message);
            }}
          />
          <ReasonDialog
            open={cancelling !== null}
            title="Anular descanso"
            confirmLabel="Anular descanso"
            hint="Queda en la auditoría. Ejemplo: se registró en la matrícula equivocada."
            pending={cancel.isPending}
            error={cancel.error}
            onClose={() => setCancelling(null)}
            onConfirm={(reason) => {
              if (!cancelling) return;
              cancel.mutate(
                { leaveId: cancelling.id, input: { reason } },
                {
                  onSuccess: (result) => {
                    setCancelling(null);
                    onDone(
                      `Se anuló el descanso del ${formatCalendarDate(result.leave.startDate)}.${result.leave.shiftDays > 0 || cancelling.shiftDays > 0 ? ' Las fechas de pago volvieron a las de antes.' : ''}`,
                    );
                  },
                },
              );
            }}
          >
            {cancelling ? (
              <p>
                El descanso del {formatCalendarDate(cancelling.startDate)} al{' '}
                {formatCalendarDate(cancelling.endDate)} quedará anulado
                {cancelling.shiftDays > 0
                  ? ` y sus vencimientos vuelven ${daysLabel(cancelling.shiftDays)} atrás`
                  : ''}
                . Se conserva en el historial.
              </p>
            ) : null}
          </ReasonDialog>
        </>
      ) : null}
    </div>
  );
}

function EndEarlyDialog({
  leave,
  enrollment,
  onClose,
  onDone,
}: {
  leave: LeaveDto | null;
  enrollment: EnrollmentDto;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const end = useEndLeaveEarly();
  const range = leave ?? { startDate: '2000-01-01', endDate: '2000-01-02' };
  const schema = useMemo(
    () => endEarlySchema({ startDate: range.startDate, endDate: range.endDate }),
    [range.startDate, range.endDate],
  );
  const form = useForm<{ lastDay: string }>({
    resolver: zodResolver(schema),
    defaultValues: { lastDay: range.startDate },
  });
  const { reset, register, formState, watch } = form;
  const { reset: resetEnd } = end;

  useEffect(() => {
    if (!leave) return;
    reset({ lastDay: leave.startDate });
    resetEnd();
  }, [leave, reset, resetEnd]);

  const lastDay = watch('lastDay');
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(lastDay) && lastDay >= range.startDate && lastDay < range.endDate;
  const back = valid
    ? leaveDays(range.startDate, range.endDate) - leaveDays(range.startDate, lastDay)
    : 0;

  const onSubmit = form.handleSubmit((data) => {
    if (!leave) return;
    end.mutate(
      { leaveId: leave.id, input: { lastDay: data.lastDay } },
      {
        onSuccess: (result) => onDone(leaveDoneMessage(enrollment, result)),
        onError: (error) => applyApiFieldErrors(error, form.setError, ['lastDay']),
      },
    );
  });

  return (
    <Modal
      open={leave !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Terminar descanso antes"
      size="sm"
      dismissible={!end.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={end.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="leave-end-form" disabled={end.isPending}>
            {end.isPending ? <Spinner /> : null}
            Terminar descanso
          </Button>
        </>
      }
    >
      <form id="leave-end-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {end.error ? <Alert tone="error">{errorMessage(end.error)}</Alert> : null}
        <FormField
          id="leave-last-day"
          label="Último día de descanso"
          hint="Desde el día siguiente vuelve a tener clase y su QR registra asistencia."
          error={formState.errors.lastDay?.message}
        >
          {(c) => (
            <Input
              {...c}
              {...register('lastDay')}
              type="date"
              min={range.startDate}
              max={addDaysIso(range.endDate, -1)}
            />
          )}
        </FormField>
        {valid && leave && leave.shiftDays > 0 ? (
          <p role="status" className="rounded-lg bg-mist px-3 py-2 text-sm text-ink">
            Se devuelven <strong>{daysLabel(back)}</strong>: sus vencimientos vuelven a correrse
            esos días antes.
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
