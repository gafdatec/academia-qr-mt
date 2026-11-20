import type { ReactNode } from 'react';
import { ProtectedArea } from '@/components/shell/protected-area';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <ProtectedArea area="admin">{children}</ProtectedArea>;
}
