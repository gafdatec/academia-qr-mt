import { Eye } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AuditLogItem } from '@/lib/audit/audit-api';
import { ACTION_LABELS, ACTION_TONES, actorLabel, entityLabel } from '@/lib/audit/labels';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { formatDateTime } from '@/lib/format';

/** One audit entry: action (text, not color alone), what, who, where and when. */
export function AuditRow({
  item,
  siteName,
  onOpen,
}: {
  item: AuditLogItem;
  siteName: string | null;
  onOpen: () => void;
}) {
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={ACTION_TONES[item.action] ?? 'neutral'}>
            {ACTION_LABELS[item.action] ?? item.action}
          </Badge>
          <span className="text-sm font-semibold text-heading">{entityLabel(item.entity)}</span>
          {siteName ? <span className="text-sm text-muted">· {siteName}</span> : null}
        </p>
        <p className="text-sm text-ink">
          {actorLabel(item)}
          {item.actorRole ? (
            <span className="text-muted"> · {ROLE_LABELS[item.actorRole]}</span>
          ) : null}
        </p>
        <p className="text-xs text-muted">
          <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
        </p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        className="self-start sm:self-center"
        onClick={onOpen}
        aria-label={`Ver cambios: ${ACTION_LABELS[item.action] ?? item.action} de ${entityLabel(item.entity)}, ${formatDateTime(item.createdAt)}`}
      >
        <Eye aria-hidden="true" />
        Ver cambios
      </Button>
    </li>
  );
}
