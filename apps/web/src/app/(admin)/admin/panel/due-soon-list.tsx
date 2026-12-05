import type { DashboardSummary } from '@alq/shared';
import { CalendarClock } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { formatDate, formatMoney } from '@/lib/format';
import { studentRecordHref } from '@/lib/people/record-links';
import { cn } from '@/lib/utils';

/** Open charges due within 7 days: a reminder list (the 10 nearest; B35 sends the total). */
export function DueSoonList({
  dueSoon,
  className,
}: {
  dueSoon: DashboardSummary['dueSoon'];
  className?: string;
}) {
  const id = useId();
  const rest = dueSoon.total - dueSoon.items.length;
  return (
    <section
      aria-labelledby={`${id}-t`}
      className={cn('rounded-xl border border-line bg-surface p-4 sm:p-5', className)}
    >
      <h2 id={`${id}-t`} className="flex items-center gap-2 font-semibold text-heading">
        <CalendarClock aria-hidden="true" className="size-4 text-warning" />
        Vencen en los próximos 7 días
      </h2>
      {dueSoon.items.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No hay cuotas por vencer esta semana.</p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-line">
            {dueSoon.items.map((item) => (
              <li key={item.chargeId} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <Link
                    href={studentRecordHref(item.studentId)}
                    className="block truncate font-medium text-ink underline-offset-4 hover:underline"
                  >
                    {item.fullName}
                  </Link>
                  <p className="truncate text-sm text-muted">
                    {item.description} · vence el {formatDate(item.dueDate)}
                  </p>
                </div>
                <p className="shrink-0 font-semibold text-heading tabular-nums">
                  {formatMoney(item.balance)}
                </p>
              </li>
            ))}
          </ul>
          {rest > 0 ? (
            <p className="mt-2 text-sm text-muted">
              Y {rest} {rest === 1 ? 'cuota más' : 'cuotas más'} en los próximos 7 días.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
