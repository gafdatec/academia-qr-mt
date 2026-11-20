'use client';

import type { MakeupCreditState } from '@alq/shared';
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
 * Makeup classes (B10): one per class the academy cancelled. The family only reads them; they
 * are used at the site when staff record the attendance of another class.
 */
export function ChildCredits({ studentId }: { studentId: string }) {
  const credits = useMakeupCredits(studentId);
  const available = credits.data?.filter((c) => c.state === 'AVAILABLE').length ?? 0;
  return (
    <section className="space-y-3" aria-labelledby="child-credits-title">
      <h2
        id="child-credits-title"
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
          No tiene. Si la academia cancela una clase de su grupo, aquí aparecerá la clase de
          recuperación.
        </p>
      ) : (
        <>
          <p className="text-sm text-ink">
            {available === 0
              ? 'Ninguna disponible ahora.'
              : available === 1
                ? '1 disponible. Para usarla, avisa en el local el día que asista a otra clase.'
                : `${available} disponibles. Para usarlas, avisa en el local el día que asista a otra clase.`}
          </p>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line text-sm">
            {credits.data.slice(0, 10).map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">
                    Clase cancelada: {c.cancellation.groupName} ·{' '}
                    {formatCalendarDate(c.cancellation.sessionDate)}
                  </span>
                  <span className="block text-muted">
                    {c.state === 'AVAILABLE'
                      ? `Úsala hasta el ${formatCalendarDate(c.expiresOn)}`
                      : c.state === 'USED' && c.usedAt
                        ? 'Ya se recuperó'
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
