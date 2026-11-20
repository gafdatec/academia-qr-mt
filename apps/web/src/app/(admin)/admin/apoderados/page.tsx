import type { Metadata } from 'next';
import { GuardiansScreen } from './guardians-screen';

export const metadata: Metadata = { title: 'Apoderados' };

export default function GuardiansPage() {
  return <GuardiansScreen />;
}
