import type { Metadata } from 'next';
import { RetentionScreen } from './retention-screen';

export const metadata: Metadata = { title: 'Datos por anonimizar' };

export default function RetentionPage() {
  return <RetentionScreen />;
}
