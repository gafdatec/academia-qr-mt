'use client';

import type { MeResponse } from '@alq/shared';
import { createContext, type ReactNode, useContext } from 'react';

const SessionContext = createContext<MeResponse | null>(null);

export function SessionProvider({ me, children }: { me: MeResponse; children: ReactNode }) {
  return <SessionContext value={me}>{children}</SessionContext>;
}

/** The signed-in user inside an AuthGate-protected layout (throws outside of one). */
export function useSession(): MeResponse {
  const me = useContext(SessionContext);
  if (!me) throw new Error('useSession must be used inside a protected layout (AuthGate)');
  return me;
}
