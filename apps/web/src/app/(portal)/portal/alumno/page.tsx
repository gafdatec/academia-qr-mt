import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { ChildRecordPage } from './child-record';

export const metadata: Metadata = { title: 'Alumno' };

/** Static shell: the student id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function ChildRecordRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando" />
        </div>
      }
    >
      <ChildRecordPage />
    </Suspense>
  );
}
