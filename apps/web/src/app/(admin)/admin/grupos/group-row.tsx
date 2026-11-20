import type { GroupDto } from '@alq/shared';
import { CalendarClock, ChevronRight, UserRound } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import {
  birthYearsLabel,
  coachLabel,
  GROUP_STATUS_LABELS,
  isGroupFull,
  occupancyLabel,
  scheduleSummary,
} from '@/lib/catalog/labels';
import { groupRecordHref } from '@/lib/catalog/links';

export function GroupStatusBadges({
  group,
}: {
  group: Pick<GroupDto, 'status' | 'deletedAt' | 'openEnrollments' | 'capacity'>;
}) {
  if (group.deletedAt) return <Badge tone="danger">Eliminado</Badge>;
  return (
    <>
      <Badge tone={group.status === 'ACTIVE' ? 'success' : 'muted'}>
        {GROUP_STATUS_LABELS[group.status]}
      </Badge>
      {isGroupFull(group) ? <Badge tone="warning">Sin cupos</Badge> : null}
    </>
  );
}

/** One group in the list; the whole row opens the record. */
export function GroupRow({ group, showSite }: { group: GroupDto; showSite: boolean }) {
  const years = birthYearsLabel(group);
  return (
    <Link
      href={groupRecordHref(group.id)}
      className="flex items-center gap-3 p-4 hover:bg-accent-soft/50 focus-visible:bg-accent-soft/50 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold break-words text-heading">{group.name}</span>
          {group.category ? <Badge tone="neutral">{group.category}</Badge> : null}
          <GroupStatusBadges group={group} />
          {group.coachName === null && group.deletedAt === null ? (
            <Badge tone="warning">Sin profesor</Badge>
          ) : null}
          {showSite ? (
            <Badge tone="neutral" title={group.site.name}>
              {group.site.code}
            </Badge>
          ) : null}
        </p>
        <p className="flex items-start gap-1.5 text-sm text-ink">
          <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
          <span>{scheduleSummary(group.schedules)}</span>
        </p>
        <p className="flex flex-wrap gap-x-3 text-sm text-muted">
          <span>{occupancyLabel(group)}</span>
          {years ? <span>Nacidos {years}</span> : null}
          {group.coachName ? (
            <span className="inline-flex items-center gap-1">
              <UserRound aria-hidden="true" className="size-3.5" />
              {coachLabel(group.coachName)}
            </span>
          ) : null}
        </p>
      </div>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
    </Link>
  );
}
