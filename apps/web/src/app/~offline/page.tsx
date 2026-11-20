import { CloudOff } from 'lucide-react';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sin conexión' };

/** Fallback of the service worker for pages that were never opened with a connection. */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <CloudOff aria-hidden="true" className="size-12 text-accent" />
      <h1 className="text-2xl font-bold text-heading">Sin conexión</h1>
      <p className="text-muted">
        Esta página necesita Internet. Sin conexión, el personal puede seguir usando el escáner y
        las familias pueden mostrar el código QR guardado en su celular.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <a
          href="/admin/escaner"
          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 font-semibold text-on-primary"
        >
          Ir al escáner
        </a>
        <a
          href="/portal/qr"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 font-semibold text-heading"
        >
          Ver mi código QR
        </a>
      </div>
    </main>
  );
}
