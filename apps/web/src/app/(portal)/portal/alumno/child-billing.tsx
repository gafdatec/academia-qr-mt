'use client';

import type { ChargeDto, PaymentDto, StudentAccountDto } from '@alq/shared';
import { Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { InstallmentList } from '@/components/billing/installment-list';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useStudentAccount } from '@/lib/billing/billing-api';
import {
  ACCOUNT_STATUS_LABELS,
  ACCOUNT_STATUS_TONES,
  chargeBadge,
  chargeTitle,
  isOpenCharge,
  METHOD_LABELS,
} from '@/lib/billing/labels';
import { discountLabel, paymentDayLabel } from '@/lib/catalog/labels';
import { formatDateTime, formatMoney } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';

/**
 * Payments of a child for the guardian (B10 `GET /students/:id/billing`): status, due dates,
 * charges and the latest payments. Read-only: money is received at the site. A debt is only a
 * notice here too (it never blocks attendance).
 */
export function ChildBilling({ studentId }: { studentId: string }) {
  const account = useStudentAccount(studentId);
  return (
    <section className="space-y-4" aria-labelledby="child-billing-title">
      <h2
        id="child-billing-title"
        className="flex items-center gap-2 text-lg font-bold text-heading"
      >
        <Wallet aria-hidden="true" className="size-5" />
        Pagos
      </h2>
      {account.isPending ? (
        <Spinner label="Cargando pagos" />
      ) : account.isError ? (
        <Alert tone="error">
          <p>{errorMessage(account.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => account.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : (
        <AccountBody account={account.data} />
      )}
    </section>
  );
}

function AccountBody({ account }: { account: StudentAccountDto }) {
  const fees = account.enrollments.filter((e) => e.status !== 'ENDED' && e.feePlan);
  const hasCredit = account.creditBalance !== '0.00';
  return (
    <div className="space-y-4">
      {account.overdueCharges > 0 ? (
        <Alert tone="error">
          <p>
            Tiene {formatMoney(account.overdueAmount)} vencido. Puedes pagar en el local; la
            asistencia se sigue registrando con normalidad.
          </p>
        </Alert>
      ) : null}
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-mist p-3 text-sm sm:grid-cols-4">
        <Tile label="Estado">
          <Badge tone={ACCOUNT_STATUS_TONES[account.status]}>
            {ACCOUNT_STATUS_LABELS[account.status]}
          </Badge>
        </Tile>
        <Tile label="Por pagar">{formatMoney(account.pendingAmount)}</Tile>
        <Tile label="Próximo vencimiento">
          {account.nextDueDate
            ? `${formatCalendarDate(account.nextDueDate)}${account.nextDueAmount ? ` · ${formatMoney(account.nextDueAmount)}` : ''}`
            : '—'}
        </Tile>
        <Tile label="Saldo a favor">{hasCredit ? formatMoney(account.creditBalance) : '—'}</Tile>
      </dl>

      {fees.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {fees.map((e) => {
            const discount = discountLabel(e, formatMoney);
            return (
              <li key={e.enrollmentId} className="text-ink">
                <strong>{e.groupName}</strong>
                {e.netMonthlyFee ? ` · ${formatMoney(e.netMonthlyFee)} al mes` : ''}
                {discount ? ` (descuento ${discount})` : ''} · se paga el{' '}
                {paymentDayLabel(e.billingAnchorDate)}
                {e.status === 'PAUSED' ? ' · en pausa (no genera cuotas)' : ''}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="space-y-2">
        <h3 className="font-semibold text-heading">Cuotas</h3>
        {account.charges.length === 0 ? (
          <p className="text-sm text-muted">Todavía no tiene cuotas.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line text-sm">
            {account.charges.map((charge) => (
              <ChargeLine key={charge.id} charge={charge} />
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold text-heading">Últimos pagos</h3>
        {account.payments.length === 0 ? (
          <p className="text-sm text-muted">Todavía no hay pagos registrados.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line text-sm">
            {account.payments.map((payment) => (
              <PaymentLine key={payment.id} payment={payment} />
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted">
        Los pagos se registran en el local. Si ves un dato que no coincide, comunícate con la
        academia.
      </p>
    </div>
  );
}

function ChargeLine({ charge }: { charge: ChargeDto }) {
  const badge = chargeBadge(charge);
  const open = isOpenCharge(charge);
  const planned = open && charge.installments.length > 0;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <span className="min-w-0 space-y-1">
        <span className="block font-semibold text-ink">{chargeTitle(charge)}</span>
        <span className="block text-muted">
          {planned && charge.nextDueDate
            ? `Pago a cuenta · próxima fecha ${formatCalendarDate(charge.nextDueDate)}`
            : `Vence el ${formatCalendarDate(charge.dueDate)}`}{' '}
          · {formatMoney(charge.netAmount)}
          {charge.discount !== '0.00' ? ` (descuento ${formatMoney(charge.discount)})` : ''}
          {open && charge.amountPaid !== '0.00' ? ` · falta ${formatMoney(charge.balance)}` : ''}
        </span>
        {planned ? <InstallmentList charge={charge} /> : null}
      </span>
      <Badge tone={badge.tone}>{badge.label}</Badge>
    </li>
  );
}

function PaymentLine({ payment }: { payment: PaymentDto }) {
  const voided = payment.status !== 'VALID';
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <span className="min-w-0">
        <span className="block font-semibold text-ink">
          {formatMoney(payment.amount)} · {METHOD_LABELS[payment.method]}
        </span>
        <span className="block text-muted">
          {formatDateTime(payment.paidAt)} · Recibo {payment.receiptNumber}
        </span>
      </span>
      {voided ? <Badge tone="muted">Anulado</Badge> : null}
    </li>
  );
}

function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-semibold text-muted uppercase">{label}</dt>
      <dd className="font-semibold text-ink">{children}</dd>
    </div>
  );
}
