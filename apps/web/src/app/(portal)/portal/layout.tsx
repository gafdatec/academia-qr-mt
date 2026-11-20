import type { ReactNode } from 'react';
import { ProtectedArea } from '@/components/shell/protected-area';

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <ProtectedArea area="portal">{children}</ProtectedArea>;
}
