import type { DashboardSummary } from '@alq/shared';
import { CircleAlert } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { formatMoney } from '@/lib/format';
import { studentRecordHref } from '@/lib/people/record-links';
import { cn } from '@/lib/utils';

/** Largest overdue debts (alert only: debt never blocks attendance, ARQUITECTURA §16). */
export function OverdueList({
  items,
  className,
}: {
  items: DashboardSummary['overdueTop'];
  className?: string;
}) {
  const id = useId();
  return (
    <section
      data-tour="overdue"
      aria-labelledby={`${id}-t`}
      className={cn('rounded-xl border border-line bg-surface p-4 sm:p-5', className)}
    >
      <h2 id={`${id}-t`} className="flex items-center gap-2 font-semibold text-heading">
        <CircleAlert aria-hidden="true" className="size-4 text-warning" />
        Mayores deudas vencidas
      </h2>
      {items.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No hay cuotas vencidas. ¡Todo al día!</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {items.map((item) => (
            <li key={item.studentId} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link
                  href={studentRecordHref(item.studentId)}
                  className="block truncate font-medium text-ink underline-offset-4 hover:underline"
                >
                  {item.fullName}
                </Link>
                <p className="truncate text-sm text-muted">
                  {item.siteName} · {item.charges} {item.charges === 1 ? 'cuota' : 'cuotas'}
                </p>
              </div>
              <p className="shrink-0 font-semibold text-heading tabular-nums">
                {formatMoney(item.amount)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
