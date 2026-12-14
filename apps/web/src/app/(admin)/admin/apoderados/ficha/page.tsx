import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecordSkeleton } from '@/components/loading/skeletons';
import { GuardianRecordPage } from './guardian-record';

export const metadata: Metadata = { title: 'Ficha del apoderado' };

/** Static shell: the record id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function GuardianRecordRoute() {
  return (
    <Suspense fallback={<RecordSkeleton label="Cargando ficha" />}>
      <GuardianRecordPage />
    </Suspense>
  );
}
