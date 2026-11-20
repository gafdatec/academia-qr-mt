import type { Metadata } from 'next';
import { BillingScreen } from './billing-screen';

export const metadata: Metadata = { title: 'Cuotas y pagos' };

export default function BillingPage() {
  return <BillingScreen />;
}
