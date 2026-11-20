import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { ReceiptScreen } from './receipt-screen';

export const metadata: Metadata = { title: 'Recibo de pago' };

/** Static shell: the payment id comes from `?id=` on the client (useSearchParams + Suspense). */
export default function ReceiptRoute() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando recibo" />
        </div>
      }
    >
      <ReceiptScreen />
    </Suspense>
  );
}
