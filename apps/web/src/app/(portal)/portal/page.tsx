import type { Metadata } from 'next';
import { PortalHome } from './portal-home';

export const metadata: Metadata = { title: 'Mi portal' };

export default function PortalPage() {
  return <PortalHome />;
}
