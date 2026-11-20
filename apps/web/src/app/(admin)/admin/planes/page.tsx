import type { Metadata } from 'next';
import { FeePlansScreen } from './fee-plans-screen';

export const metadata: Metadata = { title: 'Planes de cuota' };

export default function FeePlansPage() {
  return <FeePlansScreen />;
}
