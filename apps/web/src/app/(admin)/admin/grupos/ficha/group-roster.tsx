'use client';

import { type EnrollmentDto, type GroupDto, limaToday } from '@alq/shared';
import Link from 'next/link';
import { useState } from 'react';
import {
  type EnrollmentAction,
  EnrollmentActionDialogs,
  EnrollmentMenu,
} from '@/components/catalog/enrollment-actions';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useEnrollments } from '@/lib/catalog/enrollments-api';
import {
  discountLabel,
  ENROLLMENT_STATUS_LABELS,
  ENROLLMENT_STATUS_TONES,
} from '@/lib/catalog/labels';
import { formatMoney } from '@/lib/format';
import { ageOn, formatAge, formatCalendarDate, fullName } from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';

/** Students of the group (open enrollments; "Ver finalizadas" adds the ended ones). */
export function GroupRoster({
  group,
  canWrite,
  onDone,
}: {
  group: GroupDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const [showEnded, setShowEnded] = useState(false);
  const [action, setAction] = useState<EnrollmentAction | null>(null);
  const list = useEnrollments({ groupId: group.id, status: showEnded ? 'ALL' : 'OPEN' });
  const today = limaToday();

  return (
    <section data-tour="group-roster" aria-labelledby="group-roster" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="group-roster" className="text-lg font-bold text-heading">
          Alumnos matriculados
        </h2>
        <Checkbox
          label="Ver finalizadas"
          checked={showEnded}
          onChange={(event) => setShowEnded(event.target.checked)}
        />
      </div>
      <p className="text-sm text-muted">
        Para matricular a un alumno, abre su ficha en Alumnos y usa “Matricular”.
      </p>
      {list.isPending ? (
        <div className="flex justify-center py-6 text-heading">
          <Spinner className="size-6" label="Cargando alumnos del grupo" />
        </div>
      ) : list.isError ? (
        <Alert tone="error">
          <p>{errorMessage(list.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">
          {showEnded ? 'Este grupo no tiene matrículas.' : 'Este grupo no tiene alumnos todavía.'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {list.data.items.map((e) => (
            <li key={e.id}>
              <RosterRow enrollment={e} today={today} canWrite={canWrite} onAction={setAction} />
            </li>
          ))}
        </ul>
      )}
      {canWrite ? (
        <EnrollmentActionDialogs
          action={action}
          onClose={() => setAction(null)}
          onDone={(message) => {
            setAction(null);
            onDone(message);
          }}
        />
      ) : null}
    </section>
  );
}

function RosterRow({
  enrollment: e,
  today,
  canWrite,
  onAction,
}: {
  enrollment: EnrollmentDto;
  today: string;
  canWrite: boolean;
  onAction: (action: EnrollmentAction) => void;
}) {
  const name = fullName(e.student);
  const discount = discountLabel(e, formatMoney);
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <Link
            href={studentRecordHref(e.student.id)}
            className="font-semibold break-words text-heading underline-offset-4 hover:underline"
          >
            {name}
          </Link>
          <Badge tone={ENROLLMENT_STATUS_TONES[e.status]}>
            {ENROLLMENT_STATUS_LABELS[e.status]}
          </Badge>
          {e.outOfCategory ? <Badge tone="warning">Fuera de categoría</Badge> : null}
        </p>
        <p className="text-sm text-muted">
          {formatAge(ageOn(e.student.birthDate, today))} · desde {formatCalendarDate(e.startDate)}
          {e.endDate ? ` hasta ${formatCalendarDate(e.endDate)}` : ''}
          {e.feePlan ? ` · ${e.feePlan.name}` : ' · Sin plan'}
          {discount ? ` · Dcto. ${discount}` : ''}
        </p>
      </div>
      {canWrite ? (
        <EnrollmentMenu
          enrollment={e}
          label={`Acciones para la matrícula de ${name}`}
          onAction={onAction}
        />
      ) : null}
    </div>
  );
}
