import type { Metadata } from 'next';
import { SyncScreen } from './sync-screen';

export const metadata: Metadata = { title: 'Sincronización' };

export default function SyncPage() {
  return <SyncScreen />;
}
