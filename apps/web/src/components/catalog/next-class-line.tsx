'use client';

import { CalendarClock, UserRound } from 'lucide-react';
import { useStudentSchedule } from '@/lib/catalog/enrollments-api';
import { coachLabel } from '@/lib/catalog/labels';
import { nextClass, nextClassWhen } from '@/lib/catalog/next-class';
import { cn } from '@/lib/utils';

/**
 * F16 · "Próxima clase: Hoy 16:00–17:30 · Sub-12 tarde · Prof. Juan Pérez" (portal). Shows
 * nothing while loading, on errors or without a connection: it is a helper, not the schedule.
 */
export function NextClassLine({ studentId, className }: { studentId: string; className?: string }) {
  const schedule = useStudentSchedule(studentId);
  if (!schedule.data) return null;
  const next = nextClass(schedule.data.items);
  if (!next) return null;
  return (
    <div className={cn('space-y-1 rounded-lg bg-accent-soft px-3 py-2 text-sm', className)}>
      <p className="flex items-start gap-2 text-heading">
        <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="font-semibold">Próxima clase:</span> {nextClassWhen(next)}{' '}
          <span className="tabular-nums">
            {next.slot.startTime}–{next.slot.endTime}
          </span>{' '}
          · {next.group.name}
          {next.slot.location ? ` · ${next.slot.location}` : ''}
        </span>
      </p>
      <p className="flex items-center gap-2 font-semibold text-heading">
        <UserRound aria-hidden="true" className="size-4 shrink-0" />
        {next.group.coachName ? coachLabel(next.group.coachName) : 'Profesor por confirmar'}
      </p>
    </div>
  );
}
