'use client';

import type { MakeupCreditState, StudentDto } from '@alq/shared';
import { CalendarClock } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useMakeupCredits } from '@/lib/attendance/attendance-api';
import { formatCalendarDate } from '@/lib/people/labels';

const STATE_LABELS: Record<MakeupCreditState, string> = {
  AVAILABLE: 'Disponible',
  USED: 'Usada',
  EXPIRED: 'Vencida',
  REVOKED: 'Anulada',
};

const STATE_TONES = {
  AVAILABLE: 'success',
  USED: 'neutral',
  EXPIRED: 'muted',
  REVOKED: 'muted',
} as const satisfies Record<MakeupCreditState, 'success' | 'neutral' | 'muted'>;

/**
 * Makeup classes (B10): one per class cancelled by the academy. They are used from the scanner
 * or the manual record ("clase de recuperación"); the payment date never moves.
 */
export function StudentCredits({ student }: { student: StudentDto }) {
  const credits = useMakeupCredits(student.id);
  const available = credits.data?.filter((c) => c.state === 'AVAILABLE') ?? [];
  return (
    <section className="space-y-3" aria-labelledby="student-credits-title">
      <h2
        id="student-credits-title"
        className="flex items-center gap-2 text-lg font-bold text-heading"
      >
        <CalendarClock aria-hidden="true" className="size-5" />
        Clases de recuperación
      </h2>
      {credits.isPending ? (
        <Spinner label="Cargando clases de recuperación" />
      ) : credits.isError ? (
        <Alert tone="error">
          <p>{errorMessage(credits.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => credits.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : credits.data.length === 0 ? (
        <p className="text-sm text-muted">
          No tiene. Se generan cuando la academia cancela una clase de su grupo.
        </p>
      ) : (
        <>
          <p className="text-sm text-ink">
            {available.length === 0
              ? 'Ninguna disponible ahora.'
              : available.length === 1
                ? '1 disponible: se usa al registrar su asistencia en otra clase del local.'
                : `${available.length} disponibles: se usan al registrar su asistencia en otra clase del local.`}
          </p>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line text-sm">
            {credits.data.slice(0, 10).map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">
                    {c.cancellation.groupName} · {formatCalendarDate(c.cancellation.sessionDate)}
                  </span>
                  <span className="block text-muted">
                    {c.state === 'AVAILABLE'
                      ? `Vence el ${formatCalendarDate(c.expiresOn)}`
                      : c.cancellation.reason}
                  </span>
                </span>
                <Badge tone={STATE_TONES[c.state]}>{STATE_LABELS[c.state]}</Badge>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
