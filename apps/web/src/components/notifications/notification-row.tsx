import { BellRing, CalendarCheck, CalendarX2, CircleAlert, Clock, Wallet } from 'lucide-react';
import { formatDateTime, formatRelative } from '@/lib/format';
import type { NotificationItem, NotificationTypeName } from '@/lib/notifications/types';
import { cn } from '@/lib/utils';

const TYPE_META: Record<
  NotificationTypeName,
  { label: string; Icon: typeof BellRing; box: string }
> = {
  ATTENDANCE_RECORDED: {
    label: 'Asistencia',
    Icon: CalendarCheck,
    box: 'bg-accent-soft text-heading',
  },
  PAYMENT_DUE_SOON: { label: 'Vencimiento', Icon: Clock, box: 'bg-warning-soft text-warning' },
  PAYMENT_OVERDUE: { label: 'Cuota vencida', Icon: CircleAlert, box: 'bg-danger-soft text-danger' },
  PAYMENT_RECEIVED: { label: 'Pago', Icon: Wallet, box: 'bg-success-soft text-success' },
  SYSTEM: { label: 'Sistema', Icon: BellRing, box: 'bg-mist text-heading' },
  CLASS_CANCELLED: {
    label: 'Clase cancelada',
    Icon: CalendarX2,
    box: 'bg-warning-soft text-warning',
  },
};

/**
 * One notice: type icon + label (never color alone), title, body and time. Only phrasing elements
 * (spans) so it can live inside a <button>.
 */
export function NotificationRow({
  item,
  compact,
  now,
}: {
  item: NotificationItem;
  compact?: boolean;
  now?: Date;
}) {
  // An unknown type (newer API) still renders as a system notice.
  const meta = TYPE_META[item.type] ?? TYPE_META.SYSTEM;
  const unread = item.readAt === null;
  return (
    <span className="flex gap-3">
      <span
        className={cn(
          'mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full',
          meta.box,
        )}
      >
        <meta.Icon aria-hidden="true" className="size-4" />
      </span>
      <span className="block min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className={cn('text-heading', unread ? 'font-bold' : 'font-semibold')}>
            {item.title}
          </span>
          {unread ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
              <span aria-hidden="true" className="size-2 rounded-full bg-info" />
              Nueva
            </span>
          ) : null}
        </span>
        <span className={cn('block text-sm text-muted', compact && 'line-clamp-2')}>
          {item.body}
        </span>
        <span className="block text-xs text-muted">
          <span className="sr-only">{meta.label}, </span>
          <time dateTime={item.createdAt} title={formatDateTime(item.createdAt)}>
            {formatRelative(item.createdAt, now)}
          </time>
        </span>
      </span>
    </span>
  );
}
