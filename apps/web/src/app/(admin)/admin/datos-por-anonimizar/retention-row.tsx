import type { RetentionUpcomingStudentDto } from '@alq/shared';
import { CalendarClock } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { formatDate, formatLongDate } from '@/lib/format';
import { studentRecordHref } from '@/lib/people/record-links';
import {
  RETENTION_STATE_LABELS,
  RETENTION_UNDO_HINT,
  whenLabel,
} from '@/lib/retention/retention-labels';

/** One student of the list: when, why (departure + notice) and the guardians that go too. */
export function RetentionRow({
  item,
  today,
}: {
  item: RetentionUpcomingStudentDto;
  today: string;
}) {
  const name = `${item.lastName}, ${item.firstName}`;
  const going = item.guardians.filter((g) => g.goesToo);
  const staying = item.guardians.filter((g) => !g.goesToo);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 gap-3">
        <CalendarClock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="min-w-0 space-y-0.5 text-sm">
          <p className="font-semibold text-ink">
            <Link href={studentRecordHref(item.id)} className="hover:underline">
              {name}
            </Link>
            <span className="ml-2 font-normal text-muted">{item.documentMasked}</span>
          </p>
          <p className="text-muted">
            {item.site.code} · {item.site.name} · Baja el {formatDate(item.leftOn)} ·{' '}
            {item.noticedOn
              ? `Aviso enviado el ${formatDate(item.noticedOn)}`
              : 'El aviso se enviará en la próxima revisión diaria'}
          </p>
          {going.length > 0 ? (
            <p className="text-muted">
              También se anonimiza: {going.map((g) => `${g.firstName} ${g.lastName}`).join(', ')}
            </p>
          ) : null}
          {staying.length > 0 ? (
            <p className="text-muted">
              Se conserva (tiene otros hijos en la academia):{' '}
              {staying.map((g) => `${g.firstName} ${g.lastName}`).join(', ')}
            </p>
          ) : null}
          <p className="text-muted">{RETENTION_UNDO_HINT[item.state]}</p>
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 text-right text-sm">
        <Badge tone={item.state === 'DELETED' ? 'danger' : 'muted'}>
          {RETENTION_STATE_LABELS[item.state]}
        </Badge>
        <p className="font-semibold text-heading">
          <time dateTime={item.anonymizeOn}>{formatLongDate(item.anonymizeOn)}</time>
        </p>
        <p className="text-muted">{whenLabel(today, item.anonymizeOn)}</p>
      </div>
    </li>
  );
}
