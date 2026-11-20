'use client';

import { limaToday } from '@alq/shared';
import { CalendarDays, UserRound } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useStudentSchedule } from '@/lib/catalog/enrollments-api';
import { coachLabel, discountLabel, sortSlots, WEEKDAY_LABELS } from '@/lib/catalog/labels';
import { leaveBadge } from '@/lib/catalog/leave-form';
import { formatMoney } from '@/lib/format';

/** Weekly schedule = the student's open enrollments (B7 `GET /students/:id/schedule`). */
export function ChildSchedule({ studentId, showFees }: { studentId: string; showFees: boolean }) {
  const schedule = useStudentSchedule(studentId);
  const today = limaToday();
  return (
    <section className="space-y-3" aria-labelledby="child-schedule-title">
      <h2
        id="child-schedule-title"
        className="flex items-center gap-2 text-lg font-bold text-heading"
      >
        <CalendarDays aria-hidden="true" className="size-5" />
        Horario
      </h2>
      {schedule.isPending ? (
        <Spinner label="Cargando horario" />
      ) : schedule.isError ? (
        <Alert tone="error">
          <p>{errorMessage(schedule.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => schedule.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : schedule.data.items.length === 0 ? (
        <p className="text-sm text-muted">
          Todavía no tiene un grupo asignado. La academia lo matricula en su grupo.
        </p>
      ) : (
        <ul className="space-y-4">
          {schedule.data.items.map((item) => {
            const discount =
              showFees &&
              item.feePlan &&
              item.discountAmount !== null &&
              item.discountPercent !== null
                ? discountLabel(
                    { discountAmount: item.discountAmount, discountPercent: item.discountPercent },
                    formatMoney,
                  )
                : null;
            return (
              <li key={item.enrollmentId} className="space-y-2">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{item.group.name}</span>
                  {item.group.category ? <Badge tone="neutral">{item.group.category}</Badge> : null}
                  {item.status === 'PAUSED' ? (
                    <Badge tone="warning">Matrícula en pausa</Badge>
                  ) : null}
                  {leaveBadge(item.leave, today) ? (
                    <Badge tone="warning">{leaveBadge(item.leave, today)}</Badge>
                  ) : null}
                </p>
                <p className="flex items-center gap-2 text-sm font-semibold text-heading">
                  <UserRound aria-hidden="true" className="size-4 shrink-0 text-accent" />
                  {item.group.coachName
                    ? coachLabel(item.group.coachName)
                    : 'Profesor por confirmar'}
                </p>
                {item.schedules.length === 0 ? (
                  <p className="text-sm text-muted">El grupo todavía no tiene horario.</p>
                ) : (
                  <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line text-sm">
                    {sortSlots(item.schedules).map((slot) => (
                      <li
                        key={slot.id}
                        className="flex flex-wrap justify-between gap-x-4 px-3 py-2"
                      >
                        <span className="font-semibold text-ink">
                          {WEEKDAY_LABELS[slot.weekday]}
                        </span>
                        <span className="text-ink tabular-nums">
                          {slot.startTime}–{slot.endTime}
                          {slot.location ? (
                            <span className="text-muted"> · {slot.location}</span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {item.status === 'PAUSED' ? (
                  <p className="text-sm text-muted">
                    Mientras la matrícula está en pausa no tiene clases ni se generan cuotas.
                  </p>
                ) : null}
                {leaveBadge(item.leave, today) ? (
                  <p className="text-sm text-muted">
                    Durante el descanso no tiene clases y su QR no registra asistencia.
                    {showFees && item.feePlan?.billingMode === 'ENROLLMENT_CYCLE'
                      ? ' Sus fechas de pago se corren esos días.'
                      : ''}
                  </p>
                ) : null}
                {showFees && item.feePlan ? (
                  <p className="text-sm text-muted">
                    Cuota: {item.feePlan.name} · {formatMoney(item.feePlan.amount)}
                    {discount ? ` (descuento ${discount})` : ''}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
