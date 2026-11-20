import type { Metadata } from 'next';
import { CancellationsScreen } from './cancellations-screen';

export const metadata: Metadata = { title: 'Clases canceladas' };

export default function CancellationsPage() {
  return <CancellationsScreen />;
}
