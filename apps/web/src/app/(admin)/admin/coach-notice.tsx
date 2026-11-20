'use client';

import { UserRoundX } from 'lucide-react';
import Link from 'next/link';
import { useGroupsWithoutCoach } from '@/lib/catalog/groups-api';
import { GROUPS_WITHOUT_COACH_HREF } from '@/lib/catalog/links';

/**
 * F16 · "N grupos sin profesor" on the admin home: families see the coach in their schedule,
 * so the client should fill it in. Hidden while loading, on errors and when every group has one.
 */
export function CoachNotice() {
  const missing = useGroupsWithoutCoach(true);
  const total = missing.data ?? 0;
  if (total === 0) return null;
  return (
    <section
      aria-label="Grupos sin profesor"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm"
    >
      <p className="flex min-w-0 flex-1 items-start gap-2 text-ink">
        <UserRoundX aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>
          <strong className="text-heading">
            {total === 1 ? '1 grupo activo no tiene' : `${total} grupos activos no tienen`}{' '}
            profesor.
          </strong>{' '}
          Las familias ven el nombre del profesor en su horario.
        </span>
      </p>
      <Link
        href={GROUPS_WITHOUT_COACH_HREF}
        className="inline-flex min-h-11 items-center font-semibold text-heading underline underline-offset-2"
      >
        Completar en Grupos
      </Link>
    </section>
  );
}
