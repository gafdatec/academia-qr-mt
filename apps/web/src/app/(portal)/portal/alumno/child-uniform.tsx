'use client';

import { Shirt } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatCalendarDate } from '@/lib/people/labels';
import { UNIFORM_STATUS_LABELS, UNIFORM_STATUS_TONES } from '@/lib/people/uniform-form';
import { useStudentUniform } from '@/lib/people/uniforms-api';

/**
 * F15: the family sees whether the uniform was handed over (B13, read-only, without the
 * academy's internal notes). Nothing is shown when no uniform was charged or delivered.
 */
export function ChildUniform({ studentId }: { studentId: string }) {
  const uniform = useStudentUniform(studentId);
  if (!uniform.data || uniform.data.status === 'NONE') return null;
  const live = uniform.data.deliveries.find((d) => d.revokedAt === null);
  return (
    <section className="space-y-2" aria-labelledby="child-uniform-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="child-uniform-title"
          className="flex items-center gap-2 text-lg font-bold text-heading"
        >
          <Shirt aria-hidden="true" className="size-5" />
          Uniforme
        </h2>
        <Badge tone={UNIFORM_STATUS_TONES[uniform.data.status]}>
          {UNIFORM_STATUS_LABELS[uniform.data.status]}
        </Badge>
      </div>
      {uniform.data.status === 'PENDING' ? (
        <p className="text-sm text-muted">
          La academia aún no registra la entrega
          {uniform.data.pendingCharges.length > 0
            ? ` de: ${uniform.data.pendingCharges.map((c) => c.description).join(', ')}`
            : ''}
          .
        </p>
      ) : null}
      {live ? (
        <p className="text-sm text-ink">
          Entregado el {formatCalendarDate(live.deliveredOn)}: {live.items}
          {live.receivedBy ? ` · recibió ${live.receivedBy}` : ''}.
        </p>
      ) : null}
    </section>
  );
}
