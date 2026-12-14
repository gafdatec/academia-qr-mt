import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListSkeleton } from '@/components/loading/skeletons';
import { RollCallPage } from './roll-call';

export const metadata: Metadata = { title: 'Lista de la clase' };

/** Static shell: group and day come from `?grupo=&fecha=` on the client (Suspense). */
export default function RollCallRoute() {
  return (
    <Suspense fallback={<ListSkeleton label="Cargando lista" />}>
      <RollCallPage />
    </Suspense>
  );
}
