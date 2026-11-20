'use client';

import type { ReactNode } from 'react';
import { AuthGate } from '@/lib/auth/auth-gate';
import type { Area } from '@/lib/auth/routes';
import { SessionProvider } from '@/lib/auth/session-context';
import { AdminShell } from './admin-shell';
import { PortalShell } from './portal-shell';

export function ProtectedArea({ area, children }: { area: Area; children: ReactNode }) {
  return (
    <AuthGate target={area}>
      {(me) => (
        <SessionProvider me={me}>
          {area === 'admin' ? (
            <AdminShell me={me}>{children}</AdminShell>
          ) : (
            <PortalShell me={me}>{children}</PortalShell>
          )}
        </SessionProvider>
      )}
    </AuthGate>
  );
}
