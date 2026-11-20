'use client';

import { useSerwist } from '@serwist/turbopack/react';
import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

/** How often an open app asks the server for a new service worker (plus on every return). */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * "Hay una versión nueva" (F13, decision 22). The service worker never skips waiting on its
 * own (F7: an open scanner must not lose the chunks it still has to load), so a new deploy
 * waits until the user taps "Actualizar": the waiting worker is activated and the page reloads
 * once it takes control. The offline queue lives in IndexedDB, so nothing is lost.
 */
export function UpdateNotice() {
  const { serwist } = useSerwist();
  const [waiting, setWaiting] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!serwist) return;
    const onWaiting = () => setWaiting(true);
    serwist.addEventListener('waiting', onWaiting);
    const check = () => {
      if (navigator.onLine) void serwist.update().catch(() => undefined);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    const timer = window.setInterval(check, UPDATE_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      serwist.removeEventListener('waiting', onWaiting);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [serwist]);

  if (!serwist || !waiting || dismissed) return null;

  const update = () => {
    setUpdating(true);
    serwist.addEventListener('controlling', () => window.location.reload());
    serwist.messageSkipWaiting();
  };

  return (
    <section
      aria-labelledby="update-notice-title"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md rounded-xl border border-line bg-surface p-4 text-ink shadow-lg print:hidden"
    >
      <h2 id="update-notice-title" className="font-semibold text-heading">
        Hay una versión nueva del sistema
      </h2>
      <p className="mt-1 text-sm text-muted">
        Actualiza cuando termines lo que estás haciendo. Los registros guardados sin conexión se
        conservan.
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setDismissed(true)} disabled={updating}>
          Más tarde
        </Button>
        <Button size="sm" onClick={update} disabled={updating}>
          <RefreshCw aria-hidden="true" className={updating ? 'animate-spin' : undefined} />
          {updating ? 'Actualizando…' : 'Actualizar'}
        </Button>
      </div>
    </section>
  );
}
