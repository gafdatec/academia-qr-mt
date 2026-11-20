import type { Metadata } from 'next';
import { ScannerScreen } from './scanner-screen';

export const metadata: Metadata = { title: 'Escáner QR' };

export default function ScannerPage() {
  return <ScannerScreen />;
}
