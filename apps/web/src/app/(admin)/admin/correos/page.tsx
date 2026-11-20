import type { Metadata } from 'next';
import { EmailOutboxScreen } from './email-outbox-screen';

export const metadata: Metadata = { title: 'Correos' };

export default function EmailOutboxPage() {
  return <EmailOutboxScreen />;
}
