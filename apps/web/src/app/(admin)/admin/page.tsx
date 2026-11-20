import type { Metadata } from 'next';
import { Dashboard } from './dashboard';

export const metadata: Metadata = { title: 'Panel' };

export default function AdminPage() {
  return <Dashboard />;
}
