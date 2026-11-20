import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { StudentRecordPage } from './student-record';

export const metadata: Metadata = { title: 'Ficha del alumno' };

/** Static shell: the record id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function StudentRecordRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando ficha" />
        </div>
      }
    >
      <StudentRecordPage />
    </Suspense>
  );
}
