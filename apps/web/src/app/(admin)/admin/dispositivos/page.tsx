import type { Metadata } from 'next';
import { DevicesScreen } from './devices-screen';

export const metadata: Metadata = { title: 'Dispositivos' };

export default function DevicesPage() {
  return <DevicesScreen />;
}
