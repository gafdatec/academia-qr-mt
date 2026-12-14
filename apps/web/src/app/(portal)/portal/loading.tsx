import { PageSkeleton } from '@/components/loading/skeletons';

/** F38 (M1): while the next portal screen loads, inside the portal's top bar. */
export default function PortalLoading() {
  return <PageSkeleton label="Cargando la pantalla" />;
}
