import type { AttendanceStatusName } from '@alq/shared';
import { Badge } from '@/components/ui/badge';
import {
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_TONES,
  formatLimaTime,
} from '@/lib/attendance/labels';

export interface RecentScan {
  clientRef: string;
  name: string;
  /** Null for a queued reading of a student the copy does not know. */
  status: AttendanceStatusName | null;
  at: string;
  /** recorded / again = answered by the API; queued = waiting in this phone. */
  state: 'recorded' | 'again' | 'queued';
}

function badgeOf(r: RecentScan) {
  if (r.state === 'again') return { tone: 'muted' as const, text: 'Ya registrado' };
  if (r.state === 'queued') {
    return {
      tone: 'neutral' as const,
      text: r.status ? `${ATTENDANCE_STATUS_LABELS[r.status]} · por enviar` : 'Por enviar',
    };
  }
  const status = r.status ?? 'PRESENT';
  return { tone: ATTENDANCE_STATUS_TONES[status], text: ATTENDANCE_STATUS_LABELS[status] };
}

export function RecentScans({ items }: { items: RecentScan[] }) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-heading">Últimas lecturas</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {items.map((r) => {
          const badge = badgeOf(r);
          return (
            <li
              key={r.clientRef}
              className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
            >
              <span className="min-w-0 truncate font-medium text-ink">{r.name}</span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge tone={badge.tone}>{badge.text}</Badge>
                <span className="text-muted tabular-nums">{formatLimaTime(r.at)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
