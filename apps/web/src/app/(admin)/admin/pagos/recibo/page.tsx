import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecordSkeleton } from '@/components/loading/skeletons';
import { ReceiptScreen } from './receipt-screen';

export const metadata: Metadata = { title: 'Recibo de pago' };

/** Static shell: the payment id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function ReceiptRoute() {
  return (
    <Suspense fallback={<RecordSkeleton label="Cargando recibo" />}>
      <ReceiptScreen />
    </Suspense>
  );
}
