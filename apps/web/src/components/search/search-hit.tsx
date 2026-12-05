import type { SearchHit } from '@alq/shared';
import { CircleAlert, User, Users } from 'lucide-react';
import { Highlight } from '@/components/highlight';
import { Badge } from '@/components/ui/badge';
import { guardianRecordHref, studentRecordHref } from '@/lib/people/record-links';

/** The record a smart-search hit opens. */
export function hitHref(hit: SearchHit): string {
  return hit.kind === 'student' ? studentRecordHref(hit.id) : guardianRecordHref(hit.id);
}

/** Icon of a hit (student or guardian). */
export function HitIcon({ hit }: { hit: SearchHit }) {
  const Icon = hit.kind === 'student' ? User : Users;
  return (
    <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-heading">
      <Icon aria-hidden="true" className="size-4" />
    </span>
  );
}

/** Badges of a hit: kind, inactive, overdue debt (alert only). */
export function HitBadges({ hit }: { hit: SearchHit }) {
  return (
    <>
      <Badge tone="muted">{hit.kind === 'student' ? 'Alumno' : 'Apoderado'}</Badge>
      {hit.active ? null : <Badge tone="muted">Inactivo</Badge>}
      {hit.overdue ? (
        <Badge tone="warning">
          <CircleAlert aria-hidden="true" />
          Deuda vencida
        </Badge>
      ) : null}
    </>
  );
}

/** Second line: document and detail, with the query highlighted. */
export function HitDetail({ hit, query }: { hit: SearchHit; query: string }) {
  return (
    <p className="mt-0.5 text-sm text-muted">
      DNI <Highlight text={hit.document} query={query} /> · {hit.detail}
    </p>
  );
}
