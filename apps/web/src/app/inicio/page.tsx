'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { useMe } from '@/lib/auth/session';
import { appStartPath } from '@/lib/pwa/start';

const OFFLINE_PAGE = '/~offline';

/**
 * Start page of the installed app (manifest `start_url`, F13). It only routes: the scanner for
 * staff who take attendance, the QR for families, the panel for the other admins and the login
 * page for everyone else. Without a connection and without a session copy on the phone it shows
 * the offline page instead of a login form that could not work.
 */
export default function AppStartPage() {
  const router = useRouter();
  const me = useMe();

  useEffect(() => {
    if (me.isPending) return;
    router.replace(me.isError ? OFFLINE_PAGE : appStartPath(me.data ?? null));
  }, [me.isPending, me.isError, me.data, router]);

  return (
    <main className="flex min-h-dvh items-center justify-center text-heading">
      <Spinner className="size-8" label="Abriendo la aplicación" />
    </main>
  );
}
