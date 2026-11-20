import type { ChargeDto } from '@alq/shared';
import { Badge } from '@/components/ui/badge';
import { INSTALLMENT_STATUS_LABELS, INSTALLMENT_STATUS_TONES } from '@/lib/billing/labels';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';
import { cn } from '@/lib/utils';

/**
 * Payment plan of a charge (pago a cuenta, B13): each part with its date and state. Read-only;
 * used in the admin charge rows, the plan dialog and the family portal.
 */
export function InstallmentList({
  charge,
  className,
  showNote = true,
}: {
  charge: Pick<ChargeDto, 'installments' | 'installmentNote'>;
  className?: string;
  /** The note of the agreement (staff and families see it; it carries no personal data). */
  showNote?: boolean;
}) {
  if (charge.installments.length === 0) return null;
  return (
    <div className={cn('space-y-1', className)}>
      <p className="text-xs font-semibold text-muted uppercase">Pago a cuenta · cronograma</p>
      <ol className="space-y-1 text-sm">
        {charge.installments.map((p) => (
          <li key={p.number} className="flex flex-wrap items-center gap-2">
            <span className="text-ink tabular-nums">
              {p.number}. {formatMoney(p.amount)} · {formatCalendarDate(p.dueDate)}
            </span>
            <Badge tone={INSTALLMENT_STATUS_TONES[p.status]}>
              {INSTALLMENT_STATUS_LABELS[p.status]}
            </Badge>
            {p.status === 'PARTIAL' || (p.status === 'OVERDUE' && p.paid !== '0.00') ? (
              <span className="text-xs text-muted">pagado {formatMoney(p.paid)}</span>
            ) : null}
          </li>
        ))}
      </ol>
      {showNote && charge.installmentNote ? (
        <p className="text-xs text-muted">Acuerdo: {charge.installmentNote}</p>
      ) : null}
    </div>
  );
}
