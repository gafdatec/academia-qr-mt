'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { SportLoader } from '@/components/loading/sport-loader';
import { homeForRole, ROUTES } from '@/lib/auth/routes';
import { useMe } from '@/lib/auth/session';

/** Entry point: signed-in users go to their area, everyone else to the login page. */
export default function HomePage() {
  const router = useRouter();
  const me = useMe();

  useEffect(() => {
    if (me.isPending) return;
    router.replace(me.data ? homeForRole(me.data.role) : ROUTES.login);
  }, [me.isPending, me.data, router]);

  return <SportLoader label="Cargando" />;
}
