import type { EmailOutboxItemDto } from '@alq/shared';
import { MailCheck, RotateCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  lastErrorLabel,
  STATUS_LABELS,
  STATUS_TONES,
  TEMPLATE_LABELS,
} from '@/lib/email-outbox/labels';
import { formatDateTime } from '@/lib/format';

/** One outbox row: status (text, not color alone), type, masked address, dates and the reason. */
export function EmailRow({
  item,
  siteName,
  retryable,
  onRetry,
}: {
  item: EmailOutboxItemDto;
  siteName: string | null;
  retryable: boolean;
  onRetry: () => void;
}) {
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONES[item.status]}>
            {item.status === 'SENT' ? <MailCheck aria-hidden="true" /> : null}
            {STATUS_LABELS[item.status]}
          </Badge>
          <span className="text-sm font-semibold text-heading">
            {TEMPLATE_LABELS[item.template] ?? item.template}
          </span>
          {siteName ? <span className="text-sm text-muted">· {siteName}</span> : null}
        </p>
        <p className="truncate text-sm text-ink" title={item.subject}>
          {item.subject}
        </p>
        <p className="text-sm text-muted">
          Para <span className="font-mono">{item.toEmail}</span>
        </p>
        <p className="text-xs text-muted">
          Creado el {formatDateTime(item.createdAt)}
          {item.sentAt ? ` · enviado el ${formatDateTime(item.sentAt)}` : ''}
          {item.status === 'PENDING' && item.attempts > 0
            ? ` · próximo intento: ${formatDateTime(item.nextAttemptAt)}`
            : ''}
          {` · intentos: ${item.attempts} de ${item.maxAttempts}`}
        </p>
        {item.lastError && item.status !== 'SENT' ? (
          <p className="text-xs text-danger">Motivo: {lastErrorLabel(item.lastError)}</p>
        ) : null}
      </div>
      {retryable ? (
        <Button variant="secondary" size="sm" className="self-start" onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          Reintentar
        </Button>
      ) : null}
    </li>
  );
}
