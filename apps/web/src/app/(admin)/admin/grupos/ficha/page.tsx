import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecordSkeleton } from '@/components/loading/skeletons';
import { GroupRecordPage } from './group-record';

export const metadata: Metadata = { title: 'Ficha del grupo' };

/** Static shell: the group id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function GroupRecordRoute() {
  return (
    <Suspense fallback={<RecordSkeleton label="Cargando ficha" />}>
      <GroupRecordPage />
    </Suspense>
  );
}
