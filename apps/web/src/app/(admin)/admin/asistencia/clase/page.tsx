import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { RollCallPage } from './roll-call';

export const metadata: Metadata = { title: 'Lista de la clase' };

/** Static shell: group and day come from `?grupo=&fecha=` on the client (Suspense). */
export default function RollCallRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando lista" />
        </div>
      }
    >
      <RollCallPage />
    </Suspense>
  );
}
