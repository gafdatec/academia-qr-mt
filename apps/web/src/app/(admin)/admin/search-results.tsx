import type { SearchHit } from '@alq/shared';
import { CircleAlert, User, Users } from 'lucide-react';
import Link from 'next/link';
import { Highlight } from '@/components/highlight';
import { Badge } from '@/components/ui/badge';
import { guardianRecordHref, studentRecordHref } from '@/lib/people/record-links';

/** Result rows of the smart search (`GET /search`); each hit opens its record. */
export function SearchResults({ items, query }: { items: SearchHit[]; query: string }) {
  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {items.map((hit) => {
        const Icon = hit.kind === 'student' ? User : Users;
        return (
          <li key={`${hit.kind}:${hit.id}`} className="flex gap-3 px-3 py-3 sm:px-4">
            <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-heading">
              <Icon aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Link
                  href={
                    hit.kind === 'student' ? studentRecordHref(hit.id) : guardianRecordHref(hit.id)
                  }
                  className="font-semibold text-heading underline-offset-4 hover:underline"
                >
                  <Highlight text={hit.fullName} query={query} />
                </Link>
                <Badge tone="muted">{hit.kind === 'student' ? 'Alumno' : 'Apoderado'}</Badge>
                {hit.active ? null : <Badge tone="muted">Inactivo</Badge>}
                {hit.overdue ? (
                  <Badge tone="warning">
                    <CircleAlert aria-hidden="true" />
                    Deuda vencida
                  </Badge>
                ) : null}
              </p>
              <p className="mt-0.5 text-sm text-muted">
                DNI <Highlight text={hit.document} query={query} /> · {hit.detail}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
