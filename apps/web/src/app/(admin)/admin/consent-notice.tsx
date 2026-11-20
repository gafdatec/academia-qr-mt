'use client';

import { can } from '@alq/shared';
import { ShieldQuestion } from 'lucide-react';
import Link from 'next/link';
import { useSession } from '@/lib/auth/session-context';
import { usePendingConsentCount } from '@/lib/people/guardians-api';
import { GUARDIANS_PENDING_CONSENT_HREF } from '@/lib/people/record-links';

/**
 * F17 · "N apoderados sin autorización de datos" on the admin home: guardians loaded from the
 * Excel without it (B15) cannot get a portal account until staff record it. Only for roles that
 * can record it (system and site admins); hidden while loading, on errors and with none left.
 */
export function ConsentNotice() {
  const me = useSession();
  const pending = usePendingConsentCount(can(me.role, 'guardians', 'write'));
  const total = pending.data ?? 0;
  if (total === 0) return null;
  return (
    <section
      aria-label="Apoderados sin autorización de datos"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm"
    >
      <p className="flex min-w-0 flex-1 items-start gap-2 text-ink">
        <ShieldQuestion aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>
          <strong className="text-heading">
            {total === 1
              ? '1 apoderado no tiene registrada'
              : `${total} apoderados no tienen registrada`}{' '}
            la autorización de datos.
          </strong>{' '}
          Sin ella no pueden recibir su cuenta del portal.
        </span>
      </p>
      <Link
        href={GUARDIANS_PENDING_CONSENT_HREF}
        className="inline-flex min-h-11 items-center font-semibold text-heading underline underline-offset-2"
      >
        Revisar en Apoderados
      </Link>
    </section>
  );
}
