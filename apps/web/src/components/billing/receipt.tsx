import type { ChargeDto, PaymentDto, PaymentMethodName } from '@alq/shared';
import { Wordmark } from '@/components/brand/wordmark';
import { METHOD_LABELS } from '@/lib/billing/labels';
import { formatDateTime, formatMoney } from '@/lib/format';
import { formatCalendarDate, fullName } from '@/lib/people/labels';
import { cn } from '@/lib/utils';

/** What a receipt shows (a definitive payment or a provisional one taken offline). */
export interface ReceiptData {
  number: string;
  provisional: boolean;
  site: { code: string; name: string } | null;
  student: { firstName: string; lastName: string };
  paidAt: string;
  amount: string;
  method: PaymentMethodName;
  operationNumber: string | null;
  lines: {
    key: string;
    description: string;
    amount: string;
    /**
     * F15 pago a cuenta: the charge is still open after this payment. `balance` = what is owed
     * today (when the receipt is shown), `nextDueDate` = next date of its plan or its due date.
     */
    onAccount?: { balance: string; nextDueDate: string | null; asOf: string } | null;
  }[];
  /** Saldo a favor left by this payment (null/0 = none). */
  unallocated: string | null;
  registeredBy: string | null;
  voided: { at: string; reason: string | null } | null;
  /** Provisional number of a payment captured offline (shown under the definitive one). */
  provisionalNumber: string | null;
}

/** Receipt of a payment from the API (never prints the internal notes). */
export function receiptFromPayment(
  payment: PaymentDto,
  site: { code: string; name: string } | null,
  /** F15: current state of the charges it paid (open ones print "A cuenta"). */
  charges: readonly ChargeDto[] = [],
  today = '',
): ReceiptData {
  const open = (chargeId: string) => {
    if (payment.status !== 'VALID') return null;
    const c = charges.find((x) => x.id === chargeId);
    if (!c || (c.status !== 'PENDING' && c.status !== 'PARTIALLY_PAID')) return null;
    return { balance: c.balance, nextDueDate: c.nextDueDate, asOf: today };
  };
  return {
    number: payment.receiptNumber,
    provisional: false,
    site,
    student: payment.student,
    paidAt: payment.paidAt,
    amount: payment.amount,
    method: payment.method,
    operationNumber: payment.operationNumber,
    lines: payment.allocations.map((a) => ({
      key: a.chargeId,
      description: a.description,
      amount: a.amount,
      onAccount: open(a.chargeId),
    })),
    unallocated: payment.unallocated,
    registeredBy: payment.registeredBy ? fullName(payment.registeredBy) : null,
    voided:
      payment.status === 'VOIDED'
        ? { at: payment.voidedAt ?? payment.paidAt, reason: payment.voidReason }
        : null,
    provisionalNumber: payment.provisionalNumber,
  };
}

/**
 * Printable receipt (`.print-receipt`: the only block printed). Internal proof of payment of
 * the academy, not an electronic SUNAT document.
 */
export function Receipt({
  data,
  className,
  titleAs: Title = 'p',
}: {
  data: ReceiptData;
  className?: string;
  /** `h1` on the receipt page (F12: one main heading); `p` inside dialogs (they have a title). */
  titleAs?: 'h1' | 'p';
}) {
  const credit = data.unallocated && data.unallocated !== '0.00' ? data.unallocated : null;
  return (
    <article
      aria-label={`Recibo ${data.number}`}
      className={cn(
        'print-receipt theme-light relative mx-auto w-full max-w-sm space-y-4 rounded-xl border border-line bg-surface p-5 text-sm text-ink',
        className,
      )}
    >
      <header className="space-y-2 border-b border-dashed border-line pb-3 text-center">
        <Wordmark className="mx-auto items-center text-base" />
        {data.site ? (
          <p className="text-muted">
            Local {data.site.code} · {data.site.name}
          </p>
        ) : null}
        <Title className="text-base font-bold text-heading">
          {data.provisional ? 'Recibo provisional' : 'Recibo de pago'} N.º {data.number}
        </Title>
        {data.provisionalNumber && !data.provisional ? (
          <p className="text-xs text-muted">
            Registrado sin conexión como {data.provisionalNumber}
          </p>
        ) : null}
      </header>
      {data.voided ? (
        <p className="rounded-lg border-2 border-danger px-3 py-2 text-center font-bold text-danger uppercase">
          Anulado el {formatDateTime(data.voided.at)}
          {data.voided.reason ? (
            <span className="block text-xs normal-case">{data.voided.reason}</span>
          ) : null}
        </p>
      ) : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted">Alumno</dt>
        <dd className="font-semibold">{fullName(data.student)}</dd>
        <dt className="text-muted">Fecha</dt>
        <dd>{formatDateTime(data.paidAt)}</dd>
        <dt className="text-muted">Método</dt>
        <dd>
          {METHOD_LABELS[data.method]}
          {data.operationNumber ? ` · Op. ${data.operationNumber}` : ''}
        </dd>
      </dl>
      {data.lines.length > 0 || credit ? (
        <table className="w-full border-t border-dashed border-line pt-2">
          <caption className="sr-only">Detalle del pago</caption>
          <tbody>
            {data.lines.map((l) => (
              <tr key={l.key}>
                <td className="py-1 pr-2">
                  {l.description}
                  {l.onAccount ? (
                    <span className="block text-xs text-muted">
                      A cuenta · saldo al {formatCalendarDate(l.onAccount.asOf)}:{' '}
                      <strong className="text-ink">{formatMoney(l.onAccount.balance)}</strong>
                      {l.onAccount.nextDueDate
                        ? ` · próxima fecha ${formatCalendarDate(l.onAccount.nextDueDate)}`
                        : ''}
                    </span>
                  ) : null}
                </td>
                <td className="py-1 align-top text-right tabular-nums">{formatMoney(l.amount)}</td>
              </tr>
            ))}
            {credit ? (
              <tr>
                <td className="py-1 pr-2">Saldo a favor</td>
                <td className="py-1 text-right tabular-nums">{formatMoney(credit)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      ) : null}
      <p className="flex items-baseline justify-between border-t border-line pt-2 text-base font-bold text-heading">
        <span>Total</span>
        <span className="tabular-nums">{formatMoney(data.amount)}</span>
      </p>
      {data.provisional ? (
        <p className="text-xs text-muted">
          Registrado sin conexión. El número definitivo se asigna al sincronizar; la academia lo
          aplica a las cuotas pendientes más antiguas.
        </p>
      ) : null}
      <footer className="space-y-1 border-t border-dashed border-line pt-2 text-xs text-muted">
        {data.registeredBy ? <p>Atendió: {data.registeredBy}</p> : null}
        <p>Comprobante interno de la academia. No es un comprobante electrónico SUNAT.</p>
      </footer>
    </article>
  );
}
