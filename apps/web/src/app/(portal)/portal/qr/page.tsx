import type { Metadata } from 'next';
import { QrScreen } from './qr-screen';

export const metadata: Metadata = { title: 'Código QR' };

/**
 * Static shell precached by the service worker (F9): it opens without a connection and shows
 * the QR kept on the phone. The student travels in the hash, never in the query string.
 */
export default function PortalQrPage() {
  return <QrScreen />;
}
