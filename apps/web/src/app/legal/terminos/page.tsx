import type { Metadata } from 'next';
import { PublicLegalScreen } from '@/components/legal/public-legal-screen';

export const metadata: Metadata = { title: 'Términos y condiciones' };

export default function TermsPage() {
  return <PublicLegalScreen documentId="terms" />;
}
