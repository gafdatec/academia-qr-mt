'use client';

import type { ChargeDto, PaymentDto } from '@alq/shared';
import { Ban, CalendarClock, CloudOff, HandCoins, Receipt, ShieldOff, Shirt } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  chargeBadge,
  chargeTitle,
  isOpenCharge,
  METHOD_LABELS,
  receiptHref,
} from '@/lib/billing/labels';
import { reminderBadge, reminderCountLabel } from '@/lib/billing/whatsapp';
import { formatDateTime, formatMoney } from '@/lib/format';
import { formatCalendarDate, fullName } from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';
import { InstallmentList } from './installment-list';

/**
 * One charge (cuota or manual charge) with "Cobrar", "Cronograma" (F15 pago a cuenta) and
 * "Exonerar" for open ones.
 */
export function ChargeRow({
  charge,
  showStudent,
  siteCode,
  onPay,
  onPlan,
  onWaive,
}: {
  charge: ChargeDto;
  showStudent: boolean;
  /** Shown when the list mixes sites. */
  siteCode?: string;
  onPay?: () => void;
  onPlan?: () => void;
  onWaive?: () => void;
}) {
  const badge = chargeBadge(charge);
  const open = isOpenCharge(charge);
  const planned = charge.installments.length > 0;
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 grow basis-72 space-y-1">
        {showStudent ? (
          <Link
            href={studentRecordHref(charge.student.id)}
            className="font-semibold break-words text-heading underline-offset-2 hover:underline"
          >
            {fullName(charge.student)}
          </Link>
        ) : null}
        <p className="flex flex-wrap items-center gap-2">
          <span className={showStudent ? 'text-ink' : 'font-semibold text-heading'}>
            {chargeTitle(charge)}
          </span>
          <Badge tone={badge.tone}>{badge.label}</Badge>
          {siteCode ? <Badge tone="neutral">{siteCode}</Badge> : null}
          {planned && open ? <Badge tone="neutral">Pago a cuenta</Badge> : null}
          <UniformBadge charge={charge} />
          {reminderBadge(charge.reminderCount) ? (
            <Badge tone="neutral">
              <span aria-hidden="true">{reminderBadge(charge.reminderCount)}</span>
              <span className="sr-only">{reminderCountLabel(charge.reminderCount)}</span>
            </Badge>
          ) : null}
        </p>
        <p className="text-sm text-muted">
          {planned && open && charge.nextDueDate
            ? `Próxima fecha ${formatCalendarDate(charge.nextDueDate)}`
            : `Vence el ${formatCalendarDate(charge.dueDate)}`}{' '}
          · {formatMoney(charge.netAmount)}
          {charge.discount !== '0.00' ? ` (descuento ${formatMoney(charge.discount)})` : ''}
          {charge.amountPaid !== '0.00' ? ` · pagado ${formatMoney(charge.amountPaid)}` : ''}
        </p>
        {charge.status === 'WAIVED' && charge.waivedReason ? (
          <p className="text-sm text-muted">Exonerada: {charge.waivedReason}</p>
        ) : null}
        <InstallmentList charge={charge} className="pt-1" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {open ? (
          <span className="font-semibold text-ink tabular-nums">
            Falta {formatMoney(charge.balance)}
          </span>
        ) : null}
        {open && onPay ? (
          <Button size="sm" onClick={onPay}>
            <HandCoins aria-hidden="true" />
            Cobrar
          </Button>
        ) : null}
        {open && onPlan ? (
          <Button size="sm" variant="secondary" onClick={onPlan}>
            <CalendarClock aria-hidden="true" />
            {planned ? 'Cronograma' : 'Pago a cuenta'}
          </Button>
        ) : null}
        {open && onWaive ? (
          <Button size="sm" variant="ghost" onClick={onWaive}>
            <ShieldOff aria-hidden="true" />
            Exonerar
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** F15: uniform charges say whether the uniform was handed over (B13 `uniformDelivery`). */
function UniformBadge({ charge }: { charge: ChargeDto }) {
  if (charge.concept !== 'UNIFORM' || charge.status === 'WAIVED' || charge.status === 'CANCELLED') {
    return null;
  }
  return charge.uniformDelivery ? (
    <Badge tone="success">
      <Shirt aria-hidden="true" />
      Entregado el {formatCalendarDate(charge.uniformDelivery.deliveredOn)}
    </Badge>
  ) : (
    <Badge tone="warning">
      <Shirt aria-hidden="true" />
      Uniforme sin entregar
    </Badge>
  );
}

/** One payment with its receipt and, for valid ones, "Anular". */
export function PaymentRow({
  payment,
  showStudent,
  siteCode,
  onVoid,
}: {
  payment: PaymentDto;
  showStudent: boolean;
  siteCode?: string;
  onVoid?: () => void;
}) {
  const voided = payment.status === 'VOIDED';
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 flex-1 space-y-1">
        {showStudent ? (
          <Link
            href={studentRecordHref(payment.student.id)}
            className="font-semibold break-words text-heading underline-offset-2 hover:underline"
          >
            {fullName(payment.student)}
          </Link>
        ) : null}
        <p className="flex flex-wrap items-center gap-2">
          <span className={voided ? 'text-muted line-through' : 'font-semibold text-ink'}>
            {formatMoney(payment.amount)}
          </span>
          <span className="text-sm text-muted">N.º {payment.receiptNumber}</span>
          {voided ? <Badge tone="muted">Anulado</Badge> : null}
          {payment.capturedOffline ? (
            <Badge tone="neutral" title={payment.provisionalNumber ?? undefined}>
              <CloudOff aria-hidden="true" />
              Sin conexión
            </Badge>
          ) : null}
          {siteCode ? <Badge tone="neutral">{siteCode}</Badge> : null}
        </p>
        <p className="text-sm text-muted">
          {formatDateTime(payment.paidAt)} · {METHOD_LABELS[payment.method]}
          {payment.operationNumber ? ` · Op. ${payment.operationNumber}` : ''}
          {payment.unallocated !== '0.00' && !voided
            ? ` · saldo a favor ${formatMoney(payment.unallocated)}`
            : ''}
        </p>
        {voided && payment.voidReason ? (
          <p className="text-sm text-muted">Motivo de anulación: {payment.voidReason}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="secondary">
          <Link href={receiptHref(payment.id)}>
            <Receipt aria-hidden="true" />
            Recibo
          </Link>
        </Button>
        {!voided && onVoid ? (
          <Button size="sm" variant="ghost" onClick={onVoid}>
            <Ban aria-hidden="true" />
            Anular
          </Button>
        ) : null}
      </div>
    </li>
  );
}
