import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { GroupRecordPage } from './group-record';

export const metadata: Metadata = { title: 'Ficha del grupo' };

/** Static shell: the group id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function GroupRecordRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando ficha" />
        </div>
      }
    >
      <GroupRecordPage />
    </Suspense>
  );
}
