import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecordSkeleton } from '@/components/loading/skeletons';
import { ChildRecordPage } from './child-record';

export const metadata: Metadata = { title: 'Alumno' };

/** Static shell: the student id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function ChildRecordRoute() {
  return (
    <Suspense fallback={<RecordSkeleton label="Cargando" />}>
      <ChildRecordPage />
    </Suspense>
  );
}
