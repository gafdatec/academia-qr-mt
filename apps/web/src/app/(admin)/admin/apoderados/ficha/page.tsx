import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { GuardianRecordPage } from './guardian-record';

export const metadata: Metadata = { title: 'Ficha del apoderado' };

/** Static shell: the record id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function GuardianRecordRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando ficha" />
        </div>
      }
    >
      <GuardianRecordPage />
    </Suspense>
  );
}
