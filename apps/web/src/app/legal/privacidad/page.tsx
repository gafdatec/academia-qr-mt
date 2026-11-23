import type { Metadata } from 'next';
import { PublicLegalScreen } from '@/components/legal/public-legal-screen';

export const metadata: Metadata = { title: 'Política de privacidad' };

export default function PrivacyPage() {
  return <PublicLegalScreen documentId="privacy" />;
}
