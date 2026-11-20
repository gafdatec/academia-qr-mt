import type { Metadata } from 'next';
import { SitesScreen } from './sites-screen';

export const metadata: Metadata = { title: 'Locales' };

export default function SitesPage() {
  return <SitesScreen />;
}
