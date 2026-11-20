import { Receipt, Trash2, UserPen } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ATTENDANCE_STATUS_LABELS } from '@/lib/attendance/labels';
import { METHOD_LABELS, receiptHref } from '@/lib/billing/labels';
import { formatDateTime, formatMoney } from '@/lib/format';
import type { QueuedCommand } from '@/lib/offline/db';
import { COMMAND_TYPE_LABELS, resultReason } from '@/lib/offline/labels';
import { fullName } from '@/lib/people/labels';

/** One queued capture in the sync tray. */
export function CommandRow({
  command,
  siteName,
  onDiscard,
  onManual,
  onReceipt = false,
}: {
  command: QueuedCommand;
  siteName: string;
  onDiscard?: () => void;
  onManual?: () => void;
  /** Show the link to the definitive receipt (only with a server session: it needs the API). */
  onReceipt?: boolean;
}) {
  const { local, result } = command;
  const name = local.student ? fullName(local.student) : 'Alumno sin datos en la copia';
  const status = result?.status ?? local.status;
  const group = result?.groupName ?? local.groupName;
  const payment = command.type === 'PAYMENT' ? local.payment : undefined;
  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="truncate font-semibold text-ink">{name}</p>
          <p className="text-muted">
            {COMMAND_TYPE_LABELS[command.type]} · {formatDateTime(command.capturedAt)}
            {group ? ` · ${group}` : null} · {siteName}
          </p>
        </div>
        {status ? (
          <Badge tone={command.state === 'synced' ? 'success' : 'neutral'}>
            {ATTENDANCE_STATUS_LABELS[status]}
          </Badge>
        ) : null}
        {payment ? (
          <Badge tone={command.state === 'synced' ? 'success' : 'neutral'}>
            {formatMoney(payment.amount)} · {METHOD_LABELS[payment.method]}
          </Badge>
        ) : null}
      </div>
      {payment ? (
        <p className="text-muted">
          Recibo provisional {payment.provisionalNumber}
          {result?.receiptNumber ? ` → definitivo N.º ${result.receiptNumber}` : ''}
          {result?.paymentId && onReceipt ? (
            <>
              {' · '}
              <Link
                href={receiptHref(result.paymentId)}
                className="inline-flex items-center gap-1 font-semibold text-accent underline"
              >
                <Receipt aria-hidden="true" className="size-3.5" />
                Ver recibo
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {command.state === 'conflict' || command.state === 'rejected' ? (
        <p className={command.state === 'conflict' ? 'text-warning' : 'text-danger'}>
          {resultReason(command)}
        </p>
      ) : null}
      {command.state === 'synced' && result?.outcome === 'duplicate' ? (
        <p className="text-muted">
          {payment
            ? 'Ese cobro ya estaba registrado; no se cobró dos veces.'
            : 'Ya estaba registrado; no se duplicó.'}
        </p>
      ) : null}
      {onDiscard || onManual ? (
        <div className="flex flex-wrap gap-2">
          {onManual ? (
            <Button size="sm" variant="secondary" onClick={onManual}>
              <UserPen aria-hidden="true" />
              Registrar manualmente
            </Button>
          ) : null}
          {onDiscard ? (
            <Button size="sm" variant="ghost" onClick={onDiscard}>
              <Trash2 aria-hidden="true" />
              Descartar
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
