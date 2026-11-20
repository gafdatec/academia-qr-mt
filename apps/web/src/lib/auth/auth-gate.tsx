'use client';

import type { MeResponse } from '@alq/shared';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '../api/errors';
import { type Area, areaForRole, homeForRole, loginPathFor, ROUTES } from './routes';
import { useMe } from './session';

type GateTarget = Area | 'password-change';

/** Where the current user must go instead of `target`, or null when they may stay. */
export function gateRedirect(
  me: MeResponse | null,
  target: GateTarget,
  currentPath: string,
): string | null {
  if (!me) return loginPathFor(currentPath);
  if (target === 'password-change') return null;
  if (me.mustChangePassword) {
    return `${ROUTES.changePassword}?next=${encodeURIComponent(currentPath)}`;
  }
  return areaForRole(me.role) === target ? null : homeForRole(me.role);
}

/**
 * UX guard only: pages are empty shells and every byte of data comes from the API, which checks
 * the session, role and site on each request. Session cookies are scoped to `/api` (B4), so the
 * check runs in the browser through `GET /me` instead of in `proxy.ts`.
 */
export function AuthGate({
  target,
  children,
}: {
  target: GateTarget;
  children: (me: MeResponse) => ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const me = useMe();
  const redirect = me.isSuccess ? gateRedirect(me.data, target, pathname) : null;

  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (me.isError) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Alert tone="error">
          <p>{errorMessage(me.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => me.refetch()}>
            Reintentar
          </Button>
        </Alert>
      </div>
    );
  }
  if (!me.isSuccess || redirect || !me.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-heading">
        <Spinner className="size-8" label="Cargando tu sesión" />
      </div>
    );
  }
  return <>{children(me.data)}</>;
}
