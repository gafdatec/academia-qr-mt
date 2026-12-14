import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecordSkeleton } from '@/components/loading/skeletons';
import { StudentRecordPage } from './student-record';

export const metadata: Metadata = { title: 'Ficha del alumno' };

/** Static shell: the record id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function StudentRecordRoute() {
  return (
    <Suspense fallback={<RecordSkeleton label="Cargando ficha" />}>
      <StudentRecordPage />
    </Suspense>
  );
}
