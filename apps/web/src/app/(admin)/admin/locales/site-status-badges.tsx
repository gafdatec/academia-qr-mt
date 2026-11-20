import type { SiteDto } from '@alq/shared';
import { Badge } from '@/components/ui/badge';

export function SiteStatusBadges({ site }: { site: Pick<SiteDto, 'status' | 'deletedAt'> }) {
  if (site.deletedAt) return <Badge tone="danger">Eliminado</Badge>;
  return site.status === 'ACTIVE' ? (
    <Badge tone="success">Activo</Badge>
  ) : (
    <Badge tone="muted">Inactivo</Badge>
  );
}
